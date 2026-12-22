// Decorations painted onto a track's ground texture (see paintTrack in
// src/art.ts): lakes, farms, a paddock, a foundry and so on. They are listed
// per track as `scenery` in the track's JSON (or the Scenery layer of a
// Tiled map) and are pictures only: nothing here touches the physics.
// Keep every item clear of the walls (src/track.test.mjs checks it).
import {
  circuitLivery,
  dome,
  drawTyre,
  HEADS,
  lorry,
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
/** Concrete hard standing with faint stains and a softened kerb. */
const yard = (
  c: Ctx,
  x: number,
  y: number,
  w: number,
  h: number,
  random: Random,
  colour = "#8f928b",
) => {
  rect(c, "rgba(52, 60, 50, 0.28)", x - 2, y - 2, w + 4, h + 4);
  rect(c, "#777b75", x - 1, y - 1, w + 2, h + 2);
  rect(c, colour, x, y, w, h);
  rect(c, "rgba(255, 250, 232, 0.16)", x, y, w, 2);
  rect(c, "rgba(255, 250, 232, 0.16)", x, y + 2, 2, h - 2);
  // Expansion joints tie the industrial lots to their service aprons.
  for (let sx = 46; sx < w; sx += 48)
    rect(c, "rgba(70, 76, 70, 0.22)", x + sx, y, 1, h);
  for (let sy = 34; sy < h; sy += 36)
    rect(c, "rgba(70, 76, 70, 0.22)", x, y + sy, w, 1);
  for (let i = 0; i < (w * h) / 110; i++)
    rect(
      c,
      pick(random, [
        "rgba(60,62,56,0.12)",
        "rgba(255,250,232,0.1)",
        "rgba(60,62,56,0.08)",
      ]),
      x + random() * w,
      y + random() * h,
      2,
      1,
    );
  for (let i = 0; i < (w * h) / 9000; i++) {
    const sx = x + 20 + random() * (w - 40),
      sy = y + 15 + random() * (h - 30),
      rx = 8 + random() * 14,
      ry = 5 + random() * 8;
    blob(c, "rgba(40, 40, 36, 0.06)", sx, sy, rx + 3, ry + 2);
    blob(c, "rgba(40, 40, 36, 0.07)", sx, sy, rx, ry);
  }
};
/** A 1 px ring of radius `r`. */
const ring = (c: Ctx, colour: string, x: number, y: number, r: number) => {
  const n = Math.ceil(Math.PI * 2 * r);
  const seen = new Set<string>();
  for (let k = 0; k < n; k++) {
    const px = Math.round(x + Math.cos((k / n) * Math.PI * 2) * r),
      py = Math.round(y + Math.sin((k / n) * Math.PI * 2) * r);
    if (seen.has(px + "," + py)) continue;
    seen.add(px + "," + py);
    rect(c, colour, px, py, 1, 1);
  }
};
/** A farm tractor facing +x: big rear wheels, a cab with a white roof. */
const tractor = (c: Ctx, x: number, y: number, colour: string) => {
  softShadow(c, x, y + 1, 30, 18, 3, 4);
  for (const ty of [y - 2, y + 15]) {
    slab(c, x + 1, ty, 12, 6, "#2b3030", "rgba(160,170,160,0.35)");
    slab(c, x + 21, ty + 2, 7, 4, "#2b3030", "rgba(160,170,160,0.35)");
  }
  slab(c, x + 12, y + 5, 18, 10, colour);
  rect(c, "#2b3030", x + 28, y + 6, 2, 8);
  rect(c, "#3b4444", x + 22, y + 6, 2, 2);
  slab(c, x + 2, y + 2, 12, 16, "#3b4f55");
  slab(c, x + 3, y + 3, 10, 14, "#ece8d3");
  rect(c, "rgba(30,34,30,0.15)", x + 3, y + 10, 10, 7);
};
/** A round straw bale lying on its side, seen from above. */
const bale = (c: Ctx, x: number, y: number, r = 7) => {
  disc(c, SHADE.core, x + 3, y + 4, r);
  disc(c, "#bfa452", x, y, r);
  disc(c, "#d8bf6b", x - 1, y - 1, r - 1.5);
  ring(c, "rgba(150,122,52,0.55)", x - 1, y - 1, r * 0.55);
  disc(c, "#ead593", x - 3, y - 3, r * 0.28);
};
/** A wheel loader facing -x, bucket first. */
const loader = (c: Ctx, x: number, y: number) => {
  softShadow(c, x - 4, y, 34, 18, 3, 4);
  for (const wx of [x + 5, x + 20])
    for (const wy of [y - 2, y + 15])
      slab(c, wx, wy, 8, 5, "#2b3030", "rgba(160,170,160,0.35)");
  slab(c, x + 3, y + 2, 26, 14, "#e3c66a");
  rect(c, "#c9a948", x + 3, y + 8, 26, 1);
  slab(c, x + 15, y + 4, 9, 10, "#3b4f55");
  rect(c, "#8fb0b2", x + 16, y + 5, 1, 7);
  rect(c, "#2b3030", x + 27, y + 4, 3, 10);
  rect(c, "#c9a948", x - 1, y + 4, 5, 2);
  rect(c, "#c9a948", x - 1, y + 12, 5, 2);
  slab(c, x - 5, y + 1, 5, 16, "#8f958c");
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

/** A bed of ballast with one or two lines of rails along it; returns how far
 * down each line runs. */
export function ballast(
  c: Ctx,
  x: number,
  y: number,
  length: number,
  depth: number,
  random: Random,
) {
  rect(c, "#7f7a70", x, y, length, depth);
  for (let i = 0; i < (length * depth) / 6; i++)
    rect(
      c,
      pick(random, ["#8d877b", "#736e64", "#9a9488"]),
      x + random() * length,
      y + random() * depth,
      1,
      1,
    );
  const tracks = depth >= 44 ? [depth / 2 - 11, depth / 2 + 11] : [depth / 2];
  for (const ty of tracks.map((t) => y + t)) {
    for (let sx = 2; sx < length; sx += 6)
      rect(c, "#5b4a3a", x + sx, ty - 7, 2, 14);
    rect(c, "#4d4a44", x, ty - 5, length, 2);
    rect(c, "#4d4a44", x, ty + 3, length, 2);
    rect(c, "#c5c8c2", x, ty - 5, length, 1);
    rect(c, "#c5c8c2", x, ty + 3, length, 1);
  }
  return tracks;
}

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
    rect(c, "#4a6634", x, y, w, h);
    const ix = x + 7,
      iy = y + 7,
      iw = w - 14,
      ih = h - 14;
    if (crop === "wheat") {
      rect(c, "#cdb463", ix, iy, iw, ih);
      for (let py = 2; py < ih - 2; py += 7) {
        rect(c, "#bda453", ix, iy + py + 1, iw, 3);
        rect(c, "#dcc87e", ix, iy + py, iw, 1);
      }
      // The harvested end: stubble, bales and the tractor that made them.
      const cut = Math.round(iw * 0.36);
      rect(c, "#dacb93", ix, iy, cut, ih);
      for (let py = 3; py < ih; py += 5)
        rect(c, "rgba(170,146,82,0.35)", ix, iy + py, cut, 1);
      rect(c, "rgba(150,126,64,0.28)", ix + cut - 2, iy, 2, ih);
      for (let by = iy + 16; by < iy + ih - 10; by += 26)
        for (let bx = ix + 14; bx < ix + cut - 12; bx += 30)
          if (random() < 0.7)
            bale(c, bx + random() * 8 - 4, by + random() * 8 - 4);
      tractor(c, ix + cut + 4, iy + Math.round(ih * 0.4), "#bd4c42");
    } else if (crop === "vines") {
      rect(c, "#957f57", ix, iy, iw, ih);
      for (let px = 6; px < iw - 4; px += 12) {
        rect(c, "rgba(90,70,46,0.35)", ix + px - 4, iy, 2, ih);
        rect(c, "#6f5a3c", ix + px, iy + 2, 1, ih - 4);
        for (let py = 5; py < ih - 4; py += 6) {
          disc(c, "#4c6a39", ix + px + 0.5, iy + py + 0.5, 4);
          disc(c, "#668a46", ix + px - 0.5, iy + py - 0.5, 2.8);
          rect(c, "#8fae5e", ix + px - 2, iy + py - 2, 2, 1);
          if (random() < 0.14)
            rect(c, "#6a3a5a", ix + px + 1, iy + py + 1, 2, 2);
        }
      }
    } else {
      rect(c, "#5c773e", ix, iy, iw, ih);
      for (let px = 1; px < iw - 3; px += 9) {
        rect(c, "#6f8f48", ix + px, iy, 6, ih);
        rect(c, "#86a553", ix + px, iy, 1, ih);
        rect(c, "rgba(60,72,40,0.35)", ix + px + 5, iy, 1, ih);
        rect(c, "#57492f", ix + px + 7, iy, 1, ih);
      }
    }
    // A hedge all round: lumpy, so the field has no hard outline.
    const lumps = (px: number, py: number) => {
      const r = 3.6 + random() * 1.8;
      px += random() * 2 - 1;
      py += random() * 2 - 1;
      disc(c, "#46622f", px + 1, py + 1, r + 0.5);
      disc(c, random() < 0.3 ? "#5c7a3d" : "#52713a", px, py, r);
      disc(c, "#6a8a45", px - 1, py - 1, r * 0.62);
      if (random() < 0.6) rect(c, "#88a557", px - 2, py - 2, 2, 1);
    };
    for (let t = 5; t < w - 4; t += 5 + random() * 3) {
      lumps(x + t, y + 5);
      lumps(x + t, y + h - 6);
    }
    for (let t = 10; t < h - 8; t += 5 + random() * 3) {
      lumps(x + 5, y + t);
      lumps(x + w - 6, y + t);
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
      drawTree(
        c,
        Math.min(x + w - 12, Math.max(x + 12, tx)),
        Math.min(y + h - 16, Math.max(y + 12, ty)),
        10 + random() * 3,
        random,
      );
    }
    // A five-bar gate in the bottom hedge, with a worn track through it.
    const gate = x + Math.round(w / 2) - 12;
    rect(c, "#a89b75", gate, y + h - 11, 24, 11);
    rect(c, "#b8ab84", gate + 2, y + h - 11, 20, 11);
    softShadow(c, gate, y + h - 7, 24, 3, 1, 2);
    for (const k of [0, 2, 4]) rect(c, "#c9b487", gate, y + h - 8 + k, 24, 1);
    slab(c, gate - 3, y + h - 10, 4, 8, "#715e49");
    slab(c, gate + 23, y + h - 10, 4, 8, "#715e49");
  },
  barn(c, { x, y }, random) {
    // The farmyard: packed earth with gravel, inside the barn's fixed box.
    blob(c, "#9e9170", x + 70, y + 52, 96, 60, 4);
    blob(c, "#b2a580", x + 68, y + 50, 88, 53, 4);
    for (let i = 0; i < 260; i++) {
      const a = random() * Math.PI * 2,
        d = Math.sqrt(random());
      rect(
        c,
        random() < 0.5 ? "#a39673" : "#c1b58f",
        x + 68 + Math.cos(a) * 84 * d,
        y + 50 + Math.sin(a) * 50 * d,
        2,
        1,
      );
    }
    // The barn: a red pitched roof over a front wall with big doors.
    softShadow(c, x, y, 86, 54, 6, 7);
    rect(c, "#b4503f", x, y, 86, 23);
    rect(c, "#913d33", x, y + 25, 86, 21);
    for (let px = 3; px < 86; px += 4) {
      rect(c, "rgba(60,16,12,0.16)", x + px, y, 1, 23);
      rect(c, "rgba(60,16,12,0.16)", x + px, y + 25, 1, 21);
      rect(c, "rgba(255,226,206,0.12)", x + px + 1, y + 1, 1, 21);
    }
    rect(c, "rgba(255,236,214,0.3)", x, y, 86, 1);
    rect(c, "rgba(40,10,8,0.2)", x, y + 43, 86, 3);
    rect(c, "#e1dcc6", x, y + 23, 86, 2);
    rect(c, "#9a9481", x, y + 25, 86, 1);
    slab(c, x + 38, y + 19, 10, 9, "#e6e0c8");
    rect(c, "#7d3329", x, y + 46, 86, 8);
    rect(c, "#5e3a2e", x + 32, y + 46, 22, 8);
    pixelLine(c, "#e6dfc6", x + 32, y + 46, x + 42, y + 53);
    pixelLine(c, "#e6dfc6", x + 42, y + 46, x + 32, y + 53);
    pixelLine(c, "#e6dfc6", x + 44, y + 46, x + 53, y + 53);
    pixelLine(c, "#e6dfc6", x + 53, y + 46, x + 44, y + 53);
    rect(c, "#e6dfc6", x + 32, y + 46, 22, 1);
    rect(c, "#e6dfc6", x + 42, y + 46, 2, 8);
    for (const dx of [35, 47]) rect(c, "#9a8e6c", x + dx, y + 55, 4, 26);
    // The farmhouse: a hipped tile roof and a chimney.
    const fx = x + 104,
      fy = y + 2;
    softShadow(c, fx, fy, 48, 40, 5, 6);
    pixelPolygon(c, "#a7887a", [
      { x: fx, y: fy },
      { x: fx + 48, y: fy },
      { x: fx + 36, y: fy + 18 },
      { x: fx + 12, y: fy + 18 },
    ]);
    pixelPolygon(c, "#94766a", [
      { x: fx, y: fy },
      { x: fx + 12, y: fy + 18 },
      { x: fx + 12, y: fy + 22 },
      { x: fx, y: fy + 40 },
    ]);
    pixelPolygon(c, "#7a5f55", [
      { x: fx + 48, y: fy },
      { x: fx + 48, y: fy + 40 },
      { x: fx + 36, y: fy + 22 },
      { x: fx + 36, y: fy + 18 },
    ]);
    pixelPolygon(c, "#6c534a", [
      { x: fx, y: fy + 40 },
      { x: fx + 12, y: fy + 22 },
      { x: fx + 36, y: fy + 22 },
      { x: fx + 48, y: fy + 40 },
    ]);
    rect(c, "#c9b6a4", fx + 12, fy + 18, 24, 4);
    for (let k = 4; k < 18; k += 4)
      rect(c, "rgba(60,40,32,0.16)", fx + k * 0.7, fy + k, 48 - k * 1.4, 1);
    slab(c, fx + 30, fy + 6, 7, 9, "#9a6b55");
    rect(c, "#3b2f2a", fx + 31, fy + 7, 5, 3);
    // Two silos with a feed auger into the barn.
    pixelLine(c, "#8f958c", x + 20, y + 70, x + 30, y + 54, 3);
    for (const sx of [16, 46]) {
      dome(c, x + sx, y + 78, 14, {
        rim: "#8f948e",
        body: "#c9ccc6",
        lit: "#dfe1da",
        glint: "#f4f5ef",
      });
      ring(c, "rgba(80,86,80,0.3)", x + sx, y + 78, 9);
      disc(c, "#9aa09a", x + sx, y + 78, 3);
    }
    // Bales stacked by the house, a tractor parked and a timber fence.
    for (let i = 0; i < 4; i++) bale(c, x + 112 + i * 15, y + 60);
    for (let i = 0; i < 3; i++) bale(c, x + 119 + i * 15, y + 74);
    tractor(c, x + 66, y + 74, "#4f7f45");
    rect(c, "#715e49", x + 100, y + 95, 62, 2);
    for (let dx = 100; dx <= 160; dx += 12)
      slab(c, x + dx, y + 92, 3, 7, "#564b3f");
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
    for (let tx = x + 14; tx + 88 < x + w; tx += 118)
      lorry(
        c,
        { x: tx + 44, y: y + h - 21 },
        0,
        pick(random, PAINTS),
        random,
        88,
      );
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
    // Tarmac with painted bays, in pairs of rows either side of an aisle
    // and a planted strip between the pairs.
    rect(c, "rgba(52, 60, 50, 0.28)", x - 2, y - 2, w + 4, h + 4);
    rect(c, "#8b8f88", x - 1, y - 1, w + 2, h + 2);
    slab(c, x, y, w, h, "#5f6563", "rgba(255,250,232,0.14)");
    for (let i = 0; i < (w * h) / 90; i++)
      rect(
        c,
        random() < 0.5 ? "rgba(255,250,232,0.06)" : "rgba(20,24,22,0.1)",
        x + random() * w,
        y + random() * h,
        2,
        1,
      );
    const depth = 36,
      bay = 22,
      line = "rgba(226, 228, 214, 0.8)";
    const bays = Math.floor((w - 8) / bay),
      left = x + Math.round((w - bays * bay) / 2);
    let row = 0;
    for (let ry = y + 3; ry + depth <= y + h - 2; row++) {
      for (let i = 0; i <= bays; i++)
        rect(c, line, left + i * bay, ry + 2, 1, depth - 4);
      rect(c, line, left, row % 2 ? ry + depth - 3 : ry + 2, bays * bay + 1, 1);
      for (let i = 0; i < bays; i++)
        if (random() < 0.68)
          drawCar(c, pick(random, CAR_COLOURS), left + i * bay + 3, ry + 2);
      ry += depth;
      const rest = y + h - 2 - ry;
      if (row % 2 === 0) {
        const aisle = Math.min(22, rest - depth);
        if (aisle < 8) break;
        for (let t = left + 6; t < left + bays * bay - 8; t += 22)
          rect(
            c,
            "rgba(226,228,214,0.45)",
            t,
            ry + Math.floor(aisle / 2),
            9,
            1,
          );
        ry += aisle;
      } else if (rest >= depth + 12) {
        rect(c, "#8b8f88", x, ry + 1, w, 10);
        rect(c, "#6f8a4f", x, ry + 2, w, 8);
        rect(c, "#7f9a58", x, ry + 2, w, 2);
        for (let t = x + 14; t < x + w - 10; t += 34) {
          disc(c, SHADE.core, t + 2, ry + 8, 5);
          disc(c, "#536d44", t, ry + 6, 5);
          disc(c, "#718c4f", t - 1, ry + 5, 3);
        }
        ry += 12;
      } else break;
    }
  },
  camp(c, { x, y, w, h }, random) {
    const cx = x + w / 2,
      cy = y + h / 2;
    blob(c, "#7a8a52", cx, cy, w / 2, h / 2, 5);
    // The fire in the middle, with logs to sit on.
    blob(c, "#8f7f58", cx, cy, 18, 15, 2);
    blob(c, "#a08f66", cx - 1, cy - 1, 14, 11, 2);
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      slab(
        c,
        cx + Math.cos(a) * 8 - 2,
        cy + Math.sin(a) * 8 - 2,
        4,
        4,
        "#8f958c",
      );
    }
    disc(c, "#3a2c26", cx, cy, 5);
    disc(c, "#f08a3c", cx, cy, 4);
    disc(c, "#f6d36a", cx - 1, cy - 1, 2);
    blob(c, "rgba(246,200,110,0.14)", cx, cy, 14, 12);
    softShadow(c, cx - 11, cy + 16, 22, 5, 2, 3);
    slab(c, cx - 11, cy + 16, 22, 5, "#7a5a3c", "rgba(255,226,190,0.3)");
    softShadow(c, cx - 26, cy - 10, 5, 20, 2, 3);
    slab(c, cx - 26, cy - 10, 5, 20, "#7a5a3c", "rgba(255,226,190,0.3)");
    const count = Math.max(4, Math.round((w + h) / 62));
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + 0.4;
      const tx = Math.round(cx + Math.cos(a) * (w / 2 - 30));
      const ty = Math.round(cy + Math.sin(a) * (h / 2 - 24));
      const turn = a + Math.PI,
        co = Math.cos(turn),
        si = Math.sin(turn);
      const point = (u: number, v: number) => ({
        x: tx + (u * co - v * si) * 1.35,
        y: ty + (u * si + v * co) * 1.35,
      });
      const top = point(-13, -10),
        bottom = point(-13, 10);
      const front = point(8, -10),
        foot = point(8, 10),
        peak = point(15, 0),
        spine = point(-15, 0);
      const colour = PAINTS[i % PAINTS.length];
      const outline = [spine, top, front, peak, foot, bottom];
      pixelPolygon(
        c,
        SHADE.fringe,
        outline.map((p) => ({ x: p.x + 4, y: p.y + 5 })),
      );
      pixelPolygon(
        c,
        SHADE.core,
        outline.map((p) => ({ x: p.x + 3, y: p.y + 4 })),
      );
      pixelPolygon(c, colour, outline);
      pixelPolygon(c, "rgba(255,244,218,0.3)", [spine, top, front, peak]);
      pixelPolygon(c, "rgba(48,54,46,0.26)", [spine, peak, foot, bottom]);
      pixelPolygon(c, "rgba(48,54,46,0.2)", [peak, front, foot]);
      pixelPolygon(c, "#46524b", [point(13, 0), point(8, -5), point(8, 5)]);
      pixelLine(c, "rgba(255,248,226,0.75)", spine.x, spine.y, peak.x, peak.y);
      for (const corner of [top, bottom, front, foot])
        rect(c, "#d8d2b6", corner.x, corner.y, 1, 1);
    }
    // Camper cars gather at the entrance to the clearing.
    for (let i = 0; i < 2; i++)
      drawCar(c, pick(random, CAR_COLOURS), cx - 30 + i * 18, cy + 22);
  },
  helipad(c, { x, y }) {
    disc(c, SHADE.fringe, x + 3, y + 4, 36);
    disc(c, "#a3a59d", x, y, 34);
    disc(c, "#6f7674", x, y, 31);
    disc(c, "#7a817e", x - 4, y - 4, 22);
    disc(c, "#6f7674", x, y, 21);
    ring(c, "#e3c66a", x, y, 24);
    ring(c, "#e3c66a", x, y, 23);
    ring(c, "#c9a948", x, y, 22);
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      rect(
        c,
        "#f6e9a8",
        x + Math.cos(a) * 31 - 1,
        y + Math.sin(a) * 31 - 1,
        2,
        2,
      );
    }
    const H = (colour: string, dx: number, dy: number) => {
      rect(c, colour, x - 10 + dx, y - 12 + dy, 5, 24);
      rect(c, colour, x + 5 + dx, y - 12 + dy, 5, 24);
      rect(c, colour, x - 10 + dx, y - 2 + dy, 20, 5);
    };
    H("rgba(30, 36, 34, 0.35)", 1, 1);
    H("#edf0da", 0, 0);
    // A paved stretcher route leads from the pad to the medical marquee.
    slab(c, x + 33, y - 5, 20, 10, "#a5a895");
    rect(c, METAL.cream, x + 35, y - 1, 15, 1);
    marquee(c, x + 50, y - 20, 36, 36, "#d5d9c9");
    rect(c, "#bd4c42", x + 65, y - 12, 6, 20);
    rect(c, "#bd4c42", x + 58, y - 5, 20, 6);
    // A windsock on a pole.
    rect(c, SHADE.core, x - 44, y - 27, 2, 8);
    slab(c, x - 47, y - 32, 3, 10, "#59615f");
    pixelPolygon(c, "#f08a3c", [
      { x: x - 44, y: y - 33 },
      { x: x - 30, y: y - 31 },
      { x: x - 30, y: y - 27 },
      { x: x - 44, y: y - 25 },
    ]);
    rect(c, "#edf0da", x - 39, y - 32, 4, 6);
    rect(c, "rgba(255,248,226,0.3)", x - 44, y - 32, 14, 1);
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
      [-13, -13],
      [10, -13],
      [-13, 10],
      [10, 10],
    ])
      slab(c, x + lx, y + ly, 4, 4, "#4d5352");
    dome(c, x, y, 16, {
      rim: "#8f948a",
      body: "#c7c9b7",
      lit: "#dcdecf",
      glint: "#f0f1e4",
    });
    ring(c, "rgba(70,76,70,0.3)", x, y, 10);
    rect(c, "#bd4c42", x - 15, y + 2, 30, 3);
    rect(c, "rgba(255,240,226,0.3)", x - 15, y + 2, 30, 1);
    disc(c, "#9aa094", x, y, 3);
    // The pump house, with a pitched roof.
    softShadow(c, x - 20, y + 30, 32, 24, 4, 5);
    slab(c, x - 20, y + 30, 32, 11, "#a1725a");
    slab(c, x - 20, y + 41, 32, 11, "#82594a");
    rect(c, "#d9cfb4", x - 20, y + 40, 32, 2);
    rect(c, "#5a4036", x - 8, y + 51, 8, 3);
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
  factory(c, { x, y, w, h }, random, livery) {
    yard(c, x, y, w, h, random);
    const pad = 12;
    const fw = Math.min(124, Math.round(w * 0.24)),
      fx = x + w - pad - fw,
      fy = y + pad,
      fh = h - pad * 2 - 12;
    const hx = x + pad,
      hy = y + pad,
      hw = fx - 8 - hx,
      hh = Math.round(h * 0.6);
    // The casting hall: north-light glazing and three-tone roof slopes.
    softShadow(c, hx, hy, hw, hh, 7, 8);
    slab(c, hx, hy, hw, hh, "#646a67");
    const bay = 22;
    for (let sx = hx + 2; sx + bay <= hx + hw - 1; sx += bay) {
      rect(c, "#56737d", sx, hy + 2, 5, hh - 5);
      rect(c, "#8eabb3", sx, hy + 2, 1, hh - 5);
      for (let gy = hy + 7; gy < hy + hh - 4; gy += 8)
        rect(c, "rgba(40,60,66,0.6)", sx, gy, 5, 1);
      rect(c, "#c4c6bd", sx + 5, hy + 2, 6, hh - 5);
      rect(c, "#b2b5ac", sx + 11, hy + 2, 5, hh - 5);
      rect(c, "#a0a39b", sx + 16, hy + 2, 5, hh - 5);
      rect(c, "rgba(255,250,232,0.4)", sx + 5, hy + 2, 1, hh - 5);
      rect(c, "#70756f", sx + 21, hy + 2, 1, hh - 5);
    }
    rect(c, "rgba(255,250,232,0.3)", hx + 2, hy + 2, hw - 4, 1);
    rect(c, "rgba(30,34,30,0.25)", hx + 2, hy + hh - 4, hw - 4, 2);
    for (let vx = hx + 2 + bay * 2 + 13; vx < hx + hw - 20; vx += bay * 4) {
      softShadow(c, vx - 4, hy + hh / 2 - 4, 9, 9, 2, 3);
      slab(c, vx - 4, hy + hh / 2 - 4, 9, 9, "#8e9590");
      disc(c, "#5a615d", vx + 0.5, hy + hh / 2 + 0.5, 2.5);
    }
    // The furnace house: brick, a hatch, the livery mark and chimneys.
    softShadow(c, fx, fy, fw, fh, 7, 8);
    slab(c, fx, fy, fw, fh, "#7a5446", "rgba(255,226,206,0.25)");
    for (let py = fy + 5; py < fy + fh - 10; py += 6)
      rect(c, "rgba(60,36,28,0.22)", fx + 2, py, fw - 4, 1);
    rect(c, "#5e4038", fx, fy + fh - 9, fw, 9);
    for (let ox = fx + 6; ox < fx + fw - 14; ox += 18) {
      rect(c, "#2a2220", ox, fy + fh - 7, 12, 7);
      rect(c, "#f08a3c", ox + 1, fy + fh - 5, 10, 5);
      rect(c, "#f6d36a", ox + 3, fy + fh - 3, 6, 3);
      blob(c, "rgba(240,138,60,0.16)", ox + 6, fy + fh + 5, 10, 5);
    }
    slab(c, fx + 6, fy + fh - 24, 30, 12, livery.paint);
    stripes(c, fx + 10, fy + fh - 21, livery.trim);
    const stacks = Math.max(2, Math.min(3, Math.floor(fw / 34)));
    const chimneys = Array.from({ length: stacks }, (_, i) => ({
      x: fx + 20 + i * ((fw - 40) / Math.max(1, stacks - 1)),
      y: fy + 22,
    }));
    for (const s of chimneys) {
      tallShadow(c, s.x + 3, s.y + 3, 9, 22);
      dome(c, s.x, s.y, 11, {
        rim: "#4f423b",
        body: "#7d6a5e",
        lit: "#957f71",
        glint: "#b09a8a",
      });
      rect(c, "#bd4c42", s.x - 10, s.y - 4, 20, 2);
      disc(c, "#1d1816", s.x, s.y, 5);
      disc(c, "#3a2c26", s.x - 1, s.y - 1, 2);
    }
    // Smoke drifts west over the hall, thinning as it goes.
    for (const s of chimneys)
      for (let k = 1; k < 8; k++) {
        const px = s.x - k * 9 - random() * 4,
          py = s.y - 4 - k * 2 - random() * 3,
          r = 5 + k * 1.8;
        disc(c, `rgba(226, 226, 218, ${0.16 - k * 0.015})`, px, py, r + 2);
        disc(c, `rgba(236, 236, 228, ${0.26 - k * 0.028})`, px - 1, py - 1, r);
      }
    // Pipes from the furnace along the hall wall.
    for (let k = 0; k < 2; k++) {
      const py = hy + hh + 3 + k * 6;
      rect(c, SHADE.core, hx + 20, py + 3, fx - hx - 20, 2);
      rect(c, "#5d6a6b", hx + 20, py, fx - hx - 20, 4);
      rect(c, METAL.rim, hx + 20, py, fx - hx - 20, 1);
      for (let t = hx + 30; t < fx - 4; t += 40)
        rect(c, "#3e4848", t, py - 1, 2, 6);
    }
    // Pallets of cast ingots, a forklift and a lorry in the yard.
    const sy = hy + hh + 18,
      room = y + h - pad - sy;
    if (room >= 16) {
      for (
        let ix = hx + 60;
        ix < hx + Math.min(hw * 0.55, hw - 130);
        ix += 34
      ) {
        softShadow(c, ix, sy, 28, 14, 3, 3);
        slab(c, ix, sy, 28, 14, "#8b6f4f");
        for (let k = 0; k < 3; k++) {
          slab(
            c,
            ix + 2,
            sy + 1 + k * 4,
            24,
            4,
            "#8e9aa0",
            "rgba(235,242,244,0.55)",
          );
        }
      }
      const lx = hx + 26;
      softShadow(c, lx, sy - 2, 16, 24, 3, 4);
      slab(c, lx, sy + 4, 16, 16, "#e3c66a");
      slab(c, lx + 3, sy + 8, 10, 8, "#3b4f55");
      rect(c, "#2b3030", lx + 1, sy + 18, 14, 3);
      rect(c, "#59615f", lx + 2, sy - 1, 2, 5);
      rect(c, "#59615f", lx + 12, sy - 1, 2, 5);
      rect(c, METAL.rim, lx + 2, sy - 3, 12, 2);
    }
    if (room >= 24)
      lorry(c, { x: hx + hw - 50, y: sy + 10 }, Math.PI, "#506679", random);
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
    for (const [bx, by, bw, bh] of [
      [x, y, w, 4],
      [x, y + h - 4, w, 4],
      [x, y, 4, h],
      [x + w - 4, y, 4, h],
    ])
      slab(c, bx, by, bw, bh, "#858983", "rgba(255,250,232,0.3)");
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
      pixelLine(
        c,
        SHADE.core,
        a.x + 2,
        a.y + r * 0.6 + 3,
        b.x + 2,
        b.y + r * 0.6 + 3,
        3,
      );
      pixelLine(c, "#7f857f", a.x, a.y + r * 0.6, b.x, b.y + r * 0.6, 4);
      pixelLine(c, "#c2c6bc", a.x, a.y + r * 0.6, b.x, b.y + r * 0.6, 1);
    }
    for (const t of centres) {
      tallShadow(c, t.x + 3, t.y + 3, r, 10);
      dome(c, t.x, t.y, r, {
        rim: "#878c86",
        body: random() < 0.3 ? "#d9d4c3" : "#cdd0c9",
        lit: "#e0e2db",
        glint: "#f1f2ec",
      });
      ring(c, "rgba(70,76,70,0.22)", t.x, t.y, r * 0.72);
      ring(c, "rgba(70,76,70,0.3)", t.x, t.y, r * 0.32);
      rect(c, "#bd4c42", t.x - r + 3, t.y - 1, r * 2 - 6, 3);
      rect(c, "rgba(255,236,226,0.3)", t.x - r + 3, t.y - 1, r * 2 - 6, 1);
      disc(c, "#9da29b", t.x, t.y, r * 0.18);
      disc(c, "#c4c8c0", t.x - 1, t.y - 1, r * 0.1);
      // A stair climbing round the shell.
      for (let k = 0; k < 7; k++) {
        const a = 0.25 + k * 0.13;
        rect(
          c,
          "#4d5352",
          t.x + Math.cos(a) * (r - 3) - 1,
          t.y + Math.sin(a) * (r - 3) - 1,
          3,
          2,
        );
      }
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
    const tracks = ballast(c, 0, 0, length, depth, random);
    // A train: a locomotive and a rake of wagons.
    const ty = tracks[0];
    let tx = 40 + random() * Math.max(1, length * 0.3);
    const end = tx + length * 0.45;
    softShadow(c, tx, ty - 7, 52, 14, 3, 4);
    slab(c, tx, ty - 7, 52, 14, "#e3c66a");
    rect(c, "#bd4c42", tx + 1, ty - 1, 50, 2);
    slab(c, tx + 38, ty - 5, 10, 10, "#3b4f55");
    rect(c, "#8fb0b2", tx + 39, ty - 4, 1, 7);
    for (let k = 6; k < 34; k += 5)
      rect(c, "rgba(60,52,30,0.3)", tx + k, ty - 6, 2, 4);
    tx += 55;
    while (tx + 38 < end) {
      const kind = random();
      softShadow(c, tx, ty - 7, 38, 14, 3, 4);
      if (kind < 0.5) {
        slab(c, tx, ty - 7, 38, 14, "#4a4c49");
        rect(c, "#2b2c2b", tx + 2, ty - 5, 34, 10);
        for (let k = 0; k < 30; k++)
          rect(
            c,
            pick(random, ["#1f201f", "#3b3d3a", "#555853"]),
            tx + 3 + random() * 31,
            ty - 4 + random() * 8,
            2,
            2,
          );
      } else if (kind < 0.8) {
        slab(c, tx, ty - 6, 38, 12, "#bfc3bd");
        rect(c, "#e4e6e0", tx + 1, ty - 5, 36, 3);
        rect(c, "#a2a6a0", tx + 1, ty + 2, 36, 2);
        slab(c, tx + 16, ty - 3, 6, 6, "#8f948e");
      } else {
        slab(c, tx, ty - 7, 38, 14, pick(random, CONTAINERS));
        for (let k = 3; k < 36; k += 4) {
          rect(c, "rgba(245,229,197,0.22)", tx + k, ty - 6, 1, 11);
          rect(c, "rgba(40,36,30,0.16)", tx + k + 1, ty - 6, 1, 11);
        }
      }
      rect(c, "#2b3030", tx + 38, ty - 2, 3, 4);
      tx += 41;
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
      rect(c, SHADE.core, 3, 3, length, 8);
      for (let k = 10; k < length - 6; k += 30)
        rect(c, "#3e4545", k, -6, 3, 12);
      rect(c, "#4d5352", 0, -4, length, 8);
      rect(c, "#8f958c", 0, -4, length, 1);
      rect(c, "#2a2e2e", 0, -2, length, 4);
      for (let k = 2; k < length; k += 6)
        rect(c, "rgba(143,149,140,0.6)", k, -2, 1, 4);
      slab(c, length - 6, -6, 8, 12, "#e3c66a");
      c.restore();
    }
    // A loader at work.
    loader(c, x + w - 40, y + h - 30);
  },
  /** A truck stop: a big shed with loading docks and lorries backed up to
   * them across the yard. */
  warehouse(c, { x, y, w, h }, random) {
    yard(c, x, y, w, h, random, "#6a6f6c");
    const pad = 10,
      bx = x + pad,
      by = y + pad,
      bw = w - pad * 2,
      long = 78;
    const bh = Math.max(44, h - pad - long - 18);
    softShadow(c, bx, by, bw, bh, 7, 8);
    rect(c, "#5d625f", bx, by, bw, bh);
    const ridge = by + Math.round(bh / 2);
    rect(c, "#c6c1b3", bx + 1, by + 1, bw - 2, ridge - by - 1);
    rect(c, "#aaa598", bx + 1, ridge + 1, bw - 2, by + bh - ridge - 2);
    for (let k = bx + 4; k < bx + bw - 2; k += 5) {
      rect(c, "rgba(70,66,56,0.14)", k, by + 1, 1, bh - 2);
      rect(c, "rgba(255,250,232,0.14)", k + 1, by + 1, 1, bh - 2);
    }
    rect(c, "rgba(255,250,232,0.35)", bx + 1, by + 1, bw - 2, 1);
    rect(c, "rgba(40,44,38,0.22)", bx + 1, by + bh - 3, bw - 2, 2);
    rect(c, "#e1dccb", bx + 1, ridge - 1, bw - 2, 2);
    rect(c, "#8f8b7f", bx + 1, ridge + 1, bw - 2, 1);
    for (let k = bx + 24; k < bx + bw - 24; k += 52)
      for (const [sy, sh] of [
        [by + 5, ridge - by - 10],
        [ridge + 5, by + bh - ridge - 10],
      ]) {
        rect(c, "rgba(206,222,222,0.8)", k, sy, 12, sh);
        rect(c, "rgba(255,255,255,0.5)", k, sy, 12, 1);
        rect(c, "rgba(80,100,104,0.35)", k + 11, sy + 1, 1, sh - 1);
      }
    for (let k = bx + 48; k < bx + bw - 30; k += 104) {
      softShadow(c, k, ridge + 6, 14, 10, 2, 3);
      slab(c, k, ridge + 6, 14, 10, "#cfd2cb");
      disc(c, "#6f7672", k + 7, ridge + 11, 3);
      disc(c, "#9aa09c", k + 7, ridge + 11, 1);
    }
    // Dock doors along the yard side, some with a lorry backed in.
    const dock = by + bh,
      pitch = 30,
      n = Math.floor((bw - 8) / pitch),
      left = bx + Math.round((bw - n * pitch) / 2);
    rect(c, "#3f4543", bx, dock, bw, 3);
    for (let i = 0; i <= n; i++)
      rect(c, "rgba(227,198,106,0.8)", left + i * pitch, dock + 6, 1, long + 4);
    for (let i = 0; i < n; i++) {
      const dx = left + i * pitch;
      rect(c, "#252b2b", dx + 4, dock, 22, 4);
      rect(c, "#e3c66a", dx + 3, dock + 2, 2, 3);
      rect(c, "#e3c66a", dx + 25, dock + 2, 2, 3);
      if (random() < 0.55)
        lorry(
          c,
          { x: dx + 15, y: dock + 5 + long / 2 },
          Math.PI / 2,
          pick(random, PAINTS),
          random,
          long,
        );
    }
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
const FENCED = new Set([
  "factory",
  "containers",
  "tanks",
  "heaps",
  "warehouse",
  "paddock",
  "carpark",
  "rail",
  "field",
  "barn",
]);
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
    // Built-up lots keep everything (shadows, smoke, lorries) on their own
    // ground, so neighbouring lots and the verge never get painted over.
    const fenced = FENCED.has(item.type);
    if (fenced) {
      const b = sceneryBox(item);
      c.save();
      c.beginPath();
      c.rect(b.x - 2, b.y - 2, b.w + 4, b.h + 4);
      c.clip();
    }
    paint(c, { w: 0, h: 0, crop: "", ...item }, random, livery);
    if (fenced) c.restore();
    if (!soft(item.type)) boxes.push(sceneryBox(item));
  }
  return boxes;
}
