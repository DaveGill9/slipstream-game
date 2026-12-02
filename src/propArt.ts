// Track furniture is drawn at kart texture resolution: one cell is one world
// pixel. The same enamel, metalwork and double-stripe mark recur in each venue.
import { pixelPolygon, rect, SHADOW, type Ctx, type Point } from "./pixels";

export const METAL = {
  ink: "#25383a",
  steel: "#637879",
  rim: "#adbbb1",
  cream: "#f1e8c7",
};
const park = { paint: "#30756e", shade: "#224e50", trim: "#efbd64" };
const works = { paint: "#dca34e", shade: "#8a603e", trim: "#374e52" };
const city = { paint: "#bf5c45", shade: "#84483e", trim: "#f3ce91" };
export type Livery = typeof park;
export const circuitLivery = (id: string): Livery =>
  id === "foundry" ? works : id === "valencia" ? city : park;

export function stripes(c: Ctx, x: number, y: number, colour: string) {
  for (let row = 0; row < 5; row++) {
    rect(c, colour, x + 4 - row, y + row, 3, 1);
    rect(c, colour, x + 10 - row, y + row, 3, 1);
  }
}

export function turnedPanel(c: Ctx, centre: Point, angle: number) {
  const co = Math.cos(angle),
    si = Math.sin(angle);
  const corner = (x: number, y: number) => ({
    x: centre.x + x * co - y * si,
    y: centre.y + x * si + y * co,
  });
  return (colour: string, x: number, y: number, w: number, h: number) =>
    pixelPolygon(c, colour, [
      corner(x, y),
      corner(x + w, y),
      corner(x + w, y + h),
      corner(x, y + h),
    ]);
}

export function drawTyre(c: Ctx, x: number, y: number) {
  rect(c, METAL.ink, x - 4, y - 2, 8, 4);
  rect(c, METAL.ink, x - 2, y - 4, 4, 8);
  rect(c, "#405053", x - 3, y - 3, 6, 6);
  rect(c, METAL.steel, x - 2, y - 3, 3, 1);
  rect(c, "#182829", x - 1, y - 1, 2, 3);
}

export function spectator(
  c: Ctx,
  x: number,
  y: number,
  shirt: string,
  head: string,
) {
  rect(c, SHADOW, x + 2, y + 4, 6, 4);
  rect(c, "#5b6463", x + 1, y + 5, 2, 3);
  rect(c, "#5b6463", x + 4, y + 5, 2, 3);
  rect(c, shirt, x, y + 3, 7, 2);
  rect(c, shirt, x + 1, y + 2, 5, 4);
  rect(c, "rgba(255,244,213,0.35)", x + 1, y + 2, 2, 1);
  rect(c, head, x + 2, y, 3, 3);
  rect(c, "rgba(106,78,63,0.3)", x + 2, y, 3, 1);
}
export const HEADS = ["#d29873", "#99664e", "#edc49a", "#805942", METAL.cream];

export function parasol(c: Ctx, x: number, y: number, colour: string) {
  // Alternating fabric panels meet at the cap; the lower hem turns under.
  const r = 10;
  const panel = (t: number) => ({
    x: x + r * Math.cos(t),
    y: y + r * Math.sin(t),
  });
  const tips = Array.from({ length: 8 }, (_, i) =>
    panel(((i + 0.5) * Math.PI) / 4),
  );
  pixelPolygon(
    c,
    SHADOW,
    tips.map((p) => ({ x: p.x + 3, y: p.y + 4 })),
  );
  for (let i = 0; i < tips.length; i++) {
    const wedge = [
      { x: x - 1, y: y - 1 },
      tips[i],
      tips[(i + 1) % tips.length],
    ];
    pixelPolygon(c, i % 2 ? colour : METAL.cream, wedge);
    if (i < 3) pixelPolygon(c, "rgba(84,75,66,0.16)", wedge);
  }
  rect(c, "#ded9b8", x - 2, y - 2, 2, 2);
}
