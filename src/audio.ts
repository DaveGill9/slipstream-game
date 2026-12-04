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
  /** Tyre slip intensity, 0 to 1 (squeal). */
  skid: number;
}
/** Other karts are heard up to this far away, the nearest few at once. */
const HEARING = { distance: 700, voices: 4 };
/** Engine note from the kart's gear (1 to 5) and revs (0 at idle, 1 at
 * the gear's limit; see GEARBOX in src/simulation.ts): about 55 Hz at idle
 * to 220 Hz at the limit, a little higher in the higher gears. Revs drop at
 * a change up, so the note falls and climbs again. */
export const engineNote = (gear: number, revs: number) => {
  const rev = Math.max(0, Math.min(1.15, revs));
  return { rev, pitch: 55 * 2 ** (rev * 2) * (1 + (gear - 1) * 0.03) };
};
/** On the rev limiter the engine cuts in and out about 14 times a second. */
const limiterCut = (rev: number, throttle: number, time: number) =>
  rev >= 0.985 && throttle > 0 && Math.floor(time * 28) % 2 === 1;
/** Soft clipping for the engine's grit. */
let gritCurve: Float32Array<ArrayBuffer> | undefined;
const grit = () => {
  if (gritCurve) return gritCurve;
  gritCurve = new Float32Array(1024);
  for (let i = 0; i < gritCurve.length; i++) {
    const x = (i / (gritCurve.length - 1)) * 2 - 1;
    gritCurve[i] = Math.tanh(2.6 * x) / Math.tanh(2.6);
  }
  return gritCurve;
};
/**
 * One kart's engine (and, for other karts, its tyre squeal). Two saws a
 * little out of tune and a square an octave down, plus a breath of noise,
 * are driven into soft clipping for grit, through a gentle low-pass that
 * opens with the revs, and pulsed at the firing rate (half the note), so
 * it putters at idle and rasps when revved.
 */
class EngineSound {
  private saw: OscillatorNode;
  private saw2: OscillatorNode;
  private sub: OscillatorNode;
  private firing: OscillatorNode;
  private drive: GainNode;
  private breath: GainNode;
  private breathFilter: BiquadFilterNode;
  private filter: BiquadFilterNode;
  private pulse: GainNode;
  private pulseDepth: GainNode;
  private out: GainNode;
  private pan?: StereoPannerNode;
  private skid?: GainNode;
  private skidFilter?: BiquadFilterNode;
  /** The kart it is following (other karts' voices), or -1. */
  kart = -1;
  constructor(
    private ctx: AudioContext,
    noise: AudioBuffer,
    to: AudioNode,
    { panned = false, squeal = false } = {},
  ) {
    const gain = (value: number) => {
      const node = ctx.createGain();
      node.gain.value = value;
      return node;
    };
    const osc = (type: OscillatorType) => {
      const node = ctx.createOscillator();
      node.type = type;
      node.start();
      return node;
    };
    this.out = gain(0);
    if (panned && ctx.createStereoPanner) {
      this.pan = ctx.createStereoPanner();
      this.out.connect(this.pan).connect(to);
    } else this.out.connect(to);
    this.pulse = gain(0.7);
    this.pulse.connect(this.out);
    this.filter = ctx.createBiquadFilter();
    this.filter.type = "lowpass";
    this.filter.Q.value = 0.7;
    this.filter.connect(this.pulse);
    const shaper = ctx.createWaveShaper();
    shaper.curve = grit();
    shaper.oversample = "2x";
    shaper.connect(this.filter);
    this.drive = gain(0.8);
    this.drive.connect(shaper);
    this.saw = osc("sawtooth");
    this.saw.connect(this.drive);
    this.saw2 = osc("sawtooth");
    this.saw2.connect(gain(0.7)).connect(this.drive);
    this.sub = osc("square");
    this.sub.connect(gain(0.6)).connect(this.drive);
    const hiss = ctx.createBufferSource();
    hiss.buffer = noise;
    hiss.loop = true;
    hiss.start(0, Math.random() * noise.duration);
    this.breathFilter = ctx.createBiquadFilter();
    this.breathFilter.type = "bandpass";
    this.breathFilter.Q.value = 0.9;
    this.breath = gain(0);
    hiss.connect(this.breathFilter).connect(this.breath).connect(this.drive);
    // Firing pulses: the volume throbs at half the note.
    this.firing = osc("triangle");
    this.pulseDepth = gain(0.3);
    this.firing.connect(this.pulseDepth).connect(this.pulse.gain);
    if (squeal) {
      this.skidFilter = ctx.createBiquadFilter();
      this.skidFilter.type = "bandpass";
      this.skidFilter.Q.value = 5;
      this.skid = gain(0);
      hiss.connect(this.skidFilter).connect(this.skid).connect(this.pan ?? to);
    }
  }
  /** Sets the sound for this moment. `volume` scales everything. */
  set(
    {
      gear,
      revs,
      throttle,
      shifting = false,
      skid = 0,
      pan = 0,
      detune = 1,
    }: {
      gear: number;
      revs: number;
      throttle: number;
      shifting?: boolean;
      skid?: number;
      pan?: number;
      detune?: number;
    },
    volume: number,
  ) {
    const t = this.ctx.currentTime;
    const { rev, pitch: note } = engineNote(gear, revs),
      cut = limiterCut(rev, throttle, t),
      pitch = note * detune * (cut ? 0.96 : 1),
      on = Math.max(0, throttle);
    this.saw.frequency.setTargetAtTime(pitch, t, 0.04);
    this.saw2.frequency.setTargetAtTime(pitch * 1.012, t, 0.04);
    this.sub.frequency.setTargetAtTime(pitch / 2, t, 0.04);
    this.firing.frequency.setTargetAtTime(pitch / 2, t, 0.04);
    // More throttle drives the clipping harder: rougher under load.
    this.drive.gain.setTargetAtTime(0.7 + 1.1 * on + 0.4 * rev, t, 0.05);
    this.breathFilter.frequency.setTargetAtTime(600 + 1400 * rev, t, 0.05);
    this.breath.gain.setTargetAtTime(0.08 + 0.35 * rev * (0.4 + on), t, 0.05);
    this.pulseDepth.gain.setTargetAtTime(0.35 - 0.15 * rev, t, 0.05);
    this.filter.frequency.setTargetAtTime(380 + 1500 * rev + 500 * on, t, 0.05);
    this.out.gain.setTargetAtTime(
      volume *
        (0.6 + 0.4 * on + 0.25 * rev) *
        // A gear change dips the note; the limiter chops it.
        (shifting ? 0.6 : 1) *
        (cut ? 0.5 : 1),
      t,
      cut ? 0.01 : 0.03,
    );
    this.pan?.pan.setTargetAtTime(Math.max(-0.9, Math.min(0.9, pan)), t, 0.08);
    if (this.skid && this.skidFilter) {
      this.skidFilter.frequency.setTargetAtTime(1700 + 1400 * skid, t, 0.04);
      this.skid.gain.setTargetAtTime(volume * 2.2 * skid, t, 0.04);
    }
  }
  silence() {
    const t = this.ctx.currentTime;
    this.out.gain.setTargetAtTime(0, t, 0.1);
    this.skid?.gain.setTargetAtTime(0, t, 0.1);
  }
}
/** Loudness of your own engine; other karts' are scaled from it. */
const ENGINE_VOLUME = 0.11;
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
  private engine!: EngineSound;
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
  private voices: EngineSound[] = [];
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
    // One noise buffer feeds the engines' breath, the tyre squeal and the
    // wind.
    this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const samples = this.noise.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
    this.engine = new EngineSound(ctx, this.noise, this.sfxGain);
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
  /** Whoosh when a boost starts (`level` scales it, `pan` places it). */
  boost(level = 1, pan = 0) {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== "running" || level < 0.02) return;
    const at = ctx.currentTime;
    const rush = ctx.createBufferSource(),
      filter = ctx.createBiquadFilter(),
      env = ctx.createGain();
    const out: AudioNode = ctx.createStereoPanner
      ? (() => {
          const panner = ctx.createStereoPanner();
          panner.pan.value = Math.max(-0.9, Math.min(0.9, pan));
          panner.connect(this.sfxGain);
          return panner;
        })()
      : this.sfxGain;
    rush.buffer = this.noise;
    filter.type = "bandpass";
    filter.Q.value = 1.4;
    filter.frequency.setValueAtTime(500, at);
    filter.frequency.exponentialRampToValueAtTime(2600, at + 0.45);
    env.gain.setValueAtTime(0.0001, at);
    env.gain.exponentialRampToValueAtTime(0.45 * level, at + 0.05);
    env.gain.exponentialRampToValueAtTime(0.0001, at + 0.6);
    rush.connect(filter).connect(env).connect(out);
    rush.start(at, Math.random());
    rush.stop(at + 0.65);
    if (level >= 0.9)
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
      ratio = Math.min(1.15, kmh / 100);
    if (state) this.engine.set(state, ENGINE_VOLUME);
    else this.engine.silence();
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
  /** Engines and tyre squeal of the other karts near the middle of the
   * screen, panned to where they are. Call every frame; an empty list
   * silences them. */
  traffic(karts: Traffic[]) {
    const ctx = this.ctx;
    if (!ctx) return;
    if (!this.voices.length)
      for (let i = 0; i < HEARING.voices; i++)
        this.voices.push(
          new EngineSound(ctx, this.noise, this.sfxGain, {
            panned: true,
            squeal: true,
          }),
        );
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
    for (const v of this.voices) {
      const k = near.find((n) => n.id === v.kart);
      if (!k) {
        v.silence();
        continue;
      }
      const close = 1 - k.distance / HEARING.distance;
      v.set(
        {
          ...k,
          // Every kart has its own engine note, so they can be told apart.
          detune: 0.93 + (k.id % 5) * 0.035,
        },
        // Fades more gently than the square of the distance, so a pack
        // around you is heard, and stays under your own engine.
        ENGINE_VOLUME * 0.7 * close ** 1.4,
      );
    }
  }
  /** Whoosh when another kart boosts: quieter with distance, panned. */
  boostNear(distance: number, pan: number) {
    if (distance >= HEARING.distance) return;
    this.boost(0.55 * (1 - distance / HEARING.distance) ** 1.4, pan);
  }
  /** A clean manual change up: a crisp click and a little bark. */
  cleanShift() {
    this.tone(1400, 0.035, { type: "square", volume: 0.05 });
    this.tone(180, 0.09, { type: "sawtooth", volume: 0.08, slideTo: 120 });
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
