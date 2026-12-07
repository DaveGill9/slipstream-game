// The racing cars: small sports cars seen from above, with racing stripes,
// a dark windscreen and side mirrors, some with a rear wing. Each is drawn
// in separate parts so they can move on their own later: the body, four
// wheels (only their outer edge shows under the body, more once the fronts
// steer) with a few tread frames each, and a shadow. `paintKart` puts them
// together into the one picture the game draws today.
//
// One art pixel is one world pixel. Every kart has its own player colour;
// which body and stripes it wears is a `design` (see DESIGNS).
import { rect, type Ctx } from "./pixels";
import {
  BODIES,
  BODY_COLOURS,
  STRIPES,
  TRIMS,
  type BodyId,
  type Car,
  type StripesId,
  pale,
} from "./cars";

/** The car is 26 long and 18 wide (wheels 16 apart, a rear wing a pixel
 * past them); the physics body is 26 × 14 (KART_SIZE in simulation.ts). */
export const CAR = { length: 26, width: 18 };
/** Texture size: one clear pixel round the car so its edges blend. */
export const KART_TEXTURE = { width: CAR.length + 2, height: CAR.width + 2 };

// Bodies are drawn nose up, left half only; the right half mirrors it.
// Painting turns them nose to +x. Each body is a nose (3 rows), a middle
// (20) and a tail (3), or a wing (5) in place of the tail and the last
// two middle rows. Rows are 8 wide (column 0 is the wheels' and mirrors') and
// get a clear column outside that only a wing reaches; wing rows are
// written 9 wide.
//   b body  B body edge  h body light  k glass / vent  g glass glint
//   y headlight  r tail light
const NOSES = {
  round: ["...BBbbb", "..Bybbbb", "..Byhbbb"],
  square: ["..BBBbbb", ".Bybbbbb", ".Bybhbbb"],
};
const MIDDLES = {
  /** Windscreen, roof, rear window and side intakes by the rear wheels. */
  sport: [
    ".Bbbhbbb",
    ".Bbbhbbb",
    ".Bbbhbbb",
    ".Bbbbbbb",
    ".Bbbbbbb",
    ".Bbbbbbb",
    ".Bbbkkkk",
    "BBbkkkkk",
    ".Bbkgkkk",
    ".Bkkkkkk",
    ".Bbbhbbb",
    ".Bbbhbbb",
    ".Bbbbbbb",
    ".Bbbkkkk",
    ".Bkbbbbb",
    ".Bkbbbbb",
    ".Bkbbbbb",
    ".Bbbhbbb",
    ".Bbbhbbb",
    ".Bbbbbbb",
  ],
  /** A longer bonnet, a curved windscreen and a sloping rear window. */
  classic: [
    ".Bbbbbbb",
    ".Bbhbbbb",
    ".Bbhbbbb",
    ".Bbhbbbb",
    ".Bbbbbbb",
    ".Bbbbbbb",
    "BBbbbkkk",
    ".Bbkkkkk",
    ".Bbkgkkk",
    ".Bbkkkkk",
    ".Bbbbbbb",
    ".Bbhbbbb",
    ".Bbhbbbb",
    ".Bbbbbbb",
    ".Bbbkkkk",
    ".Bbbbkkk",
    ".Bbbbbbb",
    ".Bbhbbbb",
    ".Bbhbbbb",
    ".Bbbbbbb",
  ],
};
const TAILS = {
  round: [".Bbbbbbb", "..rbbbbb", "...BBBBB"],
  /** Square, with only the corner pixel cut. */
  soft: [".Bbbbbbb", ".Brrbbbb", "..BBBBBB"],
  square: [".Bbbbbbb", ".Brrbbbb", ".BBBBBBB"],
  /** A rear wing a pixel wider than the body each side. */
  /** A rear wing on two struts over a dark gap, three rows deep, reaching
   * a pixel past the wheels, with dark endplates. Stripes carry across. */
  wing: ["..Brrbbbb", "..kkbkkkk", "kBhhhhhhh", "kBbbbbbbb", "kBBBBBBBB"],
};
const body = (
  nose: keyof typeof NOSES,
  middle: keyof typeof MIDDLES,
  tail: keyof typeof TAILS,
) => {
  const rows = [...NOSES[nose], ...MIDDLES[middle]];
  const end = TAILS[tail];
  return [...rows.slice(0, 26 - end.length), ...end].map((row) =>
    row.length === 8 ? `.${row}` : row,
  );
};
const SHAPES: Record<BodyId, string[]> = {
  /** Rounded nose, square tail: the usual car. */
  gt: body("round", "sport", "soft"),
  gtWing: body("round", "sport", "wing"),
  /** Rounded at both ends. */
  coupe: body("round", "classic", "round"),
  /** Boxy at both ends. */
  block: body("square", "sport", "square"),
  blockWing: body("square", "sport", "wing"),
};
/** Bodies with a rear wing: their last three rows (nose up) are the wing,
 * painted in the trim colour. */
const WINGED = new Set<BodyId>(["gtWing", "blockWing"]);
/** Racing stripes: the columns of the left half they cover, nose to tail
 * (mirrored), and whether the bonnet has a vent. */
const LIVERIES: Record<StripesId, { stripes: number[]; vent: boolean }> = {
  twin: { stripes: [6, 7], vent: false },
  centre: { stripes: [8], vent: false },
  wide: { stripes: [6, 7, 8], vent: false },
  plain: { stripes: [] as number[], vent: true },
};
export type Shape = BodyId;
export type Livery = StripesId;
/** `trim` is the stripe and wing colour (0xRRGGBB), -1 for a deep shade of
 * the body colour, or left out for the usual (see stripeColour). */
export type Design = { shape: Shape; livery: Livery; trim?: number };
/** Every body and stripe combination a kart can be given. */
export const DESIGNS: Design[] = (Object.keys(SHAPES) as Shape[]).flatMap(
  (shape) =>
    (Object.keys(LIVERIES) as Livery[]).map((livery) => ({ shape, livery })),
);

/** Where the wheels sit on the car (top-left corner, car pixels, nose to
 * +x) and their size. The body covers all but their outer pixel. */
export const WHEELS = [
  { x: 3, y: 1, w: 5, h: 3, front: false },
  { x: 3, y: 14, w: 5, h: 3, front: false },
  { x: 17, y: 1, w: 5, h: 3, front: true },
  { x: 17, y: 14, w: 5, h: 3, front: true },
] as const;
/** Tread frames per wheel: step through them as the wheel rolls. */
export const TREAD_FRAMES = 3;
/** A wheel's own texture: one clear pixel round it. All four are the same
 * size. */
export const WHEEL_TEXTURE = { width: WHEELS[0].w + 2, height: WHEELS[0].h + 2 };
/** Each wheel's centre from the middle of the car, in world px along
 * (+ forward) and across (+ to the car's right). */
export const WHEEL_CENTRES = WHEELS.map((wheel) => ({
  along: wheel.x + wheel.w / 2 - CAR.length / 2,
  across: wheel.y + wheel.h / 2 - CAR.width / 2,
  front: wheel.front,
}));

/** Wheel centres and the tail from the middle of the car, in world px
 * along (+ forward) and across, for effects drawn at them. */
export const KART_POINTS = {
  rearWheel: { along: 3 + 2.5 - CAR.length / 2, across: CAR.width / 2 - 2.5 },
  frontWheel: {
    along: 17 + 2.5 - CAR.length / 2,
    across: CAR.width / 2 - 2.5,
  },
  tail: -CAR.length / 2,
};

const TYRE = { rubber: "#222c2d", tread: "#364547", shoulder: "#2d3a3b" };
const GLASS = { pane: "#25383a", glint: "#5d7a7c" };
const LIGHTS = {
  head: "#f6dc7a",
  tail: "#d8473c",
  /** Tail lights while braking, and the glow they throw behind the car. */
  brake: "#ff7a52",
  glow: "rgba(255, 96, 60, 0.5)",
};

const hex = (colour: number) => `#${colour.toString(16).padStart(6, "0")}`;
/** `colour` blended towards `to` by `share` (0 to 1). */
function mix(colour: number, to: number, share: number) {
  const channel = (shift: number) => {
    const a = (colour >> shift) & 255,
      b = (to >> shift) & 255;
    return Math.round(a + (b - a) * share);
  };
  return hex((channel(16) << 16) | (channel(8) << 8) | channel(0));
}
/** The trim (stripes and wing): the design's own, or cream on most cars
 * and a deep shade of their own colour on the palest (yellow, white),
 * where cream would not show. */
function stripeColour(colour: number, trim?: number) {
  if (trim === undefined) trim = pale(colour) ? -1 : 0xf1e8c7;
  return trim < 0 ? mix(colour, 0x25383a, 0.62) : hex(trim);
}
/** The body colour and design of a car picked on the car screen. */
export function carLook(car: Car) {
  return {
    colour: BODY_COLOURS[car.colour].value as number,
    design: {
      shape: BODIES[car.body].id,
      livery: STRIPES[car.stripes].id,
      trim: TRIMS[car.trim].value,
    } as Design,
  };
}
/** The trim colour a car shows, as CSS (for the car screen's swatch). */
export const trimCss = (car: Car) =>
  stripeColour(BODY_COLOURS[car.colour].value, TRIMS[car.trim].value);

/** The body's pixel letters, nose to +x: one row per pixel across. */
function bodyMap(design: Design) {
  const { stripes, vent } = LIVERIES[design.livery];
  const winged = WINGED.has(design.shape);
  // Nose up, both halves, stripes as `s` / `S` (edge) and a vent as `k`.
  // A wing is trim (`w`, edge `W`, light `x`) with the stripes across it
  // in the body colour.
  const up = SHAPES[design.shape].map((half, row) => {
    const wing = winged && row >= CAR.length - 3;
    const left = [...half].map((letter, col) => {
      if (vent && row >= 5 && row <= 6 && col >= 7) return "k";
      if (wing)
        return stripes.includes(col)
          ? letter
          : ({ b: "w", B: "W", h: "x" } as Record<string, string>)[letter] ??
              letter;
      if (!stripes.includes(col)) return letter;
      if (letter === "B") return "S";
      return letter === "b" || letter === "h" ? "s" : letter;
    });
    return [...left, ...left.slice().reverse()];
  });
  // Turned so the nose (row 0) is at the right: x = length - 1 - row.
  return Array.from({ length: CAR.width }, (_, y) =>
    Array.from({ length: CAR.length }, (_, x) => up[CAR.length - 1 - x][y]),
  );
}

/** The body in one player colour and design, its rear-left corner at
 * (x, y). `braking` lights the tail lights up, with a glow on the first
 * clear pixel behind each (there is always the texture's clear edge). */
export function paintBody(
  c: Ctx,
  colour: number,
  design: Design,
  x = 0,
  y = 0,
  braking = false,
) {
  const stripe = stripeColour(colour, design.trim);
  const trim = parseInt(stripe.slice(1), 16);
  const palette: Record<string, string> = {
    b: hex(colour),
    B: mix(colour, 0x25383a, 0.35),
    h: mix(colour, 0xfff6de, 0.4),
    s: stripe,
    S: mix(trim, 0x25383a, 0.3),
    w: stripe,
    W: mix(trim, 0x25383a, 0.35),
    x: mix(trim, 0xfff6de, 0.4),
    k: GLASS.pane,
    g: GLASS.glint,
    y: LIGHTS.head,
    r: braking ? LIGHTS.brake : LIGHTS.tail,
  };
  const map = bodyMap(design);
  map.forEach((row, dy) =>
    row.forEach((letter, dx) => {
      if (palette[letter]) rect(c, palette[letter], x + dx, y + dy, 1, 1);
      if (braking && letter === "r") {
        let back = dx - 1;
        while (back >= 0 && row[back] !== ".") back--;
        if (dx - back <= 3) rect(c, LIGHTS.glow, x + back, y + dy, 1, 1);
      }
    }),
  );
}

/** One tyre seen from above, rolling along +x: rounded corners, tread
 * bars across it that move back one pixel each `frame`. */
export function paintWheel(
  c: Ctx,
  w: number,
  h: number,
  frame = 0,
  x = 0,
  y = 0,
) {
  rect(c, TYRE.rubber, x + 1, y, w - 2, h);
  rect(c, TYRE.rubber, x, y + 1, w, h - 2);
  rect(c, TYRE.shoulder, x + 1, y, w - 2, 1);
  rect(c, TYRE.shoulder, x + 1, y + h - 1, w - 2, 1);
  // Bars run right across, so the outer edge that shows beside the body
  // rolls too.
  for (let dx = 1; dx < w - 1; dx++)
    if ((dx + frame) % TREAD_FRAMES === 0)
      rect(c, TYRE.tread, x + dx, y, 1, h);
}

/** The whole car's outline in one colour, for its shadow. Each pixel is
 * painted once, so a see-through colour stays even where the wheels sit
 * under the body. */
export function paintSilhouette(
  c: Ctx,
  colour: string,
  design: Design,
  x = 0,
  y = 0,
) {
  const solid = new Set<string>();
  bodyMap(design).forEach((row, dy) =>
    row.forEach((letter, dx) => {
      if (letter !== ".") solid.add(`${dx},${dy}`);
    }),
  );
  for (const wheel of WHEELS)
    for (let dy = 0; dy < wheel.h; dy++)
      for (let dx = 0; dx < wheel.w; dx++) {
        const corner =
          (dx === 0 || dx === wheel.w - 1) && (dy === 0 || dy === wheel.h - 1);
        if (!corner) solid.add(`${wheel.x + dx},${wheel.y + dy}`);
      }
  for (const pixel of solid) {
    const [dx, dy] = pixel.split(",").map(Number);
    rect(c, colour, x + dx, y + dy, 1, 1);
  }
}

/** The finished car (wheels under the body) on a KART_TEXTURE-sized
 * canvas, centred, nose to the right. */
export function paintKart(c: Ctx, colour: number, design: Design, frame = 0) {
  for (const wheel of WHEELS)
    paintWheel(c, wheel.w, wheel.h, frame, 1 + wheel.x, 1 + wheel.y);
  paintBody(c, colour, design, 1, 1);
}

/** The car's shadow on a KART_TEXTURE-sized canvas. */
export function paintKartShadow(c: Ctx, design: Design) {
  paintSilhouette(c, "rgba(22, 34, 30, 0.34)", design, 1, 1);
}

/** A design for each of `count` karts, shuffled from `seed` so everyone in
 * a room sees the same cars. Body shapes and stripes are each dealt in
 * turn from their own shuffled list, so a field gets a spread of both. */
export function assignDesigns(seed: string, count: number) {
  let state = 2166136261;
  for (const ch of seed) state = Math.imul(state ^ ch.charCodeAt(0), 16777619);
  const random = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
  const shuffled = <T>(list: T[]) => {
    const out = list.slice();
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  };
  const shapes = shuffled(Object.keys(SHAPES) as Shape[]),
    liveries = shuffled(Object.keys(LIVERIES) as Livery[]);
  return Array.from({ length: count }, (_, i) => ({
    shape: shapes[i % shapes.length],
    livery: liveries[(i + Math.floor(i / shapes.length)) % liveries.length],
  }));
}

/** Boost flames: short pixel flames out of the two exhausts, pointing back
 * along -x with the root on the right, so they turn with the car like the
 * wheels do. One texture per length and flicker variant. */
export const FLAME = {
  /** Longest flame in px (a fresh boost); the shortest is `min`. */
  max: 9,
  min: 3,
  /** Exhausts either side of the middle of the tail. */
  across: 3,
  colours: { core: "#fff6d8", hot: "#ffd25e", warm: "#ff8a2b", tip: "#e0482a" },
};
export const FLAME_TEXTURE = { width: FLAME.max + 2, height: 5 };
export const flameKey = (length: number, variant: number) =>
  `kart-flame-${length}-${variant}`;

/** One flame `length` px long: a hot core at the root, yellow, orange, a red
 * tip; its two edge rows are shorter, one a pixel more than the other
 * (`variant` picks which), so swapping variants makes it lick. */
export function paintFlame(c: Ctx, length: number, variant: number) {
  const { core, hot, warm, tip } = FLAME.colours;
  const root = FLAME_TEXTURE.width - 2;
  for (let i = 0; i < length; i++) {
    const share = i / length;
    rect(
      c,
      i === 0 ? core : share < 0.4 ? hot : share < 0.75 ? warm : tip,
      root - i,
      2,
      1,
      1,
    );
  }
  const edge = Math.max(1, Math.round(length * 0.55));
  for (const [row, short] of [
    [1, variant === 0],
    [3, variant === 1],
  ] as const) {
    const n = Math.max(1, edge - (short ? 1 : 0));
    for (let i = 0; i < n; i++)
      rect(c, i === 0 ? hot : i >= 2 && i === n - 1 ? tip : warm, root - i, row, 1, 1);
  }
}
