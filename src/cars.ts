// What a player can choose for their car on the car screen, shared by the
// game and the room server (which checks what it is sent). A car is four
// indices into the lists below, so it is small to send and easy to check.
// The pictures are painted by src/kartArt.ts.
export interface Car {
  /** BODY_COLOURS index. */
  colour: number;
  /** TRIMS index: the stripes, and the rear wing on winged bodies. */
  trim: number;
  /** BODIES index. */
  body: number;
  /** STRIPES index. */
  stripes: number;
}
/** Body paint. Computer karts in a solo race take the colours the player
 * did not, and are named after them. */
export const BODY_COLOURS = [
  { name: "GOLD", value: 0xffd35a },
  { name: "BLUE", value: 0x70bfff },
  { name: "EMBER", value: 0xe97262 },
  { name: "MOSS", value: 0x91c876 },
  { name: "VIOLET", value: 0xb38cde },
  { name: "GHOST", value: 0xe7eee2 },
  { name: "ROSE", value: 0xec91b4 },
  { name: "MINT", value: 0x64d7c4 },
  { name: "TANGO", value: 0xf08a3c },
  { name: "COBALT", value: 0x4b63d6 },
  { name: "CRIMSON", value: 0xc9363c },
  { name: "LIME", value: 0xc4dd52 },
] as const;
/** Trim paint. SHADE is a deep shade of the body colour (value -1), which
 * is what pale cars wear by default, since cream would not show on them. */
export const TRIMS = [
  { name: "CREAM", value: 0xf1e8c7 },
  { name: "SHADE", value: -1 },
  { name: "WHITE", value: 0xfafaf2 },
  { name: "BLACK", value: 0x283234 },
  { name: "GOLD", value: 0xf2c63e },
  { name: "RED", value: 0xd8473c },
  { name: "BLUE", value: 0x3d6ee0 },
  { name: "GREEN", value: 0x3e9d5a },
  { name: "SILVER", value: 0xadb9b5 },
] as const;
export const SHADE = 1;
/** Body shapes (SHAPES in src/kartArt.ts). */
export const BODIES = [
  { id: "gt", name: "GT" },
  { id: "gtWing", name: "GT WING" },
  { id: "coupe", name: "COUPE" },
  { id: "block", name: "BLOCK" },
  { id: "blockWing", name: "BLOCK WING" },
] as const;
/** Stripe patterns (LIVERIES in src/kartArt.ts). */
export const STRIPES = [
  { id: "twin", name: "TWIN STRIPES" },
  { id: "centre", name: "CENTRE STRIPE" },
  { id: "wide", name: "WIDE STRIPE" },
  { id: "plain", name: "PLAIN" },
] as const;
export type BodyId = (typeof BODIES)[number]["id"];
export type StripesId = (typeof STRIPES)[number]["id"];

/** Whether a colour is pale enough that cream trim would not show. */
export function pale(value: number) {
  const r = (value >> 16) & 255,
    g = (value >> 8) & 255,
    b = value & 255;
  return 0.299 * r + 0.587 * g + 0.114 * b > 195;
}
/** The trim a car gets when nobody picked one: cream, or a deep shade of
 * its own colour on pale cars. */
export const autoTrim = (colour: number) =>
  pale(BODY_COLOURS[colour]?.value ?? 0) ? SHADE : 0;
export const DEFAULT_CAR: Car = { colour: 0, trim: SHADE, body: 0, stripes: 0 };

const pickIndex = (value: unknown, list: readonly unknown[], fallback: number) =>
  Number.isInteger(value) && (value as number) >= 0 && (value as number) < list.length
    ? (value as number)
    : fallback;
/** A valid car from anything (saved settings, a network message): each
 * part out of range falls back to the default car's. */
export function normaliseCar(data: unknown): Car {
  const d = (data && typeof data === "object" ? data : {}) as Record<
    string,
    unknown
  >;
  return {
    colour: pickIndex(d.colour, BODY_COLOURS, DEFAULT_CAR.colour),
    trim: pickIndex(d.trim, TRIMS, DEFAULT_CAR.trim),
    body: pickIndex(d.body, BODIES, DEFAULT_CAR.body),
    stripes: pickIndex(d.stripes, STRIPES, DEFAULT_CAR.stripes),
  };
}
export const sameCar = (a: Car, b: Car) =>
  a.colour === b.colour &&
  a.trim === b.trim &&
  a.body === b.body &&
  a.stripes === b.stripes;
