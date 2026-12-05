// Game audio: background music (a looped CC0 track, see assets/music/CREDITS.md),
// one crowd recording (CC BY, see assets/sounds/CREDITS.md) and sound effects
// synthesised with the Web Audio API.
import { makeApplause } from "./crowd";

const musicUrl = new URL(
  "../assets/music/pixel_sprinter_loop.ogg",
  import.meta.url,
).href;
const cheerUrl = new URL(
  "../assets/sounds/crowd_cheering.mp3",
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
/**
 * How the note climbs with revs: `idle` Hz at idle, up `linear * rev +
 * curve * rev²` octaves (about 260 Hz as the automatic changes up, 300 at
 * the limit), a little higher in the higher gears. The curve makes the top
 * of each gear climb fastest: the upper gears only sweep the top fifth or
 * so of the revs, and with an even climb (until Dec 2026) fourth rose 4
 * semitones, so the note sounded flat. Now 9.
 */
export const ENGINE_NOTE = { idle: 45, linear: 0.8, curve: 2 };
/** Engine note from the kart's gear (1 to 6) and revs (0 at idle, 1 at
 * the gear's limit; see GEARBOX in src/simulation.ts). `lift` (revs²)
 * drives the tone, so it also brightens fastest near the limit. Revs drop
 * at a change up, so the note falls and climbs again. */
export const engineNote = (gear: number, revs: number) => {
  const rev = Math.max(0, Math.min(1.15, revs)),
    octaves = ENGINE_NOTE.linear * rev + ENGINE_NOTE.curve * rev * rev;
  return {
    rev,
    lift: rev * rev,
    pitch: ENGINE_NOTE.idle * 2 ** octaves * (1 + (gear - 1) * 0.03),
  };
};
/**
 * A change up, as heard: the throttle cuts for `cut` seconds (`clean`
 * for a clean manual change), the volume falls to `dip` and the note
 * drops to `fall` of the new gear's note, then pulls back up as the
 * throttle comes in again. Your own kart adds an exhaust blat and a click
 * from the gearbox (`GameAudio.shiftUp`).
 */
export const SHIFT_SOUND = { cut: 0.11, clean: 0.06, dip: 0.25, fall: 0.86 };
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
 * One kart's engine (and, for other karts, its tyre squeal): a steady hum.
 * A saw for the note, a quieter saw an exact octave up and a sine under
 * them, plus a breath of noise, gently clipped for a little grit, through
 * a low-pass that opens with the revs. Nothing in it beats or pulses: a
 * firing-rate throb, a square an octave down (heard as single putts at
 * idle), two saws slightly out of tune (a slow wobble) and a rev limiter
 * that cut the sound in and out all sounded like chugging, and went.
 */
export class EngineSound {
  private saw: OscillatorNode;
  private saw2: OscillatorNode;
  private sub: OscillatorNode;
  private drive: GainNode;
  private breath: GainNode;
  private breathFilter: BiquadFilterNode;
  private filter: BiquadFilterNode;
  private level: GainNode;
  private out: GainNode;
  private pan?: StereoPannerNode;
  private skid?: GainNode;
  private skidFilter?: BiquadFilterNode;
  /** The kart it is following (other karts' voices), or -1. */
  kart = -1;
  /** Gear last heard (0: none yet), and when a change up's cut ends. */
  private gear = 0;
  private cutUntil = 0;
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
    this.level = gain(0.7);
    this.level.connect(this.out);
    this.filter = ctx.createBiquadFilter();
    this.filter.type = "lowpass";
    this.filter.Q.value = 0.7;
    this.filter.connect(this.level);
    const shaper = ctx.createWaveShaper();
    shaper.curve = grit();
    shaper.oversample = "2x";
    shaper.connect(this.filter);
    this.drive = gain(0.8);
    this.drive.connect(shaper);
    this.saw = osc("sawtooth");
    this.saw.connect(this.drive);
    this.saw2 = osc("sawtooth");
    this.saw2.connect(gain(0.3)).connect(this.drive);
    this.sub = osc("sine");
    this.sub.connect(gain(0.8)).connect(this.drive);
    const hiss = ctx.createBufferSource();
    hiss.buffer = noise;
    hiss.loop = true;
    hiss.start(0, Math.random() * noise.duration);
    this.breathFilter = ctx.createBiquadFilter();
    this.breathFilter.type = "bandpass";
    this.breathFilter.Q.value = 0.9;
    this.breath = gain(0);
    hiss.connect(this.breathFilter).connect(this.breath).connect(this.drive);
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
    const { rev, lift, pitch: note } = engineNote(gear, Math.min(revs, 1)),
      pitch = note * detune,
      on = Math.max(0, throttle);
    if (this.gear && gear > this.gear) {
      // A change up: the throttle cuts and the revs fall.
      const fall = pitch * SHIFT_SOUND.fall;
      for (const [o, octave] of [
        [this.saw, 1],
        [this.saw2, 2],
        [this.sub, 1],
      ] as const) {
        o.frequency.cancelScheduledValues(t);
        o.frequency.setTargetAtTime(fall * octave, t, 0.02);
      }
      this.out.gain.cancelScheduledValues(t);
      this.out.gain.setTargetAtTime(volume * SHIFT_SOUND.dip, t, 0.012);
      this.cutUntil = t + (shifting ? SHIFT_SOUND.cut : SHIFT_SOUND.clean);
    }
    this.gear = gear;
    this.pan?.pan.setTargetAtTime(Math.max(-0.9, Math.min(0.9, pan)), t, 0.08);
    if (this.skid && this.skidFilter) {
      this.skidFilter.frequency.setTargetAtTime(1700 + 1400 * skid, t, 0.04);
      this.skid.gain.setTargetAtTime(volume * 2.2 * skid, t, 0.04);
    }
    // Through the cut, leave the note and volume falling.
    if (t < this.cutUntil) return;
    this.saw.frequency.setTargetAtTime(pitch, t, 0.04);
    this.saw2.frequency.setTargetAtTime(pitch * 2, t, 0.04);
    this.sub.frequency.setTargetAtTime(pitch, t, 0.04);
    // More throttle drives the clipping harder: rougher under load.
    this.drive.gain.setTargetAtTime(0.7 + 1.1 * on + 0.6 * lift, t, 0.05);
    this.breathFilter.frequency.setTargetAtTime(600 + 1400 * rev, t, 0.05);
    this.breath.gain.setTargetAtTime(0.08 + 0.35 * rev * (0.4 + on), t, 0.05);
    this.filter.frequency.setTargetAtTime(380 + 2000 * lift + 500 * on, t, 0.05);
    this.out.gain.setTargetAtTime(
      volume * (0.6 + 0.4 * on + 0.1 * rev + 0.2 * lift),
      t,
      0.03,
    );
  }
  silence() {
    const t = this.ctx.currentTime;
    this.gear = 0;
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
/** The pre-race crowd: the cheering recording and the applause, against
 * the whistles. The recording swells to a peak 7 s in, so it starts
 * `cheerFrom` seconds in to peak early in the 6 s flyover. */
const CROWD_VOLUME = { cheer: 0.3, applause: 0.18 };
const CROWD_CHEER = { cheerFrom: 3 };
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
  private crowdLoops?: { applause: AudioBuffer };
  private cheering?: AudioBuffer;
  private voices: EngineSound[] = [];
  /** Your gear last frame (0: not driving). */
  private lastGear = 0;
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
    // Build the crowd for the flyover now, while the menus are up.
    setTimeout(() => this.prepareCrowd(), 1500);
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
    if (state) {
      if (this.lastGear && state.gear > this.lastGear) this.shiftUp(state);
      this.engine.set(state, ENGINE_VOLUME);
    } else this.engine.silence();
    this.lastGear = state?.gear ?? 0;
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
  /** Your change up, on top of the engine's cut: a low exhaust blat as the
   * throttle shuts and a short click from the gearbox. */
  private shiftUp({ revs, throttle }: DriveState) {
    const ctx = this.ctx!,
      t = ctx.currentTime,
      loud = 0.5 + 0.5 * Math.min(1, revs) * Math.max(0.3, throttle);
    const burst = (
      at: number,
      length: number,
      type: BiquadFilterType,
      frequency: number,
      level: number,
    ) => {
      const noise = ctx.createBufferSource(),
        filter = ctx.createBiquadFilter(),
        env = ctx.createGain();
      noise.buffer = this.noise;
      filter.type = type;
      filter.frequency.value = frequency;
      filter.Q.value = type === "lowpass" ? 1.2 : 2;
      env.gain.setValueAtTime(0, at);
      env.gain.linearRampToValueAtTime(level, at + 0.004);
      env.gain.exponentialRampToValueAtTime(0.0001, at + length);
      noise.connect(filter).connect(env).connect(this.sfxGain);
      noise.start(at, Math.random() * (this.noise.duration - 0.3));
      noise.stop(at + length + 0.02);
    };
    // Blat: a rough low thump with a falling body under it.
    burst(t, 0.13, "lowpass", 420, 0.32 * loud);
    this.tone(110, 0.1, { type: "sawtooth", volume: 0.07 * loud, slideTo: 60 });
    // Click of the gear going in, just after the cut.
    burst(t + 0.05, 0.025, "bandpass", 3200, 0.12);
  }
  cleanShift() {
    this.tone(1400, 0.035, { type: "square", volume: 0.05 });
    this.tone(180, 0.09, { type: "sawtooth", volume: 0.08, slideTo: 120 });
  }
  /** The crowd's applause (src/crowd.ts), built once. It
   * takes a moment, so it is done soon after sound is unlocked, in the
   * menus, rather than as the flyover starts. */
  private prepareCrowd() {
    const ctx = this.ctx;
    if (!ctx || this.crowdLoops) return;
    const buffer = (ears: Float32Array[]) => {
      const made = ctx.createBuffer(2, ears[0].length, ctx.sampleRate);
      ears.forEach((ear, i) => made.getChannelData(i).set(ear));
      return made;
    };
    this.crowdLoops = {
      applause: buffer(makeApplause(ctx.sampleRate)),
    };
    fetch(cheerUrl)
      .then((response) => {
        if (!response.ok) throw Error(`HTTP ${response.status}`);
        return response.arrayBuffer();
      })
      .then((data) => ctx.decodeAudioData(data))
      .then((decoded) => (this.cheering = decoded))
      .catch((error) => console.warn("Crowd could not be loaded:", error));
  }
  /** A stadium crowd: a cheering recording (once), applause (looped, from
   * src/crowd.ts) and the odd whistle. Returns a function that fades it
   * out. */
  private cheer() {
    const ctx = this.ctx!,
      t = ctx.currentTime,
      length = 30,
      sources: AudioScheduledSourceNode[] = [];
    const out = ctx.createGain();
    out.gain.setValueAtTime(0, t);
    out.gain.linearRampToValueAtTime(0.6, t + 0.8);
    out.connect(this.sfxGain);
    this.prepareCrowd();
    const loops = this.crowdLoops!;
    for (const [buffer, volume] of [
      [loops.applause, CROWD_VOLUME.applause],
    ] as const) {
      const loop = ctx.createBufferSource(),
        level = ctx.createGain();
      loop.buffer = buffer;
      loop.loop = true;
      level.gain.value = volume;
      loop.connect(level).connect(out);
      // Each crowd starts from a different place in its loop.
      loop.start(t, Math.random() * buffer.duration);
      sources.push(loop);
    }
    if (this.cheering) {
      const cheer = ctx.createBufferSource(),
        level = ctx.createGain();
      cheer.buffer = this.cheering;
      level.gain.value = CROWD_VOLUME.cheer;
      cheer.connect(level).connect(out);
      cheer.start(t, CROWD_CHEER.cheerFrom);
      sources.push(cheer);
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
}
