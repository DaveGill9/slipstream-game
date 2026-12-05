// The car screen: a big pixel preview of your car on one side and a
// selector for each part on the other (colour, trim, body, stripes), plus a
// driver name for online races. The car is saved in localStorage.
import {
  BODIES,
  BODY_COLOURS,
  STRIPES,
  TRIMS,
  normaliseCar,
  DEFAULT_CAR,
  type Car,
} from "./cars";
import {
  carLook,
  paintKart,
  paintKartShadow,
  KART_TEXTURE,
  trimCss,
} from "./kartArt";
import { element, selector, type Menu, type Selector } from "./menu";

const carKey = "slipstream-car";
export const nameKey = "slipstream-name";
export function loadCar(): Car {
  try {
    return normaliseCar(JSON.parse(localStorage.getItem(carKey) || "null"));
  } catch {
    return { ...DEFAULT_CAR };
  }
}
export function saveCar(car: Car) {
  try {
    localStorage.setItem(carKey, JSON.stringify(car));
  } catch {
    /* The car still applies for this visit. */
  }
}
export function loadName() {
  try {
    return localStorage.getItem(nameKey) || "";
  } catch {
    return "";
  }
}
export function saveName(name: string) {
  try {
    localStorage.setItem(nameKey, name);
  } catch {
    /* The name still applies for this visit. */
  }
}
const hex = (value: number) => `#${value.toString(16).padStart(6, "0")}`;
/** The CSS colour of a car's body. */
export const carCss = (car: Car) => hex(BODY_COLOURS[car.colour].value);

/** The car (nose to the right) on a KART_TEXTURE canvas, for lists. */
export function carIcon(car: Car) {
  const canvas = element("canvas", "car-icon");
  canvas.width = KART_TEXTURE.width;
  canvas.height = KART_TEXTURE.height;
  const { colour, design } = carLook(car);
  paintKart(canvas.getContext("2d")!, colour, design);
  return canvas;
}

/** The preview: the car nose up in a painted bay on the garage floor. Art
 * pixels; the canvas is shown scaled up (see .car-preview canvas). */
const PREVIEW = { width: 36, height: 42 };
function paintPreview(canvas: HTMLCanvasElement, car: Car) {
  const { width, height } = PREVIEW;
  const c = canvas.getContext("2d")!;
  // Floor: concrete slabs with dark joints.
  c.fillStyle = "#33483f";
  c.fillRect(0, 0, width, height);
  c.fillStyle = "#2d4038";
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      if ((x * 7 + y * 13) % 17 === 0) c.fillRect(x, y, 1, 1);
  c.fillStyle = "#263830";
  c.fillRect(0, 20, width, 1);
  c.fillRect(17, 0, 1, 20);
  // The bay: a cream box open at the bottom.
  c.fillStyle = "#c5bea0";
  c.fillRect(4, 4, 28, 1);
  c.fillRect(4, 4, 1, 35);
  c.fillRect(31, 4, 1, 35);
  // The car turned nose up, with its shadow down and to the right like
  // the karts on track.
  const { colour, design } = carLook(car);
  const kart = document.createElement("canvas"),
    shade = document.createElement("canvas");
  kart.width = shade.width = KART_TEXTURE.width;
  kart.height = shade.height = KART_TEXTURE.height;
  paintKart(kart.getContext("2d")!, colour, design);
  paintKartShadow(shade.getContext("2d")!, design);
  const left = Math.round((width - KART_TEXTURE.height) / 2),
    top = 7;
  for (const [image, dx, dy] of [
    [shade, 2, 3],
    [kart, 0, 0],
  ] as const) {
    c.save();
    c.translate(left + dx, top + dy + KART_TEXTURE.width);
    c.rotate(-Math.PI / 2);
    c.drawImage(image, 0, 0);
    c.restore();
  }
}

export interface CarScreen {
  status: HTMLElement;
  /** The name typed so far (online), trimmed. */
  name(): string;
}
/** Fills `menu` with the car screen. `name` (online only) adds the driver
 * name box, which must be filled in before `next` runs. `change` hears
 * every change, so the game can show the car behind the menu. */
export function carScreen(
  menu: Menu,
  {
    title,
    subtitle,
    car,
    name,
    next,
    nextLabel,
    back,
    backLabel = "BACK",
    change = () => {},
  }: {
    title: string;
    subtitle: string;
    car: Car;
    name?: string;
    next: (car: Car, name: string) => void;
    nextLabel: string;
    back: () => void;
    backLabel?: string;
    change?: (car: Car) => void;
  },
): CarScreen {
  car = { ...car };
  menu.open(title, subtitle, { wide: true });
  menu.back = back;
  const layout = element("div", "car-layout"),
    stage = element("div", "car-preview"),
    canvas = element("canvas"),
    caption = element("p", "car-caption"),
    parts = element("div", "car-parts"),
    status = element("p", "room-status");
  status.setAttribute("role", "status");
  canvas.width = PREVIEW.width;
  canvas.height = PREVIEW.height;
  stage.append(canvas, caption);
  layout.append(stage, parts);
  menu.add(layout);

  let nameBox: HTMLInputElement | undefined;
  if (name !== undefined) {
    const row = element("label", "car-name");
    nameBox = element("input");
    nameBox.type = "text";
    nameBox.maxLength = 12;
    nameBox.autocomplete = "off";
    nameBox.spellcheck = false;
    nameBox.placeholder = "TYPE YOUR NAME";
    nameBox.value = name;
    nameBox.addEventListener("input", () => {
      // Only what the server keeps (see cleanName in server/rooms.mjs).
      nameBox!.value = nameBox!.value.replace(/[^a-zA-Z0-9 _-]/g, "");
      status.textContent = "";
    });
    row.append(element("span", "pick-label", "DRIVER NAME"), nameBox);
    parts.append(row);
  }

  const picks: Selector[] = [];
  const show = () => {
    paintPreview(canvas, car);
    caption.textContent = `${BODY_COLOURS[car.colour].name} ${BODIES[car.body].name}`;
    // The trim swatches follow the body colour (SHADE is a shade of it).
    trim.setChoices(trimChoices(), car.trim);
    canvas.getAnimations?.().forEach((a) => a.cancel());
    canvas.animate?.(
      [{ transform: "translateY(-3%)" }, { transform: "none" }],
      { duration: 140, easing: "steps(2, end)" },
    );
  };
  const update = (part: keyof Car) => (value: number) => {
    car[part] = value;
    saveCar(car);
    show();
    change({ ...car });
  };
  const trimChoices = () =>
    TRIMS.map((t, i) => ({
      text: t.name,
      swatch: trimCss({ ...car, trim: i }),
    }));
  const tick = () => menu.tick();
  const colour = selector(
    "COLOUR",
    BODY_COLOURS.map((c) => ({ text: c.name, swatch: hex(c.value) })),
    car.colour,
    update("colour"),
    { tick },
  );
  const trim = selector("TRIM", trimChoices(), car.trim, update("trim"), {
    tick,
  });
  const body = selector(
    "BODY",
    BODIES.map((b) => ({ text: b.name })),
    car.body,
    update("body"),
    { tick },
  );
  const stripes = selector(
    "STRIPES",
    STRIPES.map((s) => ({ text: s.name })),
    car.stripes,
    update("stripes"),
    { tick },
  );
  picks.push(colour, trim, body, stripes);
  parts.append(...picks.map((p) => p.root));
  const random = element("button", "room-back menu-button menu-small");
  random.type = "button";
  random.append(element("span", "", "RANDOM CAR"));
  random.addEventListener("click", () => {
    const roll = (n: number) => Math.floor(Math.random() * n);
    car = {
      colour: roll(BODY_COLOURS.length),
      trim: roll(TRIMS.length),
      body: roll(BODIES.length),
      stripes: roll(STRIPES.length),
    };
    colour.set(car.colour);
    body.set(car.body);
    stripes.set(car.stripes);
    saveCar(car);
    show();
    change({ ...car });
  });
  parts.append(random);

  menu.add(status);
  const actions = element("div", "menu-actions");
  menu.add(actions);
  menu
    .into(actions)
    .button(backLabel, back)
    .button(
      nextLabel,
      () => {
        const typed = nameBox?.value.trim() ?? "";
        if (nameBox && !typed) {
          status.textContent = "Type a driver name first.";
          nameBox.focus();
          return;
        }
        if (nameBox) saveName(typed);
        next({ ...car }, typed);
      },
      { primary: true, key: "ENTER" },
    )
    .into(menu.board);
  show();
  menu.focus();
  return { status, name: () => nameBox?.value.trim() ?? "" };
}
