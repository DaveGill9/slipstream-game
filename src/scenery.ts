// Decorations painted onto a track's ground texture (see paintTrack in
// src/art.ts): lakes, farms, a paddock, a foundry and so on. They are listed
// per track as `scenery` in the track's JSON (or the Scenery layer of a
// Tiled map) and are pictures only: nothing here touches the physics.
// Keep every item clear of the walls (src/track.test.mjs checks it).
import {
  circuitLivery,
  drawTyre,
  HEADS,
  METAL,
  parasol,
  spectator,
  stripes,
  turnedPanel,
  type Livery,
} from "./propArt";
import {
  CAR_COLOURS,
  CROWD,
  SHADOW,
  blob,
  disc,
  drawBush,
  drawCar,
  drawPine,
  drawTree,
  pick,
  pixelLine,
  pixelPolygon,
  rect,
  rng,
  AUTUMN,
  LEAVES,
  type Ctx,
  type Random,
} from "./pixels";
export interface SceneryItem {
  type: string;
  x: number;
  y: number;
  /** Size, for the kinds that fill an area. */
  w?: number;
  h?: number;
  /** Fields: "wheat", "green" or "vines". Heaps: "coal", "sand" or "ore". */
  crop?: string;
}
type Box = { x: number; y: number; w: number; h: number };
type Item = Required<SceneryItem>;

const PAINTS = ["#bd4c42", "#4b63d6", "#e3c66a", "#54716c", "#f08a3c"];
const CONTAINERS = [
  "#a85a42",
  "#617d87",
  "#c49b56",
  "#56746c",
  "#b87749",
  "#c7be9e",
  "#506679",
  "#8a5e4c",
];

const rock = (c: Ctx, x: number, y: number) => {
  const silhouette = [
    { x: x - 9, y: y - 1 },
    { x: x - 4, y: y - 6 },
    { x: x + 3, y: y - 6 },
    { x: x + 8, y: y - 2 },
    { x: x + 7, y: y + 4 },
    { x: x + 1, y: y + 6 },
    { x: x - 7, y: y + 4 },
  ];
  pixelPolygon(
    c,
    SHADOW,
    silhouette.map((p) => ({ x: p.x + 2, y: p.y + 3 })),
  );
  pixelPolygon(c, "#92968a", silhouette);
  pixelPolygon(c, "#b3b5a4", [
    silhouette[0],
    silhouette[1],
    silhouette[2],
    { x: x + 1, y: y + 1 },
  ]);
  pixelPolygon(c, "#838b80", [
    silhouette[3],
    silhouette[4],
    silhouette[5],
    { x: x + 1, y: y + 1 },
  ]);
  rect(c, "#c8c7b2", x - 3, y - 4, 3, 1);
};
/** A striped marquee seen from above. */
const marquee = (
  c: Ctx,
  x: number,
  y: number,
  w: number,
  h: number,
  colour: string,
) => {
  const mid = Math.round(y + h * 0.45);
  const ridge = Math.round(h * 0.28);
  const left = x + ridge,
    right = x + w - ridge;
  const near = y + h - 5;
  // The pitched roof narrows at its ridge. Canvas stripes follow each
  // slope, then hang in a shallow scallop along the near valance.
  pixelPolygon(c, "rgba(55,66,44,0.25)", [
    { x: x + 7, y: y + 6 },
    { x: x + w + 4, y: y + 6 },
    { x: x + w + 5, y: y + h + 4 },
    { x: x + 4, y: y + h + 4 },
  ]);
  for (let i = 0, n = Math.max(4, Math.round(w / 9)); i < n; i++) {
    const t = i / n,
      u = (i + 1) / n;
    const a = x + w * t,
      b = x + w * u;
    const ra = left + (right - left) * t,
      rb = left + (right - left) * u;
    const paint = i % 2 ? colour : METAL.cream;
    pixelPolygon(c, paint, [
      { x: a + 2, y: y + 1 },
      { x: b + 2, y: y + 1 },
      { x: rb, y: mid },
      { x: ra, y: mid },
    ]);
    const slope = [
      { x: ra, y: mid },
      { x: rb, y: mid },
      { x: b, y: near },
      { x: a, y: near },
    ];
    pixelPolygon(c, paint, slope);
    pixelPolygon(c, "rgba(76,78,59,0.18)", slope);
    rect(c, paint, a, near, b - a, 3);
    rect(c, paint, a + 2, near + 3, Math.max(1, b - a - 4), 2);
  }
  for (const [edge, peak] of [
    [x, left],
    [x + w, right],
  ]) {
    const gable = [
      { x: edge + 2, y: y + 1 },
      { x: peak, y: mid },
      { x: edge, y: near },
    ];
    pixelPolygon(c, colour, gable);
    pixelPolygon(
      c,
      edge === x ? "rgba(245,235,207,0.26)" : "rgba(70,73,60,0.22)",
      gable,
    );
    pixelLine(c, "#d6d0ae", peak, mid, edge, near - 1);
    rect(c, "#a69a78", edge + (edge === x ? 0 : -2), near + 3, 2, 3);
  }
  rect(c, "#e7e0c6", left, mid - 1, right - left, 1);
};
/** Concrete hard standing with faint stains. */
const yard = (
  c: Ctx,
  x: number,
  y: number,
  w: number,
  h: number,
  random: Random,
  colour = "#8f928b",
) => {
  rect(c, "#6d716c", x - 2, y - 2, w + 4, h + 4);
  rect(c, colour, x, y, w, h);
  // Expansion joints tie the industrial lots to their service aprons.
  for (let sx = 46; sx < w; sx += 48) rect(c, "#7d837c", x + sx, y, 1, h);
  for (let sy = 34; sy < h; sy += 36) rect(c, "#7d837c", x, y + sy, w, 1);
  for (let i = 0; i < (w * h) / 110; i++)
    rect(
      c,
      pick(random, ["#878a83", "#979a93", "#8a8d86"]),
      x + random() * w,
      y + random() * h,
      2,
      1,
    );
  for (let i = 0; i < (w * h) / 9000; i++)
    blob(
      c,
      "rgba(40, 40, 36, 0.12)",
      x + 20 + random() * (w - 40),
      y + 15 + random() * (h - 30),
      8 + random() * 14,
      5 + random() * 8,
    );
};
/** A long shadow, for something tall. */
const tallShadow = (
  c: Ctx,
  x: number,
  y: number,
  r: number,
  length: number,
) => {
  for (let t = 0; t < length; t += 2)
    disc(c, "rgba(22, 34, 30, 0.07)", x + t * 0.7, y + t, r);
};

const painters: Record<
  string,
  (c: Ctx, item: Item, random: Random, livery: Livery) => void
> = {
  access(c, { x, y, w, h }, _, livery) {
    const across = w >= h;
    rect(c, METAL.steel, x, y, w, h);
    rect(
      c,
      "#b3ae96",
      x + (across ? 0 : 1),
      y + (across ? 1 : 0),
      w - (across ? 0 : 2),
      h - (across ? 2 : 0),
    );
    const length = across ? w : h;
    for (let t = 4; t < length - 4; t += 9)
      rect(
        c,
        livery.shade,
        x + (across ? t : w / 2),
        y + (across ? h / 2 : t),
        across ? 4 : 1,
        across ? 1 : 4,
      );
  },
  lake(c, { x, y, w, h }, random) {
    const cx = x + w / 2,
      cy = y + h / 2,
      rx = w / 2,
      ry = h / 2;
    blob(c, "#5d7242", cx, cy, rx, ry, 1);
    blob(c, "#c9b98a", cx, cy, rx - 4, ry - 4, 1);
    blob(c, "#6ba3ae", cx, cy, rx - 10, ry - 10, 1);
    blob(c, "#4f8a9b", cx, cy, rx - 18, ry - 18, 1);
    blob(c, "#437a8c", cx - 4, cy + 6, rx - 38, ry - 40, 2);
    const inside = (px: number, py: number, by: number) =>
      ((px - cx) / (rx - by)) ** 2 + ((py - cy) / (ry - by)) ** 2 < 1;
    for (let i = 0; i < (w * h) / 900; i++) {
      const px = x + random() * w,
        py = y + random() * h;
      if (inside(px, py, 30))
        rect(c, "#8fc0c6", px, py, 4 + Math.floor(random() * 6), 1);
    }
    for (let i = 0; i < (w * h) / 2600; i++) {
      const px = x + random() * w,
        py = y + random() * h;
      if (!inside(px, py, 24) || inside(px, py, 46)) continue;
      disc(c, "#4f7a3e", px, py, 3);
      disc(c, "#6f9a52", px - 0.5, py - 0.5, 1.5);
      if (random() < 0.4) rect(c, "#eab0c0", px, py - 1, 2, 2);
    }
    // Reeds around the bank.
    for (let i = 0; i < (w + h) / 4; i++) {
      const a = random() * Math.PI * 2;
      const px = cx + Math.cos(a) * (rx - 8),
        py = cy + Math.sin(a) * (ry - 8);
      rect(c, "#4c6338", px, py - 2, 1, 5);
      rect(c, "#5f7a40", px + 1, py - 1, 1, 4);
      rect(c, "#8a7a45", px, py - 3, 1, 2);
    }
    // A jetty on the east bank with a rowing boat tied up beside it.
    const jx = cx + rx - 52,
      jy = Math.round(cy - 20);
    rect(c, "rgba(20, 40, 50, 0.35)", jx + 2, jy + 3, 62, 8);
    rect(c, "#8a6a45", jx, jy, 62, 8);
    for (let px = 0; px < 62; px += 6) rect(c, "#6f5336", jx + px, jy, 1, 8);
    rect(c, "#5a4630", jx - 1, jy - 1, 3, 3);
    rect(c, "#5a4630", jx - 1, jy + 6, 3, 3);
    rect(c, "#e7e4ca", jx + 6, jy + 12, 18, 8);
    rect(c, "#e7e4ca", jx + 4, jy + 14, 22, 4);
    rect(c, "#8a6a45", jx + 8, jy + 14, 14, 4);
    rect(c, "#bd4c42", jx + 13, jy + 13, 3, 6);
    // A second boat out on the water, with a wake.
    rect(c, "#8fc0c6", cx - 34, cy + ry * 0.35 + 3, 14, 1);
    rect(c, "#8fc0c6", cx - 30, cy + ry * 0.35 - 3, 10, 1);
    rect(c, "#e3c66a", cx - 18, cy + ry * 0.35 - 3, 16, 7);
    rect(c, "#7a5a3c", cx - 15, cy + ry * 0.35 - 1, 10, 3);
  },
  pond(c, { x, y, w, h }, random) {
    const cx = x + w / 2,
      cy = y + h / 2;
    blob(c, "#5d7242", cx, cy, w / 2, h / 2, 3);
    blob(c, "#6ba3ae", cx, cy, w / 2 - 5, h / 2 - 5, 3);
    blob(c, "#4f8a9b", cx, cy, w / 2 - 11, h / 2 - 11, 3);
    for (let i = 0; i < 7; i++) {
      const px = cx + (random() - 0.5) * (w - 44),
        py = cy + (random() - 0.5) * (h - 40);
      rect(c, "#8fc0c6", px, py, 5, 1);
    }
    for (let i = 0; i < 5; i++) {
      const a = random() * Math.PI * 2;
      disc(
        c,
        "#4f7a3e",
        cx + Math.cos(a) * (w / 2 - 20),
        cy + Math.sin(a) * (h / 2 - 20),
        3,
      );
    }
    // Ducks.
    for (let i = 0; i < 3; i++) {
      const px = cx - 12 + i * 9,
        py = cy - 2 + (i % 2) * 5;
      rect(c, "#edf0da", px, py, 4, 3);
      rect(c, "#3f6c4a", px + 3, py - 1, 2, 2);
      rect(c, "#f08a3c", px + 5, py, 1, 1);
    }
    for (let i = 0; i < 6; i++) {
      const a = random() * Math.PI * 2;
      rock(c, cx + Math.cos(a) * (w / 2 + 2), cy + Math.sin(a) * (h / 2 + 2));
    }
  },
  field(c, { x, y, w, h, crop }, random) {
    // A hedge all round, with the odd tree in it.
    rect(c, "#46602f", x, y, w, h);
    rect(c, "#55703a", x + 1, y + 1, w - 2, h - 2);
    const ix = x + 5,
      iy = y + 5,
      iw = w - 10,
      ih = h - 10;
    if (crop === "wheat") {
      rect(c, "#c9b05c", ix, iy, iw, ih);
      for (let py = 0; py < ih; py += 6) rect(c, "#b89c48", ix, iy + py, iw, 2);
      // The harvested end: stubble, bales and the tractor that made them.
      const cut = Math.round(iw * 0.36);
      rect(c, "#d6c480", ix, iy, cut, ih);
      for (let py = 3; py < ih; py += 6)
        rect(c, "#c4b06a", ix, iy + py, cut, 1);
      for (let i = 0; i < Math.floor((cut * ih) / 3800); i++) {
        const bx = ix + 8 + random() * (cut - 24),
          by = iy + 8 + random() * (ih - 24);
        disc(c, SHADOW, bx + 6, by + 7, 5);
        disc(c, "#e0c874", bx + 4, by + 4, 5);
        disc(c, "#c2a850", bx + 4, by + 4, 3);
        rect(c, "#e0c874", bx + 4, by + 3, 1, 1);
      }
      const tx = ix + cut + 4,
        ty = iy + Math.round(ih * 0.4);
      rect(c, SHADOW, tx + 2, ty + 3, 20, 14);
      rect(c, "#1f2626", tx, ty - 2, 8, 4);
      rect(c, "#1f2626", tx, ty + 12, 8, 4);
      rect(c, "#1f2626", tx + 14, ty - 1, 5, 3);
      rect(c, "#1f2626", tx + 14, ty + 12, 5, 3);
      rect(c, "#bd4c42", tx, ty, 20, 14);
      rect(c, "#e7e4ca", tx + 2, ty + 3, 8, 8);
      rect(c, "#2e3436", tx + 3, ty + 4, 6, 6);
    } else if (crop === "vines") {
      rect(c, "#8f7f58", ix, iy, iw, ih);
      for (let px = 4; px < iw - 4; px += 10) {
        rect(c, "#7a6a48", ix + px + 2, iy, 1, ih);
        for (let py = 3; py < ih - 6; py += 7) {
          disc(c, "#4f6d3c", ix + px + 2.5, iy + py + 2.5, 3);
          rect(c, "#7c9a4e", ix + px + 1, iy + py + 1, 2, 2);
          if (random() < 0.15)
            rect(c, "#6a3a5a", ix + px + 3, iy + py + 3, 2, 2);
        }
      }
    } else {
      rect(c, "#5f7a40", ix, iy, iw, ih);
      for (let px = 0; px < iw; px += 8) rect(c, "#7c9a4e", ix + px, iy, 3, ih);
      for (let px = 4; px < iw; px += 8)
        rect(c, "#6b5a3c", ix + px + 1, iy, 1, ih);
    }
    for (let i = 0; i < (w + h) / 60; i++) {
      const along = random() * (w + h) * 2;
      const [tx, ty] =
        along < w
          ? [x + along, y]
          : along < w + h
            ? [x + w, y + along - w]
            : along < 2 * w + h
              ? [x + along - w - h, y + h]
              : [x, y + along - 2 * w - h];
      drawTree(c, tx, ty, 9 + random() * 4, random);
    }
    const gate = x + Math.round(w / 2) - 8;
    rect(c, "#a89b75", gate, y + h - 8, 16, 8);
    rect(c, "#715e49", gate - 2, y + h - 5, 3, 5);
    rect(c, "#715e49", gate + 15, y + h - 5, 3, 5);
    pixelLine(c, "#b4a682", gate, y + h - 3, gate + 3, y + h - 9, 2);
  },
  barn(c, { x, y }) {
    blob(c, "#a89b75", x + 70, y + 52, 96, 60, 4);
    rect(c, SHADOW, x + 7, y + 9, 84, 50);
    rect(c, "#a8483c", x, y, 84, 50);
    rect(c, "rgba(0, 0, 0, 0.16)", x, y + 25, 84, 25);
    rect(c, "#d9d6bc", x, y + 24, 84, 2);
    for (let px = 12; px < 84; px += 12) rect(c, "#8f3c33", x + px, y, 1, 50);
    // Exposed timber doors open onto a pair of worn loading tracks.
    rect(c, "#68483d", x + 2, y + 46, 80, 5);
    rect(c, "#483f36", x + 35, y + 46, 18, 5);
    rect(c, METAL.cream, x + 33, y + 44, 22, 2);
    for (const dx of [36, 48]) rect(c, "#93896d", x + dx, y + 51, 3, 27);
    // The farmhouse.
    rect(c, SHADOW, x + 106, y + 14, 44, 36);
    rect(c, "#b9bba5", x + 100, y + 6, 44, 36);
    rect(c, "rgba(0, 0, 0, 0.13)", x + 122, y + 6, 22, 36);
    rect(c, "#7a5a3c", x + 108, y + 10, 6, 6);
    // A timber gate joins the farmhouse and the bale yard.
    rect(c, "#715e49", x + 93, y + 53, 59, 2);
    for (let dx = 93; dx <= 152; dx += 14) {
      rect(c, "#564b3f", x + dx, y + 51, 3, 5);
      rect(c, "#c0aa7c", x + dx, y + 51, 2, 1);
    }
    // Two silos.
    for (const sx of [14, 44]) {
      disc(c, SHADOW, x + sx + 5, y + 82, 13);
      disc(c, "#c9ccc6", x + sx, y + 76, 13);
      disc(c, "#e4e6de", x + sx - 3, y + 73, 6);
      rect(c, "#858a86", x + sx - 1, y + 75, 3, 3);
    }
    for (let i = 0; i < 5; i++) {
      disc(c, "#e0c874", x + 100 + i * 11, y + 68, 5);
      disc(c, "#c2a850", x + 100 + i * 11, y + 68, 3);
    }
  },
  paddock(c, { x, y, w, h }, random, livery) {
    rect(c, "#4c5352", x - 3, y - 3, w + 6, h + 6);
    rect(c, "#606665", x, y, w, h);
    for (let i = 0; i < (w * h) / 60; i++)
      rect(
        c,
        i % 2 ? "#676d6c" : "#595f5e",
        x + random() * w,
        y + random() * h,
        1,
        1,
      );
    // Pit garages along the top, each with a painted box in front of it.
    const bay = 66;
    const bays = Math.floor((w - 16) / bay);
    for (let i = 0; i < bays; i++) {
      const gx = x + 8 + i * bay,
        colour = PAINTS[i % PAINTS.length];
      rect(c, SHADOW, gx + 5, y + 12, bay - 4, 40);
      rect(c, "#d9dad2", gx, y + 6, bay - 4, 40);
      rect(c, colour, gx, y + 6, bay - 4, 8);
      rect(c, "rgba(0, 0, 0, 0.12)", gx, y + 24, bay - 4, 22);
      for (let sx = 4; sx < bay - 6; sx += 9)
        rect(c, "#b5bcb3", gx + sx, y + 15, 1, 19);
      rect(c, METAL.steel, gx + 6, y + 18, 10, 7);
      rect(c, METAL.rim, gx + 7, y + 19, 8, 1);
      rect(c, METAL.rim, gx + 7, y + 21, 8, 1);
      rect(c, colour, gx, y + 40, bay - 4, 4);
      rect(c, "#2e3436", gx + 4, y + 45, bay - 12, 3);
      stripes(c, gx + bay - 21, y + 7, METAL.cream);
      rect(c, METAL.cream, gx + 8, y + 50, 25, 1);
      rect(c, METAL.cream, gx + 8, y + 50, 1, 30);
      rect(c, METAL.cream, gx + 32, y + 50, 1, 30);
      rect(c, colour, gx + 8, y + 80, 25, 2);
      // Pit trolley, open tool drawer and coiled air hose beside the bay.
      rect(c, "#afb5a5", gx + 42, y + 56, 11, 7);
      rect(c, colour, gx + 42, y + 59, 11, 4);
      rect(c, "#ced1bc", gx + 43, y + 60, 6, 1);
      disc(c, "#798680", gx + 47, y + 70, 4);
      disc(c, "#606665", gx + 47, y + 70, 2);
      if (random() < 0.6) {
        // A kart on its box.
        rect(c, "#1f2626", gx + 13, y + 56, 15, 4);
        rect(c, "#1f2626", gx + 13, y + 71, 15, 4);
        rect(c, colour, gx + 16, y + 54, 9, 22);
        rect(c, "#1f2a2a", gx + 18, y + 63, 5, 6);
        rect(c, METAL.cream, gx + 18, y + 55, 4, 5);
        rect(c, METAL.rim, gx + 13, y + 74, 15, 2);
      } else {
        drawTyre(c, gx + 16, y + 60);
        drawTyre(c, gx + 24, y + 60);
        drawTyre(c, gx + 20, y + 68);
      }
    }
    // Transporters parked along the bottom.
    for (let tx = x + 14; tx + 84 < x + w; tx += 118) {
      const ty = y + h - 32,
        colour = pick(random, PAINTS);
      rect(c, SHADOW, tx + 4, ty + 5, 84, 22);
      rect(c, "#edf0da", tx, ty, 64, 22);
      rect(c, colour, tx, ty + 8, 64, 6);
      rect(c, "#939e96", tx, ty + 20, 64, 2);
      rect(c, "#495d60", tx + 63, ty + 7, 6, 8);
      for (let k = 8; k < 60; k += 16) rect(c, "#c7cac0", tx + k, ty + 1, 1, 6);
      stripes(c, tx + 8, ty + 8, METAL.cream);
      rect(c, colour, tx + 66, ty + 2, 18, 18);
      rect(c, "#1f2a2a", tx + 77, ty + 4, 5, 14);
    }
    // The access lane continues out of the paddock towards the marquees.
    rect(c, livery.trim, x, y + h - 58, w, 1);
    for (let dx = 4; dx < w - 9; dx += 28)
      rect(c, METAL.cream, x + dx, y + h - 52, 9, 1);
    // Cones marking the lane between the two rows.
    for (let cx = x + 20; cx < x + w - 10; cx += 40) {
      rect(c, "#f08a3c", cx, y + h - 46, 3, 3);
      rect(c, "#edf0da", cx + 1, y + h - 45, 1, 1);
    }
  },
  marquees(c, { x, y, w, h }, random, livery) {
    rect(c, "#7a8a52", x, y, w, h);
    const tw = Math.min(77, w - 4),
      th = Math.min(50, h - 4);
    const across = Math.max(1, Math.floor((w + 14) / (tw + 14))),
      down = Math.max(1, Math.floor((h + 14) / (th + 14)));
    const gx = (w - across * tw) / (across + 1),
      gy = (h - down * th) / (down + 1);
    // Gravel footways between tents meet at a common entrance along the west edge.
    rect(c, "#a7a083", x + 1, y + 2, 4, h - 4);
    for (let j = 1; j < down; j++)
      rect(c, "#b3ae96", x + 1, y + j * (th + gy) + gy / 2 - 2, w - 2, 4);
    const tents: Box[] = [];
    for (let j = 0; j < down; j++)
      for (let i = 0; i < across; i++) {
        const inset = (i + 2 * j) % 3 === 1 ? 6 : 0;
        const tx = x + gx + i * (tw + gx) + inset;
        const ty = y + gy + j * (th + gy) + (i % 2) * 2;
        const width = tw - 2 * inset;
        marquee(
          c,
          tx,
          ty,
          width,
          th,
          (i + j) % 3 === 0 ? livery.trim : livery.paint,
        );
        tents.push({ x: tx, y: ty, w: width + 3, h: th + 2 });
      }
    for (let i = 0; i < (w * h) / 600; i++) {
      const px = x + random() * (w - 8),
        py = y + random() * (h - 9);
      if (
        tents.some(
          (t) =>
            px + 7 > t.x && px < t.x + t.w && py + 8 > t.y && py < t.y + t.h,
        )
      )
        continue;
      spectator(c, px, py, pick(random, CROWD), pick(random, HEADS));
    }
  },
  carpark(c, { x, y, w, h }, random) {
    rect(c, "#7a8a52", x, y, w, h);
    for (let py = y + 4; py + 32 <= y + h; py += 84) {
      rect(
        c,
        "#9c9070",
        x,
        py + 33,
        w,
        Math.max(0, Math.min(14, y + h - py - 33)),
      );
      for (const row of [0, 48])
        for (let px = x + 4; px + 18 <= x + w; px += 23) {
          if (py + row + 34 > y + h) continue;
          if (random() < 0.62)
            drawCar(c, pick(random, CAR_COLOURS), px, py + row);
        }
    }
    // A post-and-rope fence around it.
    for (let px = x; px <= x + w; px += 12) {
      rect(c, "#7a5a3c", px, y - 3, 2, 2);
      rect(c, "#7a5a3c", px, y + h + 1, 2, 2);
    }
  },
  camp(c, { x, y, w, h }, random) {
    const cx = x + w / 2,
      cy = y + h / 2;
    blob(c, "#7a8a52", cx, cy, w / 2, h / 2, 5);
    // The fire in the middle, with logs to sit on.
    blob(c, "#8f7f58", cx, cy, 16, 14, 2);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      rect(
        c,
        "#8f958c",
        cx + Math.cos(a) * 7 - 1,
        cy + Math.sin(a) * 7 - 1,
        3,
        3,
      );
    }
    rect(c, "#f08a3c", cx - 3, cy - 3, 6, 6);
    rect(c, "#f0d278", cx - 1, cy - 1, 3, 3);
    rect(c, "#7a5a3c", cx - 9, cy + 15, 18, 4);
    rect(c, "#7a5a3c", cx - 22, cy - 8, 4, 16);
    const count = Math.max(4, Math.round((w + h) / 62));
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + 0.4;
      const tx = Math.round(cx + Math.cos(a) * (w / 2 - 25));
      const ty = Math.round(cy + Math.sin(a) * (h / 2 - 18));
      const turn = a + Math.PI,
        co = Math.cos(turn),
        si = Math.sin(turn);
      const point = (u: number, v: number) => ({
        x: tx + u * co - v * si,
        y: ty + u * si + v * co,
      });
      const top = point(-13, -10),
        bottom = point(-13, 10);
      const front = point(8, -10),
        foot = point(8, 10),
        peak = point(15, 0),
        spine = point(-15, 0);
      const colour = PAINTS[i % PAINTS.length];
      pixelPolygon(
        c,
        SHADOW,
        [spine, top, front, peak, foot, bottom].map((p) => ({
          x: p.x + 3,
          y: p.y + 4,
        })),
      );
      pixelPolygon(c, colour, [spine, top, front, peak, foot, bottom]);
      pixelPolygon(c, "rgba(245,232,202,0.28)", [spine, top, front, peak]);
      pixelPolygon(c, "rgba(65,72,62,0.28)", [peak, front, foot]);
      pixelPolygon(c, "#57665c", [point(12, 0), point(8, -5), point(8, 5)]);
      pixelLine(c, METAL.cream, spine.x, spine.y, peak.x, peak.y);
    }
    // Camper cars gather at the entrance to the clearing.
    for (let i = 0; i < 2; i++)
      drawCar(c, pick(random, CAR_COLOURS), cx - 25 + i * 23, cy + 22);
  },
  helipad(c, { x, y }) {
    disc(c, "#9a9c96", x, y, 34);
    disc(c, "#6f7674", x, y, 30);
    disc(c, "#e3c66a", x, y, 24);
    disc(c, "#6f7674", x, y, 21);
    rect(c, "#edf0da", x - 9, y - 11, 4, 22);
    rect(c, "#edf0da", x + 5, y - 11, 4, 22);
    rect(c, "#edf0da", x - 9, y - 2, 18, 4);
    // A paved stretcher route leads from the pad to the medical marquee.
    rect(c, "#a5a895", x + 33, y - 5, 20, 10);
    rect(c, METAL.cream, x + 35, y - 5, 15, 1);
    marquee(c, x + 50, y - 20, 36, 36, "#d5d9c9");
    rect(c, "#bd4c42", x + 65, y - 12, 6, 20);
    rect(c, "#bd4c42", x + 58, y - 5, 20, 6);
    // A windsock on a pole.
    rect(c, "#2e3436", x - 46, y - 30, 2, 2);
    rect(c, "#f08a3c", x - 44, y - 31, 6, 4);
    rect(c, "#edf0da", x - 38, y - 30, 5, 3);
    rect(c, "#f08a3c", x - 33, y - 30, 4, 2);
  },
  flowers(c, { x, y, w, h }, random) {
    for (let i = 0; i < (w * h) / 70; i++) {
      const px = x + random() * w,
        py = y + random() * h;
      // Thin out towards the edges so the patch has no hard outline.
      const edge = Math.min(px - x, x + w - px, py - y, y + h - py);
      if (edge < 10 && random() < 0.6) continue;
      rect(
        c,
        pick(random, ["#e97262", "#f0d278", "#edf0da", "#b38cde"]),
        px,
        py,
        2,
        2,
      );
      if (random() < 0.3) rect(c, "#4c6338", px, py + 2, 2, 1);
    }
    for (let i = 0; i < (w * h) / 5000; i++)
      drawBush(c, x + 6 + random() * (w - 12), y + 6 + random() * (h - 12));
  },
  /** A grass bank of spectators: rows of people, rugs and umbrellas. */
  crowd(c, { x, y, w, h }, random) {
    rect(c, "#7a8f52", x, y, w, h);
    for (let py = 0; py < h; py += 8) rect(c, "#84985a", x, y + py, w, 3);
    for (let i = 0; i < (w * h) / 4200; i++) {
      const bx = x + 4 + random() * (w - 22),
        by = y + 4 + random() * (h - 14);
      rect(c, pick(random, CROWD), bx, by, 14, 9);
      for (let k = 0; k < 14; k += 4)
        rect(c, "rgba(255, 255, 255, 0.35)", bx + k, by, 2, 9);
    }
    for (let py = y + 3; py < y + h - 8; py += 11)
      for (let px = x + 2; px < x + w - 8; px += 10)
        if (random() < 0.42) {
          spectator(c, px, py, pick(random, CROWD), pick(random, HEADS));
        }
    for (let i = 0; i < (w * h) / 2600; i++) {
      const ux = x + 8 + random() * (w - 16),
        uy = y + 8 + random() * (h - 16),
        colour = pick(random, ["#bd4c42", "#4b63d6", "#e3c66a", "#edf0da"]);
      parasol(c, ux, uy, colour);
    }
  },
  tower(c, { x, y }) {
    // A water tower: the long shadow gives it height.
    tallShadow(c, x + 2, y + 2, 13, 34);
    for (const [lx, ly] of [
      [-12, -12],
      [10, -12],
      [-12, 10],
      [10, 10],
    ])
      rect(c, "#4d5352", x + lx, y + ly, 3, 3);
    disc(c, "#b9bba5", x, y, 15);
    disc(c, "#d9dad2", x - 2, y - 2, 11);
    disc(c, "#edf0da", x - 5, y - 5, 4);
    rect(c, "#bd4c42", x - 15, y - 1, 30, 2);
    // The pump house.
    rect(c, SHADOW, x - 16, y + 36, 30, 22);
    rect(c, "#8f6a4c", x - 20, y + 30, 30, 22);
    rect(c, "rgba(0, 0, 0, 0.15)", x - 20, y + 41, 30, 11);
  },
  wood(c, { x, y, w, h }, random) {
    const trees: { x: number; y: number; pine: boolean; r: number }[] = [];
    for (let i = 0; i < (w * h) / 760; i++)
      trees.push({
        x: x + 17 + random() * (w - 34),
        y: y + 17 + random() * (h - 34),
        pine: random() < 0.55,
        r: 13 + random() * 6,
      });
    // Back to front, so nearer trees overlap the ones behind them.
    trees.sort((a, b) => a.y - b.y);
    for (const t of trees)
      t.pine
        ? drawPine(c, t.x, t.y, t.r, random)
        : drawTree(
            c,
            t.x,
            t.y,
            t.r + 1,
            random,
            random() < 0.15 ? AUTUMN : LEAVES,
          );
  },
  rocks(c, { x, y, w, h }, random) {
    for (let i = 0; i < (w * h) / 1500; i++) {
      const px = x + random() * w,
        py = y + random() * h;
      random() < 0.5 ? rock(c, px, py) : drawBush(c, px, py);
    }
  },

  // Industry, for Foundry.

  /** The foundry itself: a sawtooth-roofed casting hall, a furnace house
   * with smoking chimneys, and the yard in front. */
  factory(c, { x, y, w, h }, random) {
    yard(c, x, y, w, h, random);
    const bx = x + 12,
      by = y + 12,
      bw = w - 24,
      bh = Math.round(h * 0.56);
    rect(c, SHADOW, bx + 9, by + 11, bw, bh);
    rect(c, "#4f5552", bx, by, bw, bh);
    for (let sx = 1; sx < bw - 1; sx += 12) {
      const sw = Math.min(12, bw - 1 - sx);
      rect(c, "#a9aca4", bx + sx, by + 1, Math.min(8, sw), bh - 2);
      rect(c, "#c4c7bf", bx + sx, by + 1, 1, bh - 2);
      if (sw > 8) {
        rect(c, "#5b7884", bx + sx + 8, by + 1, sw - 8, bh - 2);
        rect(c, "#86a2ad", bx + sx + 8, by + 1, 1, bh - 2);
      }
    }
    // The furnace house at one end, taller, with chimneys.
    const fw = Math.min(90, Math.round(bw * 0.3)),
      fx = bx + bw - fw,
      fy = by + bh - 4,
      fh = Math.round(h * 0.26);
    rect(c, SHADOW, fx + 12, fy + 14, fw, fh);
    rect(c, "#4a3f3a", fx, fy, fw, fh);
    rect(c, "#7d6a5e", fx + 2, fy + 2, fw - 4, fh - 4);
    rect(c, "#6a594f", fx + 2, fy + fh / 2, fw - 4, fh / 2 - 2);
    // Glowing openings on the yard side.
    for (let ox = fx + 8; ox < fx + fw - 10; ox += 16) {
      rect(c, "#2a2220", ox, fy + fh - 4, 9, 4);
      rect(c, "#f08a3c", ox + 1, fy + fh - 3, 7, 3);
      rect(c, "#f6d36a", ox + 3, fy + fh - 2, 3, 2);
    }
    const stacks = Math.max(2, Math.min(4, Math.floor(fw / 24)));
    for (let i = 0; i < stacks; i++) {
      const cx = fx + 14 + i * ((fw - 28) / Math.max(1, stacks - 1)),
        cy = fy + 12;
      tallShadow(c, cx + 3, cy + 3, 6, 40);
      disc(c, "#5e4f46", cx, cy, 8);
      disc(c, "#8a776a", cx - 1, cy - 1, 6.5);
      rect(c, "#bd4c42", cx - 7, cy - 4, 13, 2);
      disc(c, "#1d1816", cx, cy, 4);
      // Smoke drifting away with the wind.
      for (let k = 1; k < 7; k++)
        disc(
          c,
          `rgba(214, 214, 206, ${0.34 - k * 0.04})`,
          cx + k * 9 + random() * 4,
          cy - k * 4 - random() * 3,
          4 + k * 1.6,
        );
    }
    // Three manifolds run along the service wall and turn into the furnace.
    for (let k = 0; k < 3; k++) {
      const start = bx + 20 + k * 14,
        py = by + bh + 4 + 4 * k;
      rect(c, METAL.steel, start, by + bh, 3, py - by - bh + 3);
      rect(c, METAL.steel, start, py, fx - start + 1, 3);
      rect(c, METAL.rim, start + 1, py, fx - start, 1);
    }
    stripes(c, fx + 4, fy + fh - 13, METAL.cream);
    // Stacks of cast ingots and a forklift in the yard.
    const sy = by + bh + 14;
    for (let ix = bx + 70; ix < fx - 30; ix += 26)
      for (let k = 0; k < 3; k++) {
        rect(c, SHADOW, ix + 2, sy + k * 6 + 2, 18, 4);
        rect(c, "#8e9aa0", ix, sy + k * 6, 18, 4);
        rect(c, "#b7c1c6", ix, sy + k * 6, 18, 1);
      }
    if (fx - bx > 120) {
      const lx = bx + 34,
        ly = sy + 4;
      rect(c, SHADOW, lx + 2, ly + 2, 10, 14);
      rect(c, "#e3c66a", lx, ly, 10, 14);
      rect(c, "#2e3436", lx + 2, ly + 4, 6, 5);
      rect(c, "#5a6262", lx + 2, ly - 5, 1, 5);
      rect(c, "#5a6262", lx + 7, ly - 5, 1, 5);
    }
  },
  /** A container yard: stacked boxes in rows under a gantry crane. */
  containers(c, { x, y, w, h }, random) {
    yard(c, x, y, w, h, random, "#9a9c95");
    const vertical = h > w * 1.3;
    const pitchX = vertical ? 29 : 65,
      pitchY = vertical ? 64 : 29;
    for (let ry = y + 5; ry + pitchY <= y + h - 18; ry += pitchY) {
      const stagger = Math.floor(random() * 6);
      for (let rx = x + 4 + stagger; rx + pitchX <= x + w - 2; rx += pitchX) {
        if (random() < 0.09) continue;
        const colour = pick(random, CONTAINERS);
        const length = random() < 0.32 ? 44 : 57,
          depth = 19;
        const turn = vertical ? Math.PI / 2 : 0;
        const angle = turn + (random() < 0.35 ? (random() - 0.5) * 0.14 : 0);
        const centre = { x: rx + pitchX / 2, y: ry + pitchY / 2 };
        const panel = turnedPanel(c, centre, angle);
        const left = -Math.floor(length / 2),
          top = -Math.floor(depth / 2);
        const end = left + length;
        panel("rgba(67,65,53,0.25)", left + 3, top + 4, length, depth + 1);
        panel(colour, left, top, length, depth);
        // Folded sheet metal catches light on one side of each rib.
        for (let k = left + 4; k < end - 5; k += 5) {
          panel("rgba(245,229,197,0.27)", k, top + 2, 1, depth - 5);
          panel("rgba(69,64,53,0.18)", k + 1, top + 3, 2, depth - 6);
        }
        panel("rgba(87,72,56,0.23)", left, top + depth - 3, length, 3);
        panel("rgba(251,235,203,0.42)", left + 1, top, length - 2, 1);
        // Paired door bars, end castings, and a faded owner stencil.
        for (const k of [4, 12]) {
          panel("#abae9b", end - 4, top + k, 4, 2);
          panel("#d4cfb4", end - 5, top + k, 2, 1);
        }
        panel("#e3d7b9", left + 4, top + 3, 7, 2);
        panel("#d4c4a6", left + 4, top + 6, 4, 1);
        if (random() < 0.55) {
          const chip = left + 10 + Math.floor(random() * (length - 23));
          panel("#a78366", chip, top + 3, 5, 2);
          panel("#bc9675", chip + 3, top + 5, 4, 1);
        }
      }
    }
    // A clear service aisle along the lower edge of the stacks.
    rect(c, "#777e78", x + 1, y + h - 18, w - 2, 15);
    for (let t = 5; t < w - 9; t += 20)
      rect(c, METAL.cream, x + t, y + h - 11, 7, 1);
    // A gantry crane straddling the rows.
    if (vertical) {
      const gy = y + 20 + random() * (h - 60);
      rect(c, SHADOW, x + 6, gy + 8, w - 8, 8);
      rect(c, "#e3c66a", x + 4, gy, w - 8, 6);
      rect(c, "#c9a948", x + 4, gy + 4, w - 8, 2);
      rect(c, "#2e3436", x + 4, gy - 3, 5, 12);
      rect(c, "#2e3436", x + w - 9, gy - 3, 5, 12);
      for (let t = 12; t < w - 16; t += 8)
        pixelLine(c, "#967345", x + t, gy + 4, x + t + 4, gy);
      rect(c, METAL.ink, x + w / 2, gy - 2, 9, 10);
      rect(c, "#8ba9a6", x + w / 2 + 2, gy, 5, 4);
    } else {
      const gx = x + 20 + random() * (w - 60);
      rect(c, SHADOW, gx + 8, y + 6, 8, h - 8);
      rect(c, "#e3c66a", gx, y + 4, 6, h - 8);
      rect(c, "#c9a948", gx + 4, y + 4, 2, h - 8);
      rect(c, "#2e3436", gx - 3, y + 4, 12, 5);
      rect(c, "#2e3436", gx - 3, y + h - 9, 12, 5);
      for (let t = 12; t < h - 16; t += 8)
        pixelLine(c, "#967345", gx, y + t + 4, gx + 4, y + t);
      rect(c, METAL.ink, gx - 2, y + h / 2, 10, 9);
      rect(c, "#8ba9a6", gx, y + h / 2 + 1, 5, 4);
    }
  },
  /** Round storage tanks in a bunded compound, joined by pipes. */
  tanks(c, { x, y, w, h }, random) {
    yard(c, x, y, w, h, random, "#a3a59e");
    rect(c, "#7f837d", x, y, w, 3);
    rect(c, "#7f837d", x, y + h - 3, w, 3);
    rect(c, "#7f837d", x, y, 3, h);
    rect(c, "#7f837d", x + w - 3, y, 3, h);
    const wide = w >= h,
      r = Math.min(39, (wide ? h : w) / 2 - 12),
      n = Math.max(1, Math.floor(((wide ? w : h) - 16) / (r * 2 + 14)));
    const centres = Array.from({ length: n }, (_, i) => {
      const t = (i + 0.5) / n;
      return wide
        ? { x: x + 8 + t * (w - 16), y: y + h / 2 }
        : { x: x + w / 2, y: y + 8 + t * (h - 16) };
    });
    for (let i = 1; i < n; i++) {
      const a = centres[i - 1],
        b = centres[i];
      pixelLine(c, "#7f857f", a.x, a.y + r * 0.6, b.x, b.y + r * 0.6, 3);
      pixelLine(c, "#b4b9ae", a.x, a.y + r * 0.6, b.x, b.y + r * 0.6, 1);
    }
    for (const t of centres) {
      tallShadow(c, t.x + 3, t.y + 3, r, 14);
      disc(c, "#8c918b", t.x, t.y, r);
      disc(c, random() < 0.3 ? "#d9d4c3" : "#c9ccc6", t.x, t.y, r - 2);
      disc(
        c,
        "rgba(255, 255, 255, 0.35)",
        t.x - r * 0.3,
        t.y - r * 0.3,
        r * 0.45,
      );
      disc(c, "#a9ada6", t.x, t.y, r * 0.3);
      rect(c, "#bd4c42", t.x - r + 2, t.y - 1, r * 2 - 4, 2);
      // A ladder up the side.
      for (let k = 0; k < r - 4; k += 3)
        rect(c, "#4d5352", t.x + r - 6 - k * 0.2, t.y + 2 + k, 3, 1);
    }
  },
  /** A railway line with a goods train standing on it. */
  rail(c, { x, y, w, h }, random) {
    const along = w >= h,
      length = along ? w : h,
      depth = along ? h : w;
    c.save();
    c.translate(Math.round(x), Math.round(y));
    if (!along) {
      c.translate(Math.round(w), 0);
      c.rotate(Math.PI / 2);
    }
    rect(c, "#7f7a70", 0, 0, length, depth);
    for (let i = 0; i < (length * depth) / 6; i++)
      rect(
        c,
        pick(random, ["#8d877b", "#736e64", "#9a9488"]),
        random() * length,
        random() * depth,
        1,
        1,
      );
    const tracks = depth >= 44 ? [depth / 2 - 11, depth / 2 + 11] : [depth / 2];
    for (const ty of tracks) {
      for (let sx = 2; sx < length; sx += 6)
        rect(c, "#5b4a3a", sx, ty - 7, 2, 14);
      rect(c, "#4d4a44", 0, ty - 5, length, 2);
      rect(c, "#4d4a44", 0, ty + 3, length, 2);
      rect(c, "#c5c8c2", 0, ty - 5, length, 1);
      rect(c, "#c5c8c2", 0, ty + 3, length, 1);
    }
    // A train: a locomotive and a rake of wagons.
    const ty = tracks[0];
    let tx = 40 + random() * Math.max(1, length * 0.3);
    const end = tx + length * 0.45;
    rect(c, SHADOW, tx + 3, ty - 4, 40, 13);
    rect(c, "#e3c66a", tx, ty - 6, 40, 12);
    rect(c, "#2e3436", tx + 30, ty - 4, 7, 8);
    rect(c, "#bd4c42", tx, ty - 1, 40, 2);
    tx += 43;
    while (tx < end) {
      const kind = random();
      rect(c, SHADOW, tx + 3, ty - 4, 32, 13);
      if (kind < 0.5) {
        rect(c, "#3d3f3d", tx, ty - 6, 32, 12);
        for (let k = 0; k < 24; k++)
          rect(
            c,
            pick(random, ["#1f201f", "#2b2c2b", "#4a4c49"]),
            tx + 2 + random() * 28,
            ty - 4 + random() * 8,
            2,
            2,
          );
      } else if (kind < 0.8) {
        rect(c, "#c9ccc6", tx, ty - 5, 32, 10);
        rect(c, "#e3e5df", tx + 1, ty - 4, 30, 3);
        rect(c, "#8f948e", tx + 14, ty - 2, 4, 4);
      } else {
        rect(c, pick(random, CONTAINERS), tx, ty - 6, 32, 12);
        for (let k = 2; k < 32; k += 3)
          rect(c, "rgba(0, 0, 0, 0.18)", tx + k, ty - 6, 1, 12);
      }
      tx += 35;
    }
    c.restore();
  },
  /** Stockpiles of coal, sand or ore, each fed by a conveyor. */
  heaps(c, { x, y, w, h, crop }, random) {
    yard(c, x, y, w, h, random, "#948a76");
    const colours =
      crop === "sand"
        ? ["#a88a58", "#c2a46c", "#d8bf8e", "#e8d6ae"]
        : crop === "ore"
          ? ["#6e4636", "#8a5a44", "#a5704f", "#c28d68"]
          : ["#2e302f", "#3e4240", "#575c59", "#737975"];
    const wide = w >= h,
      n = Math.max(1, Math.floor((wide ? w : h) / 110));
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n,
        cx = Math.round(wide ? x + t * w : x + w / 2 + 6),
        cy = Math.round(wide ? y + h / 2 + 6 : y + t * h),
        rx = Math.min(46, (wide ? w / n : w) / 2 - 14),
        ry = Math.min(38, (wide ? h : h / n) / 2 - 14);
      // The conveyor comes in from the side and stops over the peak.
      const peak = { x: cx - rx * 0.3, y: cy - ry * 0.34 },
        from = wide ? { x: peak.x, y: y + 4 } : { x: x + 4, y: peak.y },
        length = Math.hypot(peak.x - from.x, peak.y - from.y),
        angle = Math.atan2(peak.y - from.y, peak.x - from.x);
      blob(c, SHADOW, cx + 6, cy + 7, rx, ry, i);
      blob(c, colours[0], cx, cy, rx, ry, i);
      blob(
        c,
        colours[1],
        cx - rx * 0.12,
        cy - ry * 0.14,
        rx * 0.78,
        ry * 0.76,
        i + 1,
      );
      blob(
        c,
        colours[2],
        cx - rx * 0.24,
        cy - ry * 0.28,
        rx * 0.5,
        ry * 0.48,
        i + 2,
      );
      blob(c, colours[3], peak.x, peak.y, rx * 0.18, ry * 0.18, i + 3);
      // Lumps, so it reads as a heap of something and not a smooth hill.
      for (let k = 0; k < (rx * ry) / 7; k++) {
        const a = random() * Math.PI * 2,
          d = Math.sqrt(random()),
          px = cx + Math.cos(a) * rx * d * 0.92,
          py = cy + Math.sin(a) * ry * d * 0.92,
          light = px - cx + py - cy < 0;
        rect(c, light ? colours[3] : colours[0], px, py, 1, 1);
      }
      c.save();
      c.translate(Math.round(from.x), Math.round(from.y));
      c.rotate(angle);
      rect(c, SHADOW, 3, 2, length, 6);
      rect(c, "#4d5352", 0, -3, length, 6);
      rect(c, "#2a2e2e", 0, -1, length, 2);
      for (let k = 2; k < length; k += 7) rect(c, "#8f958c", k, -3, 1, 6);
      rect(c, "#e3c66a", length - 4, -4, 5, 8);
      c.restore();
    }
    // A loader at work.
    const lx = x + w - 30,
      ly = y + h - 24;
    rect(c, SHADOW, lx + 2, ly + 3, 18, 12);
    rect(c, "#e3c66a", lx, ly, 18, 12);
    rect(c, "#2e3436", lx + 10, ly + 2, 5, 8);
    rect(c, "#8f958c", lx - 5, ly - 1, 5, 14);
  },
  /** A big shed with loading bays and lorries backed up to it. */
  warehouse(c, { x, y, w, h }, random) {
    yard(c, x, y, w, h, random, "#666b69");
    const bh = Math.round(h * 0.55),
      bx = x + 8,
      by = y + 8,
      bw = w - 16;
    rect(c, SHADOW, bx + 8, by + 10, bw, bh);
    rect(c, "#585e5b", bx, by, bw, bh);
    rect(c, "#b3ada0", bx + 1, by + 1, bw - 2, bh - 2);
    for (let k = 3; k < bh - 2; k += 4)
      rect(c, "#a29c8f", bx + 1, by + k, bw - 2, 1);
    rect(c, "rgba(0, 0, 0, 0.12)", bx + 1, by + bh / 2, bw - 2, bh / 2 - 1);
    for (let sx = bx + 20; sx < bx + bw - 20; sx += 34)
      rect(c, "#d3d9d6", sx, by + 4, 10, bh - 8);
    // Loading bays along the yard side, some with a lorry in them.
    for (let dx = bx + 10; dx < bx + bw - 16; dx += 18) {
      rect(c, "#2e3436", dx, by + bh, 12, 3);
      if (random() < 0.45 && by + bh + 46 < y + h) {
        rect(c, SHADOW, dx + 2, by + bh + 5, 12, 40);
        rect(c, "#e7e4ca", dx, by + bh + 3, 12, 32);
        rect(c, "#cfccb2", dx, by + bh + 3, 12, 2);
        rect(c, pick(random, PAINTS), dx + 1, by + bh + 36, 10, 9);
        rect(c, "#26343a", dx + 2, by + bh + 41, 8, 2);
      }
    }
    for (let lx = bx; lx < bx + bw; lx += 18)
      rect(
        c,
        "#e3c66a",
        lx + 14,
        by + bh + 4,
        1,
        Math.min(44, y + h - by - bh - 8),
      );
  },
};

/** Where a decoration sits, so the scattered trees can keep off it. */
export function sceneryBox(item: SceneryItem): Box {
  const sizes: Record<string, [number, number, number, number]> = {
    barn: [-30, -12, 200, 126],
    helipad: [-50, -38, 144, 76],
    tower: [-24, -20, 84, 82],
  };
  const fixed = sizes[item.type];
  if (fixed)
    return {
      x: item.x + fixed[0],
      y: item.y + fixed[1],
      w: fixed[2],
      h: fixed[3],
    };
  return { x: item.x, y: item.y, w: item.w ?? 0, h: item.h ?? 0 };
}
/** Decorations that blend into the trees and grass round about. */
export const soft = (type: string) =>
  ["wood", "rocks", "flowers"].includes(type);

/** Paints a track's decorations and returns the ground they cover. */
export function paintScenery(
  c: Ctx,
  items: SceneryItem[],
  livery = circuitLivery(""),
) {
  const random = rng(4127);
  const boxes: Box[] = [];
  for (const item of items) {
    const paint = painters[item.type];
    if (!paint) continue;
    paint(c, { w: 0, h: 0, crop: "", ...item }, random, livery);
    if (!soft(item.type)) boxes.push(sceneryBox(item));
  }
  return boxes;
}
