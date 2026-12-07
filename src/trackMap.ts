// Small pixel-art pictures of each circuit for the track carousel, drawn from
// the centreline itself so they keep up with any change to a track. Every
// shape lands on whole pixels (strokes are drawn as masks and cut at half
// cover), and the canvas is shown scaled up with image-rendering: pixelated.
import { LAYER, type Track } from "./track";

/** Picture size in art pixels. */
export const MAP_SIZE = { width: 120, height: 76 };
const PAD = 5;
const THEMES = {
  park: {
    ground: [0x6e834c, 0x748a51],
    road: 0x48524f,
    edge: 0xe9e2c4,
    shadow: 0x34472f,
  },
  street: {
    ground: [0x8a8c86, 0x83857f],
    road: 0x4a5250,
    edge: 0xf2efe2,
    shadow: 0x5d605b,
  },
};
const cache = new Map<string, HTMLCanvasElement>();

/** The circuit's picture (made once per track). */
export function trackMap(track: Track) {
  let canvas = cache.get(track.id);
  if (!canvas) {
    canvas = paint(track);
    cache.set(track.id, canvas);
  }
  return canvas;
}

/** How world pixels map onto the picture. */
function fit(track: Track) {
  const { width, height } = MAP_SIZE,
    { WORLD } = track;
  const scale = Math.min(
    (width - PAD * 2) / WORLD.width,
    (height - PAD * 2) / WORLD.height,
  );
  return {
    scale,
    ox: (width - WORLD.width * scale) / 2,
    oy: (height - WORLD.height * scale) / 2,
  };
}

/** A world position as a whole picture pixel (the HUD map's kart markers). */
export function mapPixel(track: Track, x: number, y: number) {
  const { scale, ox, oy } = fit(track);
  return { x: Math.floor(ox + x * scale), y: Math.floor(oy + y * scale) };
}

function paint(track: Track) {
  const { width, height } = MAP_SIZE;
  const theme = THEMES[track.theme];
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const c = canvas.getContext("2d")!;
  const image = c.createImageData(width, height);
  const put = (i: number, colour: number) => {
    image.data[i * 4] = colour >> 16;
    image.data[i * 4 + 1] = (colour >> 8) & 255;
    image.data[i * 4 + 2] = colour & 255;
    image.data[i * 4 + 3] = 255;
  };
  // Ground in broad mown stripes (park) or paving bands (street).
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      put(y * width + x, theme.ground[Math.floor((x + y) / 6) % 2]);

  const { points, layer } = track;
  const { scale, ox, oy } = fit(track);
  const at = (i: number) => {
    const p = points[(i + points.length) % points.length];
    return { x: ox + p.x * scale, y: oy + p.y * scale };
  };
  const road = Math.max(3, Math.round(track.ROAD * scale)),
    edge = road + 2;
  // A stroke drawn as a mask: every pixel it covers by half or more.
  const scratch = document.createElement("canvas");
  scratch.width = width;
  scratch.height = height;
  const s = scratch.getContext("2d", { willReadFrequently: true })!;
  const stroke = (
    runs: number[][],
    lineWidth: number,
    colour: number,
    shift = 0,
    cap: CanvasLineCap = "round",
  ) => {
    s.clearRect(0, 0, width, height);
    s.strokeStyle = "#fff";
    s.lineWidth = lineWidth;
    s.lineJoin = "round";
    s.lineCap = cap;
    for (const run of runs) {
      s.beginPath();
      run.forEach((i, n) => {
        const p = at(i);
        if (n) s.lineTo(p.x + shift, p.y + shift);
        else s.moveTo(p.x + shift, p.y + shift);
      });
      if (run.length === points.length + 1) s.closePath();
      s.stroke();
    }
    const cover = s.getImageData(0, 0, width, height).data;
    for (let i = 0; i < width * height; i++)
      if (cover[i * 4 + 3] >= 128) put(i, colour);
  };
  const loop = [Array.from({ length: points.length + 1 }, (_, i) => i)];
  // Stretches that go over the bridge are drawn again on top, with their
  // own edges and shadow, so the crossing reads as a bridge.
  const over: number[][] = [];
  layer.forEach((l, i) => {
    if (l !== LAYER.over) return;
    const last = over.at(-1);
    if (last && last.at(-1) === i) last.push(i + 1);
    else over.push([i, i + 1]);
  });
  stroke(loop, edge, theme.shadow, 1);
  stroke(loop, edge, theme.edge);
  stroke(loop, road, theme.road);
  if (over.length) {
    stroke(over, edge, theme.shadow, 1, "butt");
    stroke(over, edge, theme.edge, 0, "butt");
    stroke(over, road, theme.road, 0, "butt");
  }
  // Start line: a chequered bar across the road (start straights run left
  // to right, so it stands upright).
  const sx = Math.floor(ox + track.START.x * scale),
    sy = Math.round(oy + track.START.y * scale);
  for (let y = sy - Math.ceil(road / 2); y < sy + Math.ceil(road / 2); y++)
    for (const x of [sx, sx + 1])
      if (x >= 0 && y >= 0 && x < width && y < height)
        put(y * width + x, (x + y) % 2 ? 0x1f2a28 : 0xfafaf2);
  c.putImageData(image, 0, 0);
  return canvas;
}
