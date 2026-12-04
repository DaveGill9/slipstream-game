// Game audio: background music (a looped CC0 track, see assets/music/CREDITS.md)
// plus sound effects synthesised with the Web Audio API, so there are no
// effect files to load.
const musicUrl = new URL(
  "../assets/music/pixel_sprinter_loop.ogg",
  import.meta.url,
).href;
const storageKey = "slipstream-audio";
export interface AudioSettings {
  music: number;
  sfx: number;
  muted: boolean;
}
export interface DriveState {
  /** Speed in km/h, as on the HUD. */
  speed: number;
  gear: number;
  /** Engine revs, 0 to 1 at the gear's limit. */
  revs: number;
  /** In the middle of a gear change. */
  shifting: boolean;
  throttle: number;
  /** Tyre slip intensity, 0 to 1. */
  skid: number;
  draft: number;
}
/** Another kart heard from where the camera is (see GameAudio.traffic). */
export interface Traffic {
  id: number;
  /** World px from the middle of the screen. */
  distance: number;
  /** -1 (left of the screen) to 1 (right). */
  pan: number;
  /** Speed in km/h, as on the HUD. */
  speed: number;
  gear: number;
  revs: number;
  throttle: number;
}
interface EngineVoice {
  osc: OscillatorNode;
  sub: OscillatorNode;
  rasp: OscillatorNode;
  raspGain: GainNode;
  filter: BiquadFilterNode;
  gain: GainNode;
  pan?: StereoPannerNode;
  /** The kart it is following, or -1. */
  kart: number;
}
/** Other karts are heard up to this far away, the nearest few at once. */
const HEARING = { distance: 520, voices: 4 };
/** Engine note from the kart's gear (1 to 5) and revs (0 at idle, 1 at
 * the gear's limit; see GEARBOX in src/simulation.ts). Revs climb through
 * each gear and drop at a change, a little less in the higher gears, so
 * the note gets higher and sharper as the kart gets faster. */
export const engineNote = (gear: number, revs: number) => {
  const rev = Math.max(0, Math.min(1.02, revs));
  return { rev, pitch: 78 * 2 ** (rev * 2.1) * (1 + (gear - 1) * 0.05) };
};
/** On the rev limiter the engine cuts in and out about 14 times a second. */
const limiterCut = (rev: number, throttle: number, time: number) =>
  rev >= 0.985 && throttle > 0 && Math.floor(time * 28) % 2 === 1;
type ToneOptions = {
  type?: OscillatorType;
  volume?: number;
  delay?: number;
  slideTo?: number;
};
export class GameAudio {
  settings: AudioSettings = { music: 0.5, sfx: 0.7, muted: false };
  private ctx?: AudioContext;
  private master!: GainNode;
  private musicGain!: GainNode;
  private sfxGain!: GainNode;
  private engine!: OscillatorNode;
  private engineSub!: OscillatorNode;
  private engineRasp!: OscillatorNode;
  private engineRaspGain!: GainNode;
  private engineSubGain!: GainNode;
  private engineFilter!: BiquadFilterNode;
  private engineGain!: GainNode;
  private skidGain!: GainNode;
  private skidFilter!: BiquadFilterNode;
  private windGain!: GainNode;
  private noise!: AudioBuffer;
  private lastBump = 0;
  /** Fades the music out for races and back in for the menus. */
  private musicFade!: GainNode;
  private musicWanted = true;
  private crowdWanted = false;
  private stopCrowd: (() => void) | null = null;
  private applause?: AudioBuffer;
  private voices: EngineVoice[] = [];
  constructor() {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || "{}");
      for (const key of ["music", "sfx"] as const)
        if (typeof saved[key] === "number")
          this.settings[key] = Math.max(0, Math.min(1, saved[key]));
      if (typeof saved.muted === "boolean") this.settings.muted = saved.muted;
    } catch {
      /* Storage may be disabled. */
    }
    // Browsers only allow sound after a click or key press.
    for (const type of ["pointerdown", "keydown"])
      addEventListener(type, () => this.unlock(), { capture: true });
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) void this.ctx?.suspend();
      else void this.ctx?.resume();
    });
  }
  set(change: Partial<AudioSettings>) {
    Object.assign(this.settings, change);
    try {
      localStorage.setItem(storageKey, JSON.stringify(this.settings));
    } catch {
      /* Settings still apply for this visit. */
    }
    this.apply();
  }
  private apply() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(this.settings.muted ? 0 : 1, t, 0.02);
    // Squared so the slider feels even to the ear. The music is mastered
    // loud, so even 100% sits well under the effects.
    this.musicGain.gain.setTargetAtTime(
      this.settings.music ** 2 * 0.3,
      t,
      0.02,
    );
    this.sfxGain.gain.setTargetAtTime(this.settings.sfx ** 2, t, 0.02);
  }
  private unlock() {
    if (this.ctx) {
      if (this.ctx.state === "suspended" && !document.hidden)
        void this.ctx.resume();
      return;
    }
    const Context =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!Context) return;
    const ctx = (this.ctx = new Context());
    const gain = (value: number, to: AudioNode) => {
      const node = ctx.createGain();
      node.gain.value = value;
      node.connect(to);
      return node;
    };
    this.master = gain(1, ctx.destination);
    this.musicGain = gain(0, this.master);
    this.musicFade = gain(this.musicWanted ? 1 : 0, this.musicGain);
    this.sfxGain = gain(0, this.master);
    this.apply();
    // Engine: a saw with a square an octave below for body and one an
    // octave above for rasp, through a low-pass that opens up (and rings a
    // little) as the revs rise: low and round at idle, sharp near the top.
    this.engineGain = gain(0, this.sfxGain);
    this.engineFilter = ctx.createBiquadFilter();
    this.engineFilter.type = "lowpass";
    this.engineFilter.frequency.value = 400;
    this.engineFilter.connect(this.engineGain);
    this.engine = ctx.createOscillator();
    this.engine.type = "sawtooth";
    this.engine.frequency.value = 78;
    this.engine.connect(this.engineFilter);
    this.engineSub = ctx.createOscillator();
    this.engineSub.type = "square";
    this.engineSub.frequency.value = 39;
    this.engineSubGain = gain(0.5, this.engineFilter);
    this.engineSub.connect(this.engineSubGain);
    this.engineRasp = ctx.createOscillator();
    this.engineRasp.type = "square";
    this.engineRasp.frequency.value = 156;
    this.engineRaspGain = gain(0, this.engineFilter);
    this.engineRasp.connect(this.engineRaspGain);
    this.engine.start();
    this.engineSub.start();
    this.engineRasp.start();
    // One looping noise source feeds the tyre squeal and the wind.
    this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const samples = this.noise.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
    const hiss = ctx.createBufferSource();
    hiss.buffer = this.noise;
    hiss.loop = true;
    const band = (frequency: number, q: number, to: AudioNode) => {
      const filter = ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.value = frequency;
      filter.Q.value = q;
      filter.connect(to);
      hiss.connect(filter);
      return filter;
    };
    this.skidGain = gain(0, this.sfxGain);
    this.windGain = gain(0, this.sfxGain);
    this.skidFilter = band(2400, 5, this.skidGain);
    band(700, 0.6, this.windGain);
    hiss.start();
    fetch(musicUrl)
      .then((response) => {
        if (!response.ok) throw Error(`HTTP ${response.status}`);
        return response.arrayBuffer();
      })
      .then((data) => ctx.decodeAudioData(data))
      .then((buffer) => {
        const music = ctx.createBufferSource();
        music.buffer = buffer;
        music.loop = true;
        music.connect(this.musicFade);
        music.start();
      })
      .catch((error) => console.warn("Music could not be loaded:", error));
  }
  private tone(
    frequency: number,
    duration: number,
    { type = "square", volume = 0.15, delay = 0, slideTo }: ToneOptions = {},
  ) {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== "running") return;
    const at = ctx.currentTime + delay;
    const osc = ctx.createOscillator(),
      env = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(frequency, at);
    if (slideTo)
      osc.frequency.exponentialRampToValueAtTime(slideTo, at + duration);
    env.gain.setValueAtTime(0, at);
    env.gain.linearRampToValueAtTime(volume, at + 0.005);
    env.gain.exponentialRampToValueAtTime(0.0001, at + duration);
    osc.connect(env).connect(this.sfxGain);
    osc.start(at);
    osc.stop(at + duration + 0.02);
  }
  click() {
    this.tone(700, 0.06, { volume: 0.1 });
  }
  beep() {
    this.tone(440, 0.18);
  }
  go() {
    this.tone(880, 0.55);
    this.tone(1320, 0.55, { volume: 0.06 });
  }
  lap(best = false) {
    const notes = best ? [784, 988, 1175, 1568] : [784, 1175];
    notes.forEach((note, i) =>
      this.tone(note, 0.16, {
        delay: i * 0.09,
        type: "triangle",
        volume: 0.25,
      }),
    );
  }
  finish() {
    [523, 659, 784, 1047, 784, 1047].forEach((note, i) =>
      this.tone(note, i === 5 ? 0.6 : 0.14, { delay: i * 0.12, volume: 0.14 }),
    );
  }
  /** Whoosh when a boost starts. */
  boost() {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== "running") return;
    const at = ctx.currentTime;
    const rush = ctx.createBufferSource(),
      filter = ctx.createBiquadFilter(),
      env = ctx.createGain();
    rush.buffer = this.noise;
    filter.type = "bandpass";
    filter.Q.value = 1.4;
    filter.frequency.setValueAtTime(500, at);
    filter.frequency.exponentialRampToValueAtTime(2600, at + 0.45);
    env.gain.setValueAtTime(0.0001, at);
    env.gain.exponentialRampToValueAtTime(0.45, at + 0.05);
    env.gain.exponentialRampToValueAtTime(0.0001, at + 0.6);
    rush.connect(filter).connect(env).connect(this.sfxGain);
    rush.start(at, Math.random());
    rush.stop(at + 0.65);
    this.tone(170, 0.4, { type: "sawtooth", volume: 0.1, slideTo: 520 });
  }
  /** A ping each time a drift boost charges up a level. */
  charge(level: number) {
    if (level === 1) this.tone(880, 0.12, { type: "triangle", volume: 0.18 });
    else {
      this.tone(1175, 0.1, { type: "triangle", volume: 0.18 });
      this.tone(1568, 0.16, { type: "triangle", volume: 0.18, delay: 0.07 });
    }
  }
  reset() {
    this.tone(420, 0.35, { slideTo: 110, type: "sawtooth", volume: 0.12 });
  }
  /** A knock against a wall or another kart; strength is 0 to 1. */
  bump(strength: number) {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== "running") return;
    const level = Math.min(1, strength);
    if (level < 0.08 || ctx.currentTime - this.lastBump < 0.12) return;
    this.lastBump = ctx.currentTime;
    const at = ctx.currentTime;
    const crunch = ctx.createBufferSource(),
      filter = ctx.createBiquadFilter(),
      env = ctx.createGain();
    crunch.buffer = this.noise;
    filter.type = "lowpass";
    filter.frequency.value = 500 + level * 1500;
    env.gain.setValueAtTime(0.15 + level * 0.5, at);
    env.gain.exponentialRampToValueAtTime(0.0001, at + 0.16);
    crunch.connect(filter).connect(env).connect(this.sfxGain);
    crunch.start(at, Math.random());
    crunch.stop(at + 0.2);
    this.tone(95, 0.14, {
      type: "sine",
      volume: 0.2 + level * 0.4,
      slideTo: 45,
    });
  }
  /** Call every frame; pass null whenever the player is not on track. */
  drive(state: DriveState | null) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    const kmh = Math.max(0, state?.speed ?? 0),
      ratio = Math.min(1.15, kmh / 100),
      { rev, pitch: note } = engineNote(state?.gear ?? 1, state?.revs ?? 0),
      cut = !!state && limiterCut(rev, state.throttle, t),
      pitch = note * (cut ? 0.96 : 1);
    this.engine.frequency.setTargetAtTime(pitch, t, 0.05);
    this.engineSub.frequency.setTargetAtTime(pitch / 2, t, 0.05);
    this.engineRasp.frequency.setTargetAtTime(pitch * 2, t, 0.05);
    this.engineSubGain.gain.setTargetAtTime(0.5 - 0.25 * rev, t, 0.05);
    this.engineRaspGain.gain.setTargetAtTime(0.35 * rev * rev, t, 0.05);
    this.engineFilter.frequency.setTargetAtTime(
      450 + rev * 2400 + ratio * 900,
      t,
      0.05,
    );
    this.engineFilter.Q.setTargetAtTime(0.7 + 2.3 * rev, t, 0.05);
    this.engineGain.gain.setTargetAtTime(
      state
        ? (0.055 + 0.06 * state.throttle + 0.04 * rev) *
            // A gear change dips the note; the limiter chops it.
            (state.shifting ? 0.6 : 1) *
            (cut ? 0.55 : 1)
        : 0,
      t,
      cut ? 0.01 : 0.03,
    );
    const skid = state?.skid ?? 0;
    this.skidFilter.frequency.setTargetAtTime(1700 + 1400 * skid, t, 0.04);
    this.skidGain.gain.setTargetAtTime(
      skid * (0.18 + 0.1 * ratio),
      t,
      0.04,
    );
    this.windGain.gain.setTargetAtTime(
      state ? 0.03 * ratio + 0.12 * state.draft : 0,
      t,
      0.15,
    );
  }
  /** Music in the menus, none in a race. Call every frame. */
  music(on: boolean) {
    if (on === this.musicWanted) return;
    this.musicWanted = on;
    if (!this.ctx) return;
    this.musicFade.gain.setTargetAtTime(
      on ? 1 : 0,
      this.ctx.currentTime,
      on ? 0.8 : 0.25,
    );
  }
  /** The crowd cheering, for the pre-race flyover. Call every frame. */
  crowd(on: boolean) {
    if (on === this.crowdWanted) return;
    this.crowdWanted = on;
    this.stopCrowd?.();
    this.stopCrowd = null;
    if (on && this.ctx?.state === "running") this.stopCrowd = this.cheer();
  }
  /** Engines of the other karts near the middle of the screen, panned to
   * where they are. Call every frame; an empty list silences them. */
  traffic(karts: Traffic[]) {
    const ctx = this.ctx;
    if (!ctx) return;
    if (!this.voices.length)
      for (let i = 0; i < HEARING.voices; i++) {
        const voice: EngineVoice = {
          osc: ctx.createOscillator(),
          sub: ctx.createOscillator(),
          rasp: ctx.createOscillator(),
          raspGain: ctx.createGain(),
          filter: ctx.createBiquadFilter(),
          gain: ctx.createGain(),
          pan: ctx.createStereoPanner?.(),
          kart: -1,
        };
        voice.osc.type = "sawtooth";
        voice.sub.type = "square";
        voice.rasp.type = "square";
        voice.raspGain.gain.value = 0;
        voice.filter.type = "lowpass";
        voice.gain.gain.value = 0;
        const sub = ctx.createGain();
        sub.gain.value = 0.5;
        voice.osc.connect(voice.filter);
        voice.sub.connect(sub).connect(voice.filter);
        voice.rasp.connect(voice.raspGain).connect(voice.filter);
        voice.filter.connect(voice.gain);
        if (voice.pan) voice.gain.connect(voice.pan).connect(this.sfxGain);
        else voice.gain.connect(this.sfxGain);
        voice.osc.start();
        voice.sub.start();
        voice.rasp.start();
        this.voices.push(voice);
      }
    const near = karts
      .filter((k) => k.distance < HEARING.distance)
      .sort((a, b) => a.distance - b.distance)
      .slice(0, HEARING.voices);
    // A voice stays with its kart while it is near; free ones take newcomers.
    for (const v of this.voices)
      if (!near.some((k) => k.id === v.kart)) v.kart = -1;
    for (const k of near)
      if (!this.voices.some((v) => v.kart === k.id)) {
        const free = this.voices.find((v) => v.kart === -1);
        if (free) free.kart = k.id;
      }
    const t = ctx.currentTime;
    for (const v of this.voices) {
      const k = near.find((n) => n.id === v.kart);
      if (!k) {
        v.gain.gain.setTargetAtTime(0, t, 0.1);
        continue;
      }
      const kmh = Math.max(0, k.speed),
        ratio = Math.min(1.15, kmh / 100),
        note = engineNote(k.gear, k.revs),
        // Every kart has its own engine note, so they can be told apart.
        pitch = note.pitch * (0.93 + (k.id % 5) * 0.035),
        close = 1 - k.distance / HEARING.distance;
      v.osc.frequency.setTargetAtTime(pitch, t, 0.06);
      v.sub.frequency.setTargetAtTime(pitch / 2, t, 0.06);
      v.rasp.frequency.setTargetAtTime(pitch * 2, t, 0.06);
      v.raspGain.gain.setTargetAtTime(0.3 * note.rev * note.rev, t, 0.06);
      v.filter.frequency.setTargetAtTime(
        350 + note.rev * 2000 + ratio * 700,
        t,
        0.06,
      );
      v.filter.Q.setTargetAtTime(0.7 + 1.8 * note.rev, t, 0.06);
      v.gain.gain.setTargetAtTime(
        (0.025 + 0.035 * k.throttle + 0.02 * note.rev) * close * close,
        t,
        0.08,
      );
      v.pan?.pan.setTargetAtTime(Math.max(-0.9, Math.min(0.9, k.pan)), t, 0.08);
    }
  }
  /** A stadium crowd, made up from thousands of claps, a few dozen voices
   * going "woo" and the odd whistle. Returns a function that fades it out. */
  private cheer() {
    const ctx = this.ctx!,
      t = ctx.currentTime,
      length = 30,
      sources: AudioScheduledSourceNode[] = [];
    const out = ctx.createGain();
    out.gain.setValueAtTime(0, t);
    out.gain.linearRampToValueAtTime(0.6, t + 0.8);
    out.connect(this.sfxGain);
    // Applause.
    this.applause ??= this.makeApplause();
    const clap = ctx.createBufferSource(),
      clapBand = ctx.createBiquadFilter(),
      clapLevel = ctx.createGain();
    clap.buffer = this.applause;
    clap.loop = true;
    clapBand.type = "bandpass";
    clapBand.frequency.value = 2200;
    clapBand.Q.value = 0.5;
    clapLevel.gain.value = 0.6;
    clap.connect(clapBand).connect(clapLevel).connect(out);
    clap.start(t);
    sources.push(clap);
    // Voices: buzzy notes through the formants of an open "ah", each
    // swelling, sliding up into a cheer and falling away at its own pace.
    const formants = [
      [700, 3, 1],
      [1150, 4, 0.6],
      [2600, 5, 0.25],
    ].map(([frequency, q, level]) => {
      const band = ctx.createBiquadFilter(),
        g = ctx.createGain();
      band.type = "bandpass";
      band.frequency.value = frequency;
      band.Q.value = q;
      g.gain.value = level;
      band.connect(g).connect(out);
      return band;
    });
    for (let i = 0; i < 22; i++) {
      const voice = ctx.createOscillator(),
        g = ctx.createGain(),
        wobble = ctx.createOscillator(),
        depth = ctx.createGain(),
        base = 160 + Math.random() * 280;
      voice.type = "sawtooth";
      voice.frequency.setValueAtTime(base, t);
      g.gain.setValueAtTime(0, t);
      for (let at = t + Math.random() * 0.6; at < t + length;) {
        const rise = 0.25 + Math.random() * 0.5,
          hold = 0.3 + Math.random() * 1.2,
          fall = 0.4 + Math.random() * 0.9;
        g.gain.setTargetAtTime(0.012 + Math.random() * 0.02, at, rise / 3);
        voice.frequency.setTargetAtTime(
          base * (1.1 + Math.random() * 0.3),
          at,
          rise,
        );
        g.gain.setTargetAtTime(0.002, at + rise + hold, fall / 3);
        voice.frequency.setTargetAtTime(base, at + rise + hold, fall);
        at += rise + hold + fall + Math.random() * 0.5;
      }
      wobble.frequency.value = 4 + Math.random() * 3;
      depth.gain.value = base * 0.02;
      wobble.connect(depth).connect(voice.frequency);
      voice.connect(g);
      for (const band of formants) g.connect(band);
      voice.start(t);
      wobble.start(t);
      sources.push(voice, wobble);
    }
    // Whistles.
    for (let at = t + 0.7; at < t + length; at += 1 + Math.random() * 2.2) {
      const whistle = ctx.createOscillator(),
        g = ctx.createGain(),
        f = 1900 + Math.random() * 900;
      whistle.frequency.setValueAtTime(f * 0.85, at);
      whistle.frequency.linearRampToValueAtTime(f, at + 0.12);
      whistle.frequency.setValueAtTime(f, at + 0.45);
      whistle.frequency.linearRampToValueAtTime(f * 0.9, at + 0.65);
      g.gain.setValueAtTime(0, at);
      g.gain.linearRampToValueAtTime(0.025, at + 0.05);
      g.gain.setValueAtTime(0.025, at + 0.55);
      g.gain.linearRampToValueAtTime(0, at + 0.68);
      whistle.connect(g).connect(out);
      whistle.start(at);
      whistle.stop(at + 0.7);
      sources.push(whistle);
    }
    return () => {
      const now = ctx.currentTime;
      out.gain.cancelScheduledValues(now);
      out.gain.setValueAtTime(out.gain.value, now);
      out.gain.setTargetAtTime(0, now, 0.35);
      for (const source of sources) {
        try {
          source.stop(now + 2);
        } catch {
          /* Already stopped. */
        }
      }
      setTimeout(() => out.disconnect(), 2500);
    };
  }
  /** Three seconds of a big crowd clapping: thousands of short bursts. */
  private makeApplause() {
    const ctx = this.ctx!,
      rate = ctx.sampleRate,
      length = rate * 3,
      buffer = ctx.createBuffer(2, length, rate);
    for (let channel = 0; channel < 2; channel++) {
      const data = buffer.getChannelData(channel);
      for (let n = 0; n < 3 * 420; n++) {
        const start = Math.floor(Math.random() * length),
          level = 0.08 + Math.random() * 0.3,
          decay = rate * (0.003 + Math.random() * 0.008);
        for (let j = 0; j < decay * 5; j++)
          data[(start + j) % length] +=
            (Math.random() * 2 - 1) * level * Math.exp(-j / decay);
      }
      for (let i = 0; i < length; i++)
        data[i] = Math.max(-1, Math.min(1, data[i]));
    }
    return buffer;
  }
}
