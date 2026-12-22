// The buildings, vehicles and landmarks of a street circuit, all seen from
// straight above like the props in src/propArt.ts: height only ever shows as
// a shadow. src/city.ts decides where they stand.
import {
  parasol,
  SHADE,
  slab,
  spectator,
  HEADS,
  turnedPanel,
} from "./propArt";
import {
  BLOSSOM,
  CROWD,
  LEAVES,
  blob,
  disc,
  drawBush,
  drawPalm,
  drawTree,
  pick,
  pixelLine,
  pixelPolygon,
  rect,
  type Ctx,
  type Point,
  type Random,
} from "./pixels";
import { boundsOf, speckle } from "./trackPaint";

/** A footprint: the street front from start to end, then the back from end
 * to start. */
export type Quad = [Point, Point, Point, Point];

/** Rust-red tiles of the old town. */
export const TILES = [
  "#c0694b",
  "#b25d43",
  "#c97b56",
  "#a85540",
  "#cf8860",
  "#b96c50",
];
/** Its flat roof terraces. */
export const TERRACES = [
  "#d9ccad",
  "#cdb98f",
  "#c8c1ae",
  "#e0d6bd",
  "#c79f7a",
  "#b9b7a6",
  "#d3a98a",
];
/** White seafront blocks. */
export const WHITES = ["#dfe0d6", "#cfd4cd", "#e8e5d8", "#b9c3c1"];
/** Tar, felt and brick downtown. */
export const TAR = [
  "#6d7170",
  "#7f7d76",
  "#94897b",
  "#8b5a49",
  "#a2694f",
  "#5f7476",
  "#a8a493",
  "#77685e",
  "#b39a78",
  "#6a6f7c",
];
/** Canvas awnings, parasols, buses and boats. */
export const CANVAS = ["#bf5c45", "#3f8f8a", "#e3b85c", "#4b63a6"];
const GLASS = ["#4e7a88", "#456a7c", "#5b8a8f"];
const HULLS = ["#bd4c42", "#2f5b86", "#3f8f8a", "#dfe0d6", "#e3b85c"];
/** Shade on a roof or yard, from something standing on it. */
const DIM = "rgba(28, 30, 34, 0.3)";

const channels = (colour: string) =>
  [1, 3, 5].map((k) => parseInt(colour.slice(k, k + 2), 16));
/** A colour in more sun (k above 0) or more shade (below 0). */
export function lit(colour: string, k: number) {
  const from = channels(colour),
    to = channels(k > 0 ? "#fff2d2" : "#2b2a30"),
    t = Math.abs(k);
  return (
    "#" +
    from
      .map((v, i) =>
        Math.round(v + (to[i] - v) * t)
          .toString(16)
          .padStart(2, "0"),
      )
      .join("")
  );
}
/** A point in a footprint: u along the front, v from front to back. */
export function at(q: Quad, u: number, v: number): Point {
  const ax = q[0].x + (q[1].x - q[0].x) * u,
    ay = q[0].y + (q[1].y - q[0].y) * u,
    bx = q[3].x + (q[2].x - q[3].x) * u,
    by = q[3].y + (q[2].y - q[3].y) * u;
  return { x: ax + (bx - ax) * v, y: ay + (by - ay) * v };
}
export function patch(
  c: Ctx,
  q: Quad,
  colour: string,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
) {
  pixelPolygon(c, colour, [
    at(q, u0, v0),
    at(q, u1, v0),
    at(q, u1, v1),
    at(q, u0, v1),
  ]);
}
/** A line of square pixels. Most run straight along or down the map, and one
 * rectangle paints those far faster than a pixel at a time. */
function line(c: Ctx, colour: string, a: Point, b: Point, size = 1) {
  const x = Math.round(Math.min(a.x, b.x)),
    y = Math.round(Math.min(a.y, b.y)),
    w = Math.round(Math.max(a.x, b.x)) - x,
    h = Math.round(Math.max(a.y, b.y)) - y;
  if (w && h) pixelLine(c, colour, a.x, a.y, b.x, b.y, size);
  else rect(c, colour, x, y, w + size, h + size);
}
export const span = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y);
const turnOf = (q: Quad) => Math.atan2(q[1].y - q[0].y, q[1].x - q[0].x);
export const box = (x: number, y: number, w: number, h: number): Quad => [
  { x, y: y + h },
  { x: x + w, y: y + h },
  { x: x + w, y },
  { x, y },
];
/** The outline round a set of points. */
function hull(points: Point[]) {
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  const cross = (o: Point, a: Point, b: Point) =>
    (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const half = (list: Point[]) => {
    const out: Point[] = [];
    for (const p of list) {
      while (out.length > 1 && cross(out.at(-2)!, out.at(-1)!, p) <= 0)
        out.pop();
      out.push(p);
    }
    out.pop();
    return out;
  };
  return [...half(sorted), ...half(sorted.reverse())];
}
/** The shadow of a block `tall` px high: down and to the right. */
export function cast(c: Ctx, q: Point[], tall: number) {
  for (const [k, colour] of [
    [tall + 2, SHADE.fringe],
    [tall, DIM],
  ] as const) {
    const far = q.map((p) => ({ x: p.x + k * 0.8, y: p.y + k }));
    pixelPolygon(c, colour, hull([...q, ...far]));
  }
}

/* ---------- the old town ---------- */

/** One tiled slope (eave start, eave end, ridge end, ridge start), lit by
 * the way it faces: the sun is at the top left. */
function slope(c: Ctx, q: Quad, colour: string, random: Random) {
  const ridge = at(q, 0.5, 1),
    eave = at(q, 0.5, 0),
    fall = span(ridge, eave) || 1,
    sun =
      ((-(eave.x - ridge.x) * 0.55 - (eave.y - ridge.y) * 0.83) / fall) * 0.2;
  pixelPolygon(c, lit(colour, sun), q);
  // Courses of tiles along the eave, with the odd paler or darker one.
  const deep = Math.max(span(q[0], q[3]), span(q[1], q[2])),
    wide = span(q[0], q[1]),
    rows = Math.max(1, Math.round(deep / 4)),
    course = lit(colour, sun - 0.13);
  for (let k = 1; k < rows; k++)
    line(c, course, at(q, 0.01, k / rows), at(q, 0.99, k / rows));
  const pale = lit(colour, sun + 0.14),
    dark = lit(colour, sun - 0.12);
  for (let k = 0; k < (wide * deep) / 46; k++) {
    const u = 0.03 + random() * 0.92,
      p = at(q, u, (Math.floor(random() * rows) + 0.5) / rows);
    rect(c, random() < 0.6 ? pale : dark, p.x, p.y, 2, 1);
  }
  line(c, lit(colour, -0.42), q[0], q[1]);
}
function chimney(c: Ctx, p: Point) {
  rect(c, DIM, p.x + 1, p.y + 2, 7, 6);
  rect(c, "#8e6654", p.x - 2, p.y - 2, 6, 6);
  rect(c, "#dccdb0", p.x - 2, p.y - 2, 6, 4);
  rect(c, "#4a3b38", p.x, p.y - 1, 2, 2);
}
function skylight(c: Ctx, p: Point) {
  rect(c, "#5f5148", p.x - 3, p.y - 3, 7, 7);
  rect(c, "#8fb3b8", p.x - 2, p.y - 2, 5, 5);
  rect(c, "#cfe2dc", p.x - 2, p.y - 2, 3, 2);
}
/** A terrace house: the ridge runs along the street between party walls. */
export function gable(c: Ctx, q: Quad, colour: string, random: Random) {
  const left = at(q, 0, 0.5),
    right = at(q, 1, 0.5);
  slope(c, [q[0], q[1], right, left], colour, random);
  slope(c, [q[2], q[3], left, right], colour, random);
  line(c, lit(colour, 0.42), left, right, 2);
  for (const [a, b] of [
    [q[0], q[3]],
    [q[1], q[2]],
  ]) {
    line(c, "#d8c8a6", a, b, 2);
    line(
      c,
      "rgba(60, 40, 36, 0.4)",
      { x: a.x + 2, y: a.y },
      { x: b.x + 2, y: b.y },
    );
  }
  if (span(q[0], q[1]) > 40 && random() < 0.7)
    chimney(c, at(q, 0.2 + random() * 0.6, 0.55));
  if (random() < 0.5)
    skylight(c, at(q, 0.25 + random() * 0.5, random() < 0.5 ? 0.26 : 0.76));
}
/** A free-standing house with a roof that slopes on all four sides. */
export function hip(c: Ctx, q: Quad, colour: string, random: Random) {
  // Turn the footprint so its long side is the front.
  const f: Quad =
    span(q[0], q[1]) >= span(q[0], q[3]) ? q : [q[1], q[2], q[3], q[0]];
  const end = Math.min(0.5, span(f[0], f[3]) / 2 / span(f[0], f[1])),
    a = at(f, end, 0.5),
    b = at(f, 1 - end, 0.5);
  slope(c, [f[0], f[1], b, a], colour, random);
  slope(c, [f[2], f[3], a, b], colour, random);
  slope(c, [f[1], f[2], b, b], colour, random);
  slope(c, [f[3], f[0], a, a], colour, random);
  for (const [corner, top] of [
    [f[0], a],
    [f[3], a],
    [f[1], b],
    [f[2], b],
  ])
    line(c, lit(colour, 0.25), corner, top);
  line(c, lit(colour, 0.42), a, b, 2);
  if (span(q[0], q[1]) * span(q[0], q[3]) > 1700)
    chimney(c, at(q, 0.35 + random() * 0.3, 0.5));
}
/** A whole block built round a courtyard garden. */
export function courtyard(c: Ctx, q: Quad, colour: string, random: Random) {
  const deep = 30,
    ring = (d: number): Quad => {
      const u = d / span(q[0], q[1]),
        v = d / span(q[0], q[3]);
      return [
        at(q, u, v),
        at(q, 1 - u, v),
        at(q, 1 - u, 1 - v),
        at(q, u, 1 - v),
      ];
    };
  const yard = ring(deep),
    ridge = ring(deep / 2),
    w = span(yard[0], yard[1]),
    h = span(yard[0], yard[3]),
    middle = at(yard, 0.5, 0.5);
  // Four lawns between crossing paths, orange trees and a fountain.
  pixelPolygon(c, "#c9bd9f", yard);
  const s = 5 / w,
    t = 5 / h;
  for (const u of [s, 0.5 + s])
    for (const v of [t, 0.5 + t])
      patch(c, yard, "#6b8547", u, v, u + 0.5 - 2 * s, v + 0.5 - 2 * t);
  const crown = Math.min(13, Math.min(w, h) * 0.17);
  if (crown > 6)
    for (const v of [0.24, 0.76])
      for (const u of [0.24, 0.76]) {
        const p = at(yard, u, v);
        orangeTree(c, p.x, p.y, crown, random);
      }
  if (Math.min(w, h) > 34) {
    disc(c, "#8f8a78", middle.x, middle.y, 8);
    disc(c, "#5a9fae", middle.x, middle.y, 6);
    disc(c, "#c5e4e2", middle.x - 1, middle.y - 1, 2);
  }
  // The top and left wings shade the yard.
  const shade = Math.min(9, h * 0.2);
  patch(c, yard, DIM, 0, 1 - shade / h, 1, 1);
  patch(c, yard, DIM, 0, 0, (shade * 0.8) / w, 1 - shade / h);
  for (let k = 0; k < 4; k++) {
    const n = (k + 1) % 4;
    slope(c, [q[k], q[n], ridge[n], ridge[k]], colour, random);
    slope(c, [yard[n], yard[k], ridge[k], ridge[n]], colour, random);
  }
  for (let k = 0; k < 4; k++) {
    line(c, lit(colour, 0.42), ridge[k], ridge[(k + 1) % 4], 2);
    line(c, lit(colour, 0.22), q[k], ridge[k]);
    line(c, lit(colour, -0.3), yard[k], ridge[k]);
  }
  for (const [u, v] of [
    [0.3, 1],
    [0.7, 1],
    [random(), 0],
    [random(), 0],
  ])
    chimney(c, at(ridge, u, v));
}
/** What stands on a flat roof, drawn in the roof's own directions. */
type Fitting = (
  c: Ctx,
  p: Point,
  turn: number,
  colour: string,
  random: Random,
) => void;
const solar: Fitting = (c, p, turn) => {
  const panel = turnedPanel(c, p, turn);
  panel(DIM, -9, -6, 22, 17);
  panel("#d7d7c9", -11, -8, 22, 16);
  for (let i = 0; i < 3; i++) {
    panel("#3f5f80", -10 + i * 7, -7, 6, 14);
    panel("#7599b4", -10 + i * 7, -7, 6, 2);
  }
};
const stairs: Fitting = (c, p, turn, colour) => {
  const panel = turnedPanel(c, p, turn);
  panel(DIM, -4, -3, 15, 13);
  panel(lit(colour, 0.3), -7, -6, 14, 12);
  panel(lit(colour, -0.2), -7, 3, 14, 3);
  panel("#5e5148", 0, 2, 4, 4);
};
const cooler: Fitting = (c, p, turn) => {
  const panel = turnedPanel(c, p, turn);
  panel(DIM, -4, -2, 12, 10);
  panel("#d5d8d1", -6, -4, 11, 9);
  disc(c, "#74807d", p.x, p.y, 3);
};
const sunDeck: Fitting = (c, p, turn, _, random) => {
  const panel = turnedPanel(c, p, turn);
  panel("#a9835c", -10, -8, 20, 16);
  for (let i = -6; i < 8; i += 4) panel("#94714f", -10, i, 20, 1);
  parasol(c, p.x, p.y, pick(random, CANVAS.slice(0, 3)));
};
const pool: Fitting = (c, p, turn) => {
  const panel = turnedPanel(c, p, turn);
  panel("#a9835c", -10, -8, 20, 16);
  panel("#5fa9b8", -8, -5, 16, 10);
  panel("#a5d8da", -8, -5, 16, 2);
};
const roofGarden: Fitting = (c, p, turn, _, random) => {
  const panel = turnedPanel(c, p, turn);
  panel("#6f6a55", -10, -7, 20, 14);
  panel("#64813f", -9, -6, 18, 12);
  for (let i = 0; i < 9; i++)
    panel(
      pick(random, ["#8faa55", "#4f6d3c", "#e58a7d", "#f0d278"]),
      -8 + random() * 15,
      -5 + random() * 9,
      2,
      2,
    );
};
const cistern: Fitting = (c, p) => {
  disc(c, DIM, p.x + 2, p.y + 3, 6);
  disc(c, "#aeb6ae", p.x, p.y, 6);
  disc(c, "#dcdfd3", p.x - 1, p.y - 1, 4);
};
/** A spot on a roof, moved in from the edge if a fitting would overhang. */
function roofSpot(q: Quad, u: number, v: number) {
  const inset = (s: number, room: number, long: number) => {
    const edge = Math.min(0.5, room / long);
    return Math.max(edge, Math.min(1 - edge, s));
  };
  return at(
    q,
    inset(u, 19, Math.min(span(q[0], q[1]), span(q[3], q[2]))),
    inset(v, 14, Math.min(span(q[0], q[3]), span(q[1], q[2]))),
  );
}
/** Keeps a roof's fittings apart: says whether one `long` by `deep` still fits
 * at `p`, and if so remembers it. */
function roofRoom(turn: number, long: number, deep: number) {
  const used: Point[] = [],
    co = Math.cos(turn),
    si = Math.sin(turn);
  return (p: Point) => {
    const clash = used.some((o) => {
      const x = p.x - o.x,
        y = p.y - o.y;
      return (
        Math.abs(x * co + y * si) < long && Math.abs(y * co - x * si) < deep
      );
    });
    if (!clash) used.push(p);
    return !clash;
  };
}
/** A flat roof behind a parapet: terraces in the old town, and the white
 * blocks by the sea (`pools`). */
export function terrace(
  c: Ctx,
  q: Quad,
  colour: string,
  random: Random,
  pools = false,
) {
  const w = span(q[0], q[1]),
    d = Math.min(span(q[0], q[3]), span(q[1], q[2])),
    u = 3 / w,
    v = 3 / d;
  pixelPolygon(c, lit(colour, 0.38), q);
  line(c, lit(colour, -0.4), q[0], q[1]);
  line(c, lit(colour, -0.4), q[1], q[2]);
  patch(c, q, lit(colour, -0.28), u, v, 1 - u, 1 - v);
  patch(c, q, colour, u * 1.8, v, 1 - u, 1 - v * 1.9);
  for (let k = 11; k < d - 8; k += 11)
    line(
      c,
      lit(colour, -0.07),
      at(q, u * 2, v + k / d),
      at(q, 1 - u * 2, v + k / d),
    );
  if (w < 26 || d < 26) return;
  const spots = shuffled(random, [
    [0.27, 0.34],
    [0.72, 0.68],
    [0.73, 0.3],
    [0.28, 0.72],
  ]);
  const count = w * d > 3200 ? 3 : w * d > 1500 ? 2 : 1;
  const fittings = [
    solar,
    stairs,
    cooler,
    pools ? pool : sunDeck,
    roofGarden,
    cistern,
  ];
  const turn = turnOf(q),
    room = roofRoom(turn, 25, 21);
  for (const [su, sv] of spots.slice(0, count)) {
    const p = roofSpot(q, su, sv);
    if (room(p)) pick(random, fittings)(c, p, turn, colour, random);
  }
}
export function shuffled<T>(random: Random, list: T[]) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/* ---------- downtown ---------- */

const fans: Fitting = (c, p, turn) => {
  const panel = turnedPanel(c, p, turn);
  turnedPanel(c, { x: p.x + 4, y: p.y + 5 }, turn)(DIM, -13, -6, 26, 12);
  panel("#c4c9c1", -13, -6, 26, 12);
  panel("#8d9793", -13, 4, 26, 2);
  for (const d of [-6, 6]) {
    const x = p.x + Math.cos(turn) * d,
      y = p.y + Math.sin(turn) * d;
    disc(c, "#3e4a4b", x, y, 4);
    rect(c, "#8d9793", x - 3, y - 1, 6, 1);
    rect(c, "#8d9793", x - 1, y - 3, 1, 6);
  }
};
const waterTank: Fitting = (c, p) => {
  disc(c, DIM, p.x + 6, p.y + 8, 9);
  disc(c, "#5d4330", p.x, p.y, 9);
  disc(c, "#a9794e", p.x, p.y, 8);
  disc(c, "#c99a69", p.x - 1, p.y - 1, 5);
  for (let k = 0; k < 6; k++) {
    const a = (k * Math.PI) / 3;
    line(c, "#7d5839", p, {
      x: p.x + Math.cos(a) * 8,
      y: p.y + Math.sin(a) * 8,
    });
  }
  rect(c, "#e6c79a", p.x - 1, p.y - 1, 2, 2);
};
const stairHead: Fitting = (c, p, turn, colour) => {
  const panel = turnedPanel(c, p, turn);
  turnedPanel(c, { x: p.x + 4, y: p.y + 5 }, turn)(DIM, -8, -7, 17, 15);
  panel(lit(colour, 0.4), -8, -7, 17, 15);
  panel(lit(colour, 0.1), -8, 4, 17, 4);
  panel("#3a4344", -2, 4, 5, 4);
};
const ducts: Fitting = (c, p, turn) => {
  const panel = turnedPanel(c, p, turn);
  turnedPanel(c, { x: p.x + 4, y: p.y + 5 }, turn)(DIM, -15, -3, 30, 6);
  panel("#aab1aa", -15, -3, 30, 6);
  panel("#d9ddd3", -15, -3, 30, 2);
  panel("#aab1aa", 8, -11, 6, 9);
  panel("#d9ddd3", 8, -11, 2, 9);
  for (let k = -11; k < 14; k += 7) panel("#7f8985", k, -3, 1, 6);
};
const roofLights: Fitting = (c, p, turn) => {
  const panel = turnedPanel(c, p, turn);
  panel("#dfe0d3", -11, -7, 22, 14);
  for (let k = 0; k < 3; k++) {
    panel("#5d8a94", -10 + k * 7, -6, 6, 12);
    panel("#a7cbcb", -10 + k * 7, -6, 6, 3);
  }
};
const dish: Fitting = (c, p, turn) => {
  turnedPanel(c, p, turn)("#4c5355", -8, -8, 16, 16);
  disc(c, "#dfe3d8", p.x, p.y, 7);
  disc(c, "#aeb7b1", p.x + 1, p.y + 1, 5);
  rect(c, "#3b4546", p.x - 1, p.y - 1, 3, 3);
};
const ROOFTOP = [
  fans,
  fans,
  waterTank,
  stairHead,
  ducts,
  roofLights,
  dish,
];

/** What fits on a small roof: the fans and ducts are too long. */
const COMPACT = [waterTank, stairHead, roofLights, dish];

export const SIGNS = [
  "HOTEL",
  "TAPAS",
  "CINE",
  "BAR",
  "RADIO",
  "BANCO",
  "CAFE",
  "TEATRO",
  "DISCO",
  "PAELLA",
  "TAXI",
  "GARAJE",
  "PIZZA",
  "MODA",
];
/** The letters the signs use, 8 rows of 8 px each as hex (the shapes of the
 * game's pixel font, kept here so a track never waits for it to load). */
const GLYPHS: Record<string, string> = {
  A: "386cc6c6fec6c600",
  B: "fcc6c6fcc6c6fc00",
  C: "3c66c0c0c0663c00",
  D: "f8ccc6c6c6ccf800",
  E: "fec0c0fcc0c0fe00",
  F: "fec0c0fcc0c0c000",
  G: "3e60c0cec6663e00",
  H: "c6c6c6fec6c6c600",
  I: "7e18181818187e00",
  J: "0606060606c67c00",
  L: "6060606060607e00",
  M: "c6eefed6d6c6c600",
  N: "c6e6f6decec6c600",
  O: "7cc6c6c6c6c67c00",
  P: "fcc6c6c6fcc0c000",
  R: "fcc6c6cef8dcce00",
  S: "7cc6c07c06c67c00",
  T: "7e18181818181800",
  X: "c6c66c386cc6c600",
  Z: "fe0e1c3870e0fe00",
};
function sign(
  c: Ctx,
  word: string,
  x: number,
  y: number,
  size: number,
  random: Random,
) {
  const w = word.length * 8 * size + 9,
    h = 8 * size + 8;
  rect(c, DIM, x + 5, y + 7, w, h);
  rect(c, "#d9d3b8", x, y, w, h);
  const board = pick(random, [
    "#25383a",
    "#8f3a34",
    "#234b63",
    "#2d6a62",
    "#3b3358",
  ]);
  rect(c, board, x + 2, y + 2, w - 4, h - 4);
  const paint = pick(random, ["#f4d35e", "#f1e8c7", "#8fe0d2", "#f59a86"]);
  [...word].forEach((letter, n) => {
    for (let row = 0; row < 8; row++) {
      const bits = parseInt(GLYPHS[letter].slice(row * 2, row * 2 + 2), 16);
      for (let i = 0; i < 8; i++)
        if (bits & (128 >> i))
          rect(
            c,
            paint,
            x + 5 + (n * 8 + i) * size,
            y + 4 + row * size,
            size,
            size,
          );
    }
  });
}
/** A big-city roof: tar or brick behind a parapet, sometimes with a second
 * storey, crowded with machinery or carrying a sign (`nextSign` says which,
 * so that neighbours differ). */
export function cityRoof(
  c: Ctx,
  q: Quad,
  colour: string,
  random: Random,
  nextSign: () => string,
) {
  const w = span(q[0], q[1]),
    d = Math.min(span(q[0], q[3]), span(q[1], q[2])),
    u = 1 / w,
    v = 1 / d,
    turn = turnOf(q);
  pixelPolygon(c, lit(colour, 0.34), q);
  line(c, lit(colour, -0.5), q[0], q[1]);
  line(c, lit(colour, -0.5), q[1], q[2]);
  patch(c, q, lit(colour, -0.4), 3 * u, 3 * v, 1 - 3 * u, 1 - 3 * v);
  patch(c, q, colour, 5 * u, 3 * v, 1 - 3 * u, 1 - 6 * v);
  // Joints in the felt, and stains.
  for (let k = 18; k < w - 8; k += 18)
    line(c, lit(colour, -0.09), at(q, k * u, 4 * v), at(q, k * u, 1 - 7 * v));
  for (let k = 0; k < (w * d) / 260; k++) {
    const p = at(q, 0.1 + random() * 0.8, 0.12 + random() * 0.74);
    const stain = lit(colour, random() < 0.5 ? -0.07 : 0.07);
    rect(c, stain, p.x, p.y, 3 + random() * 6, 2);
  }
  // Signs only go on roofs square to the map, along the bottom edge.
  const area = boundsOf(q);
  let signed = false;
  if (Math.abs(Math.sin(2 * turn)) < 0.05 && random() < 0.42) {
    const word = nextSign(),
      size = word.length * 16 + 16 < area.w ? 2 : 1,
      sw = word.length * 8 * size + 9,
      sh = 8 * size + 8;
    signed = sw + 8 < area.w && sh + 14 < area.h;
    if (signed)
      sign(
        c,
        word,
        Math.round(area.x + (area.w - sw) / 2),
        Math.round(area.y + area.h - sh - 7),
        size,
        random,
      );
  }
  if (signed && area.h < 84) return;
  // A second storey, never under a sign.
  let storey: number | null = null;
  if (!signed && w * d > 5200 && random() < 0.7) {
    const s = (storey = random() < 0.5 ? 0.06 : 0.52),
      upper: Quad = [
        at(q, s, 0.42),
        at(q, s + 0.42, 0.42),
        at(q, s + 0.42, 0.93),
        at(q, s, 0.93),
      ],
      paint = pick(random, TAR);
    cast(c, upper, 8);
    pixelPolygon(c, lit(paint, 0.34), upper);
    patch(c, upper, lit(paint, -0.35), 0.06, 0.05, 0.94, 0.95);
    patch(c, upper, paint, 0.09, 0.05, 0.94, 0.9);
  }
  // Machinery keeps to the top half of a roof with a sign.
  const spots = shuffled(
    random,
    [
      [0.24, 0.3],
      [0.74, 0.72],
      [0.76, 0.3],
      [0.26, 0.74],
      [0.5, 0.5],
    ].filter(([su, sv]) => {
      if (signed) return at(q, su, sv).y < area.y + area.h * 0.45;
      if (storey === null) return true;
      // On the main roof, clear of the second storey's walls.
      const off = Math.abs(su - storey - 0.21) * w - 0.21 * w;
      return off > 17 || Math.abs(sv - 0.675) * d - 0.255 * d > 13;
    }),
  );
  if (storey !== null && 0.42 * w > 36 && 0.51 * d > 26)
    spots.unshift([storey + 0.21, 0.66]);
  const count =
    w < 34 || d < 34 ? 1 : Math.max(1, Math.round((w * d) / 1500));
  const room = roofRoom(turn, 32, 24);
  for (const [su, sv] of spots.slice(0, count)) {
    const p = roofSpot(q, su, sv);
    const fittings = w < 42 ? COMPACT : ROOFTOP;
    if (room(p)) pick(random, fittings)(c, p, turn, colour, random);
  }
}
/** A glass tower round a white service deck, the big ones with a helipad. */
export function tower(c: Ctx, q: Quad, random: Random) {
  const w = span(q[0], q[1]),
    d = span(q[0], q[3]),
    glass = pick(random, GLASS),
    skin = pick(random, WHITES),
    u = 1 / w,
    v = 1 / d;
  pixelPolygon(c, glass, q);
  // Window bays round the edge, brighter on the sunny sides.
  const bright = lit(glass, 0.35),
    dull = lit(glass, -0.2);
  for (let k = 0; k < w; k += 6) {
    const end = Math.min(1, (k + 4) * u);
    patch(c, q, bright, k * u, 1 - 6 * v, end, 1 - v);
    patch(c, q, dull, k * u, v, end, 6 * v);
  }
  for (let k = 0; k < d; k += 6) {
    const end = Math.min(1, (k + 4) * v);
    patch(c, q, bright, u, k * v, 6 * u, end);
    patch(c, q, dull, 1 - 6 * u, k * v, 1 - u, end);
  }
  patch(c, q, lit(skin, 0.3), 7 * u, 7 * v, 1 - 7 * u, 1 - 7 * v);
  patch(c, q, lit(skin, -0.25), 9 * u, 9 * v, 1 - 8 * u, 1 - 10 * v);
  patch(c, q, skin, 10 * u, 9 * v, 1 - 9 * u, 1 - 11 * v);
  const p = at(q, 0.5, 0.5),
    panel = turnedPanel(c, p, turnOf(q));
  if (Math.min(w, d) > 62 && random() < 0.55) {
    disc(c, "#6f7a78", p.x, p.y, 17);
    disc(c, "#e9e4cd", p.x, p.y, 15);
    disc(c, "#7d8785", p.x, p.y, 13);
    panel("#f1e8c7", -5, -6, 3, 12);
    panel("#f1e8c7", 3, -6, 3, 12);
    panel("#f1e8c7", -2, -1, 5, 3);
    return;
  }
  panel(DIM, -w * 0.16 + 4, -d * 0.14 + 5, w * 0.34, d * 0.3);
  panel("#8d9997", -w * 0.18, -d * 0.16, w * 0.34, d * 0.3);
  panel("#aab5b1", -w * 0.18, -d * 0.16, w * 0.34, d * 0.3 - 3);
  for (let k = 0; k < Math.min(27, w * 0.24); k += 9) {
    disc(c, "#5f6b6b", p.x - w * 0.1 + k, p.y - 2, 3);
    disc(c, "#c9d0c8", p.x - w * 0.1 + k - 1, p.y - 3, 1);
  }
}

/* ---------- the streets ---------- */

/** A neat round tree with fruit in it. */
export function orangeTree(
  c: Ctx,
  x: number,
  y: number,
  r: number,
  random: Random,
) {
  if (!drawTree(c, x, y, r, random, LEAVES)) return;
  for (let k = 0; k < r * 0.7; k++) {
    const a = random() * Math.PI * 2,
      d = random() * r * 0.75;
    rect(
      c,
      k % 3 ? "#e8973c" : "#f4b95a",
      x + Math.cos(a) * d,
      y + Math.sin(a) * d,
      2,
      2,
    );
  }
}
/** A parked car pointing along `turn`; taxis carry a roof sign. */
export function parkedCar(
  c: Ctx,
  p: Point,
  turn: number,
  colour: string,
  taxi = false,
) {
  const panel = turnedPanel(c, p, turn);
  turnedPanel(c, { x: p.x + 3, y: p.y + 4 }, turn)(
    SHADE.core,
    -14,
    -7,
    28,
    14,
  );
  panel(colour, -14, -6, 28, 12);
  panel(colour, -12, -7, 24, 14);
  panel("rgba(255, 245, 218, 0.3)", -11, -7, 22, 1);
  panel("#53747a", 3, -6, 6, 12);
  panel("#a6c2ba", 6, -5, 2, 9);
  panel(lit(colour, 0.14), -6, -5, 9, 10);
  panel("#596f73", -11, -5, 5, 10);
  for (const side of [-5, 2]) {
    panel("#f1e8c7", 12, side, 2, 3);
    panel("#ae4b40", -14, side, 2, 3);
  }
  if (!taxi) return;
  panel("#24332f", -4, -3, 4, 6);
  panel("#f1e8c7", -3, -2, 2, 4);
}
export function bus(c: Ctx, p: Point, turn: number, colour: string) {
  const panel = turnedPanel(c, p, turn);
  turnedPanel(c, { x: p.x + 4, y: p.y + 5 }, turn)(
    SHADE.core,
    -31,
    -8,
    62,
    16,
  );
  panel(colour, -31, -8, 62, 16);
  panel(lit(colour, 0.35), -30, -7, 59, 2);
  panel(lit(colour, -0.2), -30, 6, 60, 2);
  panel("#f1e8c7", -27, -4, 50, 9);
  for (const x of [-20, -2, 14]) {
    panel("#aeb7b1", x, -3, 9, 7);
    panel("#d8ddd2", x, -3, 9, 1);
  }
  panel("#3b4f55", 26, -7, 4, 14);
  panel("#a6c2ba", 28, -6, 1, 10);
}
/** What stands about in a downtown back yard: a bin or a few crates. */
export function clutter(c: Ctx, x: number, y: number, random: Random) {
  if (random() < 0.55) {
    const panel = turnedPanel(c, { x, y }, random() < 0.5 ? 0 : Math.PI / 2);
    panel(SHADE.core, -6, -3, 18, 12);
    panel("#2f5f56", -9, -6, 18, 11);
    panel("#4c8a7c", -9, -6, 18, 3);
    panel("#234840", 0, -6, 1, 11);
    return;
  }
  for (const [dx, dy] of [
    [-6, -5],
    [2, -4],
    [-3, 3],
  ]) {
    rect(c, SHADE.core, x + dx + 2, y + dy + 2, 7, 7);
    rect(c, "#8f6a43", x + dx, y + dy, 7, 7);
    rect(c, "#c39a68", x + dx, y + dy, 6, 6);
    rect(c, "#a27c50", x + dx + 1, y + dy + 2, 4, 1);
  }
}
/** A street lamp reaching towards the road; `side` is the side of the road
 * it stands on and `turn` the way the road runs. */
export function streetLamp(c: Ctx, p: Point, side: number, turn: number) {
  const x = Math.round(p.x),
    y = Math.round(p.y),
    hx = x + Math.sin(turn) * side * 11,
    hy = y - Math.cos(turn) * side * 11;
  pixelLine(c, SHADE.core, x + 3, y + 5, hx + 3, hy + 5, 2);
  rect(c, "#2e3436", x - 2, y - 2, 5, 5);
  rect(c, "#8a948f", x - 1, y - 1, 2, 2);
  pixelLine(c, "#2e3436", x, y, hx, hy, 2);
  rect(c, "#2e3436", hx - 3, hy - 3, 7, 6);
  rect(c, "#f6e9a8", hx - 2, hy - 2, 5, 4);
}

/* ---------- landmarks: each fills the box it is given ---------- */

type Landmark = (
  c: Ctx,
  x: number,
  y: number,
  w: number,
  h: number,
  random: Random,
) => void;

const bullring: Landmark = (c, left, top, w, h, random) => {
  const r = Math.min(w, h) / 2,
    x = left + w / 2,
    y = top + h / 2;
  const ring = (d: number, colour: string) => disc(c, colour, x, y, d);
  const around = (count: number, d: number, size: number, colour: string) => {
    for (let k = 0; k < count; k++) {
      const a = (k / count) * Math.PI * 2;
      rect(c, colour, x + Math.cos(a) * d, y + Math.sin(a) * d, size, size);
    }
  };
  disc(c, SHADE.fringe, x + 15, y + 19, r + 2);
  disc(c, DIM, x + 13, y + 16, r);
  ring(r, "#8f4c3a");
  disc(c, "#d9bf95", x - 0.5, y - 0.5, r - 1.5);
  // The tiled roof over the gallery, a wedge at a time either side of its
  // ridge.
  const wedge = (r0: number, r1: number, a: number, b: number, tile: string) =>
    pixelPolygon(
      c,
      tile,
      [
        [r0, a],
        [r1, a],
        [r1, b],
        [r0, b],
      ].map(([d, t]) => ({ x: x + Math.cos(t) * d, y: y + Math.sin(t) * d })),
    );
  const wedges = 40;
  for (let k = 0; k < wedges; k++) {
    const a = (k / wedges) * Math.PI * 2,
      b = ((k + 1) / wedges) * Math.PI * 2,
      m = (a + b) / 2,
      sun = (-Math.cos(m) * 0.55 - Math.sin(m) * 0.83) * 0.2,
      odd = (k % 2) * 0.05;
    wedge(r - 13, r - 3, a, b, lit(TILES[0], sun - odd));
    wedge(r - 24, r - 13, a, b, lit(TILES[0], -sun - odd));
  }
  around(160, r - 13, 2, "#eec09a");
  ring(r - 24, "#6d4a3e");
  // Rows of seats and the crowd in them.
  const sand = r * 0.42;
  for (let d = r - 25, k = 0; d > sand; d -= 6, k++)
    ring(d, k % 2 ? "#c9b48d" : "#dccaa4");
  for (let d = r - 28; d > sand + 2; d -= 6)
    for (let a = random(); a < Math.PI * 2; a += 5 / d)
      if (random() < 0.7)
        rect(
          c,
          pick(random, CROWD),
          x + Math.cos(a) * d - 1,
          y + Math.sin(a) * d - 1,
          3,
          3,
        );
  ring(sand + 1, "#5d3a32");
  ring(sand - 1, "#b8443a");
  ring(sand - 3, "#e2bf7c");
  for (let k = 0; k < 130; k++) {
    const a = random() * Math.PI * 2,
      d = Math.sqrt(random()) * (sand - 6);
    rect(
      c,
      k % 2 ? "#d3ad69" : "#edd097",
      x + Math.cos(a) * d,
      y + Math.sin(a) * d,
      2,
      1,
    );
  }
  around(90, sand * 0.72, 1, "#f1e3bd");
  around(90, sand * 0.7, 1, "#f1e3bd");
};
/** One of Valencia's glazed blue domes, ribbed in cream. */
function blueDome(c: Ctx, x: number, y: number, r: number) {
  disc(c, SHADE.core, x + r * 0.5, y + r * 0.7, r);
  disc(c, "#e4d9b9", x, y, r + 2);
  disc(c, "#284f86", x, y, r);
  disc(c, "#3868a6", x - r * 0.12, y - r * 0.14, r * 0.8);
  disc(c, "#5b8fc4", x - r * 0.26, y - r * 0.3, r * 0.45);
  for (let k = 0; k < 8; k++) {
    const a = (k * Math.PI) / 4 + 0.39;
    pixelLine(
      c,
      "#e4d9b9",
      x,
      y,
      x + Math.cos(a) * (r - 1),
      y + Math.sin(a) * (r - 1),
    );
  }
  disc(c, "#e4d9b9", x, y, r * 0.24);
  disc(c, "#c9a24e", x, y, 1.5);
}
const cathedral: Landmark = (c, x, y, w, h, random) => {
  const stone = "#dccba4",
    tile = "#b8664b",
    aisles = box(x + 8, y + h * 0.17, w * 0.86, h * 0.66),
    nave = box(x, y + h * 0.3, w, h * 0.4),
    // The transept crosses the nave, so its front is its left side.
    tx = x + w * 0.56,
    tw = w * 0.2,
    transept: Quad = [
      { x: tx, y },
      { x: tx, y: y + h },
      { x: tx + tw, y: y + h },
      { x: tx + tw, y },
    ];
  for (const part of [aisles, nave, transept]) cast(c, part, 16);
  terrace(c, aisles, stone, () => 0.99);
  // Buttresses along both aisles.
  for (let k = 0; k < 6; k++)
    for (const by of [y + h * 0.14, y + h * 0.8]) {
      const bx = x + 16 + k * w * 0.075;
      rect(c, "#a8946e", bx, by, 5, h * 0.06);
      rect(c, "#efe2bf", bx, by, 5, 2);
    }
  gable(c, nave, tile, random);
  gable(c, transept, tile, random);
  blueDome(c, x + w * 0.66, y + h / 2, h * 0.2);
  blueDome(c, x + w * 0.9, y + h * 0.36, h * 0.085);
  blueDome(c, x + w * 0.9, y + h * 0.64, h * 0.085);
  // The bell tower.
  const t = h * 0.26,
    bell = box(x + 4, y + h * 0.02, t, t);
  cast(c, bell, 30);
  terrace(c, bell, stone, () => 0.99);
  hip(c, box(x + 10, y + h * 0.02 + 6, t - 12, t - 12), tile, random);
};
/** The iron and glass market hall. */
const market: Landmark = (c, x, y, w, h) => {
  cast(c, box(x, y, w, h), 12);
  slab(c, x, y, w, h, "#c98f5e", "rgba(255, 240, 210, 0.5)");
  const bays = Math.round(w / 34),
    bay = (w - 8) / bays;
  for (let k = 0; k < bays; k++) {
    const bx = x + 4 + k * bay,
      mid = bx + bay / 2;
    rect(c, "#89a9a5", bx, y + 4, bay / 2, h - 8);
    rect(c, "#5f8583", mid, y + 4, bay / 2, h - 8);
    for (let j = y + 8; j < y + h - 6; j += 7) {
      rect(c, "#a9c4bb", bx, j, bay / 2, 1);
      rect(c, "#507472", mid, j, bay / 2, 1);
    }
    rect(c, "#eadfbe", mid - 1, y + 4, 2, h - 8);
    rect(c, "#3f5d5e", bx + bay - 1, y + 4, 1, h - 8);
  }
  blueDome(c, x + w / 2, y + h / 2, h * 0.24);
};
/** A square: checked paving, a fountain, palms and café parasols. */
const plaza: Landmark = (c, x, y, w, h, random) => {
  rect(c, "#9d8e70", x, y, w, h);
  rect(c, "#d3c5a2", x + 1, y + 1, w - 2, h - 2);
  for (let j = 0; j < h - 6; j += 12)
    for (let i = j % 24 ? 0 : 12; i < w - 6; i += 24)
      rect(
        c,
        "#c5b48f",
        x + 3 + i,
        y + 3 + j,
        Math.min(12, w - 6 - i),
        Math.min(12, h - 6 - j),
      );
  const mx = x + w / 2,
    my = y + h / 2,
    r = Math.min(w, h) * 0.2;
  disc(c, SHADE.core, mx + 3, my + 4, r + 2);
  disc(c, "#e8dcba", mx, my, r + 2);
  disc(c, "#7f7763", mx, my, r - 1);
  disc(c, "#4f97a8", mx, my, r - 2);
  disc(c, "#7fbdc4", mx - 2, my - 2, r * 0.55);
  disc(c, "#e8dcba", mx, my, 4);
  disc(c, "#ffffff", mx - 1, my - 1, 2);
  for (const u of [0.12, 0.88])
    for (const v of [0.17, 0.83]) {
      disc(c, "#8d8168", x + w * u, y + h * v, 9);
      disc(c, "#6b8547", x + w * u, y + h * v, 7);
      drawPalm(c, x + w * u, y + h * v, random);
    }
  const palmIn = w * 0.12 + 34,
    used: Point[] = [];
  for (let px = x + palmIn, k = 0; px <= x + w - palmIn; px += 26, k++)
    if (Math.abs(px - mx) > r + 14) {
      parasol(c, px, y + h - 16, CANVAS[k % 2]);
      used.push({ x: px, y: y + h - 16 });
    }
  for (let k = 0; k < (w * h) / 900; k++) {
    const px = x + 12 + random() * (w - 24),
      py = y + 28 + random() * (h - 58);
    if (Math.hypot(px - mx, py - my) < r + 9) continue;
    if (px < x + palmIn - 6 || px > x + w - palmIn - 2) continue;
    if (used.some((o) => Math.hypot(o.x - px, o.y - py) < 15)) continue;
    used.push({ x: px, y: py });
    spectator(c, px, py, pick(random, CROWD), pick(random, HEADS));
  }
};
/** A strip of park: lawns, a winding path and trees. */
const gardens: Landmark = (c, x, y, w, h, random) => {
  rect(c, "#8a8066", x, y, w, h);
  rect(c, "#6e834c", x + 2, y + 2, w - 4, h - 4);
  for (let k = 0; k < (w * h) / 90; k++)
    rect(
      c,
      pick(random, ["#748952", "#677e46", "#7a8d55"]),
      x + 3 + random() * (w - 8),
      y + 3 + random() * (h - 8),
      2,
      2,
    );
  const path = (k: number) => y + h / 2 + Math.sin(k / 46) * h * 0.2;
  for (let k = 2; k < w - 2; k++) {
    rect(c, "#a5946f", x + k, path(k) - 6, 1, 12);
    rect(c, "#d1c19a", x + k, path(k) - 5, 1, 10);
  }
  for (let k = 0; k < (w * h) / 150; k++) {
    const px = x + 16 + random() * (w - 32),
      py = y + 16 + random() * (h - 32),
      r = 10 + random() * 6;
    if (Math.abs(py - path(px - x)) < r + 7) continue;
    const roll = random();
    if (roll < 0.2) drawPalm(c, px, py, random);
    else if (roll < 0.35) drawBush(c, px, py, 5);
    else drawTree(c, px, py, r, random, roll > 0.92 ? BLOSSOM : LEAVES);
  }
};
/** Two basketball courts behind a fence. */
const courts: Landmark = (c, x, y, w, h) => {
  const chalk = "#e6e4d0";
  rect(c, "#4d5a5a", x, y, w, h);
  rect(c, "#3f7f7a", x + 2, y + 2, w - 4, h - 4);
  ["#b9604a", "#4b6f9a"].forEach((colour, k) => {
    const cw = (w - 12) / 2 - 6,
      ch = h - 16,
      cx = x + 8 + k * (cw + 6),
      cy = y + 8,
      mid = cx + cw / 2;
    rect(c, chalk, cx, cy, cw, ch);
    rect(c, colour, cx + 1, cy + 1, cw - 2, ch - 2);
    rect(c, chalk, cx, cy + ch / 2, cw, 1);
    disc(c, chalk, mid, cy + ch / 2, 11);
    disc(c, colour, mid, cy + ch / 2, 10);
    for (const top of [true, false]) {
      const key = top ? cy : cy + ch - 24;
      rect(c, chalk, mid - 11, key, 22, 24);
      rect(c, "#e3b85c", mid - 10, key + (top ? 1 : 0), 20, 23);
      rect(c, "#f1e8c7", mid - 6, top ? cy + 2 : cy + ch - 4, 12, 2);
      disc(c, "#e8743c", mid, top ? cy + 7 : cy + ch - 7, 2.5);
    }
  });
  for (let k = x; k < x + w; k += 12) {
    rect(c, "#98a59d", k, y, 2, 2);
    rect(c, "#98a59d", k, y + h - 2, 2, 2);
  }
};
/** A building site under a tower crane. */
const site: Landmark = (c, x, y, w, h, random) => {
  rect(c, "#6f6551", x, y, w, h);
  rect(c, "#a08d6b", x + 3, y + 3, w - 6, h - 6);
  speckle(
    c,
    random,
    { x: x + 4, y: y + 4, w: w - 9, h: h - 9 },
    30,
    ["#8d7b5c", "#b3a07c"],
    2,
  );
  // A concrete floor with column stubs and the stairwell.
  const floor = box(x + w * 0.14, y + h * 0.16, w * 0.6, h * 0.62);
  cast(c, floor, 12);
  pixelPolygon(c, "#c3c1b2", floor);
  patch(c, floor, "#a9a899", 0.03, 0.03, 0.97, 0.97);
  for (let i = 0; i <= 5; i++)
    for (let j = 0; j <= 4; j++) {
      const p = at(floor, 0.08 + i * 0.168, 0.1 + j * 0.2);
      rect(c, DIM, p.x, p.y + 1, 7, 7);
      rect(c, "#dad8c8", p.x - 3, p.y - 3, 6, 6);
      rect(c, "#a0522f", p.x - 1, p.y - 1, 2, 2);
    }
  patch(c, floor, "#4b4a42", 0.36, 0.42, 0.56, 0.66);
  for (let k = 0; k < 4; k++)
    rect(
      c,
      k % 2 ? "#c99a69" : "#b98650",
      x + w * 0.8,
      y + h * 0.2 + k * 8,
      w * 0.13,
      6,
    );
  // The crane: its mast, the jib over the floor and the counterweight.
  const mast = { x: x + w * 0.82, y: y + h * 0.72 },
    tip = { x: x + w * 0.08, y: y + h * 0.3 },
    turn = Math.atan2(tip.y - mast.y, tip.x - mast.x),
    reach = span(mast, tip),
    panel = turnedPanel(c, mast, turn);
  turnedPanel(c, { x: mast.x + 16, y: mast.y + 20 }, turn)(
    DIM,
    -26,
    -3,
    reach + 26,
    7,
  );
  panel("#8a6a24", -26, -4, reach + 26, 8);
  panel("#efc14f", -26, -3, reach + 26, 6);
  for (let k = -24; k < reach - 4; k += 8) panel("#8a6a24", k, -1, 5, 2);
  panel("#7c8784", -28, -6, 13, 12);
  panel("#24332f", -6, -6, 12, 12);
  panel("#efc14f", -5, -5, 10, 10);
  panel("#8fb3b8", 4, -4, 5, 5);
};
function yacht(c: Ctx, x: number, y: number, long: number, random: Random) {
  const w = Math.round(long * 0.3),
    half = long / 2,
    colour = pick(random, HULLS);
  const shell = (paint: string, k: number, dx = 0, dy = 0) =>
    pixelPolygon(
      c,
      paint,
      [
        [-w / 2 + k, half - k],
        [w / 2 - k, half - k],
        [w / 2 - k, -long / 6],
        [0, -half + k * 2],
        [-w / 2 + k, -long / 6],
      ].map(([px, py]) => ({ x: x + px + dx, y: y + py + dy })),
    );
  shell("rgba(18, 44, 58, 0.35)", 0, 4, 3);
  shell(colour, 0);
  shell("#f1ecd9", 1.5);
  rect(c, "#b88d5e", x - w / 2 + 3, y + long * 0.22, w - 6, long * 0.24);
  rect(c, "#cfd3c8", x - w / 4, y - long * 0.16, w / 2, long * 0.34);
  rect(c, "#476772", x - w / 4 + 1, y - long * 0.14, w / 2 - 2, 4);
  if (random() < 0.5) return;
  rect(c, "#7a6b55", x, y - long * 0.2, 1, long * 0.6);
  rect(c, colour, x - 1, y - long * 0.05, 3, long * 0.44);
  rect(c, "#ffffff", x, y - long * 0.22, 2, 3);
}
/** A pontoon with yachts moored along its top side (above its box). */
const pontoon: Landmark = (c, x, y, w, _h, random) => {
  rect(c, "rgba(18, 44, 58, 0.35)", x + 3, y + 5, w, 9);
  rect(c, "#7f6547", x, y, w, 9);
  rect(c, "#b9966a", x, y, w, 7);
  for (let k = x + 4; k < x + w; k += 6) rect(c, "#a07f57", k, y, 1, 7);
  for (let k = x + 16; k < x + w - 12; k += 25)
    if (random() < 0.9) yacht(c, k, y - 25, 40 + random() * 10, random);
};
export const LANDMARKS: Record<string, Landmark> = {
  bullring,
  cathedral,
  market,
  plaza,
  gardens,
  courts,
  site,
  pontoon,
};

/** Open water behind a stone quay. */
export function paintSea(c: Ctx, shore: number[][], random: Random) {
  const outline = () => {
    c.beginPath();
    shore.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
    c.closePath();
  };
  const b = boundsOf(shore.map(([x, y]) => ({ x, y }))),
    area = b.w * b.h;
  c.save();
  outline();
  c.clip();
  rect(c, "#4b8aa0", b.x, b.y, b.w, b.h);
  for (let k = 0; k < area / 16000; k++)
    blob(
      c,
      k % 2 ? "#437f96" : "#5393a7",
      b.x + random() * b.w,
      b.y + random() * b.h,
      40 + random() * 70,
      12 + random() * 26,
      random() * 6,
    );
  for (let k = 0; k < area / 620; k++)
    rect(
      c,
      k % 3 ? "#6fabb9" : "#a9d2d3",
      b.x + random() * b.w,
      b.y + random() * b.h,
      4 + random() * 7,
      1,
    );
  for (const [width, colour] of [
    [26, "rgba(24, 52, 66, 0.3)"],
    [12, "#8b8069"],
    [9, "#e2d6b5"],
  ] as const) {
    outline();
    c.lineWidth = width;
    c.strokeStyle = colour;
    c.stroke();
  }
  c.restore();
}
