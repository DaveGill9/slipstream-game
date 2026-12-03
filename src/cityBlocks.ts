// Bake adjoining shop roofs from a buildable-land stencil. A single material
// pixel is one world pixel; the planning stencil uses two-pixel cells.
import { disc, pick, rect, type Ctx, type Random } from "./pixels";

const rgb = (v: number) =>
  (0xff000000 | ((v & 255) << 16) | (v & 0xff00) | (v >>> 16)) >>> 0;
const roofs = [0xb6b0a4, 0xc5bcab, 0xb9b6ae, 0xc9bda7, 0xaaa9a0, 0xc1bbaf].map(
  rgb,
);
const rim = rgb(0xe0d6be),
  edge = rgb(0x9b988d);
const SHOP_W = 80,
  SHOP_H = 25;
const finishes = [
  "#a56750",
  "#9d6c57",
  "#697d82",
  "#aa9982",
  "#af785e",
  "#808c86",
];

// A row of native-resolution storefront modules, reusable along straight
// streets and sampled column by column along the curved roof silhouettes.
export function shopfrontAtlas() {
  const atlas = document.createElement("canvas");
  atlas.width = SHOP_W * finishes.length;
  atlas.height = SHOP_H;
  const g = atlas.getContext("2d")!;
  finishes.forEach((finish, i) => {
    const x = i * SHOP_W;
    rect(g, finish, x, 0, SHOP_W, SHOP_H);
    rect(g, "#bbb5a5", x, 0, SHOP_W, 2);
    rect(g, "#756f66", x, 2, SHOP_W, 2);
    rect(g, "#aaa496", x, 24, SHOP_W, 1);
    for (let k = 0; k < 4; k++) {
      const u = x + 3 + k * 19;
      rect(g, "#455b63", u, 6, 17, 17);
      rect(g, "#6c8690", u + 1, 7, 15, 6);
      rect(g, "#58727b", u + 1, 15, 15, 7);
      if (k === i % 4) {
        rect(g, "#394e55", u + 4, 9, 10, 15);
        rect(g, "#819197", u + 5, 10, 8, 9);
        rect(g, "#d7cbb1", u + 11, 18, 1, 3);
      } else if ((i + k) % 3 === 0) {
        rect(g, "#e4b779", u + 1, 8, 15, 5);
        rect(g, "#f2d391", u + 1, 8, 15, 1);
      }
      rect(g, "#495e65", u + 8, 7, 1, 6);
    }
    if (i % 2 === 1) {
      rect(g, "#687674", x + 2, 4, 37, 4);
      rect(g, "#d6c7a5", x + 7, 5, 13, 1);
      rect(g, "#d6c7a5", x + 22, 5, 7, 1);
    }
  });
  return atlas;
}
export function drawCityBlocks(c: Ctx, stencil: Ctx, random: Random) {
  const w = stencil.canvas.width,
    h = stencil.canvas.height;
  const alpha = stencil.getImageData(0, 0, w, h).data;
  const lots = new Uint16Array(w * h);
  let id = 0;
  // Shops in each terrace have party walls and share the same kerb.
  // Stagger the service alleys between terraces to avoid a city-wide grid.
  for (let y = 0; y < h;) {
    const depth = 108 + Math.floor(random() * 62);
    for (let x = -Math.floor(random() * 90); x < w;) {
      const width = 84 + Math.floor(random() * 82);
      id++;
      for (let j = y; j < Math.min(y + depth, h); j++)
        for (let i = Math.max(0, x); i < Math.min(w, x + width); i++) {
          const k = j * w + i;
          if (alpha[4 * k + 3] > 200) lots[k] = id;
        }
      x += width;
    }
    y += depth + 19;
  }
  // Discard little roof splinters where a parcel just grazes a bend.
  const seen = new Uint8Array(lots.length),
    queue = new Int32Array(lots.length);
  for (let i = 0; i < lots.length; i++) {
    if (!lots[i] || seen[i]) continue;
    const owner = lots[i];
    let n = 1;
    queue[0] = i;
    seen[i] = 1;
    for (let j = 0; j < n; j++) {
      const k = queue[j];
      for (const step of [-w, w, -1, 1]) {
        const b = k + step;
        if ((step === 1 && b % w === 0) || (step === -1 && k % w === 0))
          continue;
        if (lots[b] === owner && !seen[b]) {
          seen[b] = 1;
          queue[n++] = b;
        }
      }
    }
    if (n < 660) for (let j = 0; j < n; j++) lots[queue[j]] = 0;
  }
  const layer = document.createElement("canvas");
  layer.width = c.canvas.width;
  layer.height = c.canvas.height;
  const g = layer.getContext("2d")!,
    image = g.createImageData(layer.width, layer.height);
  const pixels = new Uint32Array(image.data.buffer),
    stride = layer.width;
  const atlas = shopfrontAtlas();
  const fronts = new Uint32Array(
    atlas.getContext("2d")!.getImageData(0, 0, atlas.width, atlas.height).data
      .buffer,
  );
  // Lift each roof above its original footprint; the ground-floor threshold
  // still lands on exactly the same paving slab. Paint the nearer run last.
  const heights = Array.from({ length: id + 1 }, () =>
    pick(random, [12, 16, 18, 24, 28]),
  );
  const brick = [
    0x955e4d, 0x996c59, 0x77848a, 0xada28d, 0x9d6350, 0x84908a,
  ].map(rgb);
  const glazing = [0x516671, 0x657b81, 0x74888b].map(rgb);
  for (let x = 0; x < stride; x++) {
    let ground = 0;
    while (ground < layer.height) {
      const owner = lots[(ground >> 1) * w + (x >> 1)];
      if (!owner) {
        ground += 2;
        continue;
      }
      const lift = heights[owner];
      while (
        ground < layer.height &&
        lots[(ground >> 1) * w + (x >> 1)] === owner
      ) {
        const k = (ground >> 1) * w + (x >> 1);
        const lip = lots[k - w] !== owner || lots[k - 1] !== owner;
        const side = lots[k + w] !== owner || lots[k + 1] !== owner;
        const coping = lots[k - 2 * w] !== owner || lots[k - 2] !== owner;
        let paint = lip
          ? rim
          : side
            ? edge
            : coping
              ? rgb(0xd1c6af)
              : roofs[owner % roofs.length];
        // Standing seams on metal roofs and sparse expansion joints on slab roofs.
        if (!lip && !side && !coping) {
          const seam =
            owner % 3 === 0
              ? (x + owner * 11) % 27 === 0
              : (ground + owner * 14) % 88 === 0 && (x + owner) % 92 < 78;
          if (seam) paint -= 0x050505;
        }
        const roofY = ground - lift;
        if (roofY >= 0) pixels[roofY * stride + x] = paint;
        if (roofY + 1 >= 0 && roofY + 1 < layer.height)
          pixels[(roofY + 1) * stride + x] = paint;
        ground += 2;
      }
      const u = x + owner * 7,
        shop = (Math.floor(u / SHOP_W) + owner) % finishes.length;
      for (let j = 0; j < lift + SHOP_H; j++) {
        const y = ground - lift + j;
        if (y < 0 || y >= layer.height) continue;
        let paint;
        if (j >= lift)
          paint =
            fronts[(j - lift) * atlas.width + shop * SHOP_W + (u % SHOP_W)];
        else {
          const bay = u % 23;
          paint = brick[owner % brick.length];
          if (j < 3) paint = rgb(0x676a64);
          else if (j === lift - 2) paint = rgb(0xbcb4a1);
          else if (j >= 5 && j < lift - 4 && bay >= 3 && bay < 21)
            paint =
              bay === 12 ? rgb(0x495a5e) : glazing[j < 8 ? 2 : j < 11 ? 1 : 0];
        }
        pixels[y * stride + x] = paint;
      }
    }
  }
  g.putImageData(image, 0, 0);
  // Place rooftop equipment only when its entire footprint fits one roof.
  for (let y = 15; y < h - 14; y += 34)
    for (let x = 15; x < w - 18; x += 44) {
      const u = x + Math.floor(random() * 12),
        v = y + Math.floor(random() * 9);
      const owner = lots[v * w + u];
      if (!owner || random() < 0.19) continue;
      const px = u * 2,
        py = v * 2 - heights[owner];
      const fits = (dx: number, dy: number) =>
        [-dy, 0, dy].every((row) =>
          [-dx, 0, dx].every((col) => lots[(v + row) * w + u + col] === owner),
        );
      if (!fits(14, 10)) {
        if (fits(5, 6)) {
          rect(g, "#929489", px - 3, py - 1, 10, 7);
          rect(g, "#d5cdbb", px - 5, py - 4, 10, 7);
          rect(g, "#919c98", px - 3, py - 2, 6, 3);
        }
        continue;
      }
      const kind = random();
      if (kind < 0.23) {
        rect(g, "#96978e", px - 19, py - 9, 41, 24);
        rect(g, "#dad6c8", px - 20, py - 11, 41, 24);
        for (let j = 0; j < 2; j++)
          for (let i = 0; i < 4; i++)
            rect(g, "#526d83", px - 19 + i * 10, py - 10 + j * 11, 9, 10);
      } else if (kind < 0.41) {
        // Glazed sawtooth skylights on a raised curb.
        rect(g, "#98958b", px - 14, py - 5, 34, 18);
        rect(g, "#dad4c4", px - 17, py - 9, 34, 18);
        for (let i = 0; i < 4; i++) {
          rect(g, "#829ba3", px - 15 + i * 8, py - 7, 6, 12);
          rect(g, "#afc0bc", px - 15 + i * 8, py - 7, 6, 4);
        }
      } else if (kind < 0.59) {
        // A roof-access room, steel door and a short run of extraction duct.
        rect(g, "#918e83", px - 9, py - 4, 25, 19);
        rect(g, "#9c9b90", px - 14, py - 8, 25, 19);
        rect(g, "#d8d0bb", px - 15, py - 11, 26, 16);
        rect(g, "#657575", px + 1, py + 5, 6, 6);
        rect(g, "#a4a79b", px - 23, py - 4, 9, 4);
        rect(g, "#d5d3c3", px - 23, py - 4, 9, 1);
      } else if (kind < 0.74) {
        // Twin exhaust cowls with a common plinth and directional shadows.
        rect(g, "#a29e92", px - 14, py - 4, 30, 14);
        rect(g, "#c2c0b1", px - 16, py - 7, 30, 14);
        for (const dx of [-9, 6]) {
          disc(g, "#90948c", px + dx + 2, py + 2, 6);
          disc(g, "#d8d5c6", px + dx, py - 1, 6);
          disc(g, "#788681", px + dx, py - 1, 4);
          rect(g, "#abb3a5", px + dx - 3, py - 2, 6, 1);
        }
      } else {
        const metal = pick(random, ["#cdcabd", "#babcb4", "#d5cebc"]);
        rect(g, "#989990", px - 6, py - 3, 22, 16);
        rect(g, metal, px - 8, py - 6, 22, 15);
        disc(g, "#87918d", px - 2, py + 1, 4);
        rect(g, metal, px - 3, py, 2, 2);
        for (let j = 0; j < 3; j++)
          rect(g, "#a3a59b", px + 4, py - 3 + j * 3, 4, 1);
      }
    }
  // Bake the full building silhouette into one shadow so adjoining shops
  // cast a continuous shadow across the paving, including at curved corners.
  const shadow = document.createElement("canvas");
  shadow.width = layer.width;
  shadow.height = layer.height;
  const shade = shadow.getContext("2d")!;
  shade.drawImage(layer, 0, 0);
  shade.globalCompositeOperation = "source-in";
  rect(shade, "#384039", 0, 0, shadow.width, shadow.height);
  c.save();
  c.globalAlpha = 0.18;
  c.drawImage(shadow, 10, 13);
  c.globalAlpha = 0.29;
  c.drawImage(shadow, 5, 7);
  c.restore();
  c.drawImage(layer, 0, 0);
}
