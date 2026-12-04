// The picture of a circuit: everything painted onto a track's ground texture
// (and the bridge deck, which is drawn above karts passing underneath).
//
// The road and everything along it are painted as whole bands between two
// offset lines (Track.offsetLine), never as rows of short pieces. Short
// pieces left hairline seams between them and fanned out into slivers on
// tight bends; a band has neither, and its walls are exactly where the
// physics puts them (see wallVertices in src/track.ts).
import { angleDiff, LAYER, PAD, WALL_GAP, type Track } from "./track";
import { MAX_KARTS } from "./simulation";
import {
  circuitLivery,
  drawTyre,
  HEADS,
  METAL,
  parasol,
  SHADE,
  slab,
  softShadow,
  spectator,
  stripes,
  turnedPanel,
  type Livery,
} from "./propArt";
import { drawCityBlocks } from "./cityBlocks";
import { paintScenery } from "./scenery";
import {
  AUTUMN,
  BLOSSOM,
  CAR_COLOURS,
  CROWD,
  LEAVES,
  SHADOW,
  blob,
  disc,
  drawBush,
  drawCar,
  drawPalm,
  drawPine,
  drawTree,
  pick,
  pixelLine,
  resetPlantings,
  pixelPolygon,
  rect,
  rng,
  type Ctx,
  type Point,
  type Random,
} from "./pixels";

type Pad = Track["pads"][number];
type Box = { x: number; y: number; w: number; h: number };
/** An inclusive range of centreline points; `to` may run past the end and
 * wraps round. null is the whole lap. */
type Run = [number, number] | null;

/** Where the three chevrons on a boost pad sit, along the pad. */
export const CHEVRONS = [-9, -1, 7];
/** One painted chevron on a boost pad, `along` px from the pad's centre. */
export function chevron(pad: Pad, along: number) {
  const c = Math.cos(pad.angle),
    s = Math.sin(pad.angle);
  return [
    [along - 4, -9],
    [along + 1, -9],
    [along + 6, 0],
    [along + 1, 9],
    [along - 4, 9],
    [along + 2, 0],
  ].map(([x, y]) => ({ x: pad.x + x * c - y * s, y: pad.y + x * s + y * c }));
}
/** Colours of the striped guard rails of easy mode. */
export const RAIL = ["#f0c94a", "#ece9d8"];

const ASPHALT = "#444c4c";
const KERB = ["#e7e4ca", "#bd4c42"];
const PARK = {
  grass: "#6e834c",
  verge: "#76904f",
  stripe: "#7d9656",
  gravel: "#c4b282",
  gravelDots: ["#b19e6e", "#d3c497", "#a89463"],
  wall: "#b4bdb0",
  wallTop: "#f2f4ec",
  line: "#24332f",
};
/** The shadow a park circuit's concrete wall casts on the grass. */
const PARK_WALL_SHADOW = "rgba(22, 34, 30, 0.35)";
const STREET = {
  pavement: "#aaaba3",
  runoff: "#636a68",
  wall: "#cfd1c9",
  wallTop: "#eeefe8",
  line: "#4d5352",
};
/** Tyre-wall belts, one colour per bend. */
const BELTS = ["#4b63d6", "#bd4c42", "#e3c66a", "#54716c"];
/** Zebra crossings on street circuits, as distances after the start line. */
const CROSSINGS = [1100, 4650, 7300, 10600];
const ROOFS = [
  "#cfc8b6",
  "#bdb6a5",
  "#aaa9a2",
  "#d8d3c4",
  "#b9a88f",
  "#9aa3a6",
];
const TILES = ["#c06a4c", "#b45f45", "#c97c58"];

/** How far along the road either side of the crossing the bridge deck
 * reaches: enough to cover the road underneath, its walls and verges. */
export const deckReach = (track: Track) => track.ROAD / 2 + WALL_GAP + 8 + 46;
/** Size of the square texture the bridge deck is painted on. */
export const deckSize = (track: Track) =>
  Math.ceil((deckReach(track) + track.ROAD / 2 + WALL_GAP + 40) * 2);
/** The world position of the deck texture's top-left corner: on an even
 * pixel, so its 2 px details line up with the road's underneath. */
export const deckCorner = (track: Track) => {
  const half = deckSize(track) / 2,
    { x, y } = track.bridge!;
  return {
    x: 2 * Math.floor((x - half) / 2),
    y: 2 * Math.floor((y - half) / 2),
  };
};

/** Shape of the road, worked out once per track. */
function shape(track: Track) {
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
type Shape = ReturnType<typeof shape>;

/** Adds a run of an offset line to the current path. */
function trace(c: Ctx, line: Point[], run: Run, reverse = false, start = true) {
  const n = line.length;
  const [from, to] = run ?? [0, n - 1];
  for (let k = 0; k <= to - from; k++) {
    const p = line[(((reverse ? to - k : from + k) % n) + n) % n];
    if (k === 0 && start) c.moveTo(p.x, p.y);
    else c.lineTo(p.x, p.y);
  }
}
/** Fills the strip between offsets d0 and d1, for a run or the whole lap. */
function band(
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
function stroke(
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
function walk(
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
function speckle(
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
const boundsOf = (points: Point[]): Box => {
  const xs = points.map((p) => p.x),
    ys = points.map((p) => p.y);
  const x = Math.min(...xs),
    y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
};

/** World px per art pixel of the details (kerb blocks, tyres, specks,
 * line widths): 2 on park circuits (`chunky`), 1 on street ones. */
let unit = 1;
/** A line width or dash length in world px, kept to whole art pixels. */
const px = (w: number) =>
  unit === 1 ? w : Math.max(unit, Math.round(w / unit) * unit);
/** A coordinate on the art-pixel grid. */
const snap = (v: number) => Math.round(v / unit) * unit;
/** Paints with chunky details: the shapes stay smooth at full resolution,
 * but lines, blocks and specks come in 2 px steps like the props. */
function chunky(paint: () => void) {
  unit = 2;
  try {
    paint();
  } finally {
    unit = 1;
  }
}
/** How far inside an edge a 1-art-pixel line is centred to lie within it. */
const inset = () => (unit === 1 ? 0 : unit / 2);

/** Paints a whole track: ground, scenery, road, barriers and dressing. */
export function paintTrack(c: Ctx, track: Track, easy: boolean) {
  resetPlantings(c);
  const { WORLD, ROAD, START, grandstands, sign, name } = track;
  const h = ROAD / 2,
    street = track.theme === "street",
    s = shape(track),
    random = rng(73);
  const reserved: Box[] = grandstands.map((g) => ({
    x: g.x,
    y: g.y,
    w: g.width,
    h: g.height,
  }));
  if (sign) reserved.push({ x: sign.x - 4, y: sign.y - 4, w: 360, h: 50 });

  // The ground, and scenery from the track file.
  if (street) paintCity(c, track, random, reserved);
  else paintGrass(c, track, random);
  reserved.push(...paintScenery(c, track.scenery, circuitLivery(track.id)));

  // Everything inside the outer verge is redrawn on top, so scenery that
  // strays towards the road gets a clean edge instead of touching a wall.
  // Park circuits use chunky 2 px details, like the props.
  if (street) paintCourse(c, track, s, random, easy);
  else chunky(() => paintCourse(c, track, s, random, easy));
  paintTrackside(c, track, s, street, easy, reserved);

  for (const g of grandstands) paintGrandstand(c, track, g, random);
  if (sign) paintCircuitSign(c, sign, name, track.id, street);
  if (!street) paintTrees(c, track, random, reserved);
  if (track.bridge) paintBridgeShadow(c, track, easy);
}

/** The verges, gravel, walls, road, kerbs, tyre walls and road markings:
 * everything inside the outer verge. */
function paintCourse(
  c: Ctx,
  track: Track,
  s: Shape,
  random: Random,
  easy: boolean,
) {
  const { WORLD, ROAD, START } = track;
  const h = ROAD / 2,
    street = track.theme === "street";
  const wallOut = h + WALL_GAP + 8;
  if (street) {
    const pave = wallOut + 28;
    band(c, track, -pave, pave, STREET.pavement);
    c.save();
    band(c, track, -pave, pave, "rgba(0,0,0,0)");
    c.clip();
    speckle(
      c,
      random,
      { x: 0, y: 0, ...{ w: WORLD.width, h: WORLD.height } },
      90,
      ["#a1a29a", "#b3b4ac"],
    );
    c.restore();
    for (const side of [-1, 1]) stroke(c, track, side * pave, 2, "#7f817b");
    band(c, track, -(h + WALL_GAP), h + WALL_GAP, STREET.runoff);
  } else {
    const verge = wallOut + 12;
    band(c, track, -verge, verge, PARK.verge);
    // Mowing stripes across the verges.
    const mown = s.runs(
      track.points.map((_, i) => Math.floor(track.lengths[i] / 44) % 2 === 1),
    );
    for (const run of mown) band(c, track, -verge, verge, PARK.stripe, run);
    for (const side of [-1, 1])
      stroke(
        c,
        track,
        side * (verge - inset()),
        px(1),
        "rgba(40, 60, 40, 0.25)",
      );
    paintGravel(c, track, s, random);
  }
  // The ground in the gap of each pinch, before any wall is painted, so the
  // shared median can be laid on clean grass.
  const pinches = street || easy ? [] : findPinches(track);
  const ground = pinches.map((pinch) => {
    const { x, y, w, h } = pinchBox(track, pinch);
    return c.getImageData(x, y, w, h);
  });

  // Barriers. Easy mode has guard rails at the road edge instead.
  if (easy) paintRails(c, track);
  else paintWalls(c, track, street);

  // The road.
  band(c, track, -h, h, ASPHALT);
  c.save();
  band(c, track, -h, h, ASPHALT);
  c.clip();
  speckle(
    c,
    random,
    { x: 0, y: 0, w: WORLD.width, h: WORLD.height },
    140 * unit * unit,
    ["#4b5251", "#3f4747", "#495050"],
    unit,
  );
  c.restore();
  for (const side of [-1, 1])
    stroke(c, track, side * (h - 3 - unit), 2, "rgba(226, 224, 205, 0.75)");
  if (!easy) paintKerbs(c, track, s);
  stroke(c, track, 0, px(1), "#939887", null, [px(12), px(22)]);
  if (street) paintCrossings(c, track);
  paintPinches(c, track, pinches, ground);
  if (!easy) paintBarrierDressing(c, track, s, street, pinches);

  // Start line, grid and boost pads.
  const check = px(5);
  for (let x = 0; x < 3; x++)
    for (let y = 0; y < 16; y++)
      rect(
        c,
        (x + y) % 2 ? "#e9e8d4" : "#243634",
        snap(START.x) + x * check,
        snap(START.y - 64) + y * 8,
        check,
        8,
      );
  for (let i = 0; i < MAX_KARTS; i++) {
    const p = track.gridPosition(i),
      x = snap(p.x),
      y = snap(p.y);
    const top = y - 10 - unit;
    // Just ahead of the car's nose (src/kartArt.ts: 26 long).
    rect(c, "#d6d7cc", x + 14, top, 2, 20 + 2 * unit);
    rect(c, "#d6d7cc", x - 2, top, 16, unit);
    rect(c, "#d6d7cc", x - 2, y + 10, 16, unit);
  }
  for (const pad of track.pads) paintPad(c, pad);
}

function paintCircuitSign(
  c: Ctx,
  p: Point,
  name: string,
  id: string,
  street: boolean,
) {
  const livery = circuitLivery(id);
  // Threshold the lettering once at bake time so the sign also uses solid
  // texels, including for names supplied by custom track files.
  const label = document.createElement("canvas");
  const ink = label.getContext("2d")!;
  const font = street ? "bold 16px monospace" : "bold 19px monospace";
  ink.font = font;
  label.width = Math.max(1, Math.ceil(ink.measureText(name).width) + 2);
  label.height = street ? 22 : 25;
  ink.font = font;
  ink.fillText(name, 1, street ? 16 : 19);
  const mask = ink.getImageData(0, 0, label.width, label.height).data;
  const letters = (colour: string, x: number, y: number) => {
    for (let ly = 0; ly < label.height; ly++)
      for (let lx = 0; lx < label.width; lx++)
        if (mask[(ly * label.width + lx) * 4 + 3] >= 128)
          rect(c, colour, x + lx, y + ly, 1, 1);
  };
  if (street) {
    const w = label.width + 38;
    rect(c, SHADOW, p.x + 4, p.y + 6, w, 30);
    rect(c, METAL.ink, p.x, p.y, w, 30);
    rect(c, METAL.steel, p.x + 1, p.y + 1, w - 2, 1);
    rect(c, livery.paint, p.x + 3, p.y + 4, 22, 21);
    stripes(c, p.x + 7, p.y + 12, livery.trim);
    rect(c, livery.paint, p.x + 27, p.y + 24, w - 30, 2);
    letters(METAL.cream, p.x + 30, p.y + 3);
    return;
  }
  // A big trackside board on two legs: a steel frame, the circuit's badge
  // and its name in cream over a livery underline.
  const w = label.width + 52,
    h = 36;
  softShadow(c, p.x, p.y, w, h, 5, 6);
  for (const lx of [18, w - 22]) {
    rect(c, "#4c5c5c", p.x + lx, p.y + h - 2, 4, 6);
    rect(c, METAL.rim, p.x + lx, p.y + h - 2, 1, 6);
  }
  slab(c, p.x, p.y, w, h, METAL.steel, "rgba(230, 238, 226, 0.5)");
  rect(c, METAL.ink, p.x + 2, p.y + 2, w - 4, h - 5);
  rect(c, "#2f4648", p.x + 2, p.y + 2, w - 4, 2);
  slab(c, p.x + 5, p.y + 5, 28, 25, livery.paint, "rgba(255,250,228,0.4)");
  stripes(c, p.x + 7, p.y + 12, livery.trim, 2);
  rect(c, livery.paint, p.x + 39, p.y + h - 9, w - 46, 3);
  rect(c, "rgba(255,250,228,0.3)", p.x + 39, p.y + h - 9, w - 46, 1);
  letters("rgba(10, 18, 18, 0.5)", p.x + 40, p.y + 5);
  letters(METAL.cream, p.x + 39, p.y + 4);
}

function paintGrass(c: Ctx, track: Track, random: Random) {
  const { width: W, height: H } = track.WORLD;
  rect(c, PARK.grass, 0, 0, W, H);
  // Broad patches of lighter and darker grass so the field is not flat.
  for (let i = 0; i < (W * H) / 45000; i++)
    blob(
      c,
      random() < 0.5 ? "#72874f" : "#6a7f48",
      random() * W,
      random() * H,
      50 + random() * 130,
      30 + random() * 90,
      random() * 6,
    );
  for (let i = 0; i < (W * H) / 85; i++)
    rect(
      c,
      pick(random, ["#748952", "#677e46", "#7a8d55"]),
      Math.floor(random() * W),
      Math.floor(random() * H),
      2,
      2,
    );
  // The odd clover flower.
  for (let i = 0; i < (W * H) / 9000; i++)
    rect(
      c,
      pick(random, ["#d9dcc4", "#e8d77a"]),
      Math.floor(random() * W),
      Math.floor(random() * H),
      1,
      1,
    );
}

/** Gravel traps on the outside of the sharper bends. */
function paintGravel(c: Ctx, track: Track, s: Shape, random: Random) {
  const h = track.ROAD / 2;
  for (const sign of [1, -1]) {
    const bends = s.runs(s.mask((i) => s.turn[i] * sign > 0.36, 70));
    for (const run of bends) {
      if (!run) continue;
      const side = -sign,
        inner = track.offsetLine(side * (h + 1)),
        outer = track.offsetLine(side * (h + WALL_GAP - 1));
      const total = s.length(run);
      const pts: Point[] = [];
      const [from, to] = run;
      for (let i = from; i <= to; i++) pts.push(inner[s.mod(i)]);
      for (let i = to; i >= from; i--) {
        const along =
          (track.lengths[s.mod(i)] -
            track.lengths[s.mod(from)] +
            track.totalLength) %
          track.totalLength;
        // Taper in and out so the trap has soft ends.
        const t = Math.min(1, along / 60, (total - along) / 60),
          k = t * t * (3 - 2 * t),
          a = inner[s.mod(i)],
          b = outer[s.mod(i)];
        pts.push({ x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k });
      }
      c.beginPath();
      pts.forEach((p, i) => (i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y)));
      c.closePath();
      c.fillStyle = PARK.gravel;
      c.fill();
      c.save();
      c.clip();
      speckle(c, random, boundsOf(pts), 5 * unit * unit, PARK.gravelDots, unit);
      c.restore();
    }
  }
}

/** Concrete walls along the whole lap. */
function paintWalls(c: Ctx, track: Track, street: boolean) {
  const h = track.ROAD / 2,
    w = street ? STREET : PARK;
  for (const side of [-1, 1]) {
    const a = side * (h + WALL_GAP),
      b = side * (h + WALL_GAP + 8);
    // Park walls cast a firmer shadow so they stand out from the grass.
    if (street)
      stroke(c, track, side * (h + WALL_GAP + 10), 4, "rgba(22, 34, 30, 0.22)");
    else stroke(c, track, side * (h + WALL_GAP + 11), 6, PARK_WALL_SHADOW);
    band(c, track, a, b, w.wall);
    stroke(c, track, side * (h + WALL_GAP + 1.5 * unit), 2, w.wallTop);
    // Joints between the concrete blocks.
    stroke(
      c,
      track,
      side * (h + WALL_GAP + 4),
      8,
      "rgba(40, 55, 50, 0.3)",
      null,
      [px(1), 24 - px(1)],
    );
    // The outlines sit just inside the wall, a whole art pixel wide.
    stroke(c, track, a + side * inset(), px(1), w.line);
    stroke(c, track, b - side * inset(), px(1), w.line);
  }
}

/** Easy mode's striped guard rails at the road edge. */
function paintRails(c: Ctx, track: Track) {
  const h = track.ROAD / 2;
  for (const side of [-1, 1]) {
    stroke(c, track, side * (h + 10), 4, "rgba(22, 34, 30, 0.22)");
    stroke(c, track, side * (h + 4), 8, RAIL[0]);
    stroke(c, track, side * (h + 4), 8, RAIL[1], null, [12, 12]);
    stroke(c, track, side * (h + inset()), px(1), "#40574e");
    stroke(c, track, side * (h + 8 - inset()), px(1), "#40574e");
  }
}

/** Which centreline points have kerbs: every bend, widened 45 px. */
const kerbMask = (s: Shape) => s.mask((i) => Math.abs(s.turn[i]) > 0.2, 45);
const kerbCache = new WeakMap<Track, boolean[]>();
/** Whether each centreline point has kerbs beside it (both sides, from the
 * road edge out to `KERB_WIDTH`), for the karts' kerb rumble. */
export function kerbPoints(track: Track) {
  let found = kerbCache.get(track);
  if (!found) kerbCache.set(track, (found = kerbMask(shape(track))));
  return found;
}
/** How far kerbs reach past the road edge, in world px. */
export const KERB_WIDTH = 8;

/** Red and white kerbs through every bend, on both sides. */
function paintKerbs(c: Ctx, track: Track, s: Shape) {
  const h = track.ROAD / 2;
  for (const run of s.runs(kerbMask(s)))
    for (const side of [-1, 1]) {
      // On the 2 px grid the kerb starts at the road edge, on a whole pixel.
      const at = side * (h + 2 + unit);
      stroke(c, track, at, 8, KERB[0], run);
      stroke(c, track, at, 8, KERB[1], run, [px(9), px(9)]);
      stroke(c, track, side * (h + 7), px(1), "rgba(30, 40, 40, 0.4)", run);
    }
}

/** Tyre walls (park) or plastic barrier blocks (street) on the outside of
 * the bends, in front of the concrete. */
function paintBarrierDressing(
  c: Ctx,
  track: Track,
  s: Shape,
  street: boolean,
  pinches: Pinch[] = [],
) {
  const h = track.ROAD / 2,
    base = h + WALL_GAP,
    { nearest } = track;
  let n = 0;
  for (const sign of [1, -1]) {
    for (const run of s.runs(s.mask((i) => s.turn[i] * sign > 0.3, 90))) {
      const side = -sign,
        colour = BELTS[n++ % BELTS.length];
      // Only where this stretch is the nearest road: never on top of another.
      const mine = (p: Point, d: number) => nearest(p).distance > d - 2;
      if (street) {
        let k = 0;
        walk(track.offsetLine(side * (base + 4)), run, 12, (p, angle) => {
          if (!mine(p, base + 4)) return;
          const panel = turnedPanel(c, p, angle);
          panel(SHADOW, -5, -3, 12, 9);
          panel(METAL.ink, -6, -5, 11, 10);
          panel(k++ % 2 ? METAL.cream : "#bd4c42", -6, -5, 10, 8);
          panel("rgba(255,255,255,0.3)", -5, -5, 8, 1);
        });
        continue;
      }
      // A tyre wall stops whole (shadow, tyres and belt) where it would run
      // into the shared median of a pinch.
      const mid = track.offsetLine(side * (base + 9));
      for (const part of unpinched(track, pinches, mid, run)) {
        stroke(c, track, side * (base + 9), 16, "rgba(22, 34, 30, 0.25)", part);
        const step = unit === 1 ? 7 : 8;
        for (const [d, first] of [
          [base + 12, step / 2],
          [base + 5, step],
        ])
          walk(
            track.offsetLine(side * d),
            part,
            step,
            (p) => {
              if (mine(p, d)) tyre(c, p.x, p.y);
            },
            first,
          );
        stroke(
          c,
          track,
          side * (base + unit),
          unit === 1 ? 3 : 4,
          colour,
          part,
        );
        stroke(
          c,
          track,
          side * (base + unit / 2),
          unit,
          "rgba(255, 255, 255, 0.35)",
          part,
        );
      }
    }
  }
}
/** One tyre of a tyre wall; on the 2 px grid a 4 x 4 pixel tyre with a
 * lit rim and a dark middle. */
function tyre(c: Ctx, x: number, y: number) {
  if (unit === 1) return drawTyre(c, x, y);
  x = snap(x);
  y = snap(y);
  rect(c, METAL.ink, x - 4, y - 2, 8, 4);
  rect(c, METAL.ink, x - 2, y - 4, 4, 8);
  rect(c, "#405053", x - 2, y - 2, 4, 4);
  rect(c, METAL.steel, x - 2, y - 2, 2, 2);
  rect(c, "#182829", x, y, 2, 2);
}
/** Two stretches of road that run close together, as the centreline
 * segments on either side of the gap between them. */
type Pinch = { a: number[]; b: number[] };
/** How far from both road edges the shared barrier of a pinch reaches. */
const PINCH_REACH = 50;
/** How far from both road edges a pinch's grass is repainted: far enough
 * for the rounded corner where the two verges part to meet the plain one. */
const GROUND_REACH = 72;

/** Where two different stretches of road come so close that their walls,
 * tyre walls and gravel would overlap (park circuits, ground level only). */
function findPinches(track: Track): Pinch[] {
  const { points, ROAD, layer } = track;
  const n = points.length,
    limit = ROAD + 2 * PINCH_REACH,
    apart = (i: number, j: number) => {
      const k = (((j - i) % n) + n) % n;
      return Math.min(k, n - k);
    };
  const partner = points.map((p, i) => {
    if (layer[i] !== LAYER.ground) return -1;
    let best = limit,
      found = -1;
    points.forEach((q, j) => {
      if (apart(i, j) < 40 || layer[j] !== LAYER.ground) return;
      const d = Math.hypot(q.x - p.x, q.y - p.y);
      if (d < best) {
        best = d;
        found = j;
      }
    });
    return found;
  });
  const span = (from: number, to: number) => {
    const out: number[] = [];
    for (let k = from - 10; k <= to + 10; k++) out.push(((k % n) + n) % n);
    return out;
  };
  const pinches: Pinch[] = [];
  const seen = new Set<number>();
  for (let i = 0; i < n; i++) {
    if (partner[i] < 0 || seen.has(i) || partner[(i - 1 + n) % n] >= 0)
      continue;
    let j = i;
    while (partner[(j + 1) % n] >= 0 && j - i < n) j++;
    const others = [];
    for (let k = i; k <= j; k++) {
      seen.add(k % n);
      others.push(partner[k % n]);
    }
    if (others.some((k) => seen.has(k))) continue;
    // The partner's points run the other way or the same way; take the
    // shortest index range that covers them all.
    const sorted = [...new Set(others)].sort((x, y) => x - y);
    let gapAt = 0,
      widest = -1;
    sorted.forEach((k, m) => {
      const next =
        sorted[(m + 1) % sorted.length] + (m + 1 === sorted.length ? n : 0);
      if (next - k > widest) {
        widest = next - k;
        gapAt = m;
      }
    });
    const from = sorted[(gapAt + 1) % sorted.length],
      to = sorted[gapAt] + (sorted[gapAt] < from ? n : 0);
    for (let k = from; k <= to; k++) seen.add(k % n);
    // Two legs of one hairpin are not a pinch: the inside of the bend
    // already has its own corner (see Track.offsetLine).
    if (Math.min(apart(j, from), apart(i, to)) < 30) continue;
    pinches.push({ a: span(i, j), b: span(from, to) });
  }
  return pinches;
}
/** Distance to a set of centreline segments, and the closest point. */
function reachTo(track: Track, segments: number[], p: Point) {
  const { points } = track,
    n = points.length;
  let best = Infinity,
    qx = 0,
    qy = 0,
    at = segments[0];
  for (const k of segments) {
    const a = points[k],
      b = points[(k + 1) % n];
    const dx = b.x - a.x,
      dy = b.y - a.y,
      t = Math.max(
        0,
        Math.min(
          1,
          ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1),
        ),
      );
    const x = a.x + t * dx,
      y = a.y + t * dy,
      d = (p.x - x) ** 2 + (p.y - y) ** 2;
    if (d < best) {
      best = d;
      qx = x;
      qy = y;
      at = k;
    }
  }
  return { d: Math.sqrt(best), x: qx, y: qy, at };
}
/** Whether a point lies in the gap of a pinch, within `reach` of both edges. */
function pinched(track: Track, pinches: Pinch[], p: Point, reach: number) {
  const h = track.ROAD / 2;
  return pinches.some(
    (q) =>
      reachTo(track, q.a, p).d < h + reach &&
      reachTo(track, q.b, p).d < h + reach,
  );
}
/** The parts of a run whose points on `line` are clear of every pinch. */
function unpinched(
  track: Track,
  pinches: Pinch[],
  line: Point[],
  whole: Run,
): Run[] {
  if (!pinches.length) return [whole];
  const n = line.length,
    run = whole ?? [0, n],
    parts: Run[] = [];
  let start = -1;
  for (let i = run[0]; i <= run[1]; i++) {
    const clear =
      i < run[1] && !pinched(track, pinches, line[((i % n) + n) % n], 70);
    if (clear && start < 0) start = i;
    if (!clear && start >= 0) {
      if (i - start > 2) parts.push([start, i]);
      start = -1;
    }
  }
  return parts;
}
/** The part of the map a pinch's median can touch, in whole pixels. */
function pinchBox(track: Track, pinch: Pinch) {
  const h = track.ROAD / 2,
    { WORLD } = track,
    box = boundsOf([...pinch.a, ...pinch.b].map((k) => track.points[k]));
  const x = Math.max(0, Math.floor(box.x - h - GROUND_REACH)),
    y = Math.max(0, Math.floor(box.y - h - GROUND_REACH));
  const right = Math.min(WORLD.width, box.x + box.w + h + GROUND_REACH),
    bottom = Math.min(WORLD.height, box.y + box.h + h + GROUND_REACH);
  return {
    x,
    y,
    w: Math.ceil(right) - x,
    h: Math.ceil(bottom) - y,
  };
}
const rgb = (hex: string) =>
  [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16));
/** Repaints the gap of each pinch as one piece of landscape: the two
 * roads' walls run together as one concrete median down the middle of the
 * gap and fork smoothly round a grass island as the roads part. Under it
 * is the ground as it was before any wall was painted (`ground`). The
 * physics walls are unchanged; only the picture is. */
function paintPinches(
  c: Ctx,
  track: Track,
  pinches: Pinch[],
  ground: ImageData[],
) {
  const h = track.ROAD / 2,
    edgeLine = WALL_GAP + 8 + 12;
  const wall = rgb(PARK.wall),
    top = rgb(PARK.wallTop),
    line = rgb(PARK.line),
    verge = rgb(PARK.verge),
    stripe = rgb(PARK.stripe),
    grassColour = rgb(PARK.grass),
    gravel = [PARK.gravel, ...PARK.gravelDots].map(rgb),
    n = track.points.length;
  // The mowing stripes, as in paintTrack: a segment is striped when both its
  // ends are.
  const mownPoint = (i: number) => Math.floor(track.lengths[i] / 44) % 2 === 1;
  const mown = (k: number) => mownPoint(k) && mownPoint((k + 1) % n);
  const near = (px: number[], list: number[][], tol: number) =>
    list.some(
      (q) =>
        Math.abs(q[0] - px[0]) +
          Math.abs(q[1] - px[1]) +
          Math.abs(q[2] - px[2]) <=
        tol,
    );
  pinches.forEach((pinch, index) => {
    const { x: x0, y: y0, w, h: H } = pinchBox(track, pinch),
      before = ground[index].data;
    const ea = new Float32Array(w * H),
      eb = new Float32Array(w * H),
      striped = new Uint8Array(w * H);
    ea.fill(Infinity);
    eb.fill(Infinity);
    // The middle of each road's wall, out from its edge: where it normally
    // stands, or on the centre of the gap once the gap is too narrow for
    // two, eased so the two walls meet in a smooth Y.
    const wallAt = (k: number) => {
      const gap = ea[k] + eb[k],
        a = WALL_GAP + 4,
        b = gap / 2,
        soft = 3;
      return -soft * Math.log(Math.exp(-a / soft) + Math.exp(-b / soft));
    };
    // Most of the box is far from one road or the other: rule out 8 px
    // blocks from their centres before measuring every pixel.
    const BLOCK = 8,
      slack = GROUND_REACH + 4 + BLOCK * 0.72,
      world = (v: number) => v + 0.5;
    const busy = (bx: number, by: number) => {
      const p = {
        x: world(x0 + bx + BLOCK / 2 - 0.5),
        y: world(y0 + by + BLOCK / 2 - 0.5),
      };
      return (
        reachTo(track, pinch.a, p).d - h < slack &&
        reachTo(track, pinch.b, p).d - h < slack
      );
    };
    for (let by = 0; by < H; by += BLOCK)
      for (let bx = 0; bx < w; bx += BLOCK) {
        if (!busy(bx, by)) continue;
        for (let y = by; y < Math.min(H, by + BLOCK); y++)
          for (let x = bx; x < Math.min(w, bx + BLOCK); x++) {
            const p = { x: world(x0 + x), y: world(y0 + y) },
              A = reachTo(track, pinch.a, p),
              k = y * w + x;
            if (A.d - h > GROUND_REACH + 4) continue;
            const B = reachTo(track, pinch.b, p);
            ea[k] = A.d - h;
            eb[k] = B.d - h;
            striped[k] = mown((A.d < B.d ? A : B).at) ? 1 : 0;
          }
      }
    const image = c.getImageData(x0, y0, w, H),
      data = image.data;
    const put = (k: number, colour: number[], alpha = 1) => {
      for (let ch = 0; ch < 3; ch++)
        data[k * 4 + ch] = Math.round(
          data[k * 4 + ch] * (1 - alpha) + colour[ch] * alpha,
        );
    };
    // Whether a pixel is the saved ground, or that ground under some of a
    // wall's shadow (the same share of the shadow colour in every channel).
    const shade = [22, 34, 30];
    const shadowOnly = (k: number, was: number[]) => {
      const share = [0, 1, 2].map((ch) =>
        was[ch] === shade[ch]
          ? 0
          : (was[ch] - data[k * 4 + ch]) / (was[ch] - shade[ch]),
      );
      return (
        share.every((v) => v >= -0.02 && v <= 0.4) &&
        Math.max(...share) - Math.min(...share) < 0.06
      );
    };
    for (let y = 0; y < H; y++)
      for (let x = 0; x < w; x++) {
        const k = y * w + x,
          a = ea[k],
          b = eb[k];
        if (a >= GROUND_REACH || b >= GROUND_REACH) continue;
        const was = [before[k * 4], before[k * 4 + 1], before[k * 4 + 2]];
        // Beside the roads (kerbs, edge lines) only grass that nothing but
        // a wall's shadow has been painted over since is redone.
        if (
          (Math.min(a, b) < 8 ||
            track.nearest({ x: world(x0 + x), y: world(y0 + y) }).distance <
              h + 8) &&
          !shadowOnly(k, was)
        )
          continue;
        // The ground as it was before the walls, with the two verges joined
        // into one: each pixel takes the mowing stripes of the nearer road,
        // so the two patterns only meet under the median, and where the
        // verges part their outer edge rounds off (a smooth minimum of the
        // two distances) instead of meeting in a sharp V.
        const soft = 8,
          joined = -soft * Math.log(Math.exp(-a / soft) + Math.exp(-b / soft)),
          own = Math.min(a, b);
        // The verge's outer line lies just inside it, as along the lap.
        let colour = was;
        if (!near(was, gravel, 60)) {
          if (joined <= edgeLine) colour = striped[k] ? stripe : verge;
          else if (own <= edgeLine + 1.5) colour = grassColour;
        }
        for (let ch = 0; ch < 3; ch++) data[k * 4 + ch] = colour[ch];
        if (joined <= edgeLine && joined > edgeLine - px(1))
          put(k, [40, 60, 40], 0.25);
        // The wall's shadow falls on the grass behind it, as along the lap.
        const from = own - wallAt(k);
        if (from > 4 && from <= 10) put(k, [22, 34, 30], 0.35);
        // The wall itself, in the same layers as along the lap (outline,
        // lit top on the road side, concrete, outline), with its edges
        // blended over a pixel like the walls drawn as bands. `depth` is
        // how far in from the face towards this pixel's road; where the
        // two walls run as one, each road sees its own half.
        const depth = from + 4,
          // Inside the other road's half too: no outline between them.
          shared = Math.max(a, b) - wallAt(k) + 4 <= 8,
          cover = Math.max(0, Math.min(1, Math.min(depth, 8 - depth) + 0.5));
        if (cover > 0 && own >= 8)
          put(
            k,
            depth < 2 || (depth > 6 && !shared)
              ? line
              : depth < 3.5
                ? top
                : wall,
            cover,
          );
      }
    c.putImageData(image, x0, y0);
  });
}
/** Zebra crossings painted across a street circuit. */
function paintCrossings(c: Ctx, track: Track) {
  const h = track.ROAD / 2;
  for (const at of CROSSINGS) {
    const s = track.startDistance + at,
      a = track.atDistance(s - 5),
      b = track.atDistance(s + 5);
    c.save();
    c.translate((a.x + b.x) / 2, (a.y + b.y) / 2);
    c.rotate(Math.atan2(b.y - a.y, b.x - a.x));
    for (let y = -h + 9; y < h - 12; y += 14)
      rect(c, "rgba(220, 221, 210, 0.85)", -12, y, 24, 7);
    c.restore();
  }
}

/** Things beside the road: sponsor boards on the straights, marshal posts
 * at the bends (park), or fences, street lamps and palms (street). */
function paintTrackside(
  c: Ctx,
  track: Track,
  s: Shape,
  street: boolean,
  easy: boolean,
  reserved: Box[],
) {
  const { ROAD, nearest, layer, lengths, offsetLine } = track;
  const h = ROAD / 2,
    wallOut = h + WALL_GAP + 8;
  const free = (p: Point, d: number, r: number) =>
    nearest(p).distance > d - 2 &&
    !reserved.some(
      (b) =>
        p.x > b.x - r &&
        p.x < b.x + b.w + r &&
        p.y > b.y - r &&
        p.y < b.y + b.h + r,
    );
  const ground = (i: number) => layer[s.mod(i)] === LAYER.ground;
  const straights = s
    .runs(s.mask((i) => Math.abs(s.turn[i]) < 0.05, 0))
    .filter((r) => s.length(r) > 240);

  if (street && !easy)
    for (const side of [-1, 1]) {
      // Catch fencing on posts behind the walls.
      stroke(c, track, side * (wallOut + 4), 1, "rgba(70, 80, 80, 0.55)");
      stroke(c, track, side * (wallOut + 4), 3, "#4d5352", null, [2, 14]);
    }

  // Sponsor boards in threes along the straights, alternating sides.
  const boards: Point[] = [];
  let group = 0;
  for (const run of straights) {
    const startAt = lengths[s.mod(run ? run[0] : 0)],
      total = s.length(run),
      d = wallOut + (street ? 12 : 8);
    const pitch = street ? 38 : 62,
      reach = street ? 18 : 29;
    for (let along = 90; along < total - 140; along += 330) {
      const side = group++ % 2 ? 1 : -1,
        livery = circuitLivery(track.id);
      for (let k = 0; k < 3; k++) {
        const at = startAt + along + k * pitch;
        if (!ground(track.segmentAt(at))) continue;
        const centre = track.atDistance(at),
          heading = s.heading(at),
          p = {
            x: centre.x - Math.sin(heading) * side * d,
            y: centre.y + Math.cos(heading) * side * d,
          };
        // Both ends too: near a corner the middle can be clear while an
        // end swings over the wall.
        const ends = [-reach, reach].map((k) => ({
          x: p.x + Math.cos(heading) * k,
          y: p.y + Math.sin(heading) * k,
        }));
        if (
          free(p, d, reach) &&
          ends.every((e) => nearest(e).distance > d - 5)
        ) {
          if (street) board(c, p, heading, livery);
          else hoarding(c, p, heading, livery, side);
          boards.push(p);
        }
      }
    }
  }

  if (street) {
    // Lamps mark the straights with the shopfront pavement open behind them.
    for (const run of straights) {
      const [from] = run ?? [0];
      const startAt = lengths[s.mod(from)],
        total = s.length(run);
      for (let along = 110; along < total - 30; along += 140) {
        const at = startAt + along,
          i = track.segmentAt(at);
        if (!ground(i)) continue;
        const centre = track.atDistance(at),
          heading = s.heading(at);
        for (const side of [-1, 1]) {
          const d = wallOut + 9,
            normal = {
              x: -Math.sin(heading) * side,
              y: Math.cos(heading) * side,
            },
            p = { x: centre.x + normal.x * d, y: centre.y + normal.y * d };
          if (
            free(p, d, 10) &&
            !boards.some((b) => Math.hypot(b.x - p.x, b.y - p.y) < 20)
          )
            streetLamp(c, p, { x: -normal.x, y: -normal.y });
        }
      }
    }
    return;
  }

  // Marshal posts on the outside at the end of each bigger bend.
  for (const sign of [1, -1])
    for (const run of s.runs(s.mask((i) => s.turn[i] * sign > 0.36, 70))) {
      if (!run) continue;
      const i = s.mod(run[1]);
      if (!ground(i)) continue;
      // The whole hut (apron, roof and flag) has to stand clear of the tyre
      // wall, which reaches about 10 px behind the concrete; step it out
      // from the road until it does.
      const clear = (p: Point) => {
        for (let fx = -22; fx <= 34; fx += 4)
          for (let fy = -23; fy <= 20; fy += 4)
            if (nearest({ x: p.x + fx, y: p.y + fy }).distance < wallOut + 14)
              return false;
        return true;
      };
      for (let d = wallOut + 30; d <= wallOut + 74; d += 4) {
        const p = offsetLine(-sign * d)[i];
        if (!clear(p)) continue;
        if (free(p, d, 30)) {
          marshalPost(c, p, circuitLivery(track.id));
          reserved.push({ x: p.x - 24, y: p.y - 24, w: 58, h: 48 });
        }
        break;
      }
    }
}
function board(c: Ctx, p: Point, angle: number, livery: Livery) {
  const panel = turnedPanel(c, p, angle);
  panel(SHADOW, -15, 0, 32, 6);
  panel(METAL.steel, -13, 0, 3, 5);
  panel(METAL.steel, 10, 0, 3, 5);
  panel(METAL.ink, -17, -5, 34, 8);
  panel(livery.paint, -16, -4, 32, 6);
  for (let row = 0; row < 4; row++) {
    panel(livery.trim, -10 - row, -3 + row, 3, 1);
    panel(livery.trim, -5 - row, -3 + row, 3, 1);
  }
  panel(METAL.cream, 2, -3, 11, 1);
  panel(METAL.cream, 2, -1, 7, 1);
}
function streetLamp(c: Ctx, p: Point, toRoad: Point) {
  const x = Math.round(p.x),
    y = Math.round(p.y),
    hx = Math.round(p.x + toRoad.x * 9),
    hy = Math.round(p.y + toRoad.y * 9);
  disc(c, "rgba(246, 233, 168, 0.13)", hx + toRoad.x * 3, hy + toRoad.y * 3, 9);
  pixelLine(c, SHADOW, x + 2, y + 3, hx + 2, hy + 3);
  rect(c, SHADOW, x, y + 1, 4, 4);
  rect(c, "#2e3436", x - 1, y - 1, 4, 4);
  rect(c, "#6d7573", x, y, 2, 2);
  pixelLine(c, "#5a6262", x, y, hx, hy);
  rect(c, "#3d4545", hx - 2, hy - 2, 5, 4);
  rect(c, "#f6e9a8", hx - 1, hy - 1, 3, 2);
}
/** A park circuit's hoarding: a long livery board on two legs, its face
 * turned to the road. */
function hoarding(
  c: Ctx,
  p: Point,
  angle: number,
  livery: Livery,
  side: number,
) {
  // Local +y points away from the road, whichever side the board is on;
  // the shadow is cast in world space, down and to the right.
  const turned = turnedPanel(c, p, angle),
    shadow = turnedPanel(c, { x: p.x + 4, y: p.y + 5 }, angle);
  const flip =
    (draw: typeof turned) =>
    (colour: string, x: number, y: number, w: number, h: number) =>
      draw(colour, x, side > 0 ? y : -y - h, w, h);
  const panel = flip(turned),
    cast = flip(shadow);
  cast(SHADE.fringe, -28, -7, 56, 11);
  cast(SHADE.core, -27, -6, 54, 9);
  for (const lx of [-19, 16]) {
    panel("#4c5c5c", lx, 0, 3, 7);
    panel(METAL.rim, lx, 0, 1, 7);
  }
  panel(METAL.ink, -27, -6, 54, 9);
  panel(livery.paint, -26, -5, 52, 6);
  panel("rgba(255, 250, 228, 0.35)", -26, -5, 52, 1);
  panel("rgba(30, 34, 30, 0.22)", -26, 0, 52, 1);
  for (let row = 0; row < 5; row++) {
    panel(livery.trim, -19 - row, -5 + row, 3, 1);
    panel(livery.trim, -13 - row, -5 + row, 3, 1);
  }
  panel(METAL.cream, -4, -4, 24, 2);
  panel(METAL.cream, -4, -1, 15, 1);
  panel(METAL.rim, -27, -7, 54, 1);
}
/** A marshal's hut: a pitched roof in the circuit livery over a glazed
 * front, on a concrete apron with a flag pole and an extinguisher. */
function marshalPost(c: Ctx, p: Point, livery: Livery) {
  const x = Math.round(p.x) - 18,
    y = Math.round(p.y) - 14;
  slab(c, x - 4, y - 4, 46, 38, "#b9b6a0", "rgba(255,250,228,0.4)");
  for (let k = 0; k < 40; k++)
    rect(
      c,
      k % 2 ? "#aeab95" : "#c4c1aa",
      x - 2 + ((k * 37) % 42),
      y - 2 + ((k * 23) % 34),
      2,
      1,
    );
  softShadow(c, x, y, 34, 26, 4, 5);
  // The front wall with its window, under the eave.
  rect(c, "#d9d6bf", x + 1, y + 17, 32, 9);
  rect(c, "#3f5a5f", x + 4, y + 19, 26, 5);
  rect(c, "#8db0b0", x + 5, y + 19, 9, 1);
  rect(c, "#8db0b0", x + 5, y + 20, 1, 3);
  rect(c, "#b6b3a0", x + 1, y + 25, 32, 1);
  // The roof: a lit near slope, a shaded far slope and a cream ridge.
  rect(c, livery.shade, x - 1, y, 36, 8);
  rect(c, livery.paint, x - 1, y + 8, 36, 10);
  rect(c, "rgba(255, 248, 226, 0.22)", x - 1, y + 8, 36, 2);
  rect(c, "rgba(30, 34, 30, 0.18)", x - 1, y + 16, 36, 2);
  rect(c, METAL.cream, x - 1, y + 7, 36, 2);
  for (let k = 3; k < 34; k += 5) {
    rect(c, "rgba(30, 34, 30, 0.12)", x + k, y, 1, 7);
    rect(c, "rgba(30, 34, 30, 0.12)", x + k, y + 9, 1, 8);
  }
  stripes(c, x + 13, y + 10, livery.trim);
  // A flag pole at the corner and a red extinguisher by the door.
  rect(c, SHADE.core, x + 39, y - 4, 2, 30);
  rect(c, "#7f8f86", x + 37, y - 7, 2, 32);
  rect(c, METAL.rim, x + 37, y - 7, 1, 32);
  pixelPolygon(c, "#4f9161", [
    { x: x + 39, y: y - 7 },
    { x: x + 46, y: y - 9 },
    { x: x + 52, y: y - 7 },
    { x: x + 51, y: y + 1 },
    { x: x + 45, y: y - 1 },
    { x: x + 39, y: y + 1 },
  ]);
  pixelPolygon(c, "rgba(255,250,228,0.28)", [
    { x: x + 39, y: y - 7 },
    { x: x + 46, y: y - 9 },
    { x: x + 46, y: y - 6 },
    { x: x + 39, y: y - 4 },
  ]);
  rect(c, "#bd4c42", x - 2, y + 27, 4, 5);
  rect(c, "#e58a7d", x - 2, y + 27, 1, 3);
}

function paintPad(c: Ctx, pad: Pad) {
  c.save();
  c.translate(pad.x, pad.y);
  c.rotate(pad.angle);
  rect(
    c,
    "#1f2a2a",
    -PAD.length / 2 - 2,
    -PAD.width / 2 - 2,
    PAD.length + 4,
    PAD.width + 4,
  );
  rect(c, "#e3c66a", -PAD.length / 2, -PAD.width / 2, PAD.length, PAD.width);
  rect(
    c,
    "#2c3638",
    -PAD.length / 2 + 2,
    -PAD.width / 2 + 2,
    PAD.length - 4,
    PAD.width - 4,
  );
  c.restore();
  for (const along of CHEVRONS) {
    c.beginPath();
    chevron(pad, along).forEach((p, i) =>
      i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y),
    );
    c.closePath();
    c.fillStyle = "#a88f3e";
    c.fill();
  }
}

/** A grandstand seen from above, facing the nearest road: a roof over the
 * back rows and a crowd in the seats in front. */
function paintGrandstand(
  c: Ctx,
  track: Track,
  g: { x: number; y: number; width: number; height: number },
  random: Random,
) {
  rect(c, SHADOW, g.x + 6, g.y + 7, g.width, g.height);
  const cx = Math.round(g.x + g.width / 2),
    cy = Math.round(g.y + g.height / 2),
    to = track.nearest({ x: cx, y: cy }).point,
    dx = to.x - cx,
    dy = to.y - cy;
  // Turn so the seats (local +y) face the road.
  const turn =
    Math.abs(dx) > Math.abs(dy)
      ? dx > 0
        ? -Math.PI / 2
        : Math.PI / 2
      : dy > 0
        ? 0
        : Math.PI;
  const across = turn % Math.PI === 0,
    W = across ? g.width : g.height,
    D = across ? g.height : g.width,
    x0 = -Math.floor(W / 2),
    y0 = -Math.floor(D / 2),
    roof = Math.round(D * 0.43);
  c.save();
  c.translate(cx, cy);
  c.rotate(turn);
  if (track.theme === "street") {
    // Pedestrian frontage closes the side streets where they meet the stand.
    rect(c, "#928e7e", x0 - 3, y0 - 12, W + 6, 14);
    rect(c, "#cbc3ac", x0 - 2, y0 - 11, W + 4, 12);
    for (let x = x0 + 9; x < x0 + W - 8; x += 14) {
      rect(c, METAL.steel, x, y0 - 11, 2, 3);
      rect(c, METAL.cream, x, y0 - 11, 2, 1);
    }
  }
  const livery = circuitLivery(track.id);
  const bays = Math.max(1, Math.round(W / 78));
  rect(c, "#8c9c8d", x0, y0 + 3, W, D - 3);
  for (let bay = 0; bay < bays; bay++) {
    const x = x0 + Math.round((W * bay) / bays);
    const end = x0 + Math.round((W * (bay + 1)) / bays);
    const w = end - x,
      mid = x + Math.floor(w / 2);
    const lip = y0 + roof + (bay % 3 === 1 ? 4 : 0);
    // A sunlit tread, shaded riser and empty seats amongst groups of fans.
    for (let y = y0 + roof; y + 9 <= y0 + D - 4; y += 11) {
      rect(c, "#b5baaa", x + 7, y, w - 9, 9);
      rect(c, "#788b80", x + 7, y + 9, w - 9, 2);
      for (let sx = x + 9; sx + 7 < end - 2; sx += 10) {
        rect(c, bay % 3 === 1 ? livery.paint : "#6d8a81", sx, y + 1, 7, 5);
        if (random() < 0.76)
          spectator(c, sx, y, pick(random, CROWD), pick(random, HEADS));
      }
    }
    rect(c, "#c1c1af", x, y0 + roof, 6, D - roof);
    for (let y = y0 + roof + 2; y < y0 + D - 1; y += 4)
      rect(c, "#909b8e", x + 1, y, 5, 1);

    // Each folded canopy slopes into its neighbour's gutter. The eave
    // projects farther at the mast and pulls back at both end fixings.
    const apex = { x: mid - 6, y: y0 + 2 };
    const left = { x, y: y0 + 7 },
      right = { x: end, y: y0 + 7 };
    const eaveL = { x, y: lip - 7 },
      eaveR = { x: end, y: lip - 7 };
    const peak = { x: mid, y: lip };
    pixelPolygon(c, "#a7b9ad", [apex, right, eaveR, peak]);
    pixelPolygon(c, "#d9ddca", [left, apex, peak, eaveL]);
    pixelPolygon(c, "#c3cdbc", [apex, eaveR, peak]);
    pixelLine(c, "#e9e7d1", apex.x, apex.y, peak.x, peak.y - 2);
    for (const e of [eaveL, eaveR]) {
      pixelLine(c, "rgba(57,75,71,0.23)", e.x, e.y + 4, mid, lip + 4, 2);
      pixelLine(c, livery.paint, e.x, e.y, mid, lip, 3);
    }
    if (bay % 2 === 0 && w > 30) {
      rect(c, livery.paint, x + 8, y0 + 11, 19, 9);
      stripes(c, x + 11, y0 + 13, livery.trim);
    }
    rect(c, "#b1beb1", mid - 7, y0, 3, 6);
    rect(c, METAL.cream, mid - 7, y0, 2, 2);
  }
  rect(c, "#dde0ce", x0, y0 + D - 3, W, 2);
  for (let x = x0 + 8; x < x0 + W - 2; x += 16)
    rect(c, "#98a59b", x, y0 + D - 4, 2, 4);
  c.restore();
}

/** Woods, copses and lone trees on the grass, kept clear of the road and
 * of anything built. */
function paintTrees(c: Ctx, track: Track, random: Random, reserved: Box[]) {
  const { WORLD, nearest, ROAD } = track;
  const h = ROAD / 2;
  const ok = (x: number, y: number, r: number) =>
    x > r &&
    y > r &&
    x < WORLD.width - r &&
    y < WORLD.height - r &&
    nearest({ x, y }).distance > h + WALL_GAP + 30 + r &&
    !reserved.some(
      (b) =>
        x > b.x - r - 3 &&
        x < b.x + b.w + r + 3 &&
        y > b.y - r - 3 &&
        y < b.y + b.h + r + 3,
    );
  type Plant = {
    x: number;
    y: number;
    r: number;
    kind: "leaf" | "pine" | "autumn" | "blossom" | "bush";
  };
  const plants: Plant[] = [];
  const area = WORLD.width * WORLD.height;
  const gauss = () => random() + random() + random() - 1.5;
  for (let k = 0; k < area / 42000; k++) {
    let x = 0,
      y = 0,
      found = false;
    for (let tries = 0; tries < 25 && !found; tries++) {
      x = random() * WORLD.width;
      y = random() * WORLD.height;
      found = ok(x, y, 10);
    }
    if (!found) continue;
    const roll = random(),
      kind: Plant["kind"] =
        roll < 0.3
          ? "pine"
          : roll < 0.4
            ? "autumn"
            : roll < 0.46
              ? "blossom"
              : "leaf",
      n = 2 + Math.floor(random() * 7),
      spread = 24 + random() * 36;
    for (let j = 0; j < n; j++) {
      const r = kind === "pine" ? 11 + random() * 6 : 14 + random() * 7,
        tx = x + gauss() * spread * 1.4,
        ty = y + gauss() * spread;
      if (ok(tx, ty, r * 1.45))
        plants.push({ x: tx, y: ty, r, kind: random() < 0.15 ? "leaf" : kind });
    }
    for (let j = 0; j < n / 2; j++) {
      const a = random() * Math.PI * 2,
        bx = x + Math.cos(a) * (spread + 8),
        by = y + Math.sin(a) * (spread + 6);
      if (ok(bx, by, 8))
        plants.push({ x: bx, y: by, r: 4 + random() * 3, kind: "bush" });
    }
  }
  // Shrubs and the odd small tree along the edges of built lots, so yards,
  // stands and car parks sit in the planting instead of on bare grass.
  for (const b of reserved) {
    if (b.w * b.h < 6000) continue;
    const round = 2 * (b.w + b.h);
    for (let t = random() * 12; t < round; t += 14 + random() * 16) {
      if (random() < 0.4) continue;
      const tree = random() < 0.2,
        r = tree ? 11 + random() * 3 : 4 + random() * 2.5,
        out = r + 5 + random() * 5;
      const [x, y] =
        t < b.w
          ? [b.x + t, b.y - out]
          : t < b.w + b.h
            ? [b.x + b.w + out, b.y + t - b.w]
            : t < 2 * b.w + b.h
              ? [b.x + 2 * b.w + b.h - t, b.y + b.h + out]
              : [b.x - out, b.y + round - t];
      if (ok(x, y, r))
        plants.push({
          x,
          y,
          r,
          kind: tree ? (random() < 0.2 ? "autumn" : "leaf") : "bush",
        });
    }
  }
  for (let k = 0; k < area / 90000; k++) {
    const x = random() * WORLD.width,
      y = random() * WORLD.height,
      r = 16 + random() * 6;
    if (ok(x, y, r * 1.45)) plants.push({ x, y, r, kind: "leaf" });
  }
  plants.sort((a, b) => a.y - b.y);
  for (const p of plants) {
    if (p.kind === "bush") drawBush(c, p.x, p.y, p.r);
    else if (p.kind === "pine") drawPine(c, p.x, p.y, p.r, random);
    else
      drawTree(
        c,
        p.x,
        p.y,
        p.r,
        random,
        p.kind === "autumn" ? AUTUMN : p.kind === "blossom" ? BLOSSOM : LEAVES,
      );
  }
}

/** The bridge deck's shadow on the road underneath. */
function paintBridgeShadow(c: Ctx, track: Track, easy: boolean) {
  const { bridge, ROAD, atDistance } = track;
  if (!bridge) return;
  const half = deckReach(track),
    width = ROAD + 2 * ((easy ? 0 : WALL_GAP) + 14);
  c.save();
  c.translate(7, 9);
  c.globalAlpha = 0.3;
  c.beginPath();
  for (let d = -half; d <= half; d += 10) {
    const p = atDistance(bridge.over + d);
    d === -half ? c.moveTo(p.x, p.y) : c.lineTo(p.x, p.y);
  }
  c.lineWidth = width;
  c.lineCap = "butt";
  c.strokeStyle = "#101c1a";
  c.stroke();
  c.restore();
}

/** The bridge deck: the stretch of road on top, with parapets, painted on
 * a canvas already translated to world coordinates. */
export function paintDeck(c: Ctx, track: Track, easy: boolean) {
  if (!track.bridge) return;
  if (track.theme === "street") paintDeckOn(c, track, easy);
  else chunky(() => paintDeckOn(c, track, easy));
}
function paintDeckOn(c: Ctx, track: Track, easy: boolean) {
  const { bridge, ROAD, segmentAt, points } = track;
  if (!bridge) return;
  const h = ROAD / 2,
    gap = easy ? 0 : WALL_GAP,
    half = deckReach(track),
    from = segmentAt(bridge.over - half),
    to0 = segmentAt(bridge.over + half) + 1,
    to = to0 < from ? to0 + points.length : to0,
    run: Run = [from, to],
    slab = h + gap + 14;
  band(c, track, -slab, slab, "#7f8a84", run);
  band(c, track, -(slab - 2), slab - 2, "#98a29b", run);
  band(c, track, -(h + gap), h + gap, "#848e88", run);
  for (const side of [-1, 1]) {
    if (easy) {
      stroke(c, track, side * (h + 4), 8, RAIL[0], run);
      stroke(c, track, side * (h + 4), 8, RAIL[1], run, [12, 12]);
    } else {
      band(c, track, side * (h + gap), side * (h + gap + 8), STREET.wall, run);
      stroke(c, track, side * (h + gap + 1.5 * unit), 2, STREET.wallTop, run);
      stroke(c, track, side * (h + gap + 4), 8, "rgba(40, 55, 50, 0.25)", run, [
        px(1),
        16 - px(1),
      ]);
    }
    stroke(c, track, side * (h + gap + inset()), px(1), "#3e524a", run);
    stroke(c, track, side * (h + gap + 8 - inset()), px(1), "#3e524a", run);
    stroke(c, track, side * (slab - inset()), px(1), "#3e4a46", run);
  }
  band(c, track, -h, h, "#4a5252", run);
  for (const side of [-1, 1])
    stroke(
      c,
      track,
      side * (h - 3 - unit),
      2,
      "rgba(226, 224, 205, 0.75)",
      run,
    );
  stroke(c, track, 0, px(1), "#939887", run, [px(12), px(22)]);
  // Expansion joints across each end.
  for (const i of [from, to]) {
    const a = track.offsetLine(-slab)[i % points.length],
      b = track.offsetLine(slab)[i % points.length];
    c.beginPath();
    c.moveTo(a.x, a.y);
    c.lineTo(b.x, b.y);
    c.lineWidth = px(3);
    c.strokeStyle = "#2f3836";
    c.stroke();
  }
}

/** Valencia’s street network, public squares and attached commercial blocks. */
function paintCity(c: Ctx, track: Track, random: Random, reserved: Box[]) {
  const { WORLD, ROAD } = track;
  const pavement = "#bcb8a7";
  rect(c, pavement, 0, 0, WORLD.width, WORLD.height);
  speckle(c, random, { x: 0, y: 0, w: WORLD.width, h: WORLD.height }, 110, [
    "#b7b6a9",
    "#c0bcae",
  ]);
  // The boulevard pavement and the side-street sidewalks run underneath
  // adjoining façades, leaving planted islands where neither street reaches.
  const boulevard = ROAD / 2 + WALL_GAP + 115;
  band(c, track, -boulevard, boulevard, pavement);
  // Side streets lead to actual junctions on the lap. Their frontages share
  // the same layout rules as the racing street, with narrower pavements.
  const streets = [
    [
      [0, 520],
      [520, 520],
      [865, 830],
      [865, 1478],
    ],
    [
      [0, 1060],
      [440, 1060],
      [790, 1170],
      [1420, 1170],
      [1950, 1478],
      [1950, 1760],
    ],
    [
      [520, -30],
      [520, 520],
      [1170, 560],
    ],
    [
      [0, 180],
      [520, 180],
      [920, 280],
      [1280, 414],
    ],
    [
      [920, 280],
      [920, -20],
    ],
    [
      [1390, 747],
      [1510, 540],
      [1820, 515],
    ],
    [
      [1780, -20],
      [1780, 246],
    ],
    [
      [2194, 1014],
      [2400, 1014],
      [2674, 790],
    ],
    [
      [2400, 1014],
      [2430, 1230],
    ],
    [
      [2930, 1014],
      [3260, 1060],
    ],
    [
      [2505, 318],
      [2600, 120],
      [3260, 120],
    ],
    [
      [1240, 1478],
      [1240, 1740],
    ],
  ];
  for (const [width, colour] of [
    [142, pavement],
    [36, "#a7a797"],
    [25, "#93968c"],
    [23, "#747b76"],
  ] as const) {
    if (width === 36) {
      // One uninterrupted run of limestone flags serves the whole shop row.
      for (let y = 0; y < WORLD.height; y += 18) {
        rect(c, "#b2afa1", 0, y, WORLD.width, 1);
        for (let x = y % 36 ? 14 : 0; x < WORLD.width; x += 29)
          rect(c, "#b4b1a3", x, y, 1, 18);
      }
    }
    c.strokeStyle = colour;
    c.lineWidth = width;
    c.lineJoin = "round";
    for (const street of streets) {
      c.beginPath();
      street.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
      c.stroke();
    }
  }
  c.save();
  c.lineWidth = 1;
  c.strokeStyle = "#bbc0b0";
  c.setLineDash([8, 14]);
  for (const street of streets) {
    c.beginPath();
    street.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
    c.stroke();
  }
  c.restore();
  // Cut the circuit, secondary streets and public squares out of a common
  // roof footprint. Fronts on a bend follow the same curve as its pavement.
  const land = document.createElement("canvas");
  land.width = Math.ceil(WORLD.width / 2);
  land.height = Math.ceil(WORLD.height / 2);
  const mask = land.getContext("2d", { willReadFrequently: true })!;
  mask.scale(0.5, 0.5);
  rect(mask, "#fff", 0, 0, WORLD.width, WORLD.height);
  mask.globalCompositeOperation = "destination-out";
  const clear = ROAD / 2 + WALL_GAP + 90;
  mask.lineCap = "round";
  mask.lineJoin = "round";
  mask.lineWidth = clear * 2;
  mask.beginPath();
  track.points.forEach((p, i) =>
    i ? mask.lineTo(p.x, p.y) : mask.moveTo(p.x, p.y),
  );
  mask.closePath();
  mask.stroke();
  mask.lineWidth = 77;
  for (const street of streets) {
    mask.beginPath();
    street.forEach(([x, y], i) => (i ? mask.lineTo(x, y) : mask.moveTo(x, y)));
    mask.stroke();
  }
  for (const b of reserved)
    rect(mask, "#fff", b.x - 14, b.y - 24, b.w + 28, b.h + 40);
  const squares = [
    { x: 1324, y: 515, w: 116, h: 62, paint: park },
    { x: 2324, y: 820, w: 118, h: 78, paint: plaza },
    { x: 640, y: 314, w: 130, h: 100, paint: courtyard },
    { x: 260, y: 654, w: 126, h: 90, paint: carPark },
    { x: 45, y: 36, w: 90, h: 68, paint: building },
  ];
  for (const b of squares) {
    rect(mask, "#fff", b.x - 10, b.y - 26, b.w + 20, b.h + 36);
    b.paint(c, b.x, b.y, b.w, b.h, random);
  }
  drawCityBlocks(c, mask, random);
}

function building(
  c: Ctx,
  x: number,
  y: number,
  w: number,
  h: number,
  random: Random,
) {
  const height = 4 + Math.floor(random() * 9);
  rect(c, "rgba(22, 30, 30, 0.38)", x + height * 0.6, y + height, w, h);
  if (random() < 0.4) {
    // A pitched roof of clay tiles, half in shade.
    const colour = pick(random, TILES),
      wide = w > h;
    rect(c, colour, x, y, w, h);
    if (wide)
      for (let ty = y + 2; ty < y + h; ty += 3)
        rect(c, "rgba(90, 40, 25, 0.25)", x, ty, w, 1);
    else
      for (let tx = x + 2; tx < x + w; tx += 3)
        rect(c, "rgba(90, 40, 25, 0.25)", tx, y, 1, h);
    if (wide) rect(c, "rgba(0, 0, 0, 0.15)", x, y + h / 2, w, h / 2);
    else rect(c, "rgba(0, 0, 0, 0.15)", x + w / 2, y, w / 2, h);
    if (wide) rect(c, "#d9896a", x, y + Math.floor(h / 2) - 1, w, 1);
    else rect(c, "#d9896a", x + Math.floor(w / 2) - 1, y, 1, h);
    rect(c, "rgba(0, 0, 0, 0.3)", x, y, w, 1);
    rect(c, "rgba(0, 0, 0, 0.3)", x, y + h - 1, w, 1);
    // Canvas shop awnings on the street-facing eave.
    for (let ax = x + 6; ax + 19 < x + w; ax += 29) {
      rect(c, SHADOW, ax + 2, y + h - 3, 19, 5);
      rect(c, METAL.ink, ax, y + h - 6, 19, 6);
      rect(c, "#b65e49", ax + 1, y + h - 5, 17, 4);
      for (let k = 2; k < 16; k += 6)
        rect(c, METAL.cream, ax + k, y + h - 5, 3, 4);
    }
    return;
  }
  // A flat roof: parapet, gravel and plant.
  const colour = pick(random, ROOFS);
  rect(c, "#5e6461", x, y, w, h);
  rect(c, "#e2ded2", x + 1, y + 1, w - 2, h - 2);
  rect(c, colour, x + 3, y + 3, w - 6, h - 6);
  for (let i = 0; i < (w * h) / 40; i++)
    rect(
      c,
      "rgba(0, 0, 0, 0.06)",
      x + 3 + random() * (w - 6),
      y + 3 + random() * (h - 6),
      1,
      1,
    );
  const spot = (sw: number, sh: number) => ({
    x: Math.round(x + 6 + random() * Math.max(1, w - 12 - sw)),
    y: Math.round(y + 6 + random() * Math.max(1, h - 12 - sh)),
  });
  if (random() < 0.35 && w > 40 && h > 30) {
    // Solar panels.
    const p = spot(Math.min(36, w - 16), 14);
    for (let px = 0; px < Math.min(36, w - 16); px += 7) {
      rect(c, "rgba(0, 0, 0, 0.25)", p.x + px + 1, p.y + 1, 6, 13);
      rect(c, "#3f5a78", p.x + px, p.y, 6, 13);
      rect(c, "#6f8fae", p.x + px, p.y, 6, 1);
    }
  }
  const stair = spot(11, 9);
  rect(c, "rgba(0, 0, 0, 0.25)", stair.x + 2, stair.y + 3, 11, 9);
  rect(c, "#c9c4b6", stair.x, stair.y, 11, 9);
  rect(c, "#a8a396", stair.x, stair.y + 6, 11, 3);
  for (let i = 0; i < 1 + Math.floor(random() * 3); i++) {
    const u = spot(7, 6);
    rect(c, "rgba(0, 0, 0, 0.25)", u.x + 1, u.y + 2, 7, 6);
    rect(c, "#c9ccc6", u.x, u.y, 7, 6);
    disc(c, "#6d7573", u.x + 3.5, u.y + 3, 2);
  }
  if (random() < 0.3) {
    const t = spot(10, 10);
    disc(c, "rgba(0, 0, 0, 0.25)", t.x + 6, t.y + 7, 5);
    disc(c, "#b9bdb6", t.x + 5, t.y + 5, 5);
    disc(c, "#d5d8d1", t.x + 4, t.y + 4, 3);
  }
}

/** A city block built round a garden courtyard, corners cut off. */
function courtyard(
  c: Ctx,
  x: number,
  y: number,
  w: number,
  h: number,
  random: Random,
) {
  const depth = 30,
    cut = 16,
    colour = random() < 0.5 ? pick(random, TILES) : pick(random, ROOFS);
  const shell = (colour: string, dx: number, dy: number, inset: number) => {
    const left = x + dx + inset,
      top = y + dy + inset;
    const right = x + dx + w - inset,
      bottom = y + dy + h - inset;
    pixelPolygon(c, colour, [
      { x: left + cut, y: top },
      { x: right - cut, y: top },
      { x: right, y: top + cut },
      { x: right, y: bottom - cut },
      { x: right - cut, y: bottom },
      { x: left + cut, y: bottom },
      { x: left, y: bottom - cut },
      { x: left, y: top + cut },
    ]);
  };
  shell(SHADOW, 8, 10, 0);
  shell(METAL.steel, 0, 0, 0);
  shell(colour, 0, 0, 1);
  // The inner courtyard, with the shade of the building falling into it.
  const ix = x + depth,
    iy = y + depth,
    iw = w - depth * 2,
    ih = h - depth * 2;
  rect(c, "#5e6461", ix - 1, iy - 1, iw + 2, ih + 2);
  rect(c, random() < 0.6 ? "#6f8a4a" : "#b8b5a8", ix, iy, iw, ih);
  rect(c, "rgba(22, 30, 30, 0.3)", ix, iy, iw, 6);
  rect(c, "rgba(22, 30, 30, 0.3)", ix, iy, 5, ih);
  for (let i = 0; i < (iw * ih) / 1150; i++)
    drawTree(
      c,
      ix + 14 + random() * (iw - 28),
      iy + 14 + random() * (ih - 28),
      9 + random() * 4,
      random,
    );
  for (let i = 0; i < 6; i++) {
    const side = i % 4,
      ux =
        side < 2
          ? x + 8 + random() * (w - 20)
          : side === 2
            ? x + 8
            : x + w - 16,
      uy =
        side < 2 ? (side ? y + h - 14 : y + 8) : y + 18 + random() * (h - 40);
    rect(c, "rgba(0, 0, 0, 0.25)", ux + 1, uy + 2, 6, 5);
    rect(c, "#d5d8d1", ux, uy, 6, 5);
  }
}

function park(
  c: Ctx,
  x: number,
  y: number,
  w: number,
  h: number,
  random: Random,
) {
  rect(c, "#5d7242", x, y, w, h);
  rect(c, "#6f8a4a", x + 2, y + 2, w - 4, h - 4);
  // Paths crossing to a fountain in the middle.
  const cx = Math.round(x + w / 2),
    cy = Math.round(y + h / 2);
  rect(c, "#c9c2a8", x + 2, cy - 3, w - 4, 6);
  rect(c, "#c9c2a8", cx - 3, y + 2, 6, h - 4);
  if (w > 60 && h > 60) {
    disc(c, "#c9c2a8", cx, cy, 14);
    disc(c, "#9ea59b", cx, cy, 10);
    disc(c, "#6ba3ae", cx, cy, 8);
    disc(c, "#bfe0e4", cx, cy, 2);
  }
  for (let i = 0; i < (w * h) / 900; i++) {
    const tx = x + 8 + random() * (w - 16),
      ty = y + 8 + random() * (h - 16);
    if (Math.abs(tx - cx) < 10 || Math.abs(ty - cy) < 10) continue;
    drawTree(
      c,
      tx,
      ty,
      10 + random() * 4,
      random,
      random() < 0.2 ? BLOSSOM : LEAVES,
    );
  }
}

function carPark(
  c: Ctx,
  x: number,
  y: number,
  w: number,
  h: number,
  random: Random,
) {
  rect(c, "#5a5f5e", x, y, w, h);
  for (let bx = x + 4; bx + 21 < x + w; bx += 23)
    for (const by of [y + 4, y + h - 37]) {
      rect(c, "#b9bcb4", bx, by, 1, 33);
      if (random() < 0.6) drawCar(c, pick(random, CAR_COLOURS), bx + 2, by + 1);
    }
  for (let lx = x + 6; lx < x + w - 6; lx += 16)
    rect(c, "#b9bcb4", lx, y + h / 2, 8, 1);
}

/** A paved square near the circuit: palms in planters, a café terrace, or
 * a small garden. */
function plaza(
  c: Ctx,
  x: number,
  y: number,
  w: number,
  h: number,
  random: Random,
) {
  const warm = random() < 0.5;
  rect(c, warm ? "#c2b9a4" : "#b9b6a9", x, y, w, h);
  for (let tx = x + 10; tx < x + w; tx += 10)
    rect(c, "rgba(0, 0, 0, 0.05)", tx, y, 1, h);
  for (let ty = y + 10; ty < y + h; ty += 10)
    rect(c, "rgba(0, 0, 0, 0.05)", x, ty, w, 1);
  const kind = random();
  if (kind < 0.4) {
    for (let px = x + 18; px < x + w - 10; px += 44)
      for (let py = y + 18; py < y + h - 10; py += 38) {
        disc(c, "#9a978a", px, py, 6);
        disc(c, "#6b5a44", px, py, 4.5);
        drawPalm(c, px, py, random);
        if (random() < 0.5) {
          rect(c, SHADOW, px + 13, py + 8, 9, 3);
          rect(c, "#8a6a45", px + 12, py + 6, 9, 3);
        }
      }
  } else if (kind < 0.72) {
    // Café tables under umbrellas.
    const colour = pick(random, ["#bd5d46", "#557578", "#bd935b"]);
    for (let px = x + 12; px < x + w - 8; px += 26)
      for (let py = y + 12; py < y + h - 10; py += 25) {
        if (random() < 0.25) continue;
        rect(c, METAL.steel, px - 6, py - 5, 3, 3);
        rect(c, "#916c50", px + 4, py + 4, 3, 3);
        parasol(c, px, py, colour);
      }
  } else {
    // A planted bed with a couple of trees and benches round it.
    rect(c, "#8a8576", x + 6, y + 6, w - 12, h - 12);
    rect(c, "#5f7a40", x + 8, y + 8, w - 16, h - 16);
    for (let i = 0; i < ((w - 16) * (h - 16)) / 40; i++)
      rect(
        c,
        pick(random, ["#e97262", "#f0d278", "#edf0da", "#b38cde", "#4f6d3c"]),
        x + 9 + random() * (w - 19),
        y + 9 + random() * (h - 19),
        2,
        2,
      );
    for (let i = 0; i < 2; i++)
      drawTree(
        c,
        x + 18 + random() * (w - 36),
        y + 18 + random() * (h - 36),
        12 + random() * 3,
        random,
        random() < 0.4 ? BLOSSOM : LEAVES,
      );
    rect(c, "#8a6a45", x + w / 2 - 6, y + 2, 12, 3);
    rect(c, "#8a6a45", x + w / 2 - 6, y + h - 5, 12, 3);
  }
}
