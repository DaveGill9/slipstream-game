// Track select: an arcade carousel of pixel-art circuit maps with the race
// settings under it. Solo races build theirs in src/main.ts from the same
// parts; online rooms use RoomLobby, which keeps itself up to date from the
// room state (the host picks the track and race; everyone picks their own
// view and gearbox).
import { tracks, trackIds, type Track } from "./track";
import { MAX_KARTS, MAX_LAPS, SERIES } from "./simulation";
import { trackMap } from "./trackMap";
import { carIcon } from "./garage";
import {
  arrowIcon,
  element,
  selector,
  stepper,
  swipe,
  type Menu,
  type Selector,
} from "./menu";
import type { OnlineClient, RoomState } from "./network";

/** The circuits side by side: the chosen one in the middle, its
 * neighbours peeking in at the edges. Swipe, click an arrow or a
 * neighbour, or use Left / Right while it has focus. */
export class Carousel {
  root = element("div", "carousel");
  info = element("div", "track-info");
  cards: HTMLElement[] = [];
  index: number;
  title = element("strong");
  details = element("span");
  pips = element("span", "pick-pips");
  constructor(
    id: string,
    public change: (id: string) => void,
    /** Extra text under the name, e.g. the best lap. */
    public describe: (track: Track) => string = () => "",
    public tick = () => {},
  ) {
    this.index = Math.max(0, trackIds.indexOf(id));
    this.root.tabIndex = 0;
    this.root.setAttribute("role", "group");
    this.root.setAttribute("aria-label", "Track");
    const strip = element("div", "carousel-strip");
    for (const [i, trackId] of trackIds.entries()) {
      const card = element("figure", "carousel-card"),
        map = element("canvas"),
        source = trackMap(tracks[trackId]);
      map.width = source.width;
      map.height = source.height;
      map.getContext("2d")!.drawImage(source, 0, 0);
      card.append(map);
      card.addEventListener("click", () => {
        const offset = this.offset(i);
        if (offset) this.step(offset);
      });
      this.cards.push(card);
      strip.append(card);
    }
    const prev = element("button", "carousel-arrow"),
      next = element("button", "carousel-arrow carousel-next");
    prev.type = next.type = "button";
    prev.tabIndex = next.tabIndex = -1;
    prev.setAttribute("aria-label", "Previous track");
    next.setAttribute("aria-label", "Next track");
    prev.append(arrowIcon("left"));
    next.append(arrowIcon("right"));
    prev.addEventListener("click", () => this.step(-1));
    next.addEventListener("click", () => this.step(1));
    this.root.append(strip, prev, next, element("span", "carousel-lock", "HOST PICKS"));
    this.pips.replaceChildren(...trackIds.map(() => element("i")));
    this.info.append(this.title, this.details, this.pips);
    swipe(this.root, (by) => this.step(by));
    stepper(this.root, (by) => this.step(by));
    this.place(false);
  }
  get id() {
    return trackIds[this.index];
  }
  /** Where card `i` sits from the middle: -1 left, 0, 1 right... */
  offset(i: number) {
    const n = this.cards.length;
    let d = (((i - this.index) % n) + n) % n;
    if (d > n / 2) d -= n;
    return d;
  }
  place(animate = true) {
    this.cards.forEach((card, i) => {
      const slot = this.offset(i),
        before = Number(card.dataset.slot ?? slot);
      // A card going round the back (more than one place) jumps there.
      card.classList.toggle("carousel-jump", !animate || Math.abs(slot - before) > 1);
      card.dataset.slot = String(Math.max(-2, Math.min(2, slot)));
    });
    const track = tracks[this.id];
    this.title.textContent = track.name;
    this.details.textContent = this.describe(track);
    Array.from(this.pips.children).forEach((pip, i) =>
      pip.classList.toggle("on", i === this.index),
    );
  }
  step(by: number) {
    if (this.root.hasAttribute("data-locked")) return;
    this.index = (this.index + by + trackIds.length) % trackIds.length;
    this.place();
    this.tick();
    this.change(this.id);
  }
  /** Shows `id` (the host's pick, for everyone else). */
  set(id: string) {
    const i = trackIds.indexOf(id);
    if (i < 0 || i === this.index) return;
    this.index = i;
    this.place();
  }
  refresh() {
    this.place(false);
  }
  lock(locked: boolean) {
    this.root.toggleAttribute("data-locked", locked);
    this.root.tabIndex = locked ? -1 : 0;
  }
}

/** A circuit's kind, for the line under its name. */
export const trackKind = (track: Track) =>
  `${track.theme === "street" ? "STREET" : "PARK"} CIRCUIT${track.bridge ? " + BRIDGE" : ""}`;

export const lapChoices = Array.from({ length: MAX_LAPS }, (_, i) => ({
  text: `${i + 1} LAP${i ? "S" : ""}`,
}));
export const onOff = [{ text: "OFF" }, { text: "ON" }];
export const viewChoices = [{ text: "FIXED" }, { text: "KART-UP" }];
export const gearChoices = [{ text: "AUTOMATIC" }, { text: "MANUAL" }];
const seriesChoices = SERIES.map((races) => ({
  text: races ? `${races} RACE CUP` : "FREE PLAY",
}));

/** The player's own settings, which online rooms leave to each racer. */
export interface DriverSettings {
  kartUp(): boolean;
  setKartUp(on: boolean): void;
  manual(): boolean;
  setManual(on: boolean): void;
}
/** The VIEW and GEARBOX selectors. */
export function driverPicks(settings: DriverSettings, tick: () => void) {
  const view = selector(
    "VIEW",
    viewChoices,
    Number(settings.kartUp()),
    (v) => settings.setKartUp(v === 1),
    { tick },
  );
  const gears = selector(
    "GEARBOX",
    gearChoices,
    Number(settings.manual()),
    (v) => settings.setManual(v === 1),
    { tick },
  );
  return {
    view,
    gears,
    /** Shows the settings as they are now. */
    refresh() {
      view.set(Number(settings.kartUp()));
      gears.set(Number(settings.manual()));
    },
  };
}

/** The online room: track and race settings on the left (the host's to
 * change), the room code, drivers and ready / start on the right. */
export class RoomLobby {
  layout?: HTMLElement;
  carousel?: Carousel;
  picks?: {
    laps: Selector;
    rails: Selector;
    series: Selector;
    driver: ReturnType<typeof driverPicks>;
  };
  parts?: {
    sub: HTMLElement;
    code: HTMLElement;
    copy: HTMLButtonElement;
    heading: HTMLElement;
    list: HTMLElement;
    ready: HTMLButtonElement;
    start: HTMLButtonElement;
    hint: HTMLElement;
  };
  status = element("p", "room-status");
  constructor(
    public menu: Menu,
    public client: OnlineClient,
    public actions: {
      leave: () => void;
      settings: () => void;
      changeCar: () => void;
      driver: DriverSettings;
    },
  ) {
    this.status.setAttribute("role", "status");
  }
  /** Whether the lobby is the screen on show. */
  get showing() {
    return !!this.layout?.isConnected && this.menu.isOpen;
  }
  /** Builds the lobby screen afresh (after another screen used the board). */
  show(state: RoomState) {
    const { menu, client } = this;
    const tick = () => menu.tick();
    menu.open("RACE LOBBY", "", { wide: true });
    menu.board.classList.add("menu-lobby");
    menu.back = this.actions.leave;
    const send = (data: object) => client.send(data);
    // The track and race settings on the left, the room on the right.
    this.carousel = new Carousel(
      state.track,
      (track) => send({ type: "track", track }),
      trackKind,
      tick,
    );
    const layout = element("div", "lobby-layout"),
      left = element("div", "lobby-race"),
      right = element("div", "lobby-room");
    layout.append(left, right);
    this.layout = layout;
    menu.add(layout);
    left.append(this.carousel.root, this.carousel.info);
    const race = element("div", "pick-grid");
    this.picks = {
      laps: selector(
        "LAPS",
        lapChoices,
        state.laps - 1,
        (v) => send({ type: "laps", laps: v + 1 }),
        { wrap: false, tick },
      ),
      rails: selector(
        "GUARDRAILS",
        onOff,
        Number(state.easy),
        (v) => send({ type: "easy", easy: v === 1 }),
        { tick },
      ),
      series: selector(
        "FORMAT",
        seriesChoices,
        Math.max(0, SERIES.indexOf(state.series)),
        (v) => send({ type: "series", series: SERIES[v] }),
        { tick },
      ),
      driver: driverPicks(this.actions.driver, tick),
    };
    const { laps, rails, series, driver } = this.picks;
    race.append(laps.root, rails.root, series.root);
    left.append(race);
    const own = element("div", "pick-grid");
    own.append(driver.view.root, driver.gears.root);
    // Room code, drivers, ready and start.
    const code = element("div", "room-code"),
      label = element("div"),
      codeText = element("strong"),
      copy = element("button", "", "COPY CODE");
    copy.type = "button";
    label.append(element("span", "room-hint", "ROOM CODE"), codeText);
    code.append(label, copy);
    copy.addEventListener("click", () => this.copyCode(copy, code));
    const heading = element("h3"),
      list = element("ul", "room-drivers"),
      buttons = element("div", "menu-actions"),
      ready = element("button", "menu-button"),
      start = element("button", "menu-button"),
      hint = element("p", "room-hint");
    ready.type = start.type = "button";
    ready.addEventListener("click", () => {
      const me = this.client.state?.members.find((m) => m.id === client.id);
      send({ type: "ready", ready: !me?.ready });
    });
    start.addEventListener("click", () => send({ type: "start" }));
    buttons.append(ready, start);
    right.append(
      code,
      heading,
      list,
      buttons,
      hint,
      this.status,
      element("h3", "", "YOUR DRIVE"),
      own,
    );
    const actions = element("div", "menu-actions menu-actions-3");
    menu.add(actions);
    menu
      .into(actions)
      .button("LEAVE ROOM", this.actions.leave)
      .button("CHANGE CAR", this.actions.changeCar)
      .button("SETTINGS", this.actions.settings)
      .into(menu.board);
    this.parts = {
      sub: menu.board.querySelector(".menu-sub")!,
      code: codeText,
      copy,
      heading,
      list,
      ready,
      start,
      hint,
    };
    this.update(state);
    menu.focus(this.parts.ready);
  }
  /** Brings the lobby up to date with the room. */
  update(state: RoomState) {
    if (!this.showing || !this.parts || !this.picks || !this.carousel) return;
    const { client } = this;
    const isHost = state.hostId === client.id;
    const me = state.members.find((m) => m.id === client.id);
    const everyoneReady = state.members.every((m) => m.ready && m.connected);
    const p = this.parts;
    p.sub.textContent = `ROOM ${state.code}  /  ${state.series ? `RACE ${state.round + 1} OF ${state.series}` : "FREE PLAY"}  /  ${isHost ? "YOU HOST" : "THE HOST STARTS"}`;
    p.code.textContent = state.code;
    // The host's choices; everyone else sees them, locked.
    this.carousel.set(state.track);
    this.carousel.lock(!isHost);
    const { laps, rails, series, driver } = this.picks;
    laps.set(state.laps - 1);
    rails.set(Number(state.easy));
    series.set(Math.max(0, SERIES.indexOf(state.series)));
    for (const pick of [laps, rails, series]) pick.lock(!isHost);
    driver.refresh();
    // Drivers, or the leaderboard once points are on the board.
    const scored = state.members.some((m) => m.points > 0);
    p.heading.textContent = `${scored ? "LEADERBOARD" : "DRIVERS"}  ${state.members.length}/${MAX_KARTS}`;
    p.list.replaceChildren(
      ...[...state.members]
        .sort((a, b) => b.points - a.points)
        .map((member) => {
          const row = element("li");
          const name = element("span", "room-name", member.name);
          if (member.id === client.id) name.append(element("small", "", "YOU"));
          if (member.id === state.hostId)
            name.append(element("small", "", "HOST"));
          const mood = !member.connected
            ? "AWAY"
            : member.ready
              ? "READY"
              : "WAITING";
          const chip = element("span", "room-chip", mood);
          chip.dataset.mood = mood;
          row.append(carIcon(member.car), name);
          if (scored)
            row.append(element("span", "room-points", `${member.points} PTS`));
          row.append(chip);
          return row;
        }),
    );
    p.ready.replaceChildren(
      element("span", "", me?.ready ? "NOT READY" : "READY UP"),
    );
    p.ready.classList.toggle("room-back", !!me?.ready);
    p.start.replaceChildren(element("span", "", "START RACE"));
    p.start.hidden = !isHost;
    p.start.disabled = state.members.length < 2 || !everyoneReady;
    p.ready.parentElement!.classList.toggle("menu-actions-1", !isHost);
    let hint = everyoneReady
      ? "Everyone is ready. Waiting for the host."
      : "The race starts once every driver is ready.";
    if (isHost)
      hint =
        state.members.length < 2
          ? "Send a friend the game link and this code: you need 2 drivers."
          : everyoneReady
            ? "Everyone is ready. Start when you like."
            : "You can start once every driver is ready.";
    if (state.champion && state.round === 0)
      hint += ` Last cup: ${state.champion}.`;
    p.hint.textContent = hint;
    // Enter readies up, then (for the host) starts.
    this.menu.primary = isHost && !p.start.disabled ? p.start : p.ready;
  }
  /** Copies the bare room code, ready to paste into JOIN A RACE. */
  async copyCode(copy: HTMLButtonElement, row: HTMLElement) {
    const { code } = this.client;
    try {
      // There is no clipboard on a plain http page (a LAN address).
      await navigator.clipboard.writeText(code);
      copy.textContent = "COPIED";
      this.status.textContent = "Room code copied. Send it to your friends.";
    } catch {
      let input = row.parentElement!.querySelector<HTMLInputElement>(
        "input[data-code]",
      );
      if (!input) {
        input = document.createElement("input");
        input.dataset.code = "";
        input.readOnly = true;
        row.after(input);
      }
      input.value = code;
      input.select();
      this.status.textContent = "Copy the selected room code.";
    }
  }
}
