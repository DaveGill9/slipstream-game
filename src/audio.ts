/// <reference types="vite/client" />
// Game audio: background music (a looped CC0 track, see assets/music/CREDITS.md),
// one crowd recording (CC BY, see assets/sounds/CREDITS.md) and sound effects
// synthesised with the Web Audio API.
import { makeApplause } from "./crowd";
import { pickTake, raceLines, type RaceLine, type VoiceChannel, VoiceDirector } from "./raceVoice";
import { playRaceVoiceClip } from "./raceVoiceEffects";

const raceVoiceUrls = import.meta.glob<string>(
  "../assets/sounds/race-voices/*.mp3",
  { eager: true, query: "?url", import: "default" },
);

const musicUrl = new URL(
  "../assets/music/pixel_sprinter_loop.ogg",
  import.meta.url,
).href;
const cheerUrl = new URL(
  "../assets/sounds/crowd_cheering.mp3",
  import.meta.url,
).href;
/** The engine loops, one per kart (see `GameAudio.engineFor`). */
const engineUrls = Object.entries(
  import.meta.glob("../assets/sounds/engines/*.wav", {
    eager: true,
    query: "?url",
    import: "default",
  }) as Record<string, string>,
)
  .sort(([a], [b]) => a.localeCompare(b))
  .map(([, url]) => url);
const storageKey = "slipstream-audio";
export interface AudioSettings {
  music: number;
  sfx: number;
  muted: boolean;
  /** The announcer and race engineer. */
  voices: boolean;
}
export interface DriveState {
  /** Speed in km/h, as on the HUD. */
  speed: number;
  gear: number;
  /** Engine revs, 0 to 1 at the gear's limit. */
  revs: number;
  /** Which kart is ours (picks its engine loop). */
  kart: number;
  /** In the middle of a gear change. */
  shifting: boolean;
  throttle: number;
  /** Tyre slip intensity, 0 to 1. */
  skid: number;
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
/** A recorded engine loop (assets/sounds/engines, see CREDITS.md there),
 * with the gain that brings it to the same loudness as the others. */
export interface EngineSample {
  buffer: AudioBuffer;
  gain: number;
}
/** How far a loop is sped up: (note / idle note) ^ `curve`, so from idle
 * to the limit (about 7 times the note) a loop plays about 3 times faster.
 * Following the note in full made the recordings chipmunk. `level` is the
 * loudness each loop is evened out to. */
export const ENGINE_LOOP = { curve: 0.6, level: 0.6 };
/**
 * One kart's engine (and, for other karts, its tyre squeal): a recorded
 * engine loop (Dec 2026; the owner found the synthesised hum sounded like
 * a vacuum) sped up with the revs, through a low-pass that darkens it off
 * the throttle. Each kart has its own loop (`GameAudio.engineFor`), so
 * karts sound different; `use()` swaps the loop when a voice moves to
 * another kart.
 */
export class EngineSound {
  private source?: AudioBufferSourceNode;
  private sample?: EngineSample;
  private trim: GainNode;
  private filter: BiquadFilterNode;
  private out: GainNode;
  private pan?: StereoPannerNode;
  private tyres?: TyreSound;
  /** The kart it is following (other karts' voices), or -1. */
  kart = -1;
  /** Gear last heard (0: none yet), when a change up's cut ends, and the
   * playback rate now. */
  private gear = 0;
  private cutUntil = 0;
  private rate = 1;
  constructor(
    private ctx: AudioContext,
    noise: AudioBuffer,
    to: AudioNode,
    { panned = false, squeal = false } = {},
  ) {
    this.out = ctx.createGain();
    this.out.gain.value = 0;
    if (panned && ctx.createStereoPanner) {
      this.pan = ctx.createStereoPanner();
      this.out.connect(this.pan).connect(to);
    } else this.out.connect(to);
    this.filter = ctx.createBiquadFilter();
    this.filter.type = "lowpass";
    this.filter.Q.value = 0.5;
    this.filter.connect(this.out);
    this.trim = ctx.createGain();
    this.trim.connect(this.filter);
    if (squeal) this.tyres = new TyreSound(ctx, noise, this.pan ?? to);
  }
  /** Plays this loop (a kart's own engine) from now on. */
  use(sample: EngineSample | undefined) {
    if (!sample || sample === this.sample) return;
    this.sample = sample;
    this.source?.stop();
    const source = (this.source = this.ctx.createBufferSource());
    source.buffer = sample.buffer;
    source.loop = true;
    source.playbackRate.value = this.rate;
    source.connect(this.trim);
    source.start(0, Math.random() * sample.buffer.duration);
    this.trim.gain.value = sample.gain;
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
    }: {
      gear: number;
      revs: number;
      throttle: number;
      shifting?: boolean;
      skid?: number;
      pan?: number;
    },
    volume: number,
  ) {
    const t = this.ctx.currentTime;
    const { rev, lift, pitch } = engineNote(gear, Math.min(revs, 1)),
      rate = (pitch / ENGINE_NOTE.idle) ** ENGINE_LOOP.curve,
      on = Math.max(0, throttle),
      playback = this.source?.playbackRate;
    this.rate = rate;
    if (this.gear && gear > this.gear) {
      // A change up: the throttle cuts and the revs fall.
      playback?.cancelScheduledValues(t);
      playback?.setTargetAtTime(
        rate * SHIFT_SOUND.fall ** ENGINE_LOOP.curve,
        t,
        0.02,
      );
      this.out.gain.cancelScheduledValues(t);
      this.out.gain.setTargetAtTime(volume * SHIFT_SOUND.dip, t, 0.012);
      this.cutUntil = t + (shifting ? SHIFT_SOUND.cut : SHIFT_SOUND.clean);
    }
    this.gear = gear;
    this.pan?.pan.setTargetAtTime(Math.max(-0.9, Math.min(0.9, pan)), t, 0.08);
    this.tyres?.set(skid, volume * 2.2);
    // Through the cut, leave the note and volume falling.
    if (t < this.cutUntil) return;
    playback?.setTargetAtTime(rate, t, 0.04);
    this.filter.frequency.setTargetAtTime(
      900 + 2500 * on + 4000 * lift,
      t,
      0.05,
    );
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
    this.tyres?.set(0, 0);
  }
}
/**
 * Tyre squeal: a band of noise that climbs with the slide. This is the
 * original squeal; synthesised replacements (a scrub and spark crackle that
 * sounded like scraping) and recordings (too intense, or annoying) were
 * tried in Dec 2026 and the owner went back to this.
 */
export class TyreSound {
  private level: GainNode;
  private band: BiquadFilterNode;
  constructor(
    private ctx: AudioContext,
    noise: AudioBuffer,
    to: AudioNode,
  ) {
    const hiss = ctx.createBufferSource();
    hiss.buffer = noise;
    hiss.loop = true;
    hiss.start(0, Math.random() * noise.duration);
    this.band = ctx.createBiquadFilter();
    this.band.type = "bandpass";
    this.band.Q.value = 5;
    this.level = ctx.createGain();
    this.level.gain.value = 0;
    hiss.connect(this.band).connect(this.level).connect(to);
  }
  /** `skid` 0 to 1; `loud` is the gain at a full slide. */
  set(skid: number, loud: number) {
    const t = this.ctx.currentTime;
    this.band.frequency.setTargetAtTime(1700 + 1400 * skid, t, 0.04);
    this.level.gain.setTargetAtTime(loud * skid, t, 0.04);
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
/** Race voice levels: the announcer is a PA across the circuit, the
 * engineer a radio in your ear. `duck`: the announcer's share while the
 * engineer talks over him. */
const VOICE_LEVEL = { pa: 0.5, radio: 0.75, duck: 0.35 };
export class GameAudio {
  settings: AudioSettings = { music: 0.5, sfx: 0.7, muted: false, voices: true };
  private ctx?: AudioContext;
  private master!: GainNode;
  private musicGain!: GainNode;
  private sfxGain!: GainNode;
  /** Each call's takes, by take number (a missing file leaves a hole). */
  private raceClips = new Map<RaceLine, AudioBuffer[]>();
  /** When each race call is heard; the announcer and engineer apart. */
  private director = new VoiceDirector();
  /** The voices' own level (the VOICES setting) and each channel's bus. */
  private voiceGain!: GainNode;
  private voiceBus!: Record<VoiceChannel, GainNode>;
  private stopVoice: Partial<Record<VoiceChannel, () => void>> = {};
  private engine!: EngineSound;
  private tyres!: TyreSound;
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
  /** The loaded engine loops, and which kart has which (shuffled). */
  private engines: EngineSample[] = [];
  private engineOrder: number[] = [];
  /** Your gear last frame (0: not driving). */
  private lastGear = 0;
  constructor() {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || "{}");
      for (const key of ["music", "sfx"] as const)
        if (typeof saved[key] === "number")
          this.settings[key] = Math.max(0, Math.min(1, saved[key]));
      for (const key of ["muted", "voices"] as const)
        if (typeof saved[key] === "boolean") this.settings[key] = saved[key];
    } catch {
      /* Storage may be disabled. */
    }
    // Browsers only allow sound after a click or key press.
    for (const type of ["pointerdown", "keydown"])
      addEventListener(type, () => this.unlock(), { capture: true });
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) {
        this.stopRaceVoice();
        void this.ctx?.suspend();
      } else void this.ctx?.resume();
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
    this.voiceGain.gain.setTargetAtTime(this.settings.voices ? 1 : 0, t, 0.02);
    if (!this.settings.voices) this.stopRaceVoice();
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
    // Voices sit under the effects slider. The announcer is a distant PA,
    // quieter than the engineer in your ear.
    this.voiceGain = gain(0, this.sfxGain);
    this.voiceBus = {
      pa: gain(VOICE_LEVEL.pa, this.voiceGain),
      radio: gain(VOICE_LEVEL.radio, this.voiceGain),
    };
    this.apply();
    // Build the crowd for the flyover now, while the menus are up.
    setTimeout(() => this.prepareCrowd(), 1500);
    // One noise buffer feeds the engines' rasp, the tyres, crashes and
    // scrapes.
    this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const samples = this.noise.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
    this.engine = new EngineSound(ctx, this.noise, this.sfxGain);
    this.loadEngines();
    this.tyres = new TyreSound(ctx, this.noise, this.sfxGain);
    for (const cue of Object.keys(raceLines) as RaceLine[]) {
      raceLines[cue].lines.forEach((_, take) => {
        const url = raceVoiceUrls[`../assets/sounds/race-voices/${cue}-${take + 1}.mp3`];
        if (!url) return;
        fetch(url)
          .then((response) => {
            if (!response.ok) throw Error(`HTTP ${response.status}`);
            return response.arrayBuffer();
          })
          .then((data) => ctx.decodeAudioData(data))
          .then((buffer) => {
            const takes = this.raceClips.get(cue) ?? [];
            takes[take] = buffer;
            this.raceClips.set(cue, takes);
          })
          .catch((error) =>
            console.warn(`Race voice ${cue}-${take + 1} could not be loaded:`, error));
      });
    }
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
  resetRaceVoice() {
    this.stopRaceVoice();
    this.director.reset();
  }
  stopRaceVoice() {
    for (const stop of Object.values(this.stopVoice)) stop?.();
    if (this.ctx) this.director.silence(this.ctx.currentTime);
  }
  private voicesOn() {
    const ctx = this.ctx;
    return !!ctx && ctx.state === "running" && !document.hidden &&
      !this.settings.muted && !!this.settings.sfx && this.settings.voices;
  }
  /** Ask for a race call. It plays now, or waits a moment for its channel
   * (`VOICE_TIMING`). False if it will not be heard. */
  raceVoice(cue: RaceLine) {
    if (!this.voicesOn() || !this.raceClips.get(cue)?.some(Boolean)) return false;
    if (!this.director.request(cue, this.ctx!.currentTime)) return false;
    this.updateRaceVoice();
    return true;
  }
  /** Each frame in a race: start held calls and duck the announcer while
   * the engineer talks. */
  updateRaceVoice() {
    const ctx = this.ctx;
    if (!ctx || !this.voicesOn()) return;
    const now = ctx.currentTime;
    for (const cue of this.director.due(now)) this.playRaceVoice(cue, now);
    this.voiceBus.pa.gain.setTargetAtTime(
      VOICE_LEVEL.pa * (this.director.speaking("radio", now) ? VOICE_LEVEL.duck : 1),
      now, 0.08);
  }
  private playRaceVoice(cue: RaceLine, now: number) {
    const ctx = this.ctx!, channel = raceLines[cue].channel;
    const loaded = (this.raceClips.get(cue) ?? [])
      .flatMap((clip, take) => (clip ? [take] : []));
    if (!loaded.length) return;
    const take = loaded[pickTake(loaded.length, loaded.indexOf(this.director.lastTake(cue)))];
    const clip = this.raceClips.get(cue)![take];
    this.stopVoice[channel]?.();
    const { source, output, hiss, tail } =
      playRaceVoiceClip(ctx, clip, channel, this.voiceBus[channel]);
    this.director.started(cue, take, now, clip.duration + tail);
    const stop = () => {
      if (this.stopVoice[channel] === stop) this.stopVoice[channel] = undefined;
      source.stop();
      hiss?.stop();
      output.disconnect();
    };
    this.stopVoice[channel] = stop;
    // Let the reflections or squelch finish after the recording stops.
    source.onended = () => {
      setTimeout(() => {
        if (this.stopVoice[channel] !== stop) return;
        this.stopVoice[channel] = undefined;
        output.disconnect();
      }, tail * 1000);
    };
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
  /** Where one-shot sounds go: straight out, or panned. */
  private output(pan: number): AudioNode {
    const ctx = this.ctx!;
    if (!pan || !ctx.createStereoPanner) return this.sfxGain;
    const panner = ctx.createStereoPanner();
    panner.pan.value = Math.max(-0.9, Math.min(0.9, pan));
    panner.connect(this.sfxGain);
    return panner;
  }
  /** A short burst of filtered noise. */
  private burst(
    at: number,
    length: number,
    type: BiquadFilterType,
    frequency: number,
    q: number,
    level: number,
    to: AudioNode = this.sfxGain,
  ) {
    const ctx = this.ctx!;
    const noise = ctx.createBufferSource(),
      filter = ctx.createBiquadFilter(),
      env = ctx.createGain();
    noise.buffer = this.noise;
    filter.type = type;
    filter.frequency.value = frequency;
    filter.Q.value = q;
    env.gain.setValueAtTime(0, at);
    env.gain.linearRampToValueAtTime(level, at + 0.003);
    env.gain.exponentialRampToValueAtTime(0.0001, at + length);
    noise.connect(filter).connect(env).connect(to);
    noise.start(at, Math.random() * (this.noise.duration - length - 0.1));
    noise.stop(at + length + 0.02);
  }
  /** A ringing partial (metal), falling off over `length`. */
  private ring(
    at: number,
    frequency: number,
    length: number,
    level: number,
    to: AudioNode,
  ) {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator(),
      env = ctx.createGain();
    osc.frequency.setValueAtTime(frequency, at);
    osc.frequency.exponentialRampToValueAtTime(frequency * 0.97, at + length);
    env.gain.setValueAtTime(0, at);
    env.gain.linearRampToValueAtTime(level, at + 0.002);
    env.gain.exponentialRampToValueAtTime(0.0001, at + length);
    osc.connect(env).connect(to);
    osc.start(at);
    osc.stop(at + length + 0.02);
  }
  /**
   * A crash; `strength` is 0 to 1. Every hit has a heavy thud (a falling
   * low sine and a lowpassed knock). Into a wall it adds a crunch of tyre
   * wall and concrete and, when hard, bits rattling down after it; into
   * another kart a clang of bodywork (inharmonic partials that ring
   * briefly) and a crunch. `level` scales it (other karts far away) and
   * `pan` places it.
   */
  crash(strength: number, kind: "wall" | "kart", level = 1, pan = 0) {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== "running") return;
    const hit = Math.min(1, strength);
    if (hit < 0.08 || level < 0.03) return;
    if (level >= 1) {
      if (ctx.currentTime - this.lastBump < 0.12) return;
      this.lastBump = ctx.currentTime;
    }
    const at = ctx.currentTime,
      out = this.output(pan),
      loud = level * (0.35 + 0.65 * hit);
    // The thud.
    const thud = ctx.createOscillator(),
      env = ctx.createGain();
    thud.type = "sine";
    thud.frequency.setValueAtTime(90 + 40 * hit, at);
    thud.frequency.exponentialRampToValueAtTime(38, at + 0.2);
    env.gain.setValueAtTime(0, at);
    env.gain.linearRampToValueAtTime(0.55 * loud, at + 0.004);
    env.gain.exponentialRampToValueAtTime(0.0001, at + 0.22 + 0.1 * hit);
    thud.connect(env).connect(out);
    thud.start(at);
    thud.stop(at + 0.36);
    this.burst(
      at,
      0.09 + 0.06 * hit,
      "lowpass",
      320 + 400 * hit,
      1,
      0.7 * loud,
      out,
    );
    if (kind === "wall") {
      this.burst(
        at,
        0.12 + 0.1 * hit,
        "bandpass",
        700 + 500 * hit,
        0.9,
        0.55 * loud,
        out,
      );
      if (hit > 0.35)
        for (let i = 0; i < 3 + Math.round(4 * hit); i++)
          this.burst(
            at + 0.04 + Math.random() * 0.28,
            0.02 + Math.random() * 0.03,
            "bandpass",
            1800 + Math.random() * 2600,
            3,
            (0.08 + 0.12 * Math.random()) * loud,
            out,
          );
    } else {
      const base = 380 + Math.random() * 160;
      [1, 2.76, 5.4, 8.93].forEach((ratio, i) =>
        this.ring(
          at,
          base * ratio,
          (0.18 + 0.2 * hit) / (1 + i * 0.5),
          (0.07 / (1 + i * 0.6)) * loud,
          out,
        ),
      );
      this.burst(at, 0.1 + 0.06 * hit, "bandpass", 1600, 1.2, 0.4 * loud, out);
    }
  }
  /** A knock from the old sound set; now a wall crash. */
  bump(strength: number) {
    this.crash(strength, "wall");
  }
  /** Loads the engine loops and evens out their loudness. */
  private loadEngines() {
    const ctx = this.ctx!;
    Promise.all(
      engineUrls.map((url) =>
        fetch(url)
          .then((response) => {
            if (!response.ok) throw Error(`HTTP ${response.status}`);
            return response.arrayBuffer();
          })
          .then((data) => ctx.decodeAudioData(data)),
      ),
    )
      .then((buffers) => {
        this.engines = buffers.map((buffer) => {
          const x = buffer.getChannelData(0);
          let sum = 0;
          for (let i = 0; i < x.length; i++) sum += x[i] * x[i];
          return {
            buffer,
            gain: ENGINE_LOOP.level / Math.sqrt(sum / x.length || 1),
          };
        });
        if (!this.engineOrder.length) this.shuffleEngines();
      })
      .catch((error) => console.warn("Engines could not be loaded:", error));
  }
  /** Deals the engine loops out to the karts afresh: call as a race starts. */
  shuffleEngines() {
    const order = this.engines.map((_, i) => i);
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    this.engineOrder = order;
  }
  /** A kart's engine loop (none until they have loaded). */
  private engineFor(kart: number) {
    if (!this.engineOrder.length) return undefined;
    return this.engines[this.engineOrder[kart % this.engineOrder.length]];
  }
  /** Call every frame; pass null whenever the player is not on track. */
  drive(state: DriveState | null) {
    const ctx = this.ctx;
    if (!ctx) return;
    if (state) {
      if (this.lastGear && state.gear > this.lastGear) this.shiftUp(state);
      this.engine.use(this.engineFor(state.kart));
      this.engine.set(state, ENGINE_VOLUME);
    } else this.engine.silence();
    this.lastGear = state?.gear ?? 0;
    // Louder the faster you are sliding.
    const fast = Math.min(1.15, Math.max(0, state?.speed ?? 0) / 100);
    this.tyres.set(state?.skid ?? 0, 0.18 + 0.1 * fast);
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
      v.use(this.engineFor(k.id));
      v.set(
        k,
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
  /** Your change up, on top of the engine's cut: a low exhaust blat as the
   * throttle shuts and a short click from the gearbox. */
  private shiftUp({ revs, throttle }: DriveState) {
    const ctx = this.ctx!,
      t = ctx.currentTime,
      loud = 0.5 + 0.5 * Math.min(1, revs) * Math.max(0.3, throttle);
    // Blat: a rough low thump with a falling body under it.
    this.burst(t, 0.13, "lowpass", 420, 1.2, 0.32 * loud);
    this.tone(110, 0.1, { type: "sawtooth", volume: 0.07 * loud, slideTo: 60 });
    // Click of the gear going in, just after the cut.
    this.burst(t + 0.05, 0.025, "bandpass", 3200, 2, 0.12);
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
