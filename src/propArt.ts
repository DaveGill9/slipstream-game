// Track furniture is drawn at kart texture resolution: one cell is one world
// pixel. The same enamel, metalwork and double-stripe mark recur in each venue.
import {
  disc,
  pixelPolygon,
  rect,
  SHADOW,
  type Ctx,
  type Point,
} from "./pixels";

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

/** The double-stripe mark. `size` scales it in whole pixels. */
export function stripes(
  c: Ctx,
  x: number,
  y: number,
  colour: string,
  size = 1,
) {
  for (let row = 0; row < 5 * size; row++) {
    const lean = Math.floor(row / size) * size;
    rect(c, colour, x + 4 * size - lean, y + row, 3 * size, 1);
    rect(c, colour, x + 10 * size - lean, y + row, 3 * size, 1);
  }
}

// Shadows fall down and to the right. A faint fringe round a darker core
// softens the edge the same way the redrawn containers and marquees do.
export const SHADE = {
  core: "rgba(22, 34, 30, 0.22)",
  fringe: "rgba(22, 34, 30, 0.1)",
};
export function softShadow(
  c: Ctx,
  x: number,
  y: number,
  w: number,
  h: number,
  dx = 5,
  dy = 6,
) {
  rect(c, SHADE.fringe, x + dx - 1, y + dy - 1, w + 2, h + 2);
  rect(c, SHADE.core, x + dx, y + dy, w, h);
}

/** A flat-topped block lit from the top left: a pale rim along the lit
 * edges, a darker band along the far ones. */
export function slab(
  c: Ctx,
  x: number,
  y: number,
  w: number,
  h: number,
  colour: string,
  rim = "rgba(255, 248, 226, 0.32)",
  shade = "rgba(40, 44, 38, 0.24)",
) {
  rect(c, colour, x, y, w, h);
  rect(c, rim, x, y, w, 1);
  rect(c, rim, x, y + 1, 1, h - 1);
  rect(c, shade, x + 1, y + h - 2, w - 1, 2);
  rect(c, shade, x + w - 1, y + 1, 1, h - 3);
}

/** A disc lit from the top left, for tanks, silos and drums. */
export function dome(
  c: Ctx,
  x: number,
  y: number,
  r: number,
  colours: { rim: string; body: string; lit: string; glint: string },
) {
  disc(c, SHADE.fringe, x + r * 0.22 + 1, y + r * 0.3 + 1, r + 1);
  disc(c, SHADE.core, x + r * 0.22, y + r * 0.3, r);
  disc(c, colours.rim, x, y, r);
  disc(c, colours.body, x - 0.5, y - 0.5, r - 1.5);
  disc(c, colours.lit, x - r * 0.2, y - r * 0.22, r * 0.66);
  disc(c, colours.glint, x - r * 0.38, y - r * 0.4, r * 0.24);
}

/** An articulated lorry along local +x (cab at the +x end), `length` long
 * overall, drawn round `centre` at `angle`. */
export function lorry(
  c: Ctx,
  centre: Point,
  angle: number,
  cab: string,
  random: () => number,
  length = 78,
) {
  const panel = turnedPanel(c, centre, angle);
  const half = Math.floor(length / 2),
    trailer = length - 20;
  const w = 20,
    top = -w / 2;
  panel(SHADE.fringe, -half + 3, top + 4, length + 2, w + 2);
  panel(SHADE.core, -half + 4, top + 5, length, w);
  // The trailer: a white box with roof ribs and a coloured side band.
  panel("#cfccb7", -half, top, trailer, w);
  panel("#ebe8d5", -half + 1, top + 1, trailer - 2, w - 4);
  for (let k = -half + 6; k < -half + trailer - 3; k += 6)
    panel("rgba(120, 116, 98, 0.16)", k, top + 1, 1, w - 4);
  panel("rgba(255, 252, 236, 0.6)", -half + 1, top + 1, trailer - 2, 1);
  panel(cab, -half + 4, top + w - 4, trailer - 8, 2);
  if (random() < 0.5) stripesPanel(panel, -half + 8, top + 5, cab);
  // The fifth wheel gap, then the cab with its windscreen at the front.
  panel("#2a3333", -half + trailer, top + 3, 2, w - 6);
  const cx = half - 18;
  panel(cab, cx, top + 1, 18, w - 2);
  panel("rgba(255, 246, 222, 0.34)", cx + 1, top + 2, 9, 1);
  panel("rgba(255, 246, 222, 0.22)", cx + 1, top + 2, 1, w - 5);
  panel("rgba(36, 40, 36, 0.26)", cx + 1, top + w - 4, 17, 2);
  panel("#3b4f55", cx + 11, top + 3, 5, w - 6);
  panel("#7f9ea2", cx + 12, top + 4, 1, w - 9);
  panel("#2a3333", cx + 17, top + 2, 2, w - 4);
  panel("#f1e8c7", cx + 17, top + 3, 1, 2);
  panel("#f1e8c7", cx + 17, top + w - 5, 1, 2);
  panel("#2a3333", cx + 6, top - 1, 2, 1);
  panel("#2a3333", cx + 6, top + w - 1, 2, 1);
}
function stripesPanel(
  panel: ReturnType<typeof turnedPanel>,
  x: number,
  y: number,
  colour: string,
) {
  for (let row = 0; row < 5; row++) {
    panel(colour, x + 4 - row, y + row, 3, 1);
    panel(colour, x + 10 - row, y + row, 3, 1);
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
  rect(c, SHADOW, x + 2, y + 4, 6, 4);
  rect(c, "#5b6463", x + 1, y + 5, 2, 3);
  rect(c, "#5b6463", x + 4, y + 5, 2, 3);
  rect(c, shirt, x, y + 3, 7, 2);
  rect(c, shirt, x + 1, y + 2, 5, 4);
  rect(c, "rgba(255,244,213,0.35)", x + 1, y + 2, 2, 1);
  rect(c, head, x + 2, y, 3, 3);
  rect(c, "rgba(106,78,63,0.3)", x + 2, y, 3, 1);
}
export const HEADS = ["#d29873", "#99664e", "#edc49a", "#805942", METAL.cream];

export function parasol(c: Ctx, x: number, y: number, colour: string) {
  // Alternating fabric panels meet at the cap; the lower hem turns under.
  const r = 10;
  const panel = (t: number) => ({
    x: x + r * Math.cos(t),
    y: y + r * Math.sin(t),
  });
  const tips = Array.from({ length: 8 }, (_, i) =>
    panel(((i + 0.5) * Math.PI) / 4),
  );
  pixelPolygon(
    c,
    SHADOW,
    tips.map((p) => ({ x: p.x + 3, y: p.y + 4 })),
  );
  for (let i = 0; i < tips.length; i++) {
    const wedge = [
      { x: x - 1, y: y - 1 },
      tips[i],
      tips[(i + 1) % tips.length],
    ];
    pixelPolygon(c, i % 2 ? colour : METAL.cream, wedge);
    if (i < 3) pixelPolygon(c, "rgba(84,75,66,0.16)", wedge);
  }
  rect(c, "#ded9b8", x - 2, y - 2, 2, 2);
}
