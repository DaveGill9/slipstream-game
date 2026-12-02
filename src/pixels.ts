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

/** A rough-edged oval built from 2 px rows, for water, sand and dirt. */
export function blob(
  c: Ctx,
  colour: string,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  phase = 0,
) {
  for (let y = -ry; y < ry; y += 2) {
    const half =
      rx *
      Math.sqrt(Math.max(0, 1 - (y / ry) ** 2)) *
      (1 + 0.07 * Math.sin(y * 0.07 + phase));
    const shift = Math.sin(y * 0.031 + phase * 2) * rx * 0.08;
    rect(
      c,
      colour,
      Math.round((cx - half + shift) / 2) * 2,
      cy + y,
      Math.round(half) * 2,
      2,
    );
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
  disc(c, palette[0], x, y, r);
  disc(c, palette[1], x - 1, y - 1, r - 1.2);
  disc(c, palette[2], x - r * 0.3, y - r * 0.32, r * 0.55);
  disc(c, palette[3], x - r * 0.42, y - r * 0.45, Math.max(1, r * 0.22));
  // A few darker gaps in the leaves so the crown is not a flat ball.
  for (let i = 0; i < r; i++) {
    const a = random() * Math.PI * 2,
      d = random() * r * 0.75;
    rect(c, palette[0], x + Math.cos(a) * d, y + Math.sin(a) * d, 1, 1);
  }
}
export const LEAVES = ["#3f5a2e", "#587636", "#78964a", "#9ab45e"] as const;
export const AUTUMN = ["#6b4a26", "#9a6a2c", "#c48f3c", "#e2b85e"] as const;
export const BLOSSOM = ["#4f6a34", "#6f8c44", "#d79ab0", "#f0c8d4"] as const;

/** A conifer: darker and spikier than a broad-leaved tree. */
export function drawPine(
  c: Ctx,
  x: number,
  y: number,
  r = 6,
  random: Random = Math.random,
) {
  disc(c, SHADOW, x + r * 0.5, y + r * 0.7, r);
  disc(c, "#2f4730", x, y, r);
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + random() * 0.3;
    rect(
      c,
      "#2f4730",
      x + Math.cos(a) * (r + 0.5) - 0.5,
      y + Math.sin(a) * (r + 0.5) - 0.5,
      1,
      1,
    );
  }
  disc(c, "#40613b", x - 1, y - 1, r * 0.72);
  disc(c, "#5b7f48", x - 1.5, y - 1.5, r * 0.38);
  rect(c, "#7a9a58", x - 2, y - 2, 1, 1);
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
  const [w, h] = upright ? [9, 16] : [16, 9];
  rect(c, SHADOW, x + 2, y + 2, w, h);
  rect(c, colour, x, y + 1, w, h - 2);
  rect(c, colour, x + 1, y, w - 2, h);
  // Windscreen, roof and rear window.
  if (upright) {
    rect(c, "#26343a", x + 1, y + 3, w - 2, 3);
    rect(c, "rgba(255, 255, 255, 0.22)", x + 2, y + 7, w - 4, 4);
    rect(c, "#26343a", x + 1, y + 12, w - 2, 2);
  } else {
    rect(c, "#26343a", x + 3, y + 1, 3, h - 2);
    rect(c, "rgba(255, 255, 255, 0.22)", x + 7, y + 2, 4, h - 4);
    rect(c, "#26343a", x + 12, y + 1, 2, h - 2);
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
