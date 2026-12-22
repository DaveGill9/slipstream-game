// Podium pictures (src/podium.ts), small pixel canvases shown scaled up in
// the menu board like the car screen's preview: the medal for a race, the
// cars on the cup podium and the cup's trophy. Drawn in the game's own
// style: chunky, lit from the top left, a dark ink edge like the cars, and
// colours a touch muted towards the menus' green-grey.
import type { Car } from "./cars";
import {
  carLook,
  KART_TEXTURE,
  paintKart,
  paintKartShadow,
  trimCss,
} from "./kartArt";
import { carCss } from "./garage";

const INK = "#172f2b";
/** Metal ramps, light to deep: gold, silver, bronze, and steel for a
 * finisher outside the top three. */
const METALS = [
  ["#fff0b0", "#f4cf68", "#d8a43c", "#a8742c", "#6e4a22"],
  ["#f4f6ee", "#cdd6d2", "#a3b0ae", "#76837f", "#4c5856"],
  ["#f6cda2", "#dd9b63", "#b8743f", "#8a522c", "#5a3520"],
  ["#d0dccb", "#a3b4a8", "#7d8f86", "#5b6c64", "#3c4a45"],
] as const;
/** CSS colour of each place's metal (for the text beside the medal). */
export const metalCss = (place: number) =>
  METALS[Math.min(place, 4) - 1][1];

/** Pixel digits, 5 × 7. */
const DIGITS = [
  ["01110", "10001", "10011", "10101", "11001", "10001", "01110"],
  ["00100", "01100", "00100", "00100", "00100", "00100", "01110"],
  ["01110", "10001", "00001", "00110", "01000", "10000", "11111"],
  ["11110", "00001", "00001", "01110", "00001", "00001", "11110"],
  ["00010", "00110", "01010", "10010", "11111", "00010", "00010"],
  ["11111", "10000", "11110", "00001", "00001", "10001", "01110"],
  ["00110", "01000", "10000", "11110", "10001", "10001", "01110"],
  ["11111", "00001", "00010", "00100", "01000", "01000", "01000"],
  ["01110", "10001", "10001", "01110", "10001", "10001", "01110"],
  ["01110", "10001", "10001", "01111", "00001", "00010", "01100"],
];

function canvas(width: number, height: number, className: string) {
  const c = document.createElement("canvas");
  c.width = width;
  c.height = height;
  c.className = className;
  c.setAttribute("aria-hidden", "true");
  return c;
}

/** The race medal for `place`: a ribbon in the car's colour with its trim
 * down the middle, a clasp, and a disc with the place embossed on it. */
export function medal(place: number, car: Car) {
  const W = 34,
    H = 50;
  const c = canvas(W, H, "podium-medal");
  const g = c.getContext("2d")!;
  const dot = (x: number, y: number, colour: string) => {
    g.fillStyle = colour;
    g.fillRect(x, y, 1, 1);
  };
  const [hi, light, mid, dark, deep] = METALS[Math.min(place, 4) - 1];
  const body = carCss(car),
    trim = trimCss(car);
  // Ribbon: two straps meeting in a V behind the clasp; the far one shaded.
  for (const far of [true, false])
    for (let y = 0; y < 20; y++) {
      const slope = y * 0.42;
      const from = far ? 19 - slope : 6 + slope,
        to = from + 9;
      for (let x = Math.round(from); x < Math.round(to); x++) {
        const across = x - Math.round(from);
        let colour = across === 0 || across === 8 ? INK : body;
        if (across >= 3 && across <= 5) colour = trim;
        dot(x, y, colour);
        if (far && colour !== INK) {
          g.fillStyle = "#0e1f1c66";
          g.fillRect(x, y, 1, 1);
        }
      }
    }
  // The clasp.
  g.fillStyle = INK;
  g.fillRect(11, 17, 12, 5);
  g.fillStyle = mid;
  g.fillRect(12, 18, 10, 3);
  g.fillStyle = light;
  g.fillRect(12, 18, 10, 1);
  // The disc.
  const cx = 16.5,
    cy = 35,
    r = 14;
  for (let y = cy - r - 1; y <= cy + r + 1; y++)
    for (let x = 0; x < W; x++) {
      const px = x + 0.5 - cx,
        py = Math.floor(y) + 0.5 - cy;
      const d = Math.hypot(px, py);
      if (d > r) continue;
      // Light from the top left: -1 lit, +1 shaded.
      const side = (px + py) / (r * 1.41);
      let colour: string;
      if (d > r - 1) colour = INK;
      else if (d > r - 3) colour = side < -0.3 ? hi : side < 0.25 ? mid : deep;
      else if (d > r - 4) colour = side < 0 ? dark : deep;
      else colour = side < -0.45 ? light : side < 0.4 ? mid : dark;
      dot(x, Math.floor(y), colour);
    }
  // A glint on the rim.
  dot(8, 28, "#fffbea");
  dot(9, 27, "#fffbea");
  // The place, embossed: a dark face with a lit edge below and right.
  const text = String(place);
  const size = text.length > 1 ? 1 : 2;
  const width = text.length * 5 * size + (text.length - 1) * size;
  let left = Math.round(cx - width / 2),
    top = Math.round(cy - (7 * size) / 2);
  for (const ch of text) {
    DIGITS[+ch].forEach((row, j) => {
      for (let i = 0; i < 5; i++)
        if (row[i] === "1") {
          g.fillStyle = light;
          g.fillRect(left + i * size + 1, top + j * size + 1, size, size);
        }
    });
    DIGITS[+ch].forEach((row, j) => {
      for (let i = 0; i < 5; i++)
        if (row[i] === "1") {
          g.fillStyle = deep;
          g.fillRect(left + i * size, top + j * size, size, size);
        }
    });
    left += 6 * size;
  }
  return c;
}

/** A car parked nose up with its shadow, for the cup podium's steps. */
export function podiumCar(car: Car) {
  const { width, height } = KART_TEXTURE;
  const c = canvas(height + 3, width + 3, "podium-car");
  const g = c.getContext("2d")!;
  const { colour, design } = carLook(car);
  const kart = document.createElement("canvas"),
    shade = document.createElement("canvas");
  kart.width = shade.width = width;
  kart.height = shade.height = height;
  paintKart(kart.getContext("2d")!, colour, design);
  paintKartShadow(shade.getContext("2d")!, design);
  for (const [image, dx, dy] of [
    [shade, 2, 3],
    [kart, 0, 0],
  ] as const) {
    g.save();
    g.translate(dx, dy + width);
    g.rotate(-Math.PI / 2);
    g.drawImage(image, 0, 0);
    g.restore();
  }
  return c;
}

/** The cup: a gold trophy with handles on a dark plinth with a cream
 * plate, ribbons in the champion's car colours tied to the handles. */
export function trophy(car: Car) {
  const W = 40,
    H = 46;
  const c = canvas(W, H, "podium-trophy");
  const g = c.getContext("2d")!;
  const [hi, light, mid, dark, deep] = METALS[0];
  const cx = W / 2;
  const fill = (x: number, y: number, w: number, h: number, colour: string) => {
    g.fillStyle = colour;
    g.fillRect(x, y, w, h);
  };
  /** One row of a gold shape from `l` to `r`: ink ends, lit on the left. */
  const row = (y: number, l: number, r: number) => {
    const width = r - l;
    for (let x = l; x < r; x++) {
      const t = (x - l) / Math.max(1, width - 1);
      const colour =
        x === l || x === r - 1
          ? INK
          : t < 0.2
            ? light
            : t < 0.32
              ? hi
              : t < 0.62
                ? mid
                : t < 0.85
                  ? dark
                  : deep;
      fill(x, y, 1, 1, colour);
    }
  };
  // Handles: rings either side of the bowl, drawn first so it covers them.
  for (const side of [-1, 1]) {
    const hx = cx + side * 12;
    for (let y = 6; y <= 19; y++)
      for (let x = -6; x <= 6; x++) {
        const d = Math.hypot(x / 6, (y - 12.5) / 6.5);
        if (d > 1 || d < 0.55) continue;
        const colour = d > 0.88 || d < 0.66 ? INK : y < 11 ? light : dark;
        fill(Math.round(hx + x), y, 1, 1, colour);
      }
  }
  // Ribbons hanging from the handles.
  const body = carCss(car),
    trim = trimCss(car);
  for (const side of [-1, 1]) {
    const x0 = Math.round(cx + side * 15) - (side < 0 ? 2 : 0);
    for (let y = 17; y < 30; y++) {
      const sway = Math.round(Math.sin(y * 0.6) * 0.8) * side;
      fill(x0 + sway - 1, y, 1, 1, INK);
      fill(x0 + sway, y, 2, 1, y % 4 < 2 ? body : trim);
      fill(x0 + sway + 2, y, 1, 1, INK);
    }
    fill(x0 - 1, 30, 4, 1, INK);
  }
  // The bowl: an open rim (seen a little from above), tapering to the stem.
  fill(cx - 13, 3, 26, 1, INK);
  for (let y = 4; y <= 22; y++) {
    const t = (y - 4) / 18;
    const half = Math.round(13 - t * t * 9);
    row(y, cx - half, cx + half);
  }
  // The inside of the rim and its lip.
  fill(cx - 11, 4, 22, 2, deep);
  fill(cx - 12, 6, 24, 1, hi);
  // A star on the front.
  const star = ["..x..", "..x..", "xxxxx", ".xxx.", ".x.x."];
  star.forEach((line, j) => {
    for (let i = 0; i < 5; i++)
      if (line[i] === "x") fill(cx - 3 + i, 10 + j, 1, 1, hi);
  });
  // Stem, knot and foot.
  for (let y = 23; y <= 27; y++) row(y, cx - 2, cx + 2);
  row(25, cx - 4, cx + 4);
  for (let y = 28; y <= 31; y++) row(y, cx - 6 - (y - 28), cx + 6 + (y - 28));
  fill(cx - 10, 32, 20, 1, INK);
  // Plinth: dark wood with a cream plate.
  fill(cx - 12, 33, 24, 13, INK);
  fill(cx - 11, 33, 22, 12, "#4b3a2e");
  fill(cx - 11, 33, 22, 1, "#6c5442");
  fill(cx - 11, 44, 22, 1, "#33271f");
  fill(cx - 7, 37, 14, 5, INK);
  fill(cx - 6, 38, 12, 3, "#e4dcbc");
  fill(cx - 6, 40, 12, 1, "#c5bea0");
  return c;
}

// One backdrop behind the podium: confetti and twinkles.
export function celebration() {
  const canvas = document.createElement("canvas");
  canvas.width = 336;
  canvas.height = 122;
  canvas.className = "podium-sky";
  canvas.setAttribute("aria-hidden", "true");
  const ctx = canvas.getContext("2d")!;
  const colors = ["#fbd769", "#75dfce", "#ff8a82", "#f6eecc", "#99aeff"];
  for (let i = 0; i < 50; i++) {
    const x = (i * 107 + 11) % canvas.width;
    const y = (i * i * 13 + i * 3 + 7) % 93;
    ctx.fillStyle = colors[i % colors.length];
    ctx.fillRect(x, y, 2, 2);
    ctx.fillRect(x, y + 2, 1, 1);
  }
  for (const x of [13, 62, 107, 132, 201, 233, 279, 320]) {
    const y = 6 + (x * 13) % 49;
    ctx.fillStyle = "#ffe999";
    ctx.fillRect(x - 3, y, 7, 1);
    ctx.fillRect(x, y - 3, 1, 7);
    ctx.fillStyle = "#fffbea";
    ctx.fillRect(x - 1, y - 1, 3, 3);
  }
  return canvas;
}
