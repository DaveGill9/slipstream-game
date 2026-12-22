// The picture of a circuit: everything painted onto a track's ground texture
// (and the bridge deck, which is drawn above karts passing underneath).
//
// The road and everything along it are painted as whole bands between two
// offset lines (Track.offsetLine), never as rows of short pieces. Short
// pieces left hairline seams between them and fanned out into slivers on
// tight bends; a band has neither, and its walls are exactly where the
// physics puts them (see wallVertices in src/track.ts).
import { LAYER, PAD, WALL_GAP, type Track } from "./track";
import { MAX_KARTS } from "./simulation";
import {
  circuitLivery,
  HEADS,
  METAL,
  SHADE,
  slab,
  softShadow,
  spectator,
  stripes,
  turnedPanel,
  type Livery,
} from "./propArt";
import {
  paintCity,
  paintCrossings,
  paintRoadWear,
  paintRunoff,
  paintStreetside,
  paintStreetWalls,
} from "./city";
import { ballast, paintScenery, sceneryBox } from "./scenery";
import {
  AUTUMN,
  BLOSSOM,
  CROWD,
  LEAVES,
  SHADOW,
  blob,
  drawBush,
  drawPine,
  drawTree,
  pick,
  pixelLine,
  pixelPolygon,
  rect,
  resetPlantings,
  rng,
  type Ctx,
  type Point,
  type Random,
} from "./pixels";
import {
  band,
  boundsOf,
  INSET,
  painted,
  px,
  shape,
  snap,
  speckle,
  stroke,
  trace,
  UNIT,
  walk,
  type Box,
  type Run,
  type Shape,
} from "./trackPaint";

type Pad = Track["pads"][number];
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
/** The parapets of a bridge deck. */
const PARAPET = { wall: "#cfd1c9", wallTop: "#eeefe8" };
/** Tyre-wall belts, one colour per bend. */
const BELTS = ["#4b63d6", "#bd4c42", "#e3c66a", "#54716c"];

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

/** Paints a whole track: ground, scenery, road, barriers and dressing. The
 * context is in world coordinates and reaches SURROUND px past the map. */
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
  if (sign)
    reserved.push({
      x: sign.x - 4,
      y: sign.y - 4,
      w: street ? 262 : 360,
      h: 50,
    });

  // The ground, and scenery from the track file.
  const houses = street ? paintCity(c, track) : [];
  if (!street) paintGrass(c, track, random);
  for (const b of railsBeyond(track))
    ballast(c, b.x, b.y, b.w, b.h, rng(b.x + 911));
  reserved.push(...paintScenery(c, track.scenery, circuitLivery(track.id)));

  // Everything inside the outer verge is redrawn on top, so scenery that
  // strays towards the road gets a clean edge instead of touching a wall.
  paintCourse(c, track, s, random, easy);
  if (street) paintStreetside(c, track, s, reserved, houses);
  else paintTrackside(c, track, s, reserved);

  for (const g of grandstands) paintGrandstand(c, track, g, random);
  if (sign) paintCircuitSign(c, sign, name, track.id);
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
    paintRunoff(c, track, s, random);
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
        side * (verge - INSET),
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
    // Image data ignores the context's transform.
    const { e, f } = c.getTransform();
    return c.getImageData(x + e, y + f, w, h);
  });

  // Barriers. Easy mode has guard rails at the road edge instead.
  // Street walls stand with their fencing and barriers, so they stay behind
  // the rails.
  if (street) paintStreetWalls(c, track);
  else if (!easy) paintWalls(c, track);
  if (easy) paintRails(c, track);

  // The road.
  band(c, track, -h, h, ASPHALT);
  c.save();
  band(c, track, -h, h, ASPHALT);
  c.clip();
  speckle(
    c,
    random,
    { x: 0, y: 0, w: WORLD.width, h: WORLD.height },
    140 * UNIT * UNIT,
    ["#4b5251", "#3f4747", "#495050"],
    UNIT,
  );
  if (street) paintRoadWear(c, track, s, random);
  c.restore();
  for (const side of [-1, 1])
    stroke(c, track, side * (h - 3 - UNIT), 2, "rgba(226, 224, 205, 0.75)");
  if (!easy) paintKerbs(c, track, s);
  stroke(c, track, 0, px(1), "#939887", null, [px(12), px(22)]);
  if (street) paintCrossings(c, track, s);
  paintPinches(c, track, pinches, ground);
  if (!easy && !street) paintTyreWalls(c, track, s, pinches);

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
    const top = y - 10 - UNIT;
    // Just ahead of the car's nose (src/kartArt.ts: 26 long).
    rect(c, "#d6d7cc", x + 14, top, 2, 20 + 2 * UNIT);
    rect(c, "#d6d7cc", x - 2, top, 16, UNIT);
    rect(c, "#d6d7cc", x - 2, y + 10, 16, UNIT);
  }
  for (const pad of track.pads) paintPad(c, pad);
}

function paintCircuitSign(c: Ctx, p: Point, name: string, id: string) {
  const livery = circuitLivery(id);
  // Threshold the lettering once at bake time so the sign also uses solid
  // texels, including for names supplied by custom track files.
  const label = document.createElement("canvas");
  const ink = label.getContext("2d")!;
  const font = "bold 19px monospace";
  ink.font = font;
  label.width = Math.max(1, Math.ceil(ink.measureText(name).width) + 2);
  label.height = 25;
  ink.font = font;
  ink.fillText(name, 1, 19);
  const mask = ink.getImageData(0, 0, label.width, label.height).data;
  const letters = (colour: string, x: number, y: number) => {
    for (let ly = 0; ly < label.height; ly++)
      for (let lx = 0; lx < label.width; lx++)
        if (mask[(ly * label.width + lx) * 4 + 3] >= 128)
          rect(c, colour, x + lx, y + ly, 1, 1);
  };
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

/** Railways that run off the sides of the map carry on past them. */
const railsBeyond = ({ scenery, WORLD }: Track): Box[] =>
  scenery
    .filter((s) => s.type === "rail")
    .map(sceneryBox)
    .filter(({ w, h }) => w > h)
    .flatMap(({ x, y, w, h }) => [
      // A whole number of sleepers, a little past the edge of the picture.
      ...(x <= 0 ? [{ x: x - 564, y, w: 564, h }] : []),
      ...(x + w >= WORLD.width ? [{ x: x + w, y, w: 564, h }] : []),
    ]);

function paintGrass(c: Ctx, track: Track, random: Random) {
  const { width: W, height: H } = track.WORLD,
    all = painted(track);
  rect(c, PARK.grass, all.x, all.y, all.w, all.h);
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
  // The same again past the edges of the map, from its own random numbers so
  // the map itself stays as it is.
  const beyond = rng(389),
    area = all.w * all.h,
    outside = (x: number, y: number, by: number) =>
      x < -by || y < -by || x > W + by || y > H + by;
  const anywhere = () => ({
    x: Math.floor(all.x + beyond() * all.w),
    y: Math.floor(all.y + beyond() * all.h),
  });
  for (let i = 0; i < area / 45000; i++) {
    const { x, y } = anywhere(),
      r = 50 + beyond() * 130;
    // A blob's outline wobbles out past its radius.
    if (outside(x, y, r * 1.5))
      blob(
        c,
        beyond() < 0.5 ? "#72874f" : "#6a7f48",
        x,
        y,
        r,
        r * (0.4 + beyond() * 0.4),
        beyond() * 6,
      );
  }
  for (let i = 0; i < area / 85; i++) {
    const { x, y } = anywhere(),
      flower = i % 106 === 0,
      size = flower ? 1 : 2;
    if (outside(x, y, 2))
      rect(
        c,
        pick(
          beyond,
          flower ? ["#d9dcc4", "#e8d77a"] : ["#748952", "#677e46", "#7a8d55"],
        ),
        x,
        y,
        size,
        size,
      );
  }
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
      speckle(c, random, boundsOf(pts), 5 * UNIT * UNIT, PARK.gravelDots, UNIT);
      c.restore();
    }
  }
}

/** Concrete walls along the whole lap. */
function paintWalls(c: Ctx, track: Track) {
  const h = track.ROAD / 2,
    w = PARK;
  for (const side of [-1, 1]) {
    const a = side * (h + WALL_GAP),
      b = side * (h + WALL_GAP + 8);
    // Park walls cast a firmer shadow so they stand out from the grass.
    stroke(c, track, side * (h + WALL_GAP + 11), 6, PARK_WALL_SHADOW);
    band(c, track, a, b, w.wall);
    stroke(c, track, side * (h + WALL_GAP + 1.5 * UNIT), 2, w.wallTop);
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
    stroke(c, track, a + side * INSET, px(1), w.line);
    stroke(c, track, b - side * INSET, px(1), w.line);
  }
}

/** Easy mode's striped guard rails at the road edge. */
function paintRails(c: Ctx, track: Track) {
  const h = track.ROAD / 2;
  for (const side of [-1, 1]) {
    stroke(c, track, side * (h + 10), 4, "rgba(22, 34, 30, 0.22)");
    stroke(c, track, side * (h + 4), 8, RAIL[0]);
    stroke(c, track, side * (h + 4), 8, RAIL[1], null, [12, 12]);
    stroke(c, track, side * (h + INSET), px(1), "#40574e");
    stroke(c, track, side * (h + 8 - INSET), px(1), "#40574e");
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
      const at = side * (h + 2 + UNIT);
      stroke(c, track, at, 8, KERB[0], run);
      stroke(c, track, at, 8, KERB[1], run, [px(9), px(9)]);
      stroke(c, track, side * (h + 7), px(1), "rgba(30, 40, 40, 0.4)", run);
    }
}

/** Tyre walls on the outside of the bends, behind the concrete. */
function paintTyreWalls(
  c: Ctx,
  track: Track,
  s: Shape,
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
      // A tyre wall stops whole (shadow, tyres and belt) where it would run
      // into the shared median of a pinch.
      const mid = track.offsetLine(side * (base + 9));
      for (const part of unpinched(track, pinches, mid, run)) {
        stroke(c, track, side * (base + 9), 16, "rgba(22, 34, 30, 0.25)", part);
        const step = 8;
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
        stroke(c, track, side * (base + UNIT), 4, colour, part);
        stroke(
          c,
          track,
          side * (base + UNIT / 2),
          UNIT,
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
    const { e, f } = c.getTransform();
    const image = c.getImageData(x0 + e, y0 + f, w, H),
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
    c.putImageData(image, x0 + e, y0 + f);
  });
}

/** Things beside a park circuit: sponsor boards on the straights, marshal
 * posts at the bends. */
function paintTrackside(
  c: Ctx,
  track: Track,
  s: Shape,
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

  // Sponsor boards in threes along the straights, alternating sides.
  let group = 0;
  for (const run of straights) {
    const startAt = lengths[s.mod(run ? run[0] : 0)],
      total = s.length(run),
      d = wallOut + 8,
      pitch = 62,
      reach = 29;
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
        )
          hoarding(c, p, heading, livery, side);
      }
    }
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
type Plant = {
  x: number;
  y: number;
  r: number;
  kind: "leaf" | "pine" | "autumn" | "blossom" | "bush";
};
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
  drawPlants(c, plants, random);

  // Past the edges of the map the groves thicken into woods. They have their
  // own random numbers, so the map itself stays as it is.
  const all = painted(track),
    beyond = rng(617),
    keep = [...reserved, ...railsBeyond(track)],
    woods: Plant[] = [];
  const outside = (x: number, y: number, r: number) =>
    (x < -r || y < -r || x > WORLD.width + r || y > WORLD.height + r) &&
    !keep.some(
      (b) =>
        x > b.x - r && x < b.x + b.w + r && y > b.y - r && y < b.y + b.h + r,
    );
  for (let k = 0; k < (all.w * all.h - area) / 15000; k++) {
    const x = all.x + beyond() * all.w,
      y = all.y + beyond() * all.h,
      roll = beyond(),
      kind = roll < 0.4 ? "pine" : roll < 0.48 ? "autumn" : "leaf",
      n = 3 + Math.floor(beyond() * 9),
      spread = 30 + beyond() * 50;
    for (let j = 0; j < n; j++) {
      const bush = beyond() < 0.2,
        r = bush ? 4 + beyond() * 3 : 12 + beyond() * 8,
        tx = x + (beyond() + beyond() + beyond() - 1.5) * spread * 1.4,
        ty = y + (beyond() + beyond() + beyond() - 1.5) * spread;
      if (outside(tx, ty, r * 1.7))
        woods.push({ x: tx, y: ty, r, kind: bush ? "bush" : kind });
    }
  }
  drawPlants(c, woods, beyond);
}
function drawPlants(c: Ctx, plants: Plant[], random: Random) {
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
      band(c, track, side * (h + gap), side * (h + gap + 8), PARAPET.wall, run);
      stroke(c, track, side * (h + gap + 1.5 * UNIT), 2, PARAPET.wallTop, run);
      stroke(c, track, side * (h + gap + 4), 8, "rgba(40, 55, 50, 0.25)", run, [
        px(1),
        16 - px(1),
      ]);
    }
    stroke(c, track, side * (h + gap + INSET), px(1), "#3e524a", run);
    stroke(c, track, side * (h + gap + 8 - INSET), px(1), "#3e524a", run);
    stroke(c, track, side * (slab - INSET), px(1), "#3e4a46", run);
  }
  band(c, track, -h, h, "#4a5252", run);
  for (const side of [-1, 1])
    stroke(
      c,
      track,
      side * (h - 3 - UNIT),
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
