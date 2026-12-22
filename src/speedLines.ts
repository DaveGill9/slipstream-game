// The thin lines of air behind a car's rear corners. They trail along the path
// the corners really took, so they bend with the car through a corner.

/** Where a car was drawn, and whether it was on the bridge. */
export type Pose = { x: number; y: number; a: number; layer: number };
/** One short piece of a line; `fade` runs from 1 at the car to 0. */
export type Piece = {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  fade: number;
  layer: number;
};

export const SPEED_LINES = {
  /** Shown above this speed (px a step), growing to `longest` px (reached
   * at about 85 km/h). */
  from: 2.8,
  grow: 3.7,
  longest: 14,
  /** Px between the remembered places, and between fades along a line. */
  every: 2,
  /** A jump longer than this is a reset, not driving. */
  jump: 80,
};

/** The length of the lines at a speed, 0 when they do not show. */
export const lineLength = (speed: number) =>
  Math.max(
    0,
    Math.min(
      SPEED_LINES.longest,
      (speed - SPEED_LINES.from) * SPEED_LINES.grow,
    ),
  );

/** The last stretch of road a car covered, newest place first. */
export class CarPath {
  private past: Pose[] = [];
  private now?: Pose;

  clear() {
    this.past = [];
    this.now = undefined;
  }
  /** Notes where the car is drawn this frame. */
  add(pose: Pose) {
    const last = this.past[0];
    const moved = last ? Math.hypot(pose.x - last.x, pose.y - last.y) : 0;
    if (moved > SPEED_LINES.jump) this.past = [];
    if (!this.past.length || moved >= SPEED_LINES.every) {
      this.past.unshift(pose);
      // The corners cover more ground than the middle on the outside of a
      // bend and less on the inside, so keep twice the longest line.
      this.past.length = Math.min(
        this.past.length,
        Math.ceil((2 * SPEED_LINES.longest) / SPEED_LINES.every),
      );
    }
    this.now = pose;
  }
  /** The path of a point on the car (px along it and across), going back
   * `length` px from where it is now. */
  line(along: number, across: number, length: number): Piece[] {
    if (!this.now) return [];
    const at = ({ x, y, a }: Pose) => ({
      x: x + Math.cos(a) * along - Math.sin(a) * across,
      y: y + Math.sin(a) * along + Math.cos(a) * across,
    });
    const pieces: Piece[] = [];
    let from = at(this.now),
      run = 0;
    for (const pose of this.past) {
      const to = at(pose),
        long = Math.hypot(to.x - from.x, to.y - from.y);
      if (long < 0.01) continue;
      const parts = Math.ceil(long / SPEED_LINES.every);
      const spot = (d: number) => ({
        x: from.x + ((to.x - from.x) * d) / long,
        y: from.y + ((to.y - from.y) * d) / long,
      });
      for (let k = 0; k < parts; k++) {
        const start = (long * k) / parts,
          end = Math.min((long * (k + 1)) / parts, length - run);
        if (end <= start) return pieces;
        const p = spot(start),
          q = spot(end);
        pieces.push({
          x1: p.x,
          y1: p.y,
          x2: q.x,
          y2: q.y,
          fade: 1 - (run + start) / length,
          layer: pose.layer,
        });
      }
      run += long;
      if (run >= length) break;
      from = to;
    }
    return pieces;
  }
}

/** A line as whole art pixels in three steps of strength, like the rest of
 * the game's art. No pixel comes twice, so none looks brighter. */
export function linePixels(pieces: Piece[]) {
  const pixels = new Map<
    string,
    { x: number; y: number; strength: number; layer: number }
  >();
  for (const { x1, y1, x2, y2, fade, layer } of pieces) {
    const strength = Math.ceil(fade * 3) / 3;
    if (strength <= 0) continue;
    const steps = Math.max(1, Math.ceil(Math.hypot(x2 - x1, y2 - y1) * 2));
    for (let k = 0; k <= steps; k++) {
      const x = Math.floor(x1 + ((x2 - x1) * k) / steps),
        y = Math.floor(y1 + ((y2 - y1) * k) / steps),
        key = `${x},${y}`;
      if (!pixels.has(key)) pixels.set(key, { x, y, strength, layer });
    }
  }
  return [...pixels.values()];
}
