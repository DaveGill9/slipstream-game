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

/** A broad-leaved tree seen from above, `r` px across the crown. */
export function drawTree(
  c: Ctx,
  x: number,
  y: number,
  r = 7,
  random: Random = Math.random,
  palette: readonly string[] = LEAVES,
) {
  disc(c, SHADOW, x + r * 0.45, y + r * 0.6, r);
  // Overlapping boughs leave a scalloped outline and bands of leaf clusters.
  const lean = (random() - 0.5) * r * 0.32;
  disc(c, palette[0], x, y + 1, r * 0.88);
  for (const [dx, dy, size] of [
    [0.34, 0.12, 0.61],
    [-0.38, 0.1, 0.56],
    [0.05, -0.4, 0.59],
  ]) {
    const bx = x + dx * r + lean,
      by = y + dy * r;
    disc(c, palette[0], bx, by, size * r);
    disc(c, palette[1], bx - 1, by - 1, size * r - 0.7);
    disc(c, palette[2], bx - 1.5, by - 2, size * r * 0.62);
    rect(c, palette[3], bx - 2, by - 3, 2, 1);
  }
}
export const LEAVES = ["#304b40", "#486849", "#718952", "#a2ae66"] as const;
export const AUTUMN = ["#664735", "#9b6439", "#c8914e", "#ebc878"] as const;
export const BLOSSOM = ["#504f47", "#967175", "#d79598", "#f1c7b0"] as const;

/** Three overlapping whorls, with a broken, stepped lower silhouette. */
export function drawPine(
  c: Ctx,
  x: number,
  y: number,
  r = 6,
  random: Random = Math.random,
) {
  const lean = random() < 0.5 ? 0 : 1;
  disc(c, SHADOW, x + 3, y + 4, r * 0.85);
  rect(c, "#594e3d", x - 1, y + r - 2, 3, 4);
  for (let tier = 0; tier < 3; tier++) {
    const half = Math.round(r * (1 - tier * 0.23));
    const top = Math.round(y - tier * 2 - half * 0.55);
    for (let row = 0; row <= half; row++) {
      rect(c, "#2b4a40", x + lean - row, top + row, row * 2 + 1, 1);
      if (row > 0)
        rect(
          c,
          tier === 2 ? "#78955f" : "#54795a",
          x + lean - row,
          top + row,
          row,
          1,
        );
    }
  }
}

/** A palm tree from above: feathery fronds fanning out from the crown,
 * with one soft shadow on the ground. */
export function drawPalm(
  c: Ctx,
  x: number,
  y: number,
  random: Random = Math.random,
) {
  x = Math.round(x);
  y = Math.round(y);
  const count = 6 + Math.floor(random() * 2),
    turn = random() * Math.PI * 2;
  const fronds = Array.from({ length: count }, (_, i) => ({
    a: turn + (i / count) * Math.PI * 2 + (random() - 0.5) * 0.35,
    length: 9 + random() * 3,
  }));
  // Every shadow pixel is drawn once, so overlapping fronds do not darken it.
  const shade = new Set<string>();
  for (const { a, length } of fronds)
    for (let t = 2; t <= length; t++)
      for (const w of [-1, 0, 1])
        shade.add(
          `${Math.round(x + 4 + Math.cos(a) * t - Math.sin(a) * w)},${Math.round(y + 5 + Math.sin(a) * t + Math.cos(a) * w)}`,
        );
  c.fillStyle = "rgba(22, 34, 30, 0.28)";
  for (const key of shade) {
    const [px, py] = key.split(",").map(Number);
    c.fillRect(px, py, 1, 1);
  }
  for (const { a, length } of fronds) {
    const cos = Math.cos(a),
      sin = Math.sin(a);
    for (let t = 1; t <= length; t++) {
      const px = x + cos * t,
        py = y + sin * t,
        tip = t > length - 2;
      // Leaflets either side of the rib, shorter towards the tip.
      if (t >= 3 && !tip) {
        const reach = t < length * 0.7 ? 2 : 1;
        for (let w = 1; w <= reach; w++)
          for (const side of [-1, 1])
            rect(
              c,
              w === reach ? "#4a7130" : "#5f8a3c",
              px - sin * w * side,
              py + cos * w * side,
              1,
              1,
            );
      }
      rect(
        c,
        tip ? "#9cc066" : t > length / 2 ? "#79a64c" : "#5f8a3c",
        px,
        py,
        1,
        1,
      );
    }
  }
  rect(c, "#6b4a2a", x - 2, y - 1, 1, 1);
  rect(c, "#8a6a48", x - 1, y - 1, 3, 3);
  rect(c, "#b08c5e", x - 1, y - 1, 1, 1);
}

export function drawBush(c: Ctx, x: number, y: number, r = 3) {
  disc(c, SHADOW, x + 1, y + 2, r);
  disc(c, "#46622f", x, y, r);
  disc(c, "#6a8a40", x - 0.5, y - 0.5, r * 0.6);
}

/** A parked car seen from above, pointing `upright` (along y) or across. */
export function drawCar(
  c: Ctx,
  colour: string,
  x: number,
  y: number,
  upright = true,
) {
  // Both orientations use the same 9 × 16 body and glazing.
  const part = (paint: string, dx: number, dy: number, w: number, h: number) =>
    upright
      ? rect(c, paint, x + dx, y + dy, w, h)
      : rect(c, paint, x + dy, y + dx, h, w);
  part(SHADOW, 2, 3, 9, 15);
  part("#283b3b", 1, 0, 7, 16);
  part("#283b3b", 0, 2, 9, 12);
  part(colour, 1, 1, 7, 14);
  part("#39555e", 1, 4, 7, 3);
  part("#93b9ba", 2, 4, 4, 1);
  part("#2d444a", 2, 11, 5, 2);
  part("rgba(255,255,255,0.32)", 2, 7, 4, 2);
  part("#f1e8c7", 1, 1, 2, 1);
  part("#f1e8c7", 6, 1, 2, 1);
  part("#cf6c54", 1, 14, 2, 1);
  part("#cf6c54", 6, 14, 2, 1);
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
