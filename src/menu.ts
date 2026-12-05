// The menus: HTML drawn over the game in the same pixel style as the HUD
// (Press Start 2P, sized in whole screen pixels through --p, see index.html),
// so they stay sharp at the screen's full resolution.
//
// A screen is a board (`Menu.open`) filled with buttons, selectors and
// whatever else it needs. Keyboard: Up / Down move between rows, Left /
// Right step the selector or carousel in focus, Enter presses the focused
// button (or the screen's main one) and Escape goes back.
export const element = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = "",
  text = "",
) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
};
/** What Left / Right do on a selector or carousel that has focus. */
const steppers = new WeakMap<HTMLElement, (by: number) => void>();
/** Rows Up / Down move between. Arrows inside selectors and carousels
 * are left out: Left / Right do their job. */
const FOCUSABLE =
  ".pick:not([data-locked]), .carousel:not([data-locked]), input, button:not(:disabled):not(.pick-arrow):not(.carousel-arrow)";

/** A pixel arrow (a stepped triangle) pointing left or right. */
export function arrowIcon(way: "left" | "right") {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 4 7");
  svg.setAttribute("shape-rendering", "crispEdges");
  svg.setAttribute("aria-hidden", "true");
  svg.classList.add("pixel-arrow");
  // Columns of 1, 3, 5 and 7 pixels, the point first.
  [1, 3, 5, 7].forEach((height, i) => {
    const r = document.createElementNS(ns, "rect");
    r.setAttribute("x", String(way === "left" ? i : 3 - i));
    r.setAttribute("y", String((7 - height) / 2));
    r.setAttribute("width", "1");
    r.setAttribute("height", String(height));
    svg.append(r);
  });
  return svg;
}

/** Calls `step(-1)` / `step(1)` when a pointer is dragged sideways across
 * `area` (a swipe), and stops the click that ends the drag. */
export function swipe(area: HTMLElement, step: (by: number) => void) {
  let from: { x: number; y: number; id: number } | null = null;
  let swiped = false;
  area.addEventListener("pointerdown", (event) => {
    from = { x: event.clientX, y: event.clientY, id: event.pointerId };
    swiped = false;
  });
  area.addEventListener("pointermove", (event) => {
    if (!from || event.pointerId !== from.id) return;
    const dx = event.clientX - from.x,
      dy = event.clientY - from.y;
    if (Math.abs(dx) > 28 && Math.abs(dx) > Math.abs(dy) * 1.5) {
      step(dx < 0 ? 1 : -1);
      swiped = true;
      // One step per swipe; keep watching for the next one from here.
      from = { ...from, x: event.clientX, y: event.clientY };
    }
  });
  const end = () => (from = null);
  area.addEventListener("pointerup", end);
  area.addEventListener("pointercancel", end);
  area.addEventListener("pointerleave", end);
  area.addEventListener(
    "click",
    (event) => {
      if (swiped) {
        event.stopPropagation();
        event.preventDefault();
        swiped = false;
      }
    },
    true,
  );
}

export type Choice = { text: string; swatch?: string };
export type Selector = {
  root: HTMLElement;
  value: number;
  set(value: number): void;
  setChoices(choices: Choice[], value?: number): void;
  lock(locked: boolean): void;
};
/** A row you swipe through: ◀ VALUE ▶, with a pip for each choice. Left
 * and Right step it while it has focus. `wrap` goes round from the last
 * choice to the first. */
export function selector(
  label: string,
  choices: Choice[],
  value: number,
  change: (value: number) => void,
  { wrap = true, tick = () => {} } = {},
): Selector {
  const root = element("div", "pick"),
    head = element("span", "pick-label", label),
    box = element("div", "pick-box"),
    prev = element("button", "pick-arrow"),
    next = element("button", "pick-arrow"),
    shown = element("span", "pick-value"),
    swatch = element("i", "pick-swatch"),
    text = element("span", "pick-text"),
    pips = element("span", "pick-pips");
  root.tabIndex = 0;
  root.setAttribute("role", "group");
  root.setAttribute("aria-label", label);
  prev.type = next.type = "button";
  prev.tabIndex = next.tabIndex = -1;
  prev.setAttribute("aria-label", `Previous ${label.toLowerCase()}`);
  next.setAttribute("aria-label", `Next ${label.toLowerCase()}`);
  prev.append(arrowIcon("left"));
  next.append(arrowIcon("right"));
  shown.append(swatch, text);
  box.append(prev, shown, next);
  root.append(head, box, pips);
  const self: Selector = {
    root,
    value,
    set(v) {
      self.value = v;
      const choice = choices[v];
      text.textContent = choice?.text ?? "";
      swatch.hidden = !choice?.swatch;
      if (choice?.swatch) swatch.style.background = choice.swatch;
      Array.from(pips.children).forEach((pip, i) =>
        pip.classList.toggle("on", i === v),
      );
      prev.disabled = !wrap && v <= 0;
      next.disabled = !wrap && v >= choices.length - 1;
    },
    setChoices(list, v = self.value) {
      choices = list;
      pips.replaceChildren(...list.map(() => element("i")));
      self.set(Math.min(v, list.length - 1));
    },
    lock(locked) {
      root.toggleAttribute("data-locked", locked);
      root.tabIndex = locked ? -1 : 0;
    },
  };
  const step = (by: number) => {
    if (root.hasAttribute("data-locked") || choices.length < 2) return;
    let v = self.value + by;
    if (wrap) v = (v + choices.length) % choices.length;
    else v = Math.max(0, Math.min(choices.length - 1, v));
    if (v === self.value) return;
    self.set(v);
    // A little bump in the direction of travel.
    shown.dataset.bump = by < 0 ? "left" : "right";
    shown.getAnimations?.().forEach((a) => a.cancel());
    shown.animate?.(
      [
        { transform: `translateX(${by < 0 ? -6 : 6}%)`, opacity: 0.4 },
        { transform: "none", opacity: 1 },
      ],
      { duration: 120, easing: "steps(3, end)" },
    );
    tick();
    change(v);
  };
  prev.addEventListener("click", () => step(-1));
  next.addEventListener("click", () => step(1));
  swipe(box, step);
  steppers.set(root, step);
  self.setChoices(choices, value);
  return self;
}

export class Menu {
  root = element("div", "room-overlay");
  board = element("section", "room-board");
  /** Where the chained builders below put things. */
  target: HTMLElement = this.board;
  /** Escape on this screen (none: Escape is left to the game). */
  back?: () => void;
  /** Enter on this screen when no button has focus. */
  primary?: HTMLButtonElement;
  /** The click sound, for selector steps that are not button clicks. */
  tick = () => {};
  constructor() {
    this.root.style.display = "none";
    this.root.append(this.board);
    document.body.append(this.root);
    document.addEventListener("keydown", (event) => this.key(event));
  }
  get isOpen() {
    return this.root.style.display !== "none";
  }
  open(title: string, subtitle: string, { wide = false } = {}) {
    this.board.className = wide ? "room-board menu-wide" : "room-board";
    delete this.board.dataset.screen;
    this.target = this.board;
    this.back = undefined;
    this.primary = undefined;
    this.board.replaceChildren(
      element("h1", "", title),
      element("p", "menu-sub", subtitle),
    );
    this.root.style.display = "grid";
    return this;
  }
  close() {
    this.root.style.display = "none";
    this.board.replaceChildren();
    this.back = undefined;
    this.primary = undefined;
  }
  /** Puts the chained builders' output into `node` (until the next call). */
  into(node: HTMLElement) {
    this.target = node;
    return this;
  }
  button(
    label: string,
    action: () => void,
    { primary = false, key = "" } = {},
  ) {
    const button = element(
      "button",
      primary ? "menu-button" : "menu-button room-back",
    );
    button.type = "button";
    button.append(element("span", "", label));
    if (key) button.append(element("span", "menu-key", key));
    button.addEventListener("click", action);
    this.target.append(button);
    if (primary && !this.primary) this.primary = button;
    return this;
  }
  /** Adds ready-made content, such as the podium. */
  add(node: HTMLElement, wide = false) {
    if (wide) this.board.classList.add("room-wide");
    this.target.append(node);
    return this;
  }
  heading(text: string) {
    this.target.append(element("h3", "", text));
    return this;
  }
  note(text: string) {
    this.target.append(element("p", "room-hint", text));
    return this;
  }
  /** A selector row (see selector()), with the click sound. */
  pick(
    label: string,
    choices: Choice[],
    value: number,
    change: (value: number) => void,
    wrap = true,
  ) {
    this.target.append(
      selector(label, choices, value, change, { wrap, tick: () => this.tick() })
        .root,
    );
    return this;
  }
  /** A 0 to 1 volume slider. */
  slider(
    label: string,
    value: number,
    change: (value: number) => void,
    released?: () => void,
  ) {
    const row = element("label", "menu-row"),
      input = element("input"),
      readout = element("span", "menu-value");
    const show = () => (readout.textContent = `${input.value}%`);
    input.type = "range";
    input.min = "0";
    input.max = "100";
    input.step = "5";
    input.value = String(Math.round(value * 100));
    show();
    input.addEventListener("input", () => {
      show();
      change(Number(input.value) / 100);
    });
    if (released) input.addEventListener("change", released);
    row.append(element("span", "", label), input, readout);
    this.target.append(row);
    return this;
  }
  /** A checkbox; `tag` marks it (data-<tag>) so other code can find it. */
  toggle(
    label: string,
    value: boolean,
    change: (value: boolean) => void,
    tag = "",
  ) {
    const row = element("label", "menu-check"),
      input = element("input");
    input.type = "checkbox";
    if (tag) input.dataset[tag] = "";
    input.checked = value;
    input.addEventListener("change", () => change(input.checked));
    row.append(input, element("span", "", label));
    this.target.append(row);
    return this;
  }
  keys(rows: [string, string][]) {
    const list = element("dl", "menu-keys");
    for (const [key, action] of rows)
      list.append(element("dt", "", key), element("dd", "", action));
    this.target.append(list);
    return this;
  }
  /** Gives the first row focus, so the keyboard works straight away. A
   * name box that still needs filling in goes first. */
  focus(node?: HTMLElement | null) {
    const empty = this.board.querySelector<HTMLInputElement>(
      "input[type=text]:placeholder-shown",
    );
    (node ?? empty ?? this.rows()[0])?.focus({ preventScroll: true });
    return this;
  }
  rows() {
    return Array.from(this.board.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
      (node) => node.offsetParent !== null,
    );
  }
  key(event: KeyboardEvent) {
    if (!this.isOpen) return;
    const focused = document.activeElement as HTMLElement | null;
    const inside = !!focused && this.board.contains(focused);
    const typing = inside && focused!.matches("input:not([type=checkbox])");
    const done = () => {
      event.preventDefault();
      event.stopPropagation();
    };
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      if (typing && focused!.matches("input[type=range]")) return;
      const rows = this.rows();
      if (!rows.length) return;
      const at = inside ? rows.indexOf(focused!) : -1;
      const by = event.key === "ArrowDown" ? 1 : -1;
      const next =
        at < 0 ? (by > 0 ? 0 : rows.length - 1) : (at + by + rows.length) % rows.length;
      rows[next].focus({ preventScroll: false });
      done();
    } else if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      if (typing) return;
      const step = inside ? steppers.get(focused!) : undefined;
      if (!step) return;
      step(event.key === "ArrowLeft" ? -1 : 1);
      done();
    } else if (event.key === "Enter") {
      if (event.repeat) return done();
      const form = inside ? (focused as HTMLInputElement).form : null;
      if (inside && focused!.matches("button"))
        (focused as HTMLButtonElement).click();
      else if (form) form.requestSubmit();
      else if (this.primary && !this.primary.disabled) this.primary.click();
      else return;
      done();
    } else if (event.key === "Escape" && this.back) {
      this.back();
      done();
    }
  }
}
/** Registers what Left / Right do on a focusable `node` (a carousel). */
export const stepper = (node: HTMLElement, step: (by: number) => void) =>
  steppers.set(node, step);
