// The crowd for the pre-race flyover: applause, built
// as plain samples (no Web Audio) so they can also be rendered to a file.
// The whistles stay in src/audio.ts.
//
// Applause: a few dozen people, each clapping at their own pace, nobody in
// time with anyone. One clap is two or three quick snaps through the
// hollow ring of cupped hands (a resonant band near 1 kHz), not bare noise:
// the old applause was hundreds of raw noise bursts a second and sounded
// like static. No echo: a stadium echo made of short delays rang hollow,
// like a ghostly drone behind the crowd.
//
// There were synthesised cheering voices too; they sounded robotic and
// ghostly, so they went (a recording would be the way to bring cheering
// back).

export const CROWD = {
  /** Loop length in seconds (the loop is seamless). */
  seconds: 12,
  /** Applause: people per ear, their claps a second. */
  clappers: 26,
  clapRate: [2.8, 4.6],
  /** Nothing below this (Hz): the applause stays bright. */
  lowCut: 450,
};

type Random = () => number;
const between = (random: Random, [low, high]: number[]) =>
  low + random() * (high - low);

/** A two-pole band-pass filter (RBJ biquad), run over `data` in place. */
function bandPass(data: Float32Array, rate: number, f: number, q: number) {
  const w = (2 * Math.PI * f) / rate,
    alpha = Math.sin(w) / (2 * q),
    a0 = 1 + alpha;
  const b0 = alpha / a0,
    b2 = -alpha / a0,
    a1 = (-2 * Math.cos(w)) / a0,
    a2 = (1 - alpha) / a0;
  let x1 = 0,
    x2 = 0,
    y1 = 0,
    y2 = 0;
  for (let i = 0; i < data.length; i++) {
    const x = data[i];
    const y = b0 * x + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1;
    x1 = x;
    y2 = y1;
    y1 = y;
    data[i] = y;
  }
}
/** A two-pole high-pass filter (RBJ biquad, Q 0.7), over `data` in place. */
function highPass(data: Float32Array, rate: number, f: number) {
  const w = (2 * Math.PI * f) / rate,
    alpha = Math.sin(w) / (2 * 0.707),
    cos = Math.cos(w),
    a0 = 1 + alpha;
  const b0 = (1 + cos) / 2 / a0,
    b1 = -(1 + cos) / a0,
    a1 = (-2 * cos) / a0,
    a2 = (1 - alpha) / a0;
  let x1 = 0,
    x2 = 0,
    y1 = 0,
    y2 = 0;
  for (let i = 0; i < data.length; i++) {
    const x = data[i];
    const y = b0 * x + b1 * x1 + b0 * x2 - a1 * y1 - a2 * y2;
    x2 = x1;
    x1 = x;
    y2 = y1;
    y1 = y;
    data[i] = y;
  }
}
/** Runs a filter over two copies of a loop and keeps the second, so the
 * filter's state carries across the loop's seam. */
function looped(data: Float32Array, filter: (twice: Float32Array) => void) {
  const twice = new Float32Array(data.length * 2);
  twice.set(data);
  twice.set(data, data.length);
  filter(twice);
  return twice.slice(data.length);
}
function normalise(data: Float32Array, to = 0.9) {
  let peak = 1e-9;
  for (const v of data) peak = Math.max(peak, Math.abs(v));
  for (let i = 0; i < data.length; i++) data[i] *= to / peak;
  return data;
}

/** One person's clap: two or three snaps a few ms apart through the ring
 * of their cupped hands, peaking at 1. */
function clap(rate: number, random: Random) {
  const out = new Float32Array(Math.ceil(rate * 0.06));
  const snap = rate * (0.0005 + random() * 0.0004);
  let at = 0,
    level = 1;
  for (let burst = 0; burst < 2 + Math.floor(random() * 2); burst++) {
    for (let j = 0; j < snap * 5 && at + j < out.length; j++)
      out[Math.floor(at + j)] += (random() * 2 - 1) * level * Math.exp(-j / snap);
    at += rate * (0.0012 + random() * 0.0025);
    level *= 0.5 + random() * 0.25;
  }
  // The hands' ring: low and hollow for cupped hands, brighter for flat.
  bandPass(out, rate, 750 + random() * 800, 2 + random() * 2.5);
  return normalise(out, 1);
}

/** The applause loop, one array per ear, peaking at 0.9. */
export function makeApplause(rate: number, random: Random = Math.random) {
  const length = Math.round(rate * CROWD.seconds);
  return [0, 1].map(() => {
    const dry = new Float32Array(length);
    for (let p = 0; p < CROWD.clappers; p++) {
      const sounds = [clap(rate, random), clap(rate, random)],
        // Most of the crowd is far away.
        level = 0.2 + random() ** 1.5 * 0.8,
        pace = rate / between(random, CROWD.clapRate);
      let k = 0;
      for (let at = random() * pace; at < length; k++) {
        const sound = sounds[k % 2],
          start = Math.floor(at);
        for (let j = 0; j < sound.length; j++)
          dry[(start + j) % length] += sound[j] * level * (0.8 + random() * 0.4);
        // Nobody keeps perfect time.
        at += pace * (0.85 + random() * 0.3);
      }
    }
    return normalise(looped(dry, (twice) => highPass(twice, rate, CROWD.lowCut)));
  });
}
