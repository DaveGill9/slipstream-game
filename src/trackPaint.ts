// Helpers for painting along a track, shared by the circuits (src/art.ts) and
// the city around a street circuit (src/city.ts). Things that follow the road
// are whole bands between two offset lines (Track.offsetLine).
import { angleDiff, type Track } from "./track";
import { pick, rect, type Ctx, type Point, type Random } from "./pixels";

export type Box = { x: number; y: number; w: number; h: number };
/** An inclusive range of centreline points; `to` may run past the end and
 * wraps round. null is the whole lap. */
export type Run = [number, number] | null;

/** How far a track's picture carries on past the edges of its map. The
 * turning camera and the flyover look over them: by 440 px on a 16:9 screen
 * and 550 on a 21:9 one. */
export const SURROUND = 560;
/** The whole painted area: the map and its surroundings. */
export const painted = ({ WORLD }: Track): Box => ({
  x: -SURROUND,
  y: -SURROUND,
  w: WORLD.width + 2 * SURROUND,
  h: WORLD.height + 2 * SURROUND,
});

/** World px per art pixel of the details (kerb blocks, tyres, specks, line
 * widths): the shapes stay smooth at full resolution, but lines, blocks and
 * specks come in 2 px steps, like the props. */
export const UNIT = 2;
/** A line width or dash length in world px, kept to whole art pixels. */
export const px = (w: number) => Math.max(UNIT, Math.round(w / UNIT) * UNIT);
/** A coordinate on the art-pixel grid. */
export const snap = (v: number) => Math.round(v / UNIT) * UNIT;
/** How far inside an edge a 1-art-pixel line is centred to lie within it. */
export const INSET = UNIT / 2;

/** Shape of the road, worked out once per track. */
export function shape(track: Track) {
  const { points, lengths, atDistance, totalLength } = track;
  const count = points.length;
  const mod = (i: number) => ((i % count) + count) % count;
  const heading = (s: number) => {
    const a = atDistance(s - 3),
      b = atDistance(s + 3);
    return Math.atan2(b.y - a.y, b.x - a.x);
  };
  /** How much the road turns over 90 px around each point: + is right. */
  const turn = points.map((_, i) =>
    angleDiff(heading(lengths[i] + 45), heading(lengths[i] - 45)),
  );
  /** Distance along the road from point i to point j (forwards). */
  const gap = (i: number, j: number) =>
    (lengths[mod(j)] - lengths[mod(i)] + totalLength) % totalLength;
  /** Points where `test` holds, widened by `reach` px along the road. */
  const mask = (test: (i: number) => boolean, reach: number) => {
    const out = points.map(() => false);
    points.forEach((_, i) => {
      if (!test(i)) return;
      out[i] = true;
      for (let j = i + 1; gap(i, j) <= reach && j < i + count; j++)
        out[mod(j)] = true;
      for (let j = i - 1; gap(j, i) <= reach && j > i - count; j--)
        out[mod(j)] = true;
    });
    return out;
  };
  /** The stretches of a mask, as runs of points. */
  const runs = (on: boolean[]): Run[] => {
    if (on.every(Boolean)) return [null];
    const found: Run[] = [];
    const start = on.findIndex((v) => !v);
    for (let k = 1; k <= count; k++) {
      const i = start + k;
      if (!on[mod(i)] || on[mod(i - 1)]) continue;
      let j = i;
      while (on[mod(j + 1)]) j++;
      found.push([i, j]);
    }
    return found;
  };
  const length = (run: Run) => (run ? gap(run[0], run[1]) : totalLength);
  return { count, mod, turn, mask, runs, length, heading };
}
export type Shape = ReturnType<typeof shape>;

/** Adds a run of an offset line to the current path. */
export function trace(c: Ctx, line: Point[], run: Run, reverse = false, start = true) {
  const n = line.length;
  const [from, to] = run ?? [0, n - 1];
  for (let k = 0; k <= to - from; k++) {
    const p = line[(((reverse ? to - k : from + k) % n) + n) % n];
    if (k === 0 && start) c.moveTo(p.x, p.y);
    else c.lineTo(p.x, p.y);
  }
}
/** Fills the strip between offsets d0 and d1, for a run or the whole lap. */
export function band(
  c: Ctx,
  track: Track,
  d0: number,
  d1: number,
  fill: string,
  run: Run = null,
) {
  const a = track.offsetLine(d0),
    b = track.offsetLine(d1);
  c.beginPath();
  if (run) {
    trace(c, a, run);
    trace(c, b, run, true, false);
    c.closePath();
  } else {
    // Two loops wound opposite ways: with the nonzero rule this fills the
    // strip, even where the road crosses itself.
    trace(c, a, null);
    c.closePath();
    trace(c, b, null, true);
    c.closePath();
  }
  c.fillStyle = fill;
  c.fill();
}
/** Strokes an offset line (dashes follow the line's own length). */
export function stroke(
  c: Ctx,
  track: Track,
  d: number,
  width: number,
  colour: string,
  run: Run = null,
  dash: number[] = [],
  dashOffset = 0,
) {
  c.beginPath();
  trace(c, d === 0 ? track.points : track.offsetLine(d), run);
  if (!run) c.closePath();
  c.lineWidth = width;
  c.strokeStyle = colour;
  c.lineJoin = "round";
  c.lineCap = "butt";
  c.setLineDash(dash);
  c.lineDashOffset = dashOffset;
  c.stroke();
  c.setLineDash([]);
}
/** Calls `place` every `step` px along a run of an offset line. */
export function walk(
  line: Point[],
  run: Run,
  step: number,
  place: (p: Point, angle: number) => void,
  first = step / 2,
) {
  const n = line.length;
  const [from, to] = run ?? [0, n];
  let next = first,
    travelled = 0;
  for (let i = from; i < to; i++) {
    const a = line[((i % n) + n) % n],
      b = line[(((i + 1) % n) + n) % n];
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (!length) continue;
    while (next <= travelled + length) {
      const t = (next - travelled) / length;
      place(
        { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t },
        Math.atan2(b.y - a.y, b.x - a.x),
      );
      next += step;
    }
    travelled += length;
  }
}
/** Scatters 1-2 px specks inside the current clip. */
export function speckle(
  c: Ctx,
  random: Random,
  area: Box,
  density: number,
  colours: string[],
  size = 1,
) {
  for (let i = 0; i < (area.w * area.h) / density; i++)
    rect(
      c,
      pick(random, colours),
      snap(area.x + random() * area.w),
      snap(area.y + random() * area.h),
      size,
      size,
    );
}
export const boundsOf = (points: Point[]): Box => {
  const xs = points.map((p) => p.x),
    ys = points.map((p) => p.y);
  const x = Math.min(...xs),
    y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
};
