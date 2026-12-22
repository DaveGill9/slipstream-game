// The city round a street circuit, seen from straight above in the manner of
// the early GTA games: walled-off streets, rows of buildings right behind the
// fence, side streets with traffic, and landmarks. What goes where comes from
// the track file (`city` in src/track.ts); the drawing is in src/cityArt.ts.
import { WALL_GAP, type City, type District, type Track } from "./track";
import {
  HEADS,
  METAL,
  parasol,
  SHADE,
  spectator,
  turnedPanel,
} from "./propArt";
import {
  CAR_COLOURS,
  CROWD,
  disc,
  drawPalm,
  drawTree,
  pick,
  pixelPolygon,
  rect,
  rng,
  type Ctx,
  type Point,
  type Random,
} from "./pixels";
import {
  band,
  boundsOf,
  painted,
  shape,
  speckle,
  stroke,
  walk,
  type Box,
  type Shape,
} from "./trackPaint";
import {
  at,
  box,
  bus,
  CANVAS,
  cast,
  cityRoof,
  clutter,
  courtyard,
  gable,
  hip,
  LANDMARKS,
  lit,
  orangeTree,
  paintSea,
  parkedCar,
  patch,
  shuffled,
  SIGNS,
  span,
  streetLamp,
  TAR,
  terrace,
  TERRACES,
  TILES,
  tower,
  WHITES,
  type Quad,
} from "./cityArt";

/** Warm paving stone, light and dark, and the kerbs between surfaces. */
const STONE = {
  base: "#b8a98c",
  light: "#c2b498",
  dark: "#a99a7e",
  kerb: "#8f8570",
  walk: "#c6bba3",
  joint: "#b5a98f",
};
const LANE = "#646a67";
const RUNOFF = { paint: "#3d7f86", edge: "#62a3a4" };
const WALL = { concrete: "#c3c6bb", top: "#f4f3e8", line: "#24332f" };
/** The race's colours along the walls, and the barriers outside bends. */
const PAINTED = ["#bf5c45", "#3f8f8a", "#e3b85c"];
const BARRIERS = ["#3b62a8", "#bd4c42", "#e3b85c", "#3f8f8a"];
/** Width of the pavement between the walls and the buildings. */
const PAVEMENT = 26;
/** Zebra crossings on the circuit, as shares of the lap. */
const CROSSINGS = [0.115, 0.33, 0.56, 0.86];

const wallOutside = (track: Track) => track.ROAD / 2 + WALL_GAP + 8;
const inside = (p: Point, b: Box, by = 0) =>
  p.x > b.x - by &&
  p.x < b.x + b.w + by &&
  p.y > b.y - by &&
  p.y < b.y + b.h + by;
const noCity: City = { lanes: [], districts: [], landmarks: [] };

/** Whether a spot, or anything within `r` of it, is under a building. */
const built = (houses: Quad[], p: Point, r: number) =>
  houses.some((q) => {
    if (span(at(q, 0.5, 0.5), p) > 130) return false;
    for (let k = 0; k < 8; k++) {
      const x = p.x + Math.cos((k * Math.PI) / 4) * r,
        y = p.y + Math.sin((k * Math.PI) / 4) * r;
      const turns = q.map((a, i) => {
        const b = q[(i + 1) % 4];
        return (b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x) > 0;
      });
      if (turns.every((t) => t === turns[0])) return true;
    }
    return false;
  });
/** The places along the pavement, 13 px apart in groups of 14: a lamp at 0,
 * planted trees at 5 and 10. */
function pavement(
  track: Track,
  visit: (p: Point, turn: number, k: number, side: number) => void,
) {
  const d = wallOutside(track) + 17;
  for (const side of [-1, 1]) {
    let k = 0;
    walk(track.offsetLine(side * d), null, 13, (p, turn) => {
      k++;
      if (track.nearest(p).distance > d - 2) visit(p, turn, k, side);
    });
  }
}
const planter = (k: number) => k % 14 === 5 || k % 14 === 10;

/** One straight piece of a side street. */
type Piece = { w: number; a: Point; b: Point; long: number; turn: number };
const piecesOf = (city: City): Piece[] =>
  city.lanes.flatMap(({ w, points }) =>
    points.slice(1).map(([bx, by], i) => {
      const a = { x: points[i][0], y: points[i][1] },
        b = { x: bx, y: by };
      return { w, a, b, long: span(a, b), turn: Math.atan2(by - a.y, bx - a.x) };
    }),
  );
/** A point `s` along a piece and `d` to its right. */
const beside = ({ a, turn }: Piece, s: number, d: number) => ({
  x: a.x + Math.cos(turn) * s - Math.sin(turn) * d,
  y: a.y + Math.sin(turn) * s + Math.cos(turn) * d,
});
function reach(p: Point, { a, b, long }: Piece) {
  const t =
    ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / (long * long);
  const k = Math.max(0, Math.min(1, t));
  return Math.hypot(
    p.x - a.x - (b.x - a.x) * k,
    p.y - a.y - (b.y - a.y) * k,
  );
}

/** Which parts of the picture are still free to build on, in 4 px cells. */
function buildingLand(track: Track, city: City, pieces: Piece[]) {
  const all = painted(track),
    cell = 4,
    w = Math.ceil(all.w / cell),
    h = Math.ceil(all.h / cell),
    stencil = document.createElement("canvas");
  stencil.width = w;
  stencil.height = h;
  const g = stencil.getContext("2d", { willReadFrequently: true })!;
  g.scale(1 / cell, 1 / cell);
  g.translate(-all.x, -all.y);
  g.lineJoin = g.lineCap = "round";
  const path = (points: Point[], width: number) => {
    g.beginPath();
    points.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)));
    g.lineWidth = width;
    g.stroke();
  };
  path([...track.points, track.points[0]], (wallOutside(track) + PAVEMENT) * 2 - 3);
  g.lineCap = "butt";
  for (const p of pieces) path([p.a, p.b], p.w + 17);
  if (city.sea) {
    const shore = city.sea.map(([x, y]) => ({ x, y }));
    path([...shore, shore[0]], 40);
    g.fill();
  }
  const keep = (b: Box, by: number) =>
    g.fillRect(b.x - by, b.y - by, b.w + 2 * by, b.h + 2 * by);
  for (const s of track.grandstands)
    keep({ x: s.x, y: s.y, w: s.width, h: s.height }, 5);
  if (track.sign) keep({ ...track.sign, w: 262, h: 40 }, 5);
  for (const mark of city.landmarks) keep(mark, 7);
  const alpha = g.getImageData(0, 0, w, h).data,
    taken = new Uint8Array(w * h);
  for (let k = 0; k < taken.length; k++) taken[k] = +(alpha[4 * k + 3] > 120);

  /** Visits the cells of a footprint drawn in by `inset`, until `each`
   * returns false. */
  const cells = (q: Quad, inset: number, each: (k: number) => boolean) => {
    const c = at(q, 0.5, 0.5);
    const p = q.map((v) => {
      const d = span(v, c) || 1,
        k = Math.max(0, d - inset * 1.4) / d;
      return {
        x: c.x + (v.x - c.x) * k - all.x,
        y: c.y + (v.y - c.y) * k - all.y,
      };
    });
    const b = boundsOf(p),
      right = Math.min(w - 1, Math.floor((b.x + b.w) / cell)),
      bottom = Math.min(h - 1, Math.floor((b.y + b.h) / cell));
    for (let j = Math.max(0, Math.floor(b.y / cell)); j <= bottom; j++)
      for (let i = Math.max(0, Math.floor(b.x / cell)); i <= right; i++) {
        const x = (i + 0.5) * cell,
          y = (j + 0.5) * cell;
        let sign = 0,
          within = true;
        for (let e = 0; e < 4 && within; e++) {
          const s = p[e],
            t = p[(e + 1) % 4],
            turn = (t.x - s.x) * (y - s.y) - (t.y - s.y) * (x - s.x);
          if (!sign) sign = Math.sign(turn);
          else within = turn * sign >= 0;
        }
        if (within && !each(j * w + i)) return false;
      }
    return true;
  };
  return {
    free: (q: Quad, inset = 0) => cells(q, inset, (k) => !taken[k]),
    take: (q: Quad) => void cells(q, 0, (k) => !!(taken[k] = 1)),
  };
}

type Building = { q: Quad; tall: number; paint: () => void };

/** Fills the land with buildings: rows along the circuit, then rows along
 * the side streets, then whatever fits in the blocks behind them. */
function build(
  c: Ctx,
  track: Track,
  pieces: Piece[],
  land: ReturnType<typeof buildingLand>,
  styleAt: (p: Point) => District["style"],
  random: Random,
) {
  const buildings: Building[] = [];
  let last = "",
    signs = 0;
  const words = shuffled(random, SIGNS);
  /** Never the same tiles on two houses running. */
  const tiles = () => {
    let next = pick(random, TILES);
    while (next === last) next = pick(random, TILES);
    return (last = next);
  };
  const add = (q: Quad, row: boolean) => {
    const w = span(q[0], q[1]),
      d = span(q[0], q[3]),
      small = Math.min(w, d),
      style = styleAt(at(q, 0.5, 0.5)),
      roll = random();
    land.take(q);
    const put = (tall: number, paint: () => void) =>
      void buildings.push({ q, tall, paint });
    if (style !== "old" && small > 50 && roll < (style === "seafront" ? 0.45 : 0.1))
      return put(26 + random() * 10, () => tower(c, q, random));
    if (style === "seafront") {
      const colour = pick(random, WHITES);
      return put(15 + random() * 7, () => terrace(c, q, colour, random, true));
    }
    if (style === "downtown") {
      const colour = pick(random, TAR);
      return put(14 + random() * 14, () =>
        cityRoof(c, q, colour, random, () => words[signs++ % words.length]),
      );
    }
    if (small > 92 && !row) {
      const colour = tiles();
      return put(13, () => courtyard(c, q, colour, random));
    }
    if (roll < 0.66) {
      const colour = tiles(),
        roof = row || roll < 0.2 ? gable : hip;
      return put(11 + random() * 5, () => roof(c, q, colour, random));
    }
    const colour = pick(random, TERRACES);
    put(12 + random() * 6, () => terrace(c, q, colour, random));
  };
  /** A row of buildings along one side of a street, sharing party walls.
   * `place` gives the point `s` along it and `d` out from its middle;
   * `slack` is how far a plot may reach over its neighbours, which plots on
   * the inside of a bend need. */
  const row = (
    place: (s: number, d: number) => Point,
    total: number,
    side: number,
    front: number,
    depths: number[],
    gaps: number,
    slack: number,
  ) => {
    let s = 0;
    while (s < total - 20) {
      const old = styleAt(place(s + 30, side * (front + 30))) === "old",
        end = Math.min(
          total,
          s + (old ? 40 + random() * 36 : 62 + random() * 44),
        );
      if (random() < gaps) {
        s += 24;
        continue;
      }
      const uneven = Math.floor(random() * 3) * 4;
      const depth = (old ? depths : [86, 72, ...depths]).find((depth) => {
        const q = plot(depth);
        const wide = span(q[0], q[1]),
          back = span(q[3], q[2]);
        // Behind a tight bend a plot folds over itself; leave it open.
        const same =
          (q[1].x - q[0].x) * (q[2].x - q[3].x) +
            (q[1].y - q[0].y) * (q[2].y - q[3].y) >
          0;
        return (
          same && wide >= 22 && back >= 22 && back <= wide * 1.9 && land.free(q, slack)
        );
      });
      function plot(depth: number): Quad {
        const back = side * (front + depth + uneven);
        return [
          place(s, side * front),
          place(end, side * front),
          place(end, back),
          place(s, back),
        ];
      }
      if (depth) add(plot(depth), true);
      s = depth ? end : s + 12;
    }
  };
  const { heading } = shape(track),
    along = (s: number, d: number) => {
      const p = track.atDistance(s),
        turn = heading(s);
      return { x: p.x - Math.sin(turn) * d, y: p.y + Math.cos(turn) * d };
    },
    front = wallOutside(track) + PAVEMENT;
  for (const side of [-1, 1])
    row(along, track.totalLength, side, front, [70, 58, 46, 36], 0.03, 4);
  const facing = buildings.map((b) => b.q);
  for (const piece of pieces)
    for (const side of [-1, 1])
      row(
        (s, d) => beside(piece, s, d),
        piece.long,
        side,
        piece.w / 2 + 10,
        [62, 50, 38, 30],
        0.05,
        1,
      );
  // The blocks behind: big buildings first, then smaller ones in the gaps.
  const all = painted(track),
    share = (all.w * all.h) / 5.6e6;
  for (const [w, h, tries, gap] of [
    [148, 124, 2600, 4],
    [112, 100, 2600, 4],
    [74, 52, 3500, 4],
    [48, 66, 3500, 4],
    [44, 38, 4000, 3],
    [30, 30, 6000, 2],
  ])
    for (let k = 0; k < tries * share; k++) {
      const x = Math.floor((all.x + random() * all.w - w / 2) / 4) * 4,
        y = Math.floor((all.y + random() * all.h - h / 2) / 4) * 4;
      if (land.free(box(x - gap, y - gap, w + 2 * gap, h + 2 * gap)))
        add(box(x, y, w, h), false);
    }
  return { buildings, facing };
}

/** Side streets with their pavements, and zebra crossings where they meet.
 * Returns the crossings, which traffic keeps clear of. */
function paintLanes(c: Ctx, city: City, pieces: Piece[]) {
  for (const [extra, colour] of [
    [18, STONE.kerb],
    [15, STONE.walk],
    [2, "#525855"],
    [0, LANE],
  ] as const)
    for (const lane of city.lanes) {
      c.beginPath();
      lane.points.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
      c.lineJoin = "round";
      c.lineWidth = lane.w + extra;
      c.strokeStyle = colour;
      c.stroke();
    }
  const crossings: Point[] = [],
    middles: Point[] = [];
  const zebras: (() => void)[] = [];
  pieces.forEach((f, i) =>
    pieces.slice(i + 1).forEach((g) => {
      const rx = f.b.x - f.a.x,
        ry = f.b.y - f.a.y,
        sx = g.b.x - g.a.x,
        sy = g.b.y - g.a.y,
        k = rx * sy - ry * sx;
      if (Math.abs(k) < 1) return;
      const dx = g.a.x - f.a.x,
        dy = g.a.y - f.a.y,
        t = (dx * sy - dy * sx) / k,
        u = (dx * ry - dy * rx) / k,
        off = (v: number) => v < -0.02 || v > 1.02;
      if (off(t) || off(u)) return;
      const middle = beside(f, t * f.long, 0);
      middles.push(middle);
      turnedPanel(c, middle, f.turn)(LANE, -g.w / 2, -f.w / 2, g.w, f.w);
      for (const [arm, other, share] of [
        [f, g, t],
        [g, f, u],
      ] as const)
        for (const way of [-1, 1]) {
          const s = share * arm.long + way * (other.w / 2 + 9);
          if (s <= 0 || s >= arm.long) continue;
          const p = beside(arm, s, 0);
          crossings.push(p);
          zebras.push(() => {
            const panel = turnedPanel(c, p, arm.turn),
              half = arm.w / 2;
            panel(LANE, -7, -half, 16, arm.w);
            for (let y = 3 - half; y < half - 3; y += 7)
              panel("#cfcebb", -5, y, 11, 4);
          });
        }
    }),
  );
  for (const paint of zebras) paint();
  // The middle line stops short of the crossings.
  for (const piece of pieces)
    for (let s = 6; s < piece.long - 10; s += 22) {
      const p = beside(piece, s + 5, 0);
      if (crossings.some((z) => span(z, p) < 20)) continue;
      if (middles.some((m) => span(m, p) < 30)) continue;
      turnedPanel(c, p, piece.turn)("#bcbba5", -5, -1, 10, 2);
    }
  return crossings;
}
/** Parked cars, taxis and buses along both sides of the side streets. */
function paintTraffic(
  c: Ctx,
  track: Track,
  pieces: Piece[],
  crossings: Point[],
  random: Random,
) {
  const clear = wallOutside(track) + PAVEMENT + 14;
  for (const piece of pieces)
    for (const side of [-1, 1])
      for (let s = 40; s < piece.long - 34; s += 36) {
        const roll = random(),
          long = roll > 0.93,
          kerb = side * (piece.w / 2 - 9),
          p = beside(piece, s + (long ? 17 : 0), kerb);
        if (roll < 0.42) continue;
        const ends = [beside(piece, s - 16, 0), beside(piece, s + (long ? 50 : 16), 0)];
        if (
          [p, ...ends].some(
            (e) =>
              track.nearest(e).distance < clear ||
              crossings.some((z) => span(z, e) < 30),
          )
        )
          continue;
        const turn = side > 0 ? piece.turn : piece.turn + Math.PI;
        if (long) {
          bus(c, p, turn, pick(random, CANVAS));
          s += 36;
        } else if (roll > 0.87) parkedCar(c, p, turn, "#edb93c", true);
        else parkedCar(c, p, turn, pick(random, CAR_COLOURS));
      }
}

/** Everything outside the walls: the ground, the sea, streets, buildings and
 * landmarks. Returns the buildings' footprints. */
export function paintCity(c: Ctx, track: Track): Quad[] {
  const city = track.city ?? noCity,
    { width: W, height: H } = track.WORLD,
    all = painted(track),
    random = rng(4127),
    front = wallOutside(track) + PAVEMENT,
    pieces = piecesOf(city);
  const styleAt = (p: Point) =>
    city.districts.find((d) => inside(p, d))?.style ?? "downtown";
  const promenade = (p: Point) => !!city.palms?.some((b) => inside(p, b));

  rect(c, STONE.base, all.x, all.y, all.w, all.h);
  speckle(c, random, all, 70, [STONE.light, STONE.dark], 2);
  const crossings = paintLanes(c, city, pieces);
  if (city.sea) paintSea(c, city.sea, random);
  // The pavement along the circuit: flagstones inside one kerb line, which
  // runs round the outside where two stretches share a pavement.
  for (const [d, colour] of [
    [front + 1, STONE.kerb],
    [front - 1, STONE.walk],
  ] as const)
    stroke(c, track, 0, d * 2, colour);
  c.save();
  band(c, track, 1 - front, front - 1, STONE.walk);
  c.clip();
  for (let y = 0; y < H; y += 12) {
    rect(c, STONE.joint, 0, y, W, 1);
    for (let x = y % 24 ? 0 : 9; x < W; x += 18)
      rect(c, STONE.joint, x, y, 1, 12);
  }
  c.restore();

  const land = buildingLand(track, city, pieces);
  const { buildings, facing } = build(c, track, pieces, land, styleAt, random);

  // Yards and gaps: trees, back-yard clutter, palms on the promenade.
  const planted: { x: number; y: number; r: number }[] = [];
  pavement(track, (p, _turn, k) => {
    if (planter(k)) planted.push({ ...p, r: promenade(p) ? 16 : 6 });
  });
  for (let k = 0; k < (all.w * all.h) / 260; k++) {
    const x = Math.round(all.x + random() * all.w),
      y = Math.round(all.y + random() * all.h),
      r = 7 + random() * 6,
      shore = promenade({ x, y }),
      yard =
        !shore &&
        styleAt({ x, y }) === "downtown" &&
        track.nearest({ x, y }).distance > front + 34 &&
        random() < 0.75,
      first = random() < (shore ? 0.55 : 0.7),
      upright = random() < 0.5;
    // Room for all of it, so that no building or pavement cuts it off.
    const [rx, ry] = shore
      ? first
        ? [18, 18]
        : [10, 10]
      : !yard
        ? [r + 4, r + 4]
        : first
          ? [13, 13]
          : upright
            ? [11, 18]
            : [18, 11];
    if (!land.free(box(x - rx, y - ry, rx * 2, ry * 2))) continue;
    const wide = Math.max(rx, ry);
    if (planted.some((p) => Math.hypot(p.x - x, p.y - y) < p.r + wide + 3))
      continue;
    planted.push({ x, y, r: wide });
    if (shore) {
      if (first) drawPalm(c, x, y, random);
      else parasol(c, x, y, pick(random, CANVAS.slice(0, 3)));
      continue;
    }
    if (yard) {
      if (first) clutter(c, x, y, random);
      else
        parkedCar(
          c,
          { x, y },
          upright ? Math.PI / 2 : 0,
          pick(random, CAR_COLOURS),
        );
      continue;
    }
    disc(c, "#8b9358", x + 1, y + 1, r + 4);
    disc(c, "#76904f", x, y, r + 3);
    if (random() < 0.4) orangeTree(c, x, y, r, random);
    else drawTree(c, x, y, r, random);
  }
  // Lowest first, so tall buildings shade their neighbours' roofs.
  buildings.sort((a, b) => a.tall - b.tall);
  for (const b of buildings) {
    cast(c, b.q, b.tall);
    b.paint();
  }
  for (const q of facing)
    if (random() < (styleAt(q[0]) === "seafront" ? 0.25 : 0.55))
      paintAwning(c, q, random);
  for (const { type, x, y, w, h } of city.landmarks)
    LANDMARKS[type]?.(c, x, y, w, h, random);
  paintTraffic(c, track, pieces, crossings, random);
  return buildings.map((b) => b.q);
}
/** A striped awning over the pavement in front of a building. */
function paintAwning(c: Ctx, q: Quad, random: Random) {
  const w = span(q[0], q[1]),
    v = 7 / span(q[0], q[3]),
    colour = pick(random, CANVAS),
    stripes = Math.floor((w - 12) / 5);
  patch(c, q, SHADE.core, 9 / w, -v * 1.5, 1 - 4 / w, 0);
  for (let k = 0; k < stripes; k++)
    patch(
      c,
      q,
      k % 2 ? METAL.cream : colour,
      (6 + k * 5) / w,
      -v,
      (11 + k * 5) / w,
      0,
    );
  patch(c, q, SHADE.core, 6 / w, -v, (6 + stripes * 5) / w, -v * 0.75);
}

/* ---------- inside the walls (called while src/art.ts paints the road) */

/** The strip between the road and the walls: granite setts, with painted
 * run-off outside the bends in place of gravel. */
export function paintRunoff(c: Ctx, track: Track, s: Shape, random: Random) {
  const h = track.ROAD / 2,
    edge = h + WALL_GAP,
    { width: w, height } = track.WORLD;
  band(c, track, -edge, edge, "#a2967d");
  c.save();
  band(c, track, -edge, edge, "#a2967d");
  c.clip();
  const setts = ["#93876f", "#b0a48a", "#998d74"];
  speckle(c, random, { x: 0, y: 0, w, h: height }, 34, setts, 2);
  c.restore();
  for (const sign of [1, -1])
    for (const run of s.runs(s.mask((i) => s.turn[i] * sign > 0.36, 70))) {
      if (!run) continue;
      band(c, track, -sign * h, -sign * (edge - 2), RUNOFF.paint, run);
      stroke(c, track, -sign * (edge - 4), 2, RUNOFF.edge, run);
    }
}
/** Concrete walls with the race's colours painted along them. */
export function paintStreetWalls(c: Ctx, track: Track) {
  const inner = track.ROAD / 2 + WALL_GAP,
    outer = inner + 8;
  for (const side of [-1, 1]) {
    const line = (
      d: number,
      width: number,
      colour: string,
      dash?: number[],
      from?: number,
    ) => stroke(c, track, side * d, width, colour, null, dash, from);
    line(outer + 4, 8, "rgba(22, 34, 30, 0.28)");
    band(c, track, side * inner, side * outer, WALL.concrete);
    line(inner + 3, 2, WALL.top);
    line(inner + 4, 8, "rgba(40, 55, 50, 0.35)", [2, 22], 0);
    PAINTED.forEach((colour, k) => {
      const from = 24 + k * 192 + (side > 0 ? 96 : 0);
      line(inner + 4, 6, colour, [68, 508], -from);
      line(inner + 4, 2, METAL.cream, [14, 6, 24, 532], -from - 12);
    });
    line(inner + 1, 2, WALL.line);
    line(outer - 1, 2, WALL.line);
  }
}
/** Manhole covers and patched tarmac: these are city streets. */
export function paintRoadWear(c: Ctx, track: Track, s: Shape, random: Random) {
  for (let d = 200; d < track.totalLength; d += 310) {
    const along = d + random() * 120,
      p = track.atDistance(along),
      turn = s.heading(along),
      off = (random() - 0.5) * 78,
      x = p.x - Math.sin(turn) * off,
      y = p.y + Math.cos(turn) * off;
    if (random() < 0.5) {
      turnedPanel(c, { x, y }, turn)("#3d4545", -26, -8, 52, 16);
      continue;
    }
    disc(c, "#383f3f", x, y, 6);
    disc(c, "#525958", x, y, 4);
    rect(c, "#383f3f", x - 3, y - 1, 6, 1);
    rect(c, "#383f3f", x - 3, y + 1, 6, 1);
  }
}
/** Zebra crossings over the circuit, moved on to the next straight. */
export function paintCrossings(c: Ctx, track: Track, s: Shape) {
  const h = track.ROAD / 2;
  for (const share of CROSSINGS) {
    let d = track.startDistance + share * track.totalLength;
    for (let k = 0; k < 160; k++) {
      const straight = [-40, 0, 40].every(
        (by) => Math.abs(s.turn[track.segmentAt(d + by)]) <= 0.05,
      );
      if (straight) break;
      d += 14;
    }
    const panel = turnedPanel(c, track.atDistance(d), s.heading(d));
    for (let y = 10 - h; y < h - 12; y += 14) panel("#b9bbae", -12, y, 24, 7);
  }
}

/** Along the walls: barriers outside the bends, catch fencing, and life on
 * the pavement, with blocks across the closed side streets. */
export function paintStreetside(
  c: Ctx,
  track: Track,
  s: Shape,
  reserved: Box[],
  houses: Quad[],
) {
  const { nearest, offsetLine } = track,
    city = track.city ?? noCity,
    pieces = piecesOf(city),
    random = rng(911),
    outer = wallOutside(track);
  // Only where this stretch is the nearest road: never on top of another.
  const mine = (p: Point, d: number) => nearest(p).distance > d - 2;

  let bend = 0;
  for (const sign of [1, -1])
    for (const run of s.runs(s.mask((i) => s.turn[i] * sign > 0.3, 80))) {
      const colour = BARRIERS[bend++ % BARRIERS.length];
      let k = 0;
      walk(offsetLine(-sign * (outer - 4)), run, 18, (p, turn) => {
        if (!mine(p, outer - 4)) return;
        const panel = turnedPanel(c, p, turn),
          paint = k++ % 6 === 5 ? METAL.cream : colour;
        panel("rgba(22, 34, 30, 0.3)", -8, -5, 19, 14);
        panel(WALL.line, -10, -6, 19, 12);
        panel(paint, -9, -5, 17, 10);
        panel(lit(paint, 0.35), -9, -5, 17, 2);
        panel(lit(paint, -0.25), -9, 3, 17, 2);
        panel(lit(paint, -0.3), -2, -2, 3, 4);
      });
    }

  for (const side of [-1, 1]) {
    // Catch fencing: mesh between two cables, on posts.
    const mid = offsetLine(side * (outer + 5));
    const fence = track.points.map((_, i) => mine(mid[i], outer + 5));
    const clear = s.runs(fence);
    for (const run of clear) {
      stroke(c, track, side * (outer + 5), 6, "rgba(214, 222, 214, 0.35)", run, [1, 4]);
      for (const d of [2, 8])
        stroke(c, track, side * (outer + d), 1, "rgba(70, 82, 82, 0.85)", run);
    }
    walk(mid, null, 30, (p, turn) => {
      if (!mine(p, outer + 5)) return;
      const panel = turnedPanel(c, p, turn);
      turnedPanel(c, { x: p.x + 2, y: p.y + 3 }, turn)(SHADE.core, -1, -5, 3, 11);
      panel("#3b4747", -2, -5, 4, 11);
      panel("#a9b5ae", -2, -5, 1, 11);
    });
  }

  // The pavement: lamps, planted trees and, in some groups, a crowd, who
  // keep clear of the trees.
  const trees: Point[] = [],
    people: Point[] = [];
  pavement(track, (p, turn, k, side) => {
    // Blocks only where a side street runs into the wall, not beside it.
    const closed = pieces.some(
      (piece) =>
        reach(p, piece) < piece.w / 2 + 7 &&
        Math.abs(Math.sin(turn - piece.turn)) > 0.4,
    );
    if (reserved.some((b) => inside(p, b, closed ? 7 : 14))) return;
    const group = Math.floor(k / 14) % 4;
    if (closed) {
      const panel = turnedPanel(c, p, turn);
      panel(SHADE.core, -4, -2, 14, 9);
      panel(WALL.line, -7, -5, 14, 9);
      panel(k % 2 ? "#e9e4cd" : "#bd4c42", -6, -4, 12, 7);
      panel("rgba(255, 255, 255, 0.35)", -6, -4, 12, 1);
    } else if (k % 14 === 0) streetLamp(c, p, side, turn);
    else if (planter(k)) {
      if (trees.some((t) => span(t, p) < 20)) return;
      trees.push(p);
      const panel = turnedPanel(c, p, turn);
      panel(SHADE.core, -5, -4, 14, 13);
      panel("#8d8168", -7, -7, 14, 14);
      panel("#6b5a44", -5, -5, 10, 10);
      // Low planting, for where a neighbouring tree leaves no room.
      panel("#6b8547", -4, -4, 8, 8);
      panel("#8faa55", -3, -3, 3, 2);
      const palm =
        city.palms?.some((b) => inside(p, b)) && !built(houses, p, 17);
      if (palm) drawPalm(c, p.x, p.y, random);
      else if (group === 2) orangeTree(c, p.x, p.y, 9, random);
      else drawTree(c, p.x, p.y, 9, random);
    } else if (random() < (group === 1 ? 0.85 : group === 3 ? 0.35 : 0))
      people.push({
        x: p.x - 4 + random() * 4,
        y: p.y - 6 + random() * 4,
      });
  });
  people.forEach((p, i) => {
    const middle = { x: p.x + 3, y: p.y + 4 };
    if (trees.some((t) => span(t, middle) < 13)) return;
    if (people.slice(0, i).some((o) => span(o, p) < 8)) return;
    spectator(c, p.x, p.y, pick(random, CROWD), pick(random, HEADS));
  });
}
