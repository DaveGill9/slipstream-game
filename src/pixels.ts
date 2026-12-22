// Small pixel-art drawing helpers shared by the track painter (src/art.ts)
// and the scenery (src/scenery.ts). Everything lands on whole pixels so it
// matches the chunky look of the karts.
export type Ctx = CanvasRenderingContext2D;
export type Point = { x: number; y: number };
export type Random = () => number;

/** A repeatable random sequence, so a track looks the same every time. */
export function rng(seed: number): Random {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}
export const pick = <T>(random: Random, list: readonly T[]) =>
  list[Math.floor(random() * list.length)];

export function rect(
  c: Ctx,
  colour: string,
  x: number,
  y: number,
  w: number,
  h: number,
) {
  c.fillStyle = colour;
  c.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
}

/** A filled pixel circle of radius `r`. */
export function disc(
  c: Ctx,
  colour: string,
  cx: number,
  cy: number,
  r: number,
) {
  cx = Math.round(cx);
  cy = Math.round(cy);
  c.fillStyle = colour;
  for (let y = -Math.ceil(r); y < Math.ceil(r); y++) {
    const half = Math.round(Math.sqrt(Math.max(0, r * r - (y + 0.5) ** 2)));
    if (half > 0) c.fillRect(cx - half, cy + y, half * 2, 1);
  }
}

/** A rough-edged oval built from single-pixel rows, for water, sand and dirt. */
export function blob(
  c: Ctx,
  colour: string,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  phase = 0,
) {
  for (let y = -ry; y < ry; y++) {
    const half =
      rx *
      Math.sqrt(Math.max(0, 1 - (y / ry) ** 2)) *
      (1 + 0.07 * Math.sin(y * 0.07 + phase));
    const shift = Math.sin(y * 0.031 + phase * 2) * rx * 0.08;
    rect(c, colour, cx - half + shift, cy + y, half * 2, 1);
  }
}

/** A 1 px line of pixels from a to b. */
export function pixelLine(
  c: Ctx,
  colour: string,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  size = 1,
) {
  const steps = Math.max(
    1,
    Math.round(Math.max(Math.abs(bx - ax), Math.abs(by - ay))),
  );
  c.fillStyle = colour;
  for (let i = 0; i <= steps; i++)
    c.fillRect(
      Math.round(ax + ((bx - ax) * i) / steps),
      Math.round(ay + ((by - ay) * i) / steps),
      size,
      size,
    );
}

/** Shadows all fall the same way: down and to the right. */
export const SHADOW = "rgba(22, 34, 30, 0.32)";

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

// One spacing index per ground texture (or isolated city lot). Nearby cells
// cover every crown, including the widest palms and mature shade trees.
const plantings = new WeakMap<
  Ctx,
  Map<string, { x: number; y: number; r: number }[]>
>();
export function resetPlantings(c: Ctx) {
  plantings.set(c, new Map());
}
function plant(c: Ctx, x: number, y: number, r: number) {
  if (!plantings.has(c)) resetPlantings(c);
  const cells = plantings.get(c)!;
  const ix = Math.floor(x / 64),
    iy = Math.floor(y / 64);
  for (let i = ix - 1; i <= ix + 1; i++)
    for (let j = iy - 1; j <= iy + 1; j++)
      if (
        cells
          .get(i + "," + j)
          ?.some((p) => Math.hypot(x - p.x, y - p.y) < r + p.r + 3)
      )
        return false;
  const key = ix + "," + iy;
  const cell = cells.get(key) ?? [];
  cell.push({ x, y, r });
  cells.set(key, cell);
  return true;
}

/** Overlapping boughs, with small leaf groups on the sunlit northwest face. */
export function drawTree(
  c: Ctx,
  x: number,
  y: number,
  r = 15,
  random: Random = Math.random,
  palette: readonly string[] = LEAVES,
): boolean {
  if (!plant(c, x, y, r * 1.15)) return false;
  const turn = random() * Math.PI * 2;
  const boughs = Array.from({ length: 7 }, (_, i) => {
    const a = turn + (i * Math.PI * 2) / 7;
    const reach = r * (0.45 + random() * 0.13);
    return {
      x: x + Math.cos(a) * reach,
      y: y + Math.sin(a) * reach,
      size: r * (0.39 + random() * 0.13),
    };
  });
  disc(c, SHADOW, x + r * 0.3, y + r * 0.45, r * 0.95);
  rect(c, "#826950", x - 2, y + r * 0.65, 5, r * 0.6);
  disc(c, palette[1], x, y, r * 0.78);
  // Lay the shaded side down first so the lit clusters overlap it.
  boughs.sort((a, b) => b.x + b.y - a.x - a.y);
  boughs.push({ x: x - r * 0.12, y: y - r * 0.15, size: r * 0.51 });
  for (const b of boughs) {
    const lit = b.x + b.y <= x + y + r * 0.15;
    disc(c, lit ? palette[1] : palette[0], b.x, b.y, b.size);
    disc(
      c,
      lit ? palette[2] : palette[1],
      b.x - b.size * 0.2,
      b.y - b.size * 0.24,
      b.size * 0.76,
    );
    for (let i = 0; i < 3; i++) {
      const lx = b.x + (random() - 0.74) * b.size;
      const ly = b.y + (random() - 0.74) * b.size;
      rect(
        c,
        lit ? palette[3] : palette[2],
        lx,
        ly,
        2 + Math.floor(random() * 2),
        1,
      );
      rect(c, lit ? palette[3] : palette[2], lx - 1, ly + 1, 2, 1);
    }
  }
  return true;
}
export const LEAVES = ["#304b40", "#486849", "#718952", "#a2ae66"] as const;
export const AUTUMN = ["#664735", "#9b6439", "#c8914e", "#ebc878"] as const;
export const BLOSSOM = ["#504f47", "#967175", "#d79598", "#f1c7b0"] as const;

/** An overhead spruce. The lower branches extend past the younger whorls. */
export function drawPine(
  c: Ctx,
  x: number,
  y: number,
  r = 13,
  random: Random = Math.random,
) {
  if (!plant(c, x, y, r * 1.2)) return;
  disc(c, SHADOW, x + r * 0.27, y + r * 0.42, r * 0.84);
  const turn = random() * Math.PI * 2;
  for (let tier = 0; tier < 3; tier++) {
    const cy = y - tier * r * 0.14;
    for (let k = 0; k < 8; k++) {
      const a = turn + (k * Math.PI) / 4 + tier * 0.45;
      const length = r * (1.1 - tier * 0.27) * (0.84 + random() * 0.22);
      const dx = Math.cos(a) * length,
        dy = Math.sin(a) * length;
      const tip = { x: x + dx, y: cy + dy };
      const root = { x, y: cy };
      const lit = dx + dy < 0;
      const shoulder = {
        x: x + dx * 0.5 - dy * 0.27,
        y: cy + dy * 0.5 + dx * 0.27,
      };
      pixelPolygon(c, lit ? "#527459" : "#375947", [
        root,
        shoulder,
        tip,
        { x: x + dx * 0.46 + dy * 0.28, y: cy + dy * 0.46 - dx * 0.28 },
      ]);
      pixelPolygon(c, lit ? "#799169" : "#527459", [root, shoulder, tip]);
      pixelLine(
        c,
        lit ? "#9aa779" : "#72906b",
        x + dx * 0.54,
        cy + dy * 0.54,
        x + dx * 0.81,
        cy + dy * 0.81,
      );
    }
  }
}

/** Swept palm fronds with individual leaflets either side of the curved rib. */
export function drawPalm(
  c: Ctx,
  x: number,
  y: number,
  random: Random = Math.random,
) {
  if (!plant(c, x, y, 24)) return;
  const turn = random() * Math.PI * 2;
  disc(c, "rgba(49,65,43,0.18)", x + 5, y + 6, 9);
  rect(c, "#9c8059", x + 1, y + 1, 4, 6);
  for (let k = 0; k < 8; k++) {
    const a = turn + (k * Math.PI) / 4;
    const co = Math.cos(a),
      si = Math.sin(a);
    const length = 16 + random() * 5;
    const bend = 3 + random() * 4;
    const lit = co + si < 0;
    for (let i = 1; i <= length; i++) {
      const t = i / length,
        arc = bend * t * t;
      const px = x + co * i - si * arc,
        py = y + si * i + co * arc;
      if (i % 3 === 0) {
        const span = Math.sin(Math.PI * t) * 4.5;
        for (const side of [-1, 1])
          pixelLine(
            c,
            side === 1 ? "#55794d" : "#8faa65",
            px,
            py,
            px + co * 4 - si * side * span,
            py + si * 4 + co * side * span,
            2,
          );
      }
      rect(c, lit ? "#a6b978" : "#70945a", px, py, 2, 1);
    }
  }
  rect(c, "#b99865", x - 2, y - 2, 3, 3);
}
export function drawBush(c: Ctx, x: number, y: number, r = 5) {
  if (!plant(c, x, y, r * 1.3)) return;
  disc(c, SHADOW, x + 1, y + 2, r);
  disc(c, "#536d44", x, y, r);
  disc(c, "#637e4c", x - r * 0.5, y - 1, r * 0.72);
  disc(c, "#879952", x - 1, y - r * 0.3, r * 0.6);
  rect(c, "#a4ac68", x - 2, y - r * 0.55, 2, 1);
}

/** A parked car seen from above, pointing `upright` (along y) or across. */
export function drawCar(
  c: Ctx,
  colour: string,
  x: number,
  y: number,
  upright = true,
) {
  // A 16 × 32 touring car at the same pixel density as the racing kart.
  const part = (paint: string, dx: number, dy: number, w: number, h: number) =>
    upright
      ? rect(c, paint, x + dx, y + dy, w, h)
      : rect(c, paint, x + dy, y + dx, h, w);
  part(SHADOW, 3, 4, 15, 29);
  part(colour, 3, 0, 10, 32);
  part(colour, 1, 1, 14, 30);
  part(colour, 0, 4, 16, 24);
  part("rgba(251,235,207,0.36)", 1, 4, 1, 23);
  part("rgba(65,69,65,0.20)", 13, 3, 2, 25);
  part("#53747a", 2, 7, 12, 6);
  part("#a6c2ba", 3, 7, 9, 2);
  part("#c3d2c4", 3, 9, 3, 1);
  part(colour, 3, 12, 10, 9);
  part("rgba(255,245,218,0.27)", 3, 12, 7, 2);
  part("#596f73", 3, 21, 10, 5);
  part("#91a9a5", 4, 21, 8, 1);
  for (const edge of [1, 12]) {
    part("#f1e8c7", edge, 2, 3, 2);
    part("#ae6556", edge, 28, 3, 2);
  }
}
export const CAR_COLOURS = [
  "#bd4c42",
  "#e7e4ca",
  "#4b63d6",
  "#2e3436",
  "#b9bba5",
  "#e3c66a",
  "#3f6c8f",
  "#8a8f8c",
] as const;
/** Spectators' clothes and the odd sun hat. */
export const CROWD = [
  "#e97262",
  "#f0d278",
  "#edf0da",
  "#6fa3c9",
  "#b38cde",
  "#4b63d6",
  "#d9a07a",
  "#bd4c42",
  "#91c876",
] as const;
