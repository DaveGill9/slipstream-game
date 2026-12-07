// In-race HUD. It is HTML drawn over the game, not part of the pixel canvas:
// the canvas is only 432 px tall and stretched to fit the window, which made
// HUD text blurry and blocky. Here a pixel font is drawn at the screen's own
// resolution, with every font pixel a whole number of screen pixels, so the
// HUD keeps the retro look but stays sharp.
import { MAP_SIZE, mapPixel, trackMap } from "./trackMap";
import type { Track } from "./track";
const fontUrl = new URL("../assets/fonts/press-start-2p.woff2", import.meta.url)
  .href;
// Without the font the HUD falls back to bold monospace.
try {
  const font = new FontFace("Press Start 2P", `url(${fontUrl})`);
  // (The project's TypeScript DOM types leave out FontFaceSet.add.)
  (document.fonts as unknown as { add(font: FontFace): void }).add(font);
  font.load().catch(() => {});
} catch {
  /* Very old browsers: the fallback font is used. */
}
/** Screen pixels per HUD pixel: 2 on a 1080p screen, 5 on 4K. */
const unit = () =>
  Math.max(1, Math.round((innerHeight * devicePixelRatio) / 450));
/** Lights in the rev bar beside the gear. */
const REV_LIGHTS = 10;
export interface HudMap {
  track: Track;
  karts: { x: number; y: number; color: string; me: boolean }[];
}
export class Hud {
  root = document.createElement("div");
  private nodes: Record<string, HTMLElement> = {};
  private shown: Record<string, string> = {};
  private canvas: HTMLCanvasElement;
  private tagLayer!: HTMLElement;
  private tagNodes: HTMLElement[] = [];
  constructor() {
    this.root.className = "hud";
    this.root.innerHTML = `
      <div class="hud-tags"></div>
      <div class="hud-left">
        <div class="hud-panel hud-race">
          <span><span data-hud="position"></span><i class="hud-arrow"></i></span><span data-hud="lap"></span>
          <span data-hud="time"></span><span data-hud="track" class="hud-dim"></span>
        </div>
        <div class="hud-panel hud-timing">
          <span class="hud-dim">LAP</span><span data-hud="lapTime"></span>
          <span class="hud-dim">LAST</span><span data-hud="lastLap"></span>
          <span class="hud-dim">BEST</span><span data-hud="bestLap"></span>
        </div>
      </div>
      <div class="hud-panel hud-speed">
        <span><span data-hud="speed"></span> <span class="hud-dim">KM/H</span></span>
        <span class="hud-gearbox"><span data-hud="gear"></span><span class="hud-revs">${"<i></i>".repeat(REV_LIGHTS)}</span><span class="hud-dim" data-hud="gearMode"></span></span>
      </div>
      <div class="hud-callout" data-hud="callout"></div>
      <div class="hud-banner" data-hud="banner"></div>
      <div class="hud-watch"><span class="hud-keycap">A</span><span class="hud-dim">WATCHING</span> <span data-hud="watch"></span><span class="hud-keycap">D</span></div>
      <div class="hud-network" data-hud="network"></div>
      <div class="hud-hint"><span class="hud-keycap">ESC</span> PIT MENU</div>
      <canvas class="hud-map"></canvas>`;
    this.root
      .querySelectorAll<HTMLElement>("[data-hud]")
      .forEach((node) => (this.nodes[node.dataset.hud!] = node));
    this.canvas = this.root.querySelector("canvas")!;
    this.canvas.width = MAP_SIZE.width;
    this.canvas.height = MAP_SIZE.height;
    this.tagLayer = this.root.querySelector(".hud-tags")!;
    document.body.append(this.root);
    addEventListener("resize", () => this.resize());
    this.resize();
  }
  resize() {
    this.root.style.setProperty("--u", `${unit() / devicePixelRatio}px`);
  }
  /** "race" shows everything; "status" only the connection message (podium);
   * "off" hides the HUD (menus and lobby). */
  mode(mode: "race" | "status" | "off") {
    if (this.root.dataset.mode !== mode) this.root.dataset.mode = mode;
  }
  /** Sets one readout, touching the page only when its text changes. */
  set(values: Record<string, string>) {
    for (const [key, value] of Object.entries(values))
      if (this.shown[key] !== value) {
        this.shown[key] = value;
        this.nodes[key].textContent = value;
      }
  }
  speedColor(color: string) {
    if (this.shown.speedColor === color) return;
    this.shown.speedColor = color;
    this.nodes.speed.style.color = color;
  }
  /** Gear, a rev bar (green, then amber, then red near the limit) and
   * A or M for automatic or manual. The bar flashes when it is time to
   * change up. */
  gearbox(gear: number, revs: number, manual: boolean, flash: boolean) {
    this.set({ gear: String(gear), gearMode: manual ? "M" : "A" });
    const lit = Math.round(Math.min(1, revs) * REV_LIGHTS);
    const key = `${lit}${flash}`;
    if (this.shown.revs === key) return;
    this.shown.revs = key;
    const bar = this.root.querySelector<HTMLElement>(".hud-revs")!;
    bar.classList.toggle("hud-revs-flash", flash);
    bar.querySelectorAll("i").forEach((light, i) => {
      light.dataset.on = i < lit ? (i >= 8 ? "red" : i >= 6 ? "amber" : "green") : "";
    });
  }
  /** A short race message at the top of the screen ("FINAL LAP"). The
   * tone picks its colour: "lead", "fastest" or "final". */
  callout(text: string, tone = "") {
    this.set({ callout: text });
    if (this.nodes.callout.dataset.tone !== tone)
      this.nodes.callout.dataset.tone = tone;
  }
  /** Arrow beside the position: 1 gained a place, -1 lost one, 0 none. */
  arrow(direction: number) {
    const arrow = this.root.querySelector<HTMLElement>(".hud-arrow")!;
    const value = direction > 0 ? "up" : direction < 0 ? "down" : "";
    if (arrow.dataset.way !== value) arrow.dataset.way = value;
  }
  /** Who we are watching after our own race is over ("" hides it). */
  watch(name: string) {
    this.set({ watch: name });
    const bar = this.root.querySelector<HTMLElement>(".hud-watch")!;
    if (bar.hidden !== !name) bar.hidden = !name;
  }
  /** Centre-screen text: big for the countdown, small for notices. */
  banner(text: string, small = false) {
    this.set({ banner: text });
    this.nodes.banner.classList.toggle("hud-banner-small", small);
  }
  /** Name tags above karts. x and y are CSS pixels on the page, at the
   * bottom centre of each tag. */
  tags(tags: { x: number; y: number; text: string; me: boolean }[]) {
    tags.forEach((tag, i) => {
      let node = this.tagNodes[i];
      if (!node) {
        node = this.tagNodes[i] = document.createElement("span");
        this.tagLayer.append(node);
      }
      if (node.textContent !== tag.text) node.textContent = tag.text;
      node.hidden = false;
      node.classList.toggle("hud-tag-me", tag.me);
      // Whole screen pixels keep the pixel font sharp while it moves.
      const snap = (value: number) =>
        Math.round(value * devicePixelRatio) / devicePixelRatio;
      node.style.transform = `translate(${snap(tag.x)}px, ${snap(tag.y)}px) translate(-50%, -100%)`;
    });
    for (let i = tags.length; i < this.tagNodes.length; i++)
      this.tagNodes[i].hidden = true;
  }
  private lastMap = "";
  /** The track select's picture of the circuit, with a pixel marker for
   * each kart. Drawn at the picture's own size and scaled up pixelated, so it
   * matches the menus; only redrawn when a marker moves a whole pixel. */
  map({ track, karts }: HudMap) {
    // Our own kart is drawn last so it is never hidden.
    const marks = [...karts]
      .sort((a, b) => Number(a.me) - Number(b.me))
      .map((kart) => ({ ...mapPixel(track, kart.x, kart.y), kart }));
    const key =
      track.id +
      marks.map((m) => `${m.x},${m.y},${m.kart.color}`).join(";");
    if (key === this.lastMap) return;
    this.lastMap = key;
    const c = this.canvas.getContext("2d")!;
    c.drawImage(trackMap(track), 0, 0);
    for (const { x, y, kart } of marks) {
      if (kart.me) {
        // Yours: the same, in a cream ring, so it stands out.
        c.fillStyle = "#172f2b";
        c.fillRect(x - 3, y - 2, 7, 5);
        c.fillRect(x - 2, y - 3, 5, 7);
        c.fillStyle = "#f4ecd0";
        c.fillRect(x - 2, y - 2, 5, 5);
        c.fillStyle = kart.color;
        c.fillRect(x - 1, y - 1, 3, 3);
      } else {
        // 3 px in the kart's colour, outlined dark with the corners cut.
        c.fillStyle = "#172f2b";
        c.fillRect(x - 2, y - 1, 5, 3);
        c.fillRect(x - 1, y - 2, 3, 5);
        c.fillStyle = kart.color;
        c.fillRect(x - 1, y - 1, 3, 3);
      }
    }
  }
}
