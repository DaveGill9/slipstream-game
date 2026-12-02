// Track furniture is drawn at kart texture resolution: one cell is one world
// pixel. The same enamel, metalwork and double-stripe mark recur in each venue.
import { rect, SHADOW, type Ctx, type Point } from "./pixels";

export const METAL = {
  ink: "#25383a",
  steel: "#637879",
  rim: "#adbbb1",
  cream: "#f1e8c7",
};
const park = { paint: "#30756e", shade: "#224e50", trim: "#efbd64" };
const works = { paint: "#dca34e", shade: "#8a603e", trim: "#374e52" };
const city = { paint: "#bf5c45", shade: "#84483e", trim: "#f3ce91" };
export type Livery = typeof park;
export const circuitLivery = (id: string): Livery =>
  id === "foundry" ? works : id === "valencia" ? city : park;

export function stripes(c: Ctx, x: number, y: number, colour: string) {
  for (let row = 0; row < 5; row++) {
    rect(c, colour, x + 4 - row, y + row, 3, 1);
    rect(c, colour, x + 10 - row, y + row, 3, 1);
  }
}

// Sample a convex silhouette at world-pixel centres. A rotated Canvas path
// otherwise introduces partially covered texels before the camera even moves.
export function pixelPolygon(c: Ctx, colour: string, points: Point[]) {
  const ys = points.map((p) => p.y);
  const top = Math.ceil(Math.min(...ys) - 0.5);
  const bottom = Math.ceil(Math.max(...ys) - 0.5);
  c.fillStyle = colour;
  for (let y = top; y < bottom; y++) {
    const scan = y + 0.5;
    let left = Infinity,
      right = -Infinity;
    for (let i = 0; i < points.length; i++) {
      const a = points[i],
        b = points[(i + 1) % points.length];
      const crosses = a.y <= scan ? b.y > scan : b.y <= scan;
      if (!crosses) continue;
      const x = a.x + ((scan - a.y) * (b.x - a.x)) / (b.y - a.y);
      left = Math.min(left, x);
      right = Math.max(right, x);
    }
    const start = Math.ceil(left - 0.5),
      end = Math.ceil(right - 0.5);
    if (end > start) c.fillRect(start, y, end - start, 1);
  }
}

export function turnedPanel(c: Ctx, centre: Point, angle: number) {
  const co = Math.cos(angle),
    si = Math.sin(angle);
  const corner = (x: number, y: number) => ({
    x: centre.x + x * co - y * si,
    y: centre.y + x * si + y * co,
  });
  return (colour: string, x: number, y: number, w: number, h: number) =>
    pixelPolygon(c, colour, [
      corner(x, y),
      corner(x + w, y),
      corner(x + w, y + h),
      corner(x, y + h),
    ]);
}

export function drawTyre(c: Ctx, x: number, y: number) {
  rect(c, METAL.ink, x - 4, y - 2, 8, 4);
  rect(c, METAL.ink, x - 2, y - 4, 4, 8);
  rect(c, "#405053", x - 3, y - 3, 6, 6);
  rect(c, METAL.steel, x - 2, y - 3, 3, 1);
  rect(c, "#182829", x - 1, y - 1, 2, 3);
}

export function spectator(
  c: Ctx,
  x: number,
  y: number,
  shirt: string,
  head: string,
) {
  rect(c, SHADOW, x + 1, y + 2, 4, 3);
  rect(c, METAL.ink, x + 1, y + 3, 2, 2);
  rect(c, shirt, x, y + 1, 4, 2);
  rect(c, head, x + 1, y, 2, 2);
}
export const HEADS = ["#d29873", "#99664e", "#edc49a", "#805942", METAL.cream];

export function parasol(c: Ctx, x: number, y: number, colour: string) {
  // Alternating fabric panels meet at the cap; the lower hem turns under.
  const rows = [3, 4, 5, 6, 6, 6, 6, 6, 6, 5, 4, 3];
  for (let i = 0; i < rows.length; i++)
    rect(c, SHADOW, x + 2 - rows[i], y + i - 3, rows[i] * 2, 1);
  for (let i = 0; i < rows.length; i++) {
    const half = rows[i],
      dy = i - 6;
    rect(c, i === 11 ? METAL.steel : colour, x - half, y + dy, half * 2, 1);
    const panel = Math.min(half, Math.abs(dy));
    rect(c, METAL.cream, dy < 0 ? x - panel : x, y + dy, panel, 1);
  }
  rect(c, METAL.ink, x - 1, y - 1, 2, 2);
}
