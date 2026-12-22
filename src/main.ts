import Phaser from "phaser";
import Matter from "matter-js";
import { FlyoverClock, Prediction, RaceStats, RemoteCars } from "./raceTiming";
import {
  OnlineClient,
  invitedRoom,
  type RoomState,
  type RaceResults,
  defaultServer,
} from "./network";
import { podiumContent, championContent } from "./podium";
import { GameAudio } from "./audio";
import { DrivingCoach, type RaceLine } from "./raceVoice";
import { Menu, selector, type Selector } from "./menu";
import { trackMap } from "./trackMap";
import {
  BODIES,
  BODY_COLOURS,
  STRIPES,
  autoTrim,
  sameCar,
  type Car,
} from "./cars";
import {
  carCss,
  carScreen,
  loadCar,
  loadName,
  saveCar,
  type CarScreen,
} from "./garage";
import {
  Carousel,
  RoomLobby,
  driverPicks,
  lapChoices,
  onOff,
  trackKind,
  type DriverSettings,
} from "./lobby";
import { Hud } from "./hud";
import {
  paintTrack,
  paintDeck,
  deckCorner,
  deckSize,
  chevron,
  CHEVRONS,
  kerbPoints,
  KERB_WIDTH,
} from "./art";
import { SKILLS, type Skill } from "./bots";
import { SmoothPixels, smooth } from "./smoothPixels";
import {
  assignDesigns,
  carLook,
  CAR,
  FLAME,
  FLAME_TEXTURE,
  flameKey,
  KART_POINTS,
  KART_TEXTURE,
  paintBody,
  paintFlame,
  paintKartShadow,
  paintWheel,
  TREAD_FRAMES,
  WHEEL_CENTRES,
  WHEEL_TEXTURE,
  WHEELS,
} from "./kartArt";
const defaultHandling = { ...tuning };
const audio = new GameAudio();
const menu = new Menu();
menu.tick = () => audio.click();
const hud = new Hud();
// Phaser listens for keys on the whole window and blocks the browser's
// default for driving keys (WASD, arrows, Space...), even while the game is
// paused. That made those letters impossible to type into the lobby's name
// and address boxes. Key presses inside a form field stop here instead, so
// they type normally and never reach the game. Escape still gets through.
for (const type of ["keydown", "keyup"] as const)
  document.addEventListener(type, (event) => {
    const field = event.target as HTMLElement;
    if (
      event.key !== "Escape" &&
      field.matches?.("input, textarea, select, [contenteditable]")
    )
      event.stopPropagation();
  });
// Every HTML menu and lobby button gets the same click sound.
document.addEventListener("click", (event) => {
  // (Selector and carousel arrows tick through Menu.tick instead.)
  if (
    (event.target as Element).closest?.(
      ".room-board button:not(.pick-arrow):not(.carousel-arrow)",
    )
  )
    audio.click();
});
import { readRecords, improveRecord, recordKey, formatTime } from "./records";
import {
  Simulation,
  tuning,
  LAPS,
  MAX_LAPS,
  MAX_KARTS,
  INTRO,
  COUNTDOWN,
  driftLevel,
  tyreSlip,
  tyreGripExcess,
  GEARS,
  gearRevs,
  type Input,
  type Kart,
} from "./simulation";
import { tracks, trackIds, defaultTrack, LAYER, type Track } from "./track";
// Drift spark colours by charge: warming up, small boost, big boost.
const SPARKS = [0xeef2e6, 0x6cc6ff, 0xffa24a];
/** Default karts in a solo practice race; online rooms hold up to MAX_KARTS. */
const SOLO_KARTS = 8;
const soloTrackKey = "slipstream-track";
/** Saved player options: solo bots and easy mode, and the camera view. */
const optionsKey = "slipstream-options";
interface Options {
  /** Computer karts in a solo race (0 to MAX_KARTS - 1). */
  bots: number;
  /** Laps in a solo race (1 to MAX_LAPS). */
  laps: number;
  /** Solo guard rails. */
  easy: boolean;
  /** How hard the computer karts try in a solo race. */
  skill: Skill;
  /** Kart-up camera (turns so the kart drives up the screen). null = not
   * chosen yet: on in easy mode, off otherwise. */
  kartUp: boolean | null;
  /** Manual gears (Q / E); automatic otherwise. Easy mode is always
   * automatic. */
  manual: boolean;
}
const loadOptions = (): Options => {
  const options: Options = {
    bots: SOLO_KARTS - 1,
    laps: LAPS,
    easy: false,
    skill: "normal",
    kartUp: null,
    manual: false,
  };
  try {
    const data = JSON.parse(localStorage.getItem(optionsKey) || "{}");
    if (Number.isInteger(data?.bots))
      options.bots = Math.max(0, Math.min(MAX_KARTS - 1, data.bots));
    if (Number.isInteger(data?.laps))
      options.laps = Math.max(1, Math.min(MAX_LAPS, data.laps));
    if (typeof data?.easy === "boolean") options.easy = data.easy;
    if (SKILLS.includes(data?.skill)) options.skill = data.skill;
    if (typeof data?.kartUp === "boolean") options.kartUp = data.kartUp;
    if (typeof data?.manual === "boolean") options.manual = data.manual;
  } catch {
    /* Storage may be disabled: use the defaults. */
  }
  return options;
};
/** The car's movement on screen (drawing only, physics unchanged): front
 * wheels steer up to `lock` rad; the body slides up to `roll` px to the
 * outside of a turn and `pitch` px back when pulling away or forward when
 * braking, and the wheels follow `wheelFollow` of that so they stay tucked
 * in. `turn` and `accel` (px per physics step, and per step squared) are
 * the cornering and speed change that give the full lean; each eases in
 * over its `ease` seconds. Tyres roll at up to `tread` tread steps a
 * second.
 *
 * On top: the body shakes on the grid (`shake`: px each way, at idle and
 * flat out, from the engine's grid revs) and on kerbs (`rumble`); the rear
 * tyres spin and smoke for `spin` s after GO (more after a good launch);
 * the exhaust pops (`pop` s) on every change up and crackles for `crackle`
 * s on lifting off above `popRevs`; off the road the rear wheels throw
 * specks of whatever they are on. */
const MOTION = {
  lock: 0.26,
  roll: 1.2,
  pitch: 1,
  wheelFollow: 0.5,
  turn: 0.2,
  accel: 0.04,
  ease: { steer: 0.06, roll: 0.12, pitch: 0.1 },
  treadPerPx: 0.25,
  tread: 24,
  shake: { idle: 0.05, revving: 0.15 },
  rumble: 0.5,
  spin: 0.5,
  pop: 0.07,
  crackle: 0.35,
  popRevs: 0.75,
};
type KartLook = {
  steer: number;
  roll: number;
  pitch: number;
  tread: number;
  forward: number;
  gear: number;
  throttle: number;
  /** Seconds left of an exhaust pop, and of a crackle on lifting off. */
  pop: number;
  crackle: number;
  /** When it last puffed smoke or threw specks (ms), and the colour of
   * the ground under its outer rear wheel, sampled now and then. */
  puffAt: number;
  sprayAt: number;
  ground: number;
  groundAt: number;
};
const STILL: KartLook = {
  steer: 0,
  roll: 0,
  pitch: 0,
  tread: 0,
  forward: 0,
  gear: 1,
  throttle: 0,
  pop: 0,
  crackle: 0,
  puffAt: 0,
  sprayAt: 0,
  ground: 0x6d8f4f,
  groundAt: -1e9,
};
/** A 0xRRGGBB colour made darker (below 1) or lighter (above 1). */
const shade = (colour: number, by: number) => {
  const c = (shift: number) =>
    Math.min(255, Math.round(((colour >> shift) & 255) * by)) << shift;
  return c(16) | c(8) | c(0);
};
/** Grass, gravel or sand thrown up off the road. */
type Speck = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  colour: number;
  age: number;
  layer: number;
};
/** Where a kart's shadow falls, in world px from the kart. */
const KART_SHADOW = { x: 2, y: 3 };
const noResults: RaceResults = {
  rows: [],
  fastestLap: null,
  round: 0,
  series: 0,
  final: false,
};
// Race callouts: how long a lead or place change must hold before it is
// announced (online positions can flicker for a frame), and how long a
// callout or position arrow stays up.
const CALLOUT = { settle: 0.6, show: 3, arrow: 2.5 };
const SMOOTHING_MS = 150;
/** A quiet tyre squeal as the tyres load up in a long hard turn, so the
 * player hears the rear is about to go before it does (sound only: skid
 * marks wait for the slide itself). */
const loadSqueal = (k: Kart) =>
  Phaser.Math.Clamp((k.tyreLoad - 0.3) / 0.7, 0, 1) * 0.45;
/**
 * The moving background behind the menus and the online lobby: computer
 * karts lap a circuit while the camera drifts slowly across it in a straight
 * line, a different one each time (see planPath()). Every `stay` seconds it
 * fades to a new drift: on the next circuit in the garage (and before
 * joining a room), or on the host's circuit in a room. It is kept cheap: fewer
 * karts than a race, no skid marks and no HUD updates.
 */
const ATTRACT = {
  karts: 6,
  /** Seconds on each circuit before fading to the next. */
  stay: 28,
  /** Fade out and fade in, ms each. */
  fade: 700,
  /** Camera drift, px per second (karts do ~470). It never turns. */
  pan: 55,
  /** Random drifts tried for each new view; the ones that keep the most
   * road in view win. */
  tries: 60,
  /** Fade colour: the menus' dark green. */
  colour: [18, 45, 41] as const,
};
/** How far out the pre-race flyover starts (camera zoom), and how far
 * along the track from the grid it begins. */
const FLYOVER = { zoom: 0.5, reach: 1000 };
// Every screen shows the same height of track, so nobody gets a closer or
// wider view than anyone else. The old whole-number zoom jumped between
// steps: a window just under 1440 px tall saw 20% more track than one just
// over it, which made big 4K screens look zoomed in. Wider screens still see
// a little more to the sides, as in most games.
const VIEW_HEIGHT = 432;
const pixelScale = () => Math.max(0.5, innerHeight / VIEW_HEIGHT);
/** The game is drawn at the screen's full resolution (device pixels), and
 * the camera zooms in so every screen still shows VIEW_HEIGHT of track.
 * Drawing small and stretching the canvas instead made a turned camera
 * step every edge (see src/smoothPixels.ts). */
const viewZoom = () => pixelScale() * devicePixelRatio;
// HTML menus grow with the window too, in whole screen pixels so the pixel
// font and borders stay sharp: one menu pixel (--p) is this many device
// pixels, as big as lets a wide board (about 560 × 400) fit the window.
const menuPixel = () =>
  Math.max(
    1,
    Math.floor(
      Math.min(innerHeight / 400, innerWidth / 560) * devicePixelRatio,
    ),
  );
type TyreSmoke = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  alpha: number;
  age: number;
  layer: number;
};

class Race extends Phaser.Scene {
  sim!: Simulation;
  sprites: Phaser.GameObjects.Image[] = [];
  /** Each kart's shadow, offset down and to the right in the world like
   * the props' shadows, so it does not turn with the kart. */
  shadows: Phaser.GameObjects.Image[] = [];
  /** Each kart's four wheels, drawn under its body (WHEEL_CENTRES order). */
  wheels: Phaser.GameObjects.Image[][] = [];
  /** Each kart's two boost flames, drawn just under the tail. */
  flames: Phaser.GameObjects.Image[][] = [];
  /** Each kart's boost last frame and when (sim time) its latest boost
   * began, for the scorch and rubber it leaves on the road. */
  boostSeen: number[] = [];
  boostFrom: number[] = [];
  scorchDue: boolean[] = [];
  /** How each kart looks this frame, eased so it never snaps: front wheel
   * lock, body roll and pitch (-1 to 1), tread roll and last speed. */
  look: KartLook[] = Array.from({ length: MAX_KARTS }, () => ({ ...STILL }));
  marks!: Phaser.GameObjects.RenderTexture;
  bridgeMarks?: Phaser.GameObjects.RenderTexture;
  lastSkidTime = -1;
  nextSmokeTime = 0;
  tyreSmoke: TyreSmoke[] = [];
  /** Specks thrown up off the road (see moveKart). */
  specks: Speck[] = [];
  /** When the last race went from the countdown to GO (ms), and the state
   * seen last frame, for the launch wheelspin. */
  launchAt = -1e9;
  drawnState = "";
  skidBrush!: Phaser.GameObjects.Graphics;
  /** The F2 engineering panel (solo), HTML over the canvas. */
  debug?: HTMLElement;
  keys!: Record<string, Phaser.Input.Keyboard.Key>;
  state: "garage" | "countdown" | "race" | "pause" | "results" | "lobby" =
    "garage";
  online?: OnlineClient;
  /** The online room's lobby screen (see src/lobby.ts). */
  roomLobby?: RoomLobby;
  /** The car screen before joining a room: where join errors show. */
  joining?: CarScreen;
  roomState?: RoomState;
  playerId = 0;
  networkRaceId = -1;
  prediction = new Prediction();
  remoteCars = new RemoteCars();
  flyoverClock = new FlyoverClock();
  visualCountdown = 0;
  replaying = false;
  stats?: RaceStats;
  pendingReset = false;
  smoothing = Array.from({ length: MAX_KARTS }, () => ({ x: 0, y: 0, a: 0 }));
  /** The online race whose podium we have already shown. */
  podiumRaceId = -1;
  /** Final standings, kept so the podium survives the room reopening. */
  podium: RaceResults = noResults;
  /** A cup's last race shows the race podium first, then the champion. */
  podiumStage: "race" | "champion" = "race";
  /** The parts of a cup podium that change as racers ready up. */
  nextRace?: {
    status: HTMLElement;
    label: HTMLElement;
    pick: Selector;
    preview: HTMLCanvasElement;
  };
  /** After finishing online: the kart the camera follows (-1 = our own). */
  spectating = false;
  watching = -1;
  lastView = -1;
  /** Taps of A / D (or the arrows) not yet used to change who we watch. */
  watchStep = 0;
  /** Manual gears: the gear asked for, and taps of Q (down) / E (up) not
   * yet added to it (counted from keydown, like watchStep). */
  wantGear = 1;
  gearStep = 0;
  /** Easy mode (online, set by the host): guard rails are painted at the
   * road edge and the camera turns so the kart always drives up the screen. */
  easy = false;
  /** Whether the camera was turning with the kart last frame. */
  turned = false;
  /** How far the camera is turned, in radians. */
  camTurn = 0;
  private coach = new DrivingCoach();
  private collisionAdvice?: RaceLine;
  private voiceFinished = false;
  private voiceFinalLap = false;
  /** What the race callouts have seen so far (see callouts()). */
  notes = this.freshNotes();
  networkMessage = "";
  /** Centre-screen text: the countdown, or a lap / penalty notice. */
  banner = "";
  accumulator = 0;
  countdown = 0;
  debugOn = false;
  trails!: Phaser.GameObjects.Graphics;
  /** Animated shine on the boost pads. */
  padShine!: Phaser.GameObjects.Graphics;
  /** Boost flames and drift sparks: one layer for the ground (and under
   * the bridge), one above the bridge deck for karts driving over it. */
  fx: Phaser.GameObjects.Graphics[] = [];
  lastBoost = 0;
  lastGear = 1;
  /** Other karts' boost last frame, to hear when one starts. */
  otherBoost: number[] = [];
  /** Online, on the grid: the throttle last sent to the server, and when. */
  gridSent = { throttle: -1, at: 0 };
  lastDriftLevel = 0;
  records: { lap: number | null; race: number | null } = {
    lap: null,
    race: null,
  };
  recordedLaps = 0;
  tunedSession = false;
  lapNotice = "";
  lapNoticeUntil = 0;
  // Which HTML menu is showing; Enter and M only act on the main one.
  menuScreen:
    | ""
    | "home"
    | "car"
    | "tracks"
    | "online"
    | "lobby"
    | "settings"
    | "pause"
    | "podium" = "";
  heardLaps = 0;
  lastCount = "";
  wasCounting = false;
  listeningTo?: Simulation;
  /** When each other kart last crashed (ms), so a pile-up is not a roar. */
  lastCrash = new Map<string, number>();
  track: Track = defaultTrack;
  // The solo choice; online rooms use whatever the host picked.
  soloTrack: Track = defaultTrack;
  options: Options = loadOptions();
  trackImage!: Phaser.GameObjects.Image;
  deck?: Phaser.GameObjects.Image;
  /** The menu background's simulation (see ATTRACT), once one is made. */
  attractSim?: Simulation;
  /** The background camera's straight drift: start of the view's centre,
   * velocity (px/s) and seconds since it began. */
  attractCam = { x: 0, y: 0, vx: 0, vy: 0, t: 0 };
  /** How far the physics is through to its next 60 Hz step, 0 to 1. Karts
   * are drawn that far along their last step (see pose()). */
  renderAlpha = 1;
  /** The race camera's unrounded scroll (see update()). */
  camFloat = { x: 0, y: 0 };
  /** The pre-race flyover: the race it is for and where it starts. */
  flyover?: { sim: Simulation; from: { x: number; y: number } };
  /** Space or Enter was pressed to skip the flyover. */
  skipFlyover = false;
  /** Online the countdown cannot be cut short: a skipped flyover just
   * shows the kart for the rest of it. */
  skippedFlyover?: Simulation;
  /** The camera was flying over the track last frame. */
  flying = false;
  /** Camera zoom for the playing view (see viewZoom). */
  baseZoom = viewZoom();
  /** The circuit a menu background is fading over to. */
  fadeTarget?: { track: Track; easy: boolean };
  /** The fade out has finished: swap circuits on the next frame. */
  swapReady = false;
  constructor() {
    super("Race");
  }
  create() {
    try {
      this.soloTrack =
        tracks[localStorage.getItem(soloTrackKey) || ""] ?? defaultTrack;
    } catch {
      /* Storage may be disabled. */
    }
    this.skidBrush = this.make.graphics({ x: 0, y: 0 }, false);
    this.trails = this.add.graphics().setDepth(4);
    this.padShine = this.add.graphics().setDepth(1.5);
    this.fx = [
      this.add.graphics().setDepth(4.5),
      this.add.graphics().setDepth(7.5),
    ];
    this.cameras.main.setZoom(this.baseZoom);
    this.makeKarts();
    // The garage opens on the chosen circuit, without easy mode's rails.
    this.setTrack(this.soloTrack, true, false);
    this.sprites = Array.from({ length: MAX_KARTS }, (_, id) =>
      this.add
        .image(0, 0, `kart-body-${id}`)
        .setDepth(5)
        .setVisible(id < this.sim.karts.length),
    );
    for (const sprite of this.sprites) this.sharpen(sprite);
    this.shadows = Array.from({ length: MAX_KARTS }, (_, id) =>
      this.sharpen(this.add.image(0, 0, `kart-shadow-${id}`).setVisible(false)),
    );
    this.wheels = Array.from({ length: MAX_KARTS }, () =>
      WHEEL_CENTRES.map(() =>
        this.sharpen(this.add.image(0, 0, "kart-wheel-0").setVisible(false)),
      ),
    );
    // Origin at the root's outer edge, which sits a pixel under the tail.
    this.flames = Array.from({ length: MAX_KARTS }, () =>
      [-1, 1].map(() =>
        this.sharpen(
          this.add
            .image(0, 0, flameKey(FLAME.max, 0))
            .setOrigin((FLAME_TEXTURE.width - 1) / FLAME_TEXTURE.width, 0.5)
            .setVisible(false),
        ),
      ),
    );
    this.keys = this.input.keyboard!.addKeys(
      "W,A,S,D,UP,DOWN,LEFT,RIGHT,SPACE,R,T,ESC,ENTER,F2,M,V,G",
    ) as typeof this.keys;
    this.input.keyboard!.addCapture(["SPACE", "UP", "DOWN", "LEFT", "RIGHT"]);
    // Spectator camera: every tap counts, however short (see update()).
    this.input.keyboard!.on("keydown", (event: KeyboardEvent) => {
      if (event.repeat) return;
      if (event.code === "KeyA" || event.code === "ArrowLeft") this.watchStep--;
      if (event.code === "KeyD" || event.code === "ArrowRight")
        this.watchStep++;
      if (event.code === "Space" || event.code === "Enter")
        this.skipFlyover = true;
      if (event.code === "KeyQ") this.gearStep--;
      if (event.code === "KeyE") this.gearStep++;
    });
    this.scale.on("resize", () => this.layout());
    this.layout();
    // An invite goes straight to the car screen, then into the room.
    const invited = invitedRoom();
    if (invited) this.onlineCar(invited);
    else if (new URLSearchParams(location.search).has("server"))
      this.multiplayer();
    else this.home();
    this.game.events.on("blur", () => {
      if (this.state === "race" || this.state === "countdown") this.pause();
    });
  }
  /** Switches circuit: scenery, skid-mark layer, camera limits and a fresh
   * grid of karts. */
  setTrack(track: Track, force = false, easy = false) {
    if (track === this.track && easy === this.easy && !force) return;
    this.track = track;
    this.easy = easy;
    const { WORLD } = track;
    // Easy mode has its own picture of each track (walls at the road edge).
    const key = track.id + (easy ? "-easy" : "");
    if (!this.textures.exists(`track-${key}`)) this.makeTrack();
    this.trackImage ??= this.sharpen(
      this.add.image(0, 0, "__DEFAULT").setOrigin(0),
    );
    this.trackImage.setTexture(`track-${key}`);
    this.marks?.destroy();
    this.marks = this.sharpen(
      this.add
        .renderTexture(0, 0, WORLD.width, WORLD.height)
        .setOrigin(0)
        .setDepth(1),
    );
    this.deck?.destroy();
    this.deck = undefined;
    this.bridgeMarks?.destroy();
    this.bridgeMarks = undefined;
    if (track.bridge) {
      const corner = deckCorner(track);
      this.deck = this.sharpen(
        this.add
          .image(corner.x, corner.y, `deck-${key}`)
          .setOrigin(0)
          .setDepth(7),
      );
      const size = deckSize(track);
      this.bridgeMarks = this.sharpen(
        this.add.renderTexture(
          track.bridge.x - size / 2, track.bridge.y - size / 2, size, size,
        )
        .setOrigin(0)
        .setDepth(7.1),
      );
    }
    this.fitCamera();
    this.cameras.main.setBackgroundColor(
      track.theme === "street" ? "#8e908a" : "#6e834c",
    );
    this.sim?.destroy();
    if (this.attracting) {
      this.sim = this.attractSimulation();
      this.planPath();
    } else {
      this.sim = this.soloSim();
      const grid = track.gridPosition(0);
      this.cameras.main.centerOn(grid.x, grid.y);
    }
    this.sprites.forEach((s, i) => s.setVisible(i < this.sim.karts.length));
    try {
      this.records = readRecords(localStorage, this.recordId);
    } catch {
      this.records = { lap: null, race: null };
    }
  }
  get soloKarts() {
    return this.options.bots + 1;
  }
  /** A fresh solo race on the current track with the chosen bots. */
  soloSim() {
    const sim = new Simulation(
      this.soloKarts,
      new Set([0]),
      this.track,
      this.options.laps,
      false,
      this.easy,
    );
    sim.botSkill = this.options.skill;
    return sim;
  }
  /** Whether the moving menu background is showing (see ATTRACT). */
  get attracting() {
    return this.state === "garage" || this.state === "lobby";
  }
  /** The background tours the circuits until a room's host has picked one. */
  get touring() {
    return (
      this.state === "garage" || (this.state === "lobby" && !this.roomState)
    );
  }
  /** Computer karts only, spread round the lap in pairs and already
   * rolling, so wherever the camera is there is some racing to watch. */
  attractSimulation() {
    const { atDistance, segmentAt, startDistance, totalLength } = this.track;
    const sim = new Simulation(
      ATTRACT.karts,
      new Set(),
      this.track,
      Infinity,
      false,
      this.easy,
    );
    const pairs = Math.ceil(ATTRACT.karts / 2);
    for (const k of sim.karts) {
      const s =
          startDistance +
          200 +
          (Math.floor(k.id / 2) * totalLength) / pairs -
          (k.id % 2) * 40,
        a = atDistance(s - 5),
        b = atDistance(s + 5),
        heading = Math.atan2(b.y - a.y, b.x - a.x),
        side = k.id % 2 ? 12 : -12,
        p = {
          x: (a.x + b.x) / 2 - Math.sin(heading) * side,
          y: (a.y + b.y) / 2 + Math.cos(heading) * side,
        };
      Matter.Body.setPosition(k.body, p);
      Matter.Body.setAngle(k.body, heading);
      Matter.Body.setVelocity(k.body, {
        x: Math.cos(heading) * 5,
        y: Math.sin(heading) * 5,
      });
      k.previousPosition = { ...p };
      sim.locate(k, segmentAt(s));
    }
    this.attractSim = sim;
    this.accumulator = 0;
    return sim;
  }
  /** Runs the menu background for one frame: physics at the usual 60 Hz,
   * the next circuit when it is time, and the camera. */
  runAttract(delta: number) {
    if (this.swapReady) {
      this.swapReady = false;
      const target = this.fadeTarget;
      this.fadeTarget = undefined;
      if (target && (target.track !== this.track || target.easy !== this.easy))
        this.setTrack(target.track, true, target.easy);
      else this.planPath();
      this.cameras.main.fadeIn(ATTRACT.fade, ...ATTRACT.colour);
    }
    // Back from a race or the podium: start the background afresh.
    if (this.sim !== this.attractSim) {
      this.sim.destroy();
      this.sim = this.attractSimulation();
      this.sprites.forEach((s, i) => s.setVisible(i < this.sim.karts.length));
      this.clearTyreMarks();
      this.fitCamera();
      this.planPath();
    }
    this.accumulator += Math.min(delta, 100);
    const idle = { throttle: 0, steer: 0, drift: false };
    while (this.accumulator >= 1000 / 60) {
      this.sim.step(idle);
      this.accumulator -= 1000 / 60;
    }
    const c = this.attractCam;
    c.t += Math.min(delta, 100) / 1000;
    if (c.t > ATTRACT.stay && !this.fadeTarget) {
      // Time for a new view: the next circuit, or a new drift over this one.
      const next =
        trackIds[(trackIds.indexOf(this.track.id) + 1) % trackIds.length];
      this.fadeTo(
        this.touring
          ? { track: tracks[next], easy: false }
          : { track: this.track, easy: this.easy },
      );
    }
    this.placeAttractCamera();
  }
  /** Picks the background camera's next drift: a random straight line,
   * any direction, that keeps the whole view on the map and the road in
   * view most of the way. Of the random lines tried, the one with the most
   * road in view wins (ties broken at random). */
  planPath() {
    const cam = this.cameras.main,
      c = this.attractCam,
      { WORLD, nearest } = this.track;
    // Room for the view's centre; a map smaller than the view stays centred.
    const span = (size: number, view: number) =>
      size > view ? [view / 2, size - view / 2] : [size / 2, size / 2];
    const { w: viewW, h: viewH } = this.view;
    const [minX, maxX] = span(WORLD.width, viewW),
      [minY, maxY] = span(WORLD.height, viewH);
    // Long enough to keep going through the fade out.
    const seconds = ATTRACT.stay + 2,
      near = Math.min(viewW, viewH) * 0.4,
      samples = 10;
    let best = { x: (minX + maxX) / 2, y: (minY + maxY) / 2, vx: 0, vy: 0 },
      bestScore = -1;
    // A smaller map may not fit a full-length drift: try shorter ones.
    for (const share of [1, 0.6, 0.3]) {
      const speed = ATTRACT.pan * share;
      for (let i = 0; i < ATTRACT.tries; i++) {
        const angle = Math.random() * Math.PI * 2,
          vx = Math.cos(angle) * speed,
          vy = Math.sin(angle) * speed,
          dx = vx * seconds,
          dy = vy * seconds;
        // Where the drift can start so that it also ends on the map.
        const x0 = Math.max(minX, minX - dx),
          x1 = Math.min(maxX, maxX - dx),
          y0 = Math.max(minY, minY - dy),
          y1 = Math.min(maxY, maxY - dy);
        if (x0 > x1 + 0.5 || y0 > y1 + 0.5) continue;
        const x = x0 + Math.random() * Math.max(0, x1 - x0),
          y = y0 + Math.random() * Math.max(0, y1 - y0);
        let score = Math.random() * 0.9;
        for (let j = 0; j <= samples; j++) {
          const f = j / samples;
          if (nearest({ x: x + dx * f, y: y + dy * f }).distance < near)
            score++;
        }
        if (score > bestScore) {
          bestScore = score;
          best = { x, y, vx, vy };
        }
      }
      if (bestScore >= 0) break;
    }
    Object.assign(c, best, { t: 0 });
    this.placeAttractCamera();
  }
  /** Puts the camera on its straight drift: no turns, no easing. */
  placeAttractCamera() {
    // Left mid-flyover: back to the normal zoom.
    if (this.flying) {
      this.flying = false;
      this.cameras.main.setZoom(this.baseZoom);
    }
    const cam = this.cameras.main,
      c = this.attractCam,
      t = Math.min(c.t, ATTRACT.stay + 2);
    this.camTurn = 0;
    this.turned = false;
    cam.setRotation(0);
    // Unrounded: the full-resolution view glides smoothly.
    cam.setScroll(
      c.x + c.vx * t - cam.width / 2,
      c.y + c.vy * t - cam.height / 2,
    );
  }
  /** Changes the menu background's circuit behind a fade, not a cut. */
  showTrack(track: Track, easy: boolean) {
    const shown = this.fadeTarget ?? { track: this.track, easy: this.easy };
    if (track === shown.track && easy === shown.easy) return;
    if (this.fadeTarget) this.fadeTarget = { track, easy };
    else this.fadeTo({ track, easy });
  }
  /** Fades out, then (in runAttract) brings up the target: another
   * circuit, or a new drift over the same one. */
  fadeTo(target: { track: Track; easy: boolean }) {
    this.fadeTarget = target;
    // The swap waits for the next frame: starting the fade in from inside
    // this callback would be cancelled as the fade out completes.
    this.cameras.main.fadeOut(
      ATTRACT.fade,
      ...ATTRACT.colour,
      (_: Phaser.Cameras.Scene2D.Camera, progress: number) => {
        if (progress >= 1) this.swapReady = true;
      },
    );
  }
  /** Leaving the menus for a race: drop any half-done fade. */
  stopAttract() {
    this.fadeTarget = undefined;
    this.swapReady = false;
    this.cameras.main.resetFX();
  }
  /** How far through the pre-race flyover we are (0 to 1), or null when
   * it is not on. It is the first INTRO seconds of a race's countdown. */
  flyoverAt() {
    if (this.state !== "countdown" && this.state !== "pause") return null;
    if (this.skippedFlyover === this.sim) return null;
    const left = (this.online ? this.visualCountdown : this.countdown - 0.6) - COUNTDOWN;
    return left > 0 ? Phaser.Math.Clamp(1 - left / INTRO, 0, 1) : null;
  }
  /** Places the camera for the flyover: zoomed out over a stretch of track
   * well away from the grid, it glides in one straight line to the
   * player's kart, zooms in to the playing view and, with the kart-up view,
   * turns to it last. Everything eases in and out, and nothing follows a
   * moving kart, so it stays gentle on the eyes. `end` is where the playing
   * camera's centre will be and `turn` its rotation. */
  placeFlyover(at: number, end: { x: number; y: number }, turn: number) {
    const cam = this.cameras.main;
    if (this.flyover?.sim !== this.sim) {
      // Start over a stretch of track about FLYOVER.reach px away, so the
      // glide crosses the circuit on its way to the grid.
      const { points, WORLD } = this.track;
      let from = points[0],
        miss = Infinity;
      for (const p of points) {
        const d = Math.abs(
          Math.hypot(p.x - end.x, p.y - end.y) - FLYOVER.reach,
        );
        if (d < miss) [from, miss] = [p, d];
      }
      // Keep the zoomed-out view on the map where it can.
      const hw = this.view.w / FLYOVER.zoom / 2,
        hh = this.view.h / FLYOVER.zoom / 2,
        hold = (v: number, half: number, size: number) =>
          half * 2 >= size ? size / 2 : Phaser.Math.Clamp(v, half, size - half);
      this.flyover = {
        sim: this.sim,
        from: {
          x: hold(from.x, hw, WORLD.width),
          y: hold(from.y, hh, WORLD.height),
        },
      };
    }
    const ease = (from: number, to: number) => {
      const t = Phaser.Math.Clamp((at - from) / (to - from), 0, 1);
      return t * t * t * (t * (t * 6 - 15) + 10);
    };
    const glide = ease(0.04, 0.82),
      zoom = ease(0.5, 1),
      rotate = ease(0.72, 1),
      { from } = this.flyover;
    if (cam.useBounds) cam.removeBounds();
    cam.setZoom(this.baseZoom * (FLYOVER.zoom + (1 - FLYOVER.zoom) * zoom));
    this.camTurn = Phaser.Math.Angle.Wrap(turn) * rotate;
    cam.setRotation(this.camTurn);
    cam.centerOn(
      from.x + (end.x - from.x) * glide,
      from.y + (end.y - from.y) * glide,
    );
  }
  /** Solo lap records: easy mode keeps its own. */
  get recordId() {
    return this.track.id + (this.easy ? "-easy" : "");
  }
  /** Whether the camera turns so the kart drives up the screen. */
  get kartUp() {
    return this.options.kartUp ?? this.easy;
  }
  saveOptions() {
    try {
      localStorage.setItem(optionsKey, JSON.stringify(this.options));
    } catch {
      /* The choice still applies for this visit. */
    }
  }
  /** Manual gears in this race (never in easy mode). */
  get manual() {
    return this.options.manual && !this.easy;
  }
  setManual(on: boolean) {
    this.options.manual = on;
    this.saveOptions();
    // Switching mid-race carries on from the gear the kart is in.
    this.wantGear = this.sim?.karts[this.playerId]?.gear ?? 1;
    this.gearStep = 0;
  }
  setKartUp(on: boolean) {
    this.options.kartUp = on;
    this.saveOptions();
    this.fitCamera();
  }
  /** The turning camera shows past the edge of the map, so it is not held
   * inside it and the surroundings carry on in the same colour. */
  fitCamera() {
    const { WORLD } = this.track;
    if (!this.attracting && (this.easy || this.kartUp))
      this.cameras.main.removeBounds();
    else this.cameras.main.setBounds(0, 0, WORLD.width, WORLD.height);
  }
  /** Paints the current track (and its bridge deck) into textures. The
   * picture itself is drawn by src/art.ts. */
  makeTrack() {
    const { WORLD, bridge } = this.track;
    const key = this.track.id + (this.easy ? "-easy" : "");
    const tex = this.textures.createCanvas(
      `track-${key}`,
      WORLD.width,
      WORLD.height,
    )!;
    paintTrack(tex.context, this.track, this.easy);
    tex.refresh();
    if (bridge) {
      const size = deckSize(this.track);
      const deck = this.textures.createCanvas(`deck-${key}`, size, size)!;
      const corner = deckCorner(this.track);
      deck.context.translate(-corner.x, -corner.y);
      paintDeck(deck.context, this.track, this.easy);
      deck.refresh();
    }
  }
  /** The car each kart slot wears (see dressKarts), and its CSS colour. */
  cars: Car[] = [];
  kartColours: string[] = [];
  /** The player's own car, from the car screen. */
  car: Car = loadCar();
  /** Shuffles the computer karts' cars: new for every solo race. */
  botSeed = String(Math.random());
  /** The racing cars (src/kartArt.ts): one texture per kart slot, painted
   * with that slot's car, and its shadow. */
  makeKarts() {
    const { width, height } = KART_TEXTURE;
    for (let i = 0; i < MAX_KARTS; i++)
      for (const key of ["kart-body", "kart-body-lit", "kart-shadow"])
        this.textures.createCanvas(`${key}-${i}`, width, height);
    // The wheels are the same on every car: one texture per tread frame.
    for (let frame = 0; frame < TREAD_FRAMES; frame++) {
      const { w, h } = WHEELS[0];
      const tex = this.textures.createCanvas(
        `kart-wheel-${frame}`,
        WHEEL_TEXTURE.width,
        WHEEL_TEXTURE.height,
      )!;
      paintWheel(tex.context, w, h, frame, 1, 1);
      tex.refresh();
    }
    for (let length = FLAME.min; length <= FLAME.max; length++)
      for (const variant of [0, 1]) {
        const tex = this.textures.createCanvas(
          flameKey(length, variant),
          FLAME_TEXTURE.width,
          FLAME_TEXTURE.height,
        )!;
        paintFlame(tex.context, length, variant);
        tex.refresh();
      }
    this.dressKarts(this.soloCars());
  }
  /** Solo cars: the player's in slot 0, then computer karts in the colours
   * the player did not pick (they are named after them), each with a body
   * and stripes dealt from `botSeed` so a field gets a spread. */
  soloCars(): Car[] {
    const designs = assignDesigns(this.botSeed, MAX_KARTS);
    const free = BODY_COLOURS.map((_, i) => i).filter(
      (i) => i !== this.car.colour,
    );
    return [
      this.car,
      ...Array.from({ length: MAX_KARTS - 1 }, (_, i) => {
        const colour = free[i % free.length];
        return {
          colour,
          trim: autoTrim(colour),
          body: BODIES.findIndex((b) => b.id === designs[i].shape),
          stripes: STRIPES.findIndex((s) => s.id === designs[i].livery),
        };
      }),
    ];
  }
  /** Online: each racer's own car in their kart slot; empty slots (the
   * lobby background has more karts than a small room) get computer cars. */
  roomCars(state: RoomState): Car[] {
    const cars = this.soloCars().slice(1);
    for (const m of state.members) if (m.kart < MAX_KARTS) cars[m.kart] = m.car;
    return cars;
  }
  /** Paints every kart slot whose car changed. The race draws each car as
   * a body (`kart-body-<i>`, or `kart-body-lit-<i>` while braking) over
   * four wheels. */
  dressKarts(cars: Car[]) {
    cars.forEach((car, i) => {
      if (this.cars[i] && sameCar(this.cars[i], car)) return;
      this.cars[i] = { ...car };
      this.kartColours[i] = carCss(car);
      const { colour, design } = carLook(car);
      const paint = (key: string, draw: (c: CanvasRenderingContext2D) => void) => {
        const tex = this.textures.get(key) as Phaser.Textures.CanvasTexture;
        tex.context.clearRect(0, 0, tex.width, tex.height);
        draw(tex.context);
        tex.refresh();
      };
      paint(`kart-body-${i}`, (c) => paintBody(c, colour, design, 1, 1));
      paint(`kart-body-lit-${i}`, (c) =>
        paintBody(c, colour, design, 1, 1, true),
      );
      paint(`kart-shadow-${i}`, (c) => paintKartShadow(c, design));
    });
  }
  /** Pixel art drawn through SmoothPixels: sharp at any zoom or angle. */
  sharpen<
    T extends Phaser.GameObjects.Image | Phaser.GameObjects.RenderTexture,
  >(object: T) {
    if (smooth(this.game)) object.setPipeline("SmoothPixels");
    return object;
  }
  /** Playing-view size of the world on screen, in world px. */
  get view() {
    const cam = this.cameras.main;
    return { w: cam.width / this.baseZoom, h: cam.height / this.baseZoom };
  }
  /** A new window size: the camera keeps showing VIEW_HEIGHT of track. The
   * race HUD and menus are HTML and size themselves. */
  layout() {
    this.baseZoom = viewZoom();
    if (!this.flying) this.cameras.main.setZoom(this.baseZoom);
  }
  openMenu(
    title: string,
    subtitle: string,
    screen: Race["menuScreen"],
    wide = false,
  ) {
    this.menuScreen = screen;
    menu.open(title, subtitle, { wide });
    menu.board.dataset.screen = screen;
    return menu;
  }
  closeMenus() {
    this.menuScreen = "";
    menu.close();
  }
  /** The menus before a race: the background tours the circuits with the
   * player's own car among the computer karts. */
  menus(screen: Race["menuScreen"]) {
    this.state = "garage";
    this.menuScreen = screen;
    this.dressKarts(this.soloCars());
  }
  /** The main page: singleplayer, multiplayer or settings. */
  home() {
    this.menus("home");
    this.openMenu("SLIPSTREAM", "PIXEL KART RACING", "home")
      .button("SINGLEPLAYER", () => this.soloCar(), {
        primary: true,
        key: "ENTER",
      })
      .button("MULTIPLAYER", () => this.multiplayer())
      .button("SETTINGS", () => this.settings(() => this.home()))
      .note("ARROW KEYS TO MOVE, ENTER TO PICK, ESC TO GO BACK")
      .focus();
  }
  /** Singleplayer step 1: the car. */
  soloCar() {
    this.menus("car");
    carScreen(menu, {
      title: "YOUR CAR",
      subtitle: "SINGLEPLAYER  /  STEP 1 OF 2",
      car: this.car,
      next: (car) => {
        this.car = car;
        this.soloLobby();
      },
      nextLabel: "NEXT: TRACK",
      back: () => this.home(),
      change: (car) => {
        this.car = car;
        this.dressKarts(this.soloCars());
      },
    });
  }
  /** The best lap on `track` with the current guard rails setting. */
  trackLine(track: Track) {
    let best: number | null = null;
    try {
      best = readRecords(
        localStorage,
        track.id + (this.options.easy ? "-easy" : ""),
      ).lap;
    } catch {
      /* No records without storage. */
    }
    return `${trackKind(track)}  /  BEST LAP ${formatTime(best)}`;
  }
  /** The player's view and gearbox, for the lobby selectors. The view
   * follows guard rails until the player picks one. */
  get driverSettings(): DriverSettings {
    return {
      kartUp: () =>
        this.options.kartUp ??
        (this.online ? !!this.roomState?.easy : this.options.easy),
      setKartUp: (on) => this.setKartUp(on),
      manual: () => this.options.manual,
      setManual: (on) => this.setManual(on),
    };
  }
  /** Singleplayer step 2: the track carousel and the race settings. */
  soloLobby() {
    this.menus("tracks");
    const tick = () => menu.tick();
    const { options } = this;
    const save = () => this.saveOptions();
    this.openMenu("TRACK SELECT", "SINGLEPLAYER  /  STEP 2 OF 2", "tracks", true);
    menu.back = () => this.soloCar();
    const carousel = new Carousel(
      this.soloTrack.id,
      (id) => {
        // The background keeps touring; the race starts on this circuit.
        this.soloTrack = tracks[id];
        try {
          localStorage.setItem(soloTrackKey, id);
        } catch {
          /* The choice still applies for this visit. */
        }
      },
      (track) => this.trackLine(track),
      tick,
    );
    const grid = document.createElement("div");
    grid.className = "pick-grid pick-grid-3";
    const skill = selector(
      "BOT SKILL",
      SKILLS.map((s) => ({ text: s.toUpperCase() })),
      SKILLS.indexOf(options.skill),
      (v) => {
        options.skill = SKILLS[v];
        save();
      },
      { tick },
    );
    const driver = driverPicks(this.driverSettings, tick);
    const laps = selector(
      "LAPS",
      lapChoices,
      options.laps - 1,
      (v) => {
        options.laps = v + 1;
        save();
      },
      { wrap: false, tick },
    );
    const bots = selector(
      "BOTS",
      Array.from({ length: MAX_KARTS }, (_, i) => ({
        text: i ? String(i) : "NONE",
      })),
      options.bots,
      (v) => {
        options.bots = v;
        skill.lock(v === 0);
        save();
      },
      { wrap: false, tick },
    );
    const rails = selector(
      "GUARDRAILS",
      onOff,
      Number(options.easy),
      (v) => {
        options.easy = v === 1;
        save();
        driver.refresh(options.easy);
        // Guard rails keep their own lap records.
        carousel.refresh();
      },
      { tick },
    );
    skill.lock(options.bots === 0);
    driver.refresh(options.easy);
    grid.append(
      laps.root,
      bots.root,
      skill.root,
      rails.root,
      driver.view.root,
      driver.gears.root,
    );
    menu.add(carousel.root).add(carousel.info).add(grid);
    const actions = document.createElement("div");
    actions.className = "menu-actions";
    menu
      .add(actions)
      .into(actions)
      .button("BACK", () => this.soloCar())
      .button("START RACE", () => this.start(), {
        primary: true,
        key: "ENTER",
      })
      .into(menu.board)
      .focus(carousel.root);
  }
  /** Multiplayer: host a new room or join one with its code. */
  multiplayer(code = "") {
    this.menus("online");
    this.openMenu(
      "MULTIPLAYER",
      `ONLINE RACES FOR UP TO ${MAX_KARTS} DRIVERS`,
      "online",
    );
    menu.back = () => this.home();
    menu
      .heading("HOST A RACE")
      .button("CREATE ROOM", () => this.onlineCar(""), { primary: true })
      .note("You get a room code and an invite link for your friends.")
      .heading("JOIN A RACE");
    const form = document.createElement("form"),
      input = document.createElement("input"),
      join = document.createElement("button"),
      status = document.createElement("p");
    form.className = "room-join";
    form.noValidate = true;
    input.maxLength = 6;
    input.placeholder = "ROOM CODE";
    input.autocomplete = "off";
    input.spellcheck = false;
    input.setAttribute("aria-label", "Room code");
    input.value = code;
    input.addEventListener(
      "input",
      () =>
        (input.value = input.value.replace(/[^a-z0-9]/gi, "").toUpperCase()),
    );
    join.type = "submit";
    join.className = "room-back";
    join.textContent = "JOIN";
    status.className = "room-status";
    form.append(input, join);
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      if (input.value) this.onlineCar(input.value);
      else {
        status.textContent = "Type the room code from your invite.";
        input.focus();
      }
    });
    menu
      .add(form)
      .add(status)
      .button("BACK", () => this.home())
      .focus(code ? input : null);
  }
  /** Multiplayer step 2: the car and a driver name, then into the room. */
  onlineCar(code: string) {
    this.menus("car");
    this.joining = carScreen(menu, {
      title: "YOUR CAR",
      subtitle: code ? `MULTIPLAYER  /  JOINING ROOM ${code}` : "MULTIPLAYER  /  NEW ROOM",
      car: this.car,
      name: loadName(),
      next: (car, name) => {
        this.car = car;
        this.connectOnline(name, code);
      },
      nextLabel: code ? "JOIN ROOM" : "CREATE ROOM",
      back: () => {
        this.dropOnline();
        this.multiplayer(code);
      },
      change: (car) => {
        this.car = car;
        this.dressKarts(this.soloCars());
      },
    });
  }
  /** Changing car (and name) from inside a room: sent when saved. */
  roomCar() {
    const online = this.online;
    if (!online) return;
    this.menuScreen = "car";
    carScreen(menu, {
      title: "YOUR CAR",
      subtitle: `MULTIPLAYER  /  ROOM ${online.code}`,
      car: this.car,
      name: online.name,
      next: (car, name) => {
        this.car = car;
        online.name = name;
        online.car = car;
        online.send({ type: "profile", name, car });
        this.showLobby();
      },
      nextLabel: "SAVE",
      back: () => {
        saveCar(this.car);
        this.showLobby();
      },
    });
  }
  settings(back: () => void) {
    this.openMenu("SETTINGS", "AUDIO  /  DRIVING  /  CONTROLS", "settings", true);
    const columns = document.createElement("div"),
      left = document.createElement("div"),
      right = document.createElement("div");
    columns.className = "menu-columns";
    columns.append(left, right);
    menu
      .add(columns)
      .into(left)
      .heading("AUDIO")
      .slider("MUSIC", audio.settings.music, (music) => audio.set({ music }))
      .slider(
        "EFFECTS",
        audio.settings.sfx,
        (sfx) => audio.set({ sfx }),
        () => audio.beep(),
      )
      .toggle("RACE VOICES", audio.settings.voices, (voices) =>
        audio.set({ voices }),
      )
      .toggle("MUTE ALL SOUND", audio.settings.muted, (muted) =>
        audio.set({ muted }),
      )
      .heading("DRIVING")
      .toggle(
        "KART-UP CAMERA  [V]",
        this.kartUp,
        (on) => this.setKartUp(on),
        "view",
      )
      .toggle(
        "MANUAL GEARS  [G]",
        this.options.manual,
        (on) => this.setManual(on),
        "gears",
      )
      .note(
        "Yellow arrow pads give a one-second boost. Drift sparks show your charge: blue for a small boost, orange for a big one. Tuck in behind a kart for a slipstream.",
      )
      .into(right)
      .heading("CONTROLS")
      .keys([
        ["W / UP", "ACCELERATE"],
        ["S / DOWN", "BRAKE / REVERSE"],
        ["A D", "STEER"],
        ["SPACE", "HOLD TO SLIDE,"],
        ["", "LET GO TO BOOST"],
        ["R", "RESET (+1.5s)"],
        ["T", "SPECTATE / DRIVE"],
        ["Q / E", "GEAR DOWN / UP"],
        ["G", "AUTO / MANUAL"],
        ["V", "CAMERA VIEW"],
        ["ESC", "PIT MENU"],
        ["F2", "ENGINEERING"],
      ])
      .into(menu.board)
      .button("BACK", back, { primary: true, key: "ESC" })
      .focus();
    menu.back = back;
  }
  start() {
    if (this.online) return;
    this.resetRaceVoice();
    this.playerId = 0;
    this.closeMenus();
    this.state = "countdown";
    // A new field of computer cars for every race.
    this.botSeed = String(Math.random());
    this.dressKarts(this.soloCars());
    audio.shuffleEngines();
    // The menu background may be showing another circuit.
    this.stopAttract();
    this.setTrack(this.soloTrack, false, this.options.easy);
    this.fitCamera();
    this.sprites.forEach((s, i) => s.setVisible(i < this.soloKarts));
    this.sim.destroy();
    this.sim = this.soloSim();
    this.clearTyreMarks();
    this.recordedLaps = 0;
    this.lapNotice = "";
    this.lapNoticeUntil = 0;
    // The track flyover, the countdown, and a moment of "GO!".
    this.countdown = INTRO + COUNTDOWN + 0.6;
    this.skipFlyover = false;
    const p = this.sim.karts[0].body.position;
    this.cameras.main.centerOn(p.x, p.y);
    this.accumulator = 0;
  }
  pause() {
    audio.stopRaceVoice();
    this.state = "pause";
    this.showPause();
  }
  showPause() {
    const settings = () => this.settings(() => this.showPause());
    if (this.online) {
      this.online.input({ throttle: 0, steer: 0, drift: false });
      this.openMenu(
        "PIT MENU",
        "THE ONLINE RACE CARRIES ON",
        "pause",
      )
        .button("BACK ON TRACK", () => this.resume(), {
          primary: true,
          key: "ESC",
        })
        .button("SETTINGS", settings)
        .button("LEAVE ROOM", () => this.leaveOnline())
        .focus();
      return;
    }
    this.openMenu("IN THE PITS", "SESSION PAUSED", "pause")
      .button("BACK ON TRACK", () => this.resume(), {
        primary: true,
        key: "ESC",
      })
      .button("RESTART RACE", () => this.start())
      .button("SETTINGS", settings)
      .button("TRACK SELECT", () => this.soloLobby())
      .button("MAIN MENU", () => this.home())
      .focus();
  }
  resume() {
    this.closeMenus();
    this.state = this.countdown > 0 ? "countdown" : "race";
    this.accumulator = 0;
  }
  results() {
    if (this.state === "race" && !this.voiceFinished && this.online) {
      const player = this.roomState?.karts[this.playerId];
      if (player?.finish) this.sayFinish(this.roomState?.order[0]);
    }
    this.state = "results";
    this.podiumStage = "race";
    // Solo practice has no room points: build the same standings locally.
    let results = this.podium;
    if (!this.online) {
      let fastestLap: RaceResults["fastestLap"] = null;
      for (const k of this.sim.karts)
        for (const time of k.lapTimes)
          if (!fastestLap || time < fastestLap.time)
            fastestLap = { kart: k.id, time };
      results = {
        ...noResults,
        fastestLap,
        rows: this.sim.positions().map((k) => ({
          kart: k.id,
          name: this.driverName(k.id),
          finish: k.finish,
          points: 0,
          total: 0,
        })),
      };
    }
    const board = this.openMenu(
      "RACE PODIUM",
      this.online
        ? `${this.track.name}  /  ${results.series ? `RACE ${results.round} OF ${results.series}` : `ROOM ${this.online.code}`}`
        : `${this.track.name}  /  SOLO PRACTICE`,
      "podium",
    ).add(
      podiumContent(results, {
        me: this.playerId,
        points: !!this.online,
        unfinished: this.online ? "DNF" : "RACING",
        colors: this.kartColours,
        cars: this.cars,
      }),
      true,
    );
    this.nextRace = undefined;
    if (this.online && this.cupContinues()) {
      // Mid-cup: everyone readies up here and the next race starts by itself.
      const box = document.createElement("div"),
        status = document.createElement("p");
      box.className = "podium-next";
      status.className = "room-hint";
      const preview = document.createElement("canvas");
      const pick = selector(
        "NEXT TRACK",
        trackIds.map(id => ({ text: tracks[id].name })),
        trackIds.indexOf(this.roomState!.track),
        index => this.online?.send({ type: "track", track: trackIds[index] }),
        { tick: () => menu.tick() },
      );
      box.append(preview, pick.root, status);
      board
        .add(box, true)
        .button("READY FOR NEXT RACE", () => this.podiumNext(), {
          primary: true,
          key: "ENTER",
        })
        .button("RETURN TO LOBBY", () => this.backToLobby());
      this.nextRace = {
        pick, preview, status,
        label: board.board.querySelector<HTMLElement>(
          "button.menu-button:not(.room-back) span",
        )!,
      };
      if (this.roomState) this.showNextRace(this.roomState);
    } else if (this.online)
      // Everyone goes back to the room on their own; leaving is done there.
      // The last race of a cup shows the champion first.
      board.button(
        results.final ? "CUP PODIUM" : "RETURN TO LOBBY",
        () => this.podiumNext(),
        { primary: true, key: "ENTER" },
      );
    else {
      const actions = document.createElement("div");
      actions.className = "menu-actions menu-actions-3";
      board
        .add(actions)
        .into(actions)
        .button("RACE AGAIN", () => this.start(), { primary: true })
        .button("TRACK SELECT", () => this.soloLobby())
        .button("MAIN MENU", () => this.home())
        .into(menu.board);
    }
    menu.focus();
  }
  /** The podium's main button: on to the champion screen after a cup's
   * last race, otherwise back to the lobby. */
  podiumNext() {
    if (this.cupContinues()) {
      const me = this.roomState?.members.find((m) => m.id === this.online?.id);
      this.online?.send({ type: "ready", ready: !me?.ready });
      return;
    }
    if (!this.podium.final || this.podiumStage === "champion")
      return this.backToLobby();
    this.podiumStage = "champion";
    audio.finish();
    this.openMenu(
      "CUP PODIUM",
      `${this.podium.series} RACE CUP  /  ROOM ${this.online?.code ?? ""}`,
      "podium",
    )
      .add(
        championContent(this.podium, {
          me: this.playerId,
          colors: this.kartColours,
          cars: this.cars,
        }),
        true,
      )
      .button("RETURN TO LOBBY", () => this.backToLobby(), {
        primary: true,
        key: "ENTER",
      })
      .focus();
  }
  /** A cup with races still to run: the podium leads to the next race. */
  cupContinues() {
    return (
      this.podium.series > 0 &&
      !this.podium.final &&
      this.roomState?.phase === "podium"
    );
  }
  /** Who is ready for the next race, on the cup podium. */
  showNextRace(state: RoomState) {
    if (!this.nextRace) return;
    const here = state.members.filter((m) => m.connected),
      waiting = here.filter((m) => !m.ready),
      me = state.members.find((m) => m.id === this.online?.id);
    const { pick, preview } = this.nextRace;
    pick.lock(state.hostId !== this.online?.id);
    if (preview.dataset.track !== state.track) {
      pick.set(trackIds.indexOf(state.track));
      const source = trackMap(tracks[state.track]);
      preview.width = source.width;
      preview.height = source.height;
      preview.getContext("2d")!.drawImage(source, 0, 0);
      preview.dataset.track = state.track;
    }
    this.nextRace.label.textContent = me?.ready
      ? "READY - CLICK TO CANCEL"
      : "READY FOR NEXT RACE";
    this.nextRace.status.textContent =
      here.length < 2
        ? "The next race needs at least two racers."
        : `${here.length - waiting.length} OF ${here.length} READY${
            waiting.length
              ? `  /  WAITING FOR ${waiting.map((m) => m.name).join(", ")}`
              : ""
          }`;
  }
  freshNotes() {
    return {
      sim: undefined as Simulation | undefined,
      leader: -1,
      leaderSince: 0,
      announced: -1,
      place: 0,
      placeSince: 0,
      shownPlace: 0,
      bestLap: Infinity,
      laps: [] as number[],
      finalLap: false,
      text: "",
      tone: "",
      until: 0,
      arrow: 0,
      arrowUntil: 0,
    };
  }
  private resetRaceVoice() {
    audio.resetRaceVoice();
    this.coach = new DrivingCoach();
    this.collisionAdvice = undefined;
    this.voiceFinished = false;
    this.voiceFinalLap = false;
  }
  private sayFinish(winner: number | undefined) {
    this.voiceFinished = true;
    const won = winner === this.playerId && this.sim.karts.length > 1;
    if (!audio.raceVoice(won ? "win" : "finish")) audio.finish();
  }
  private raceVoiceMilestones(player: Kart) {
    const confirmed = this.online ? this.roomState?.karts[this.playerId] : player;
    if (!confirmed || this.voiceFinished) return;
    if (confirmed.finish) {
      const winner = this.online
        ? this.roomState?.order[0]
        : this.sim.positions()[0].id;
      this.sayFinish(winner);
    } else if (!this.voiceFinalLap && this.sim.laps > 1 &&
               confirmed.lap === this.sim.laps - 1) {
      this.voiceFinalLap = true;
      audio.raceVoice("final");
    }
  }
  driverName(kart: number) {
    return this.online
      ? this.roomState?.members.find((m) => m.kart === kart)?.name || "Racer"
      : kart === 0
        ? "YOU"
        : BODY_COLOURS[this.cars[kart]?.colour ?? 0].name;
  }
  /** Works out the race callouts: final lap, a new leader, a new fastest
   * lap, and the arrow for a place gained or lost. Lead and place changes
   * stay quiet until the leader has finished the first lap, because
   * everyone is bunched together off the start. */
  callouts(player: Kart) {
    if (this.notes.sim !== this.sim)
      this.notes = { ...this.freshNotes(), sim: this.sim };
    const n = this.notes,
      now = this.sim.time;
    const say = (text: string, tone: string) => {
      n.text = text;
      n.tone = tone;
      n.until = now + CALLOUT.show;
    };
    const room = this.online ? this.roomState : undefined;
    const order = this.sim.positions(),
      leader = room?.karts[room.order[0]] ?? order[0],
      settled = leader.lap >= 1;
    if (leader.id !== n.leader) {
      n.leader = leader.id;
      n.leaderSince = now;
    }
    if (!settled || n.announced < 0) n.announced = n.leader;
    else if (
      n.leader !== n.announced &&
      now - n.leaderSince > CALLOUT.settle &&
      !leader.finish
    ) {
      n.announced = n.leader;
      say(
        leader.id === this.playerId
          ? "YOU TAKE THE LEAD"
          : `${this.driverName(leader.id).toUpperCase()} TAKES THE LEAD`,
        "lead",
      );
      if (!player.finish) audio.raceVoice("lead");
    }
    const place = order.indexOf(player) + 1;
    if (place !== n.place) {
      n.place = place;
      n.placeSince = now;
    }
    if (!settled || !n.shownPlace) n.shownPlace = place;
    else if (place !== n.shownPlace && now - n.placeSince > CALLOUT.settle) {
      if (!player.finish) {
        n.arrow = place < n.shownPlace ? 1 : -1;
        n.arrowUntil = now + CALLOUT.arrow;
      }
      n.shownPlace = place;
    }
    // Use confirmed lap times so prediction cannot consume a call before
    // the server confirms the finish-line crossing.
    for (const k of room?.karts ?? this.sim.karts) {
      const done = k.lapTimes.length;
      if (done <= (n.laps[k.id] ?? 0)) continue;
      n.laps[k.id] = done;
      const time = k.lapTimes[done - 1];
      if (time >= n.bestLap) continue;
      n.bestLap = time;
      // Everyone's first lap is a "fastest lap" for a moment: skip those.
      if (done >= 2) {
        say(
          `FASTEST LAP  ${this.driverName(k.id).toUpperCase()}  ${formatTime(time)}`,
          "fastest",
        );
        if (k.id === this.playerId && !player.finish)
          audio.raceVoice("fastest");
      }
    }
    if (
      !n.finalLap &&
      this.sim.laps > 1 &&
      player.lap === this.sim.laps - 1 &&
      !player.finish
    ) {
      n.finalLap = true;
      say("FINAL LAP", "final");
      audio.beep();
    }
  }
  /**
   * Where a kart is drawn. Physics runs at a fixed 60 steps a second, but
   * screens refresh at 60, 120, 144 Hz...: drawing the body itself made a
   * fast kart jump a whole step on some frames and stand still on others,
   * so it looked like it was shaking. Instead it is drawn part of the way
   * through its last step, `alpha` of a step on from where that step began,
   * which moves it the same amount every frame. (Matter's velocity is the
   * distance moved in the last step.)
   */
  pose(k: Kart, alpha = this.renderAlpha) {
    const b = k.body,
      back = b.isStatic ? 0 : 1 - alpha;
    return {
      x: b.position.x - b.velocity.x * back,
      y: b.position.y - b.velocity.y * back,
      a: b.angle - b.angularVelocity * back,
    };
  }
  clearSmoothing() {
    for (const s of this.smoothing) s.x = s.y = s.a = 0;
  }
  // One online physics step, mirroring the server: our kart uses local
  // input, other karts keep their last known input, and absent
  // karts are held still.
  stepOnline(input: Input) {
    const inputs = new Map(
      this.sim.karts.map((k) => [
        k.id,
        k.id === this.playerId ? input : k.input,
      ]),
    );
    this.sim.step(input, inputs);
    for (const k of this.sim.karts) {
      const member = this.roomState?.members.find((m) => m.kart === k.id);
      if (!member?.connected || member.dnf) {
        Matter.Body.setVelocity(k.body, { x: 0, y: 0 });
        k.body.isSensor = true;
      }
    }
  }
  /** Leaves the podium for the room lobby. The first racer to do this
   * reopens the lobby on the server; the rest follow when they are ready. */
  backToLobby() {
    if (!this.online?.connected) {
      this.networkMessage = "Not connected to the game server.";
      return;
    }
    if (this.roomState?.phase === "podium")
      this.online.send({ type: "rematch" });
    this.state = "lobby";
    this.closeMenus();
    if (this.roomState?.phase === "lobby") this.receiveRoom(this.roomState);
  }
  /** Settings from the lobby; the room keeps updating underneath. */
  lobbySettings() {
    this.settings(() => this.showLobby());
  }
  /** Back to the room lobby from another screen. */
  showLobby() {
    if (!this.roomState || !this.roomLobby) return;
    this.menuScreen = "lobby";
    this.roomLobby.show(this.roomState);
  }
  /** Connects to the game server and creates a room (`code` "") or joins
   * one. The car screen stays up, showing progress or what went wrong,
   * until the room's first state arrives. */
  connectOnline(name: string, code: string) {
    if (this.online && !this.online.closed && !this.roomState) {
      if (this.joining) this.joining.status.textContent = "Connecting. One moment…";
      return;
    }
    this.dropOnline();
    Object.assign(tuning, defaultHandling);
    this.debugOn = false;
    this.debug?.remove();
    this.state = "lobby";
    this.networkRaceId = -1;
    const online = new OnlineClient(
      (state) => this.receiveRoom(state),
      (message) => {
        this.networkMessage = message;
        if (!online.connected) this.prediction = new Prediction();
        const status = this.joining?.status ?? this.roomLobby?.status;
        if (status) status.textContent = message;
      },
    );
    this.online = online;
    this.roomLobby = new RoomLobby(menu, online, {
      leave: () => this.leaveOnline(),
      settings: () => this.lobbySettings(),
      changeCar: () => this.roomCar(),
      driver: this.driverSettings,
    });
    if (this.joining)
      this.joining.status.textContent = code
        ? `Joining room ${code}…`
        : "Creating your room…";
    try {
      online.connect(defaultServer(), name, code, this.car);
    } catch (e) {
      if (this.joining) this.joining.status.textContent = (e as Error).message;
    }
  }
  /** Closes any room connection and forgets the room. */
  dropOnline() {
    this.online?.close();
    this.online = undefined;
    this.roomState = undefined;
    this.roomLobby = undefined;
    this.playerId = 0;
    this.stats?.close();
    this.stats = undefined;
    this.clearSmoothing();
    this.input.keyboard!.enabled = true;
    this.networkMessage = "";
  }
  leaveOnline() {
    this.dropOnline();
    this.multiplayer();
  }
  receiveRoom(state: RoomState) {
    if (!this.online) return;
    const previousPhase = this.roomState?.phase;
    if (state.phase === "racing" && previousPhase === "racing" &&
        state.raceId === this.networkRaceId && state.time < this.roomState!.time)
      return;
    const now = performance.now();
    this.roomState = state;
    const me = state.members.find((m) => m.id === this.online!.id);
    if (!me) return;
    // Still reading the podium: the lobby opens on RETURN TO LOBBY. (Not
    // mid-cup, where everyone is waiting for the next race: if somebody
    // takes the room back to the lobby, the others follow.)
    if (
      state.phase === "lobby" &&
      this.state === "results" &&
      !(this.nextRace && this.podiumStage === "race")
    )
      return;
    this.dressKarts(this.roomCars(state));
    // On a cup podium the host may already have picked the next track; the
    // scene only changes once that race starts.
    // Behind the lobby the background fades to the host's circuit.
    if (state.phase === "lobby" && this.state === "lobby")
      this.showTrack(tracks[state.track] ?? defaultTrack, state.easy);
    else if (state.phase !== "podium" || this.networkRaceId !== state.raceId)
      this.setTrack(tracks[state.track] ?? defaultTrack, false, state.easy);
    if (state.phase === "lobby") {
      this.state = "lobby";
      this.input.keyboard!.enabled = false;
      // Keep the settings or the car screen open while they are in use
      // (but not the car screen we joined from).
      const busy =
        this.menuScreen === "settings" ||
        (this.menuScreen === "car" && !this.joining);
      this.joining = undefined;
      if (busy) return;
      if (this.roomLobby?.showing && this.menuScreen === "lobby")
        this.roomLobby.update(state);
      else this.showLobby();
      return;
    }
    this.joining = undefined;
    this.input.keyboard!.enabled = true;
    this.playerId = me.kart;
    this.online.seq = Math.max(this.online.seq, me.seq + 1);
    const newRace = this.networkRaceId !== state.raceId;
    if (newRace) {
      this.resetRaceVoice();
      this.sim.destroy();
      this.sim = new Simulation(
        state.karts.length,
        new Set(state.karts.map((k) => k.id)),
        this.track,
        state.laps,
        true,
        state.easy,
      );
      this.networkRaceId = state.raceId;
      this.spectating = false;
      this.watching = -1;
      this.nextRace = undefined;
      this.accumulator = 0;
      this.clearTyreMarks();
      this.closeMenus();
      this.sprites.forEach((sprite, i) =>
        sprite.setVisible(i < state.karts.length),
      );
      const p = state.karts[this.playerId];
      this.stopAttract();
      this.cameras.main.centerOn(p.x, p.y);
      this.state = "countdown";
      audio.shuffleEngines();
      this.fitCamera();
      this.skipFlyover = false;
      this.prediction = new Prediction();
      this.pendingReset = false;
      this.remoteCars = new RemoteCars();
      if (new URLSearchParams(location.search).get("perf") === "1")
        this.stats ??= new RaceStats();
      this.clearSmoothing();
    }
    // Where each kart is drawn right now, so the correction below can be
    // blended in over a few frames instead of popping.
    const drawn = this.sim.karts.map((k, i) => {
      const p = this.pose(k);
      return {
        resetCount: k.resetCount,
        x: p.x + this.smoothing[i].x,
        y: p.y + this.smoothing[i].y,
        a: p.a + this.smoothing[i].a,
      };
    });
    const localTick = Math.round(this.sim.time * 60);
    this.sim.time = state.time;
    if (state.phase === "countdown") {
      this.flyoverClock.sync(now, state.countdown, newRace);
      this.visualCountdown = this.flyoverClock.remaining(now);
    } else {
      this.visualCountdown = 0;
      if (state.phase === "racing") this.remoteCars.push(state, now);
    }
    this.countdown = state.countdown;
    for (const remote of state.karts) {
      const k = this.sim.karts[remote.id];
      if (k.body.isStatic !== (remote.resetRemaining > 0))
        Matter.Body.setStatic(k.body, remote.resetRemaining > 0);
      k.resetCount = remote.resetCount ?? 0;
      Matter.Body.setPosition(k.body, { x: remote.x, y: remote.y });
      Matter.Body.setVelocity(k.body, { x: remote.vx, y: remote.vy });
      Matter.Body.setAngle(k.body, remote.angle);
      Matter.Body.setAngularVelocity(k.body, remote.angular);
      k.previousPosition = { x: remote.x - remote.vx, y: remote.y - remote.vy };
      for (const key of [
        "grip",
        "lap",
        "gates",
        "nextGate",
        "finish",
        "lapStartedAt",
        "resetRemaining",
        "respawnGrace",
        "draft",
        "boost",
        "driftCharge",
        "driftDir",
        "railTurn",
        "tyreLoad",
        "gear",
        "shifting",
        "segment",
      ] as const)
        k[key] = remote[key];
      // On the grid our own revs are worked out here, with no lag.
      if (k.id !== this.playerId || state.phase !== "countdown")
        k.gridRevs = remote.gridRevs ?? 0;
      k.lapTimes = [...remote.lapTimes];
      k.input = { ...remote.input };
      const member = state.members.find((m) => m.kart === k.id);
      k.body.isSensor =
        remote.resetRemaining > 0 ||
        !member?.connected ||
        !!member?.dnf;
    }
    if (state.phase === "racing" && this.online.connected) {
      this.replaying = true;
      this.prediction.replay(state, me.seq, localTick, this.online.latency,
        state.karts[me.kart].input, (input, reset) => {
          if (reset) this.sim.resetKart(this.sim.karts[me.kart]);
          this.stepOnline(input);
        });
      this.replaying = false;
    }
    this.sim.karts.forEach((k, i) => {
      const s = this.smoothing[i],
        d = drawn[i],
        p = this.pose(k);
      const dx = d.x - s.x - p.x, dy = d.y - s.y - p.y;
      const error = Math.hypot(dx, dy);
      if (i === this.playerId) this.stats?.snapshot(now, state.sentAt, error);
      if (newRace || previousPhase !== state.phase || k.resetCount !== d.resetCount ||
          error > 400 || Math.hypot(d.x - p.x, d.y - p.y) > 400) {
        s.x = s.y = s.a = 0;
        return;
      }
      // Ignore subpixel rounding noise. Preserve the current drawn pose
      // across meaningful corrections, including late collision results.
      if (error > 0.05) {
        s.x = d.x - p.x;
        s.y = d.y - p.y;
      }
      s.a = Phaser.Math.Angle.Wrap(d.a - p.a);
    });
    if (state.phase === "podium") {
      this.stats?.close();
      this.stats = undefined;
      if (this.podiumRaceId !== state.raceId) {
        this.podiumRaceId = state.raceId;
        this.podium = state.results ?? noResults;
        this.results();
      }
      this.showNextRace(state);
    } else if (this.state !== "pause")
      this.state = state.phase === "countdown" ? "countdown" : "race";
  }
  showDebug() {
    this.debug?.remove();
    this.debug = undefined;
    if (!this.debugOn) return;
    const steps = {
      acceleration: 0.00005,
      topSpeed: 0.25,
      topEnd: 0.05,
      topEndReach: 0.1,
      braking: 0.0001,
      steering: 0.004,
      fastSteering: 0.05,
      grip: 0.02,
      lateralGrip: 0.01,
      gripFade: 0.02,
      loadGrip: 0.05,
      loadBuild: 0.1,
      loadRelax: 0.5,
      overRev: 0.05,
      swing: 0.002,
      driftGrip: 0.005,
      recovery: 0.005,
      bounce: 0.05,
      angularDamping: 0.05,
    };
    const panel = document.createElement("div"),
      title = document.createElement("h4");
    panel.className = "tuning";
    title.textContent = "ENGINEERING  /  CLICK − OR +";
    panel.append(title);
    for (const [key, value] of Object.entries(tuning)) {
      const row = document.createElement("div"),
        name = document.createElement("span");
      name.textContent = `${key.padEnd(15)} ${value.toFixed(value < 0.01 ? 5 : 3)}`;
      row.append(name);
      for (const sign of [-1, 1]) {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = sign < 0 ? "−" : "+";
        button.addEventListener("click", () => {
          const k = key as keyof typeof tuning;
          this.tunedSession = true;
          const value = tuning[k] + sign * steps[k];
          const max =
            k === "fastSteering" ||
            k === "angularDamping" ||
            k === "gripFade" ||
            k === "loadGrip"
              ? 1
              : Infinity;
          const min = k === "angularDamping" ? steps.angularDamping : 0.00001;
          tuning[k] = Math.max(min, Math.min(max, value));
          this.showDebug();
        });
        row.append(button);
      }
      panel.append(row);
    }
    document.body.append(panel);
    this.debug = panel;
  }
  /** A bright chevron sweeps along each pad, pointing the way. */
  drawPads() {
    const g = this.padShine.clear();
    // Anything within the screen's diagonal may be in view, whichever way
    // the camera is turned.
    const cam = this.cameras.main,
      reach = Math.hypot(this.view.w, this.view.h) / 2 + 40;
    const step = Math.floor(this.time.now / 110) % (CHEVRONS.length + 1);
    for (const pad of this.track.pads) {
      if (
        Math.hypot(
          pad.x - cam.scrollX - cam.width / 2,
          pad.y - cam.scrollY - cam.height / 2,
        ) > reach
      )
        continue;
      CHEVRONS.forEach((along, i) => {
        const lit = i === step ? 0.95 : i === step - 1 ? 0.45 : 0;
        if (!lit) return;
        g.fillStyle(0xfff2b3, lit).fillPoints(chevron(pad, along), true);
      });
    }
  }
  clearTyreMarks() {
    this.marks.clear();
    this.bridgeMarks?.clear();
  }
  /** How far a point of the world is from the middle of the screen, and
   * where it is from left (-1) to right (1), allowing for the camera turn. */
  heardFrom(x: number, y: number) {
    const cam = this.cameras.main,
      cx = cam.scrollX + cam.width / 2,
      cy = cam.scrollY + cam.height / 2,
      across =
        (x - cx) * Math.cos(this.camTurn) - (y - cy) * Math.sin(this.camTurn);
    return {
      distance: Math.hypot(x - cx, y - cy),
      pan: (across * cam.zoom) / (cam.width / 2),
    };
  }
  skidIntensity(k: Kart) {
    if (k.body.speed <= 2 || k.resetRemaining) return 0;
    if (k.input.drift)
      return Phaser.Math.Clamp((tyreSlip(k.body) - 0.055) / 0.16, 0, 1);
    if (this.sim.easy || k.near.distance > this.track.ROAD / 2) return 0;
    // The sharper steering naturally produces a little slip below the limit.
    // Save the squeal and marks for the point where the tyres actually give.
    return Phaser.Math.Clamp(tyreGripExcess(k) / 0.13, 0, 1);
  }
  drawSkid(
    k: Kart,
    at: { x: number; y: number; a: number },
    intensity: number,
    smoke: boolean,
    /** How much of the last step the mark covers. */
    reach = 0.85,
  ) {
    const upper = this.track.layer[k.segment] === LAYER.over;
    const marks = (upper && this.bridgeMarks) || this.marks;
    const { x: vx, y: vy } = k.body.velocity;
    const fx = Math.cos(at.a),
      fy = Math.sin(at.a);
    const g = this.skidBrush;
    g.lineStyle(2, 0x1c2b2b, 0.08 + 0.22 * intensity);
    const { along, across } = KART_POINTS.rearWheel;
    for (const side of [-across, across]) {
      const x = at.x + along * fx - side * fy,
        y = at.y + along * fy + side * fx;
      g.lineBetween(
        Math.round(x - vx * reach), Math.round(y - vy * reach),
        Math.round(x), Math.round(y),
      );
      if (smoke) this.tyreSmoke.push({
        x, y, vx: vx * 0.1, vy: vy * 0.1,
        alpha: intensity, age: 0, layer: upper ? 1 : 0,
      });
    }
    marks.draw(g, -marks.x, -marks.y);
    g.clear();
  }
  drawTyreSmoke(delta: number) {
    const life = 300;
    this.tyreSmoke = this.tyreSmoke.filter((puff) => {
      puff.age += delta;
      if (puff.age >= life) return false;
      const time = puff.age / life,
        size = 2 + Math.floor(time * 4),
        x = Math.round(puff.x + puff.vx * puff.age * 0.06 - size / 2),
        y = Math.round(puff.y + puff.vy * puff.age * 0.06 - size / 2);
      this.fx[puff.layer]
        .fillStyle(0xdfdfbf, 0.45 * puff.alpha * (1 - time))
        .fillRect(x, y, size, size);
      return true;
    });
    // Specks fly back from the wheel, slow down and fade.
    const speckLife = 350;
    this.specks = this.specks.filter((speck) => {
      speck.age += delta;
      if (speck.age >= speckLife) return false;
      const time = speck.age / speckLife,
        travel = speck.age * 0.06 * (1 - time / 2);
      this.fx[speck.layer]
        .fillStyle(speck.colour, 1 - time * time)
        .fillRect(
          Math.round(speck.x + speck.vx * travel),
          Math.round(speck.y + speck.vy * travel),
          1,
          1,
        );
      return true;
    });
  }
  /** The car's movement on screen, from where it is drawn (`at`): steers
   * and rolls its wheels, lights its brake lights, times exhaust pops,
   * puffs launch smoke and throws specks off the road, and returns where
   * its body goes, leaning over the wheels and shaking. Drawing only (see
   * MOTION). */
  moveKart(k: Kart, at: { x: number; y: number; a: number }, dt: number) {
    const look = this.look[k.id];
    const now = this.time.now,
      t = now / 1000;
    const fx = Math.cos(at.a),
      fy = Math.sin(at.a);
    const place = (along: number, across: number) => ({
      x: at.x + fx * along - fy * across,
      y: at.y + fy * along + fx * across,
    });
    const { velocity, angularVelocity } = k.body;
    const forward = velocity.x * fx + velocity.y * fy;
    const ease = (from: number, to: number, seconds: number) =>
      from + (to - from) * (1 - Math.exp(-dt / seconds));
    const clamp = (v: number) => Phaser.Math.Clamp(v, -1, 1);
    // Cornering pushes the body to the outside; a change of speed tips it
    // back or forward. Speed change is per physics step (1/60 s).
    const turning = clamp((forward * angularVelocity) / MOTION.turn);
    const steps = dt * 60;
    const accel = steps > 0 ? (forward - look.forward) / steps : 0;
    look.forward = forward;
    look.steer = ease(look.steer, clamp(k.input.steer), MOTION.ease.steer);
    look.roll = ease(look.roll, turning, MOTION.ease.roll);
    look.pitch = ease(look.pitch, clamp(accel / MOTION.accel), MOTION.ease.pitch);
    const lean = place(-look.pitch * MOTION.pitch, -look.roll * MOTION.roll);
    const leanX = lean.x - at.x,
      leanY = lean.y - at.y;

    // Wheelspin for a moment after GO, with smoke off the rear tyres.
    const spinning =
      this.state === "race" &&
      now - this.launchAt < MOTION.spin * 1000 &&
      k.input.throttle > 0.3;
    const goodLaunch = spinning && k.boost > 0;
    // Tread bars on top of a tyre move forward as the car does.
    const rate = Math.min(Math.abs(forward) * 60 * MOTION.treadPerPx, MOTION.tread);
    look.tread = (look.tread + Math.sign(forward) * rate * dt) % TREAD_FRAMES;
    const frameOf = (phase: number) =>
      (((-Math.floor(phase)) % TREAD_FRAMES) + TREAD_FRAMES) % TREAD_FRAMES;
    const frame = frameOf(look.tread),
      spinFrame = frameOf(t * MOTION.tread * 1.5);
    WHEEL_CENTRES.forEach((centre, w) => {
      const p = place(centre.along, centre.across);
      this.wheels[k.id][w]
        .setTexture(
          `kart-wheel-${spinning && !centre.front ? spinFrame : frame}`,
        )
        .setPosition(
          p.x + leanX * MOTION.wheelFollow,
          p.y + leanY * MOTION.wheelFollow,
        )
        .setRotation(at.a + (centre.front ? look.steer * MOTION.lock : 0));
    });
    const layer = this.track.layer[k.segment] === LAYER.over ? 1 : 0;
    const { along: rearAlong, across: rearAcross } = KART_POINTS.rearWheel;
    if (spinning && now - look.puffAt > (goodLaunch ? 30 : 60)) {
      look.puffAt = now;
      for (const side of [-rearAcross, rearAcross]) {
        const p = place(rearAlong - 2, side);
        this.tyreSmoke.push({
          x: p.x,
          y: p.y,
          vx: -fx * 0.4 + (Math.random() - 0.5) * 0.3,
          vy: -fy * 0.4 + (Math.random() - 0.5) * 0.3,
          alpha: goodLaunch ? 1 : 0.6,
          age: 0,
          layer,
        });
      }
    }

    // Exhaust pops: on every change up, and a crackle on lifting off fast.
    if (k.gear > look.gear) look.pop = MOTION.pop;
    const revs = gearRevs(k.gear, forward);
    if (look.throttle > 0.5 && k.input.throttle < 0.1 && revs > MOTION.popRevs)
      look.crackle = MOTION.crackle;
    look.gear = k.gear;
    look.throttle = k.input.throttle;
    look.pop = Math.max(0, look.pop - dt);
    look.crackle = Math.max(0, look.crackle - dt);
    if (look.crackle > 0 && look.pop === 0 && Math.random() < dt * 14)
      look.pop = MOTION.pop * 0.7;

    // Shaking: the engine on the grid, the kerbs in a race.
    let shake = 0;
    if (this.state === "countdown" && Math.abs(forward) < 0.2)
      shake = MOTION.shake.idle + MOTION.shake.revving * k.gridRevs;
    const { ROAD } = this.track;
    const edge = ROAD / 2,
      out = k.near.distance,
      reach = CAR.width / 2 - 1;
    const kerbs = !this.easy && kerbPoints(this.track)[k.near.index];
    const speed = Math.abs(forward);
    if (kerbs && speed > 1 && out + reach > edge && out - reach < edge + KERB_WIDTH)
      shake = Math.max(shake, MOTION.rumble * Math.min(1, speed / 4));
    const jitter = shake
      ? place(
          shake * Math.sin(t * 53 + k.id * 1.3),
          shake * Math.sin(t * 61 + k.id * 2.1),
        )
      : at;

    // Off the road: specks of the ground thrown back from the rear wheels.
    const offRoad = out + reach > edge + (kerbs ? KERB_WIDTH : 0) + 2;
    if (offRoad && speed > 1.5 && layer === 0 && now - look.sprayAt > 40) {
      look.sprayAt = now;
      // The outer rear wheel: the one further from the centreline.
      const wheels = [-rearAcross, rearAcross].map((side) => place(rearAlong, side));
      const n = k.near.point;
      const wheel = wheels.reduce((a, b) =>
        Math.hypot(a.x - n.x, a.y - n.y) > Math.hypot(b.x - n.x, b.y - n.y) ? a : b,
      );
      if (now - look.groundAt > 120) {
        look.groundAt = now;
        look.ground = this.groundColour(wheel.x, wheel.y) ?? look.ground;
      }
      const count = speed > 4 ? 3 : 2;
      for (let i = 0; i < count; i++)
        this.specks.push({
          x: wheel.x,
          y: wheel.y,
          vx: -velocity.x * (0.2 + Math.random() * 0.3) + (Math.random() - 0.5) * 1.2,
          vy: -velocity.y * (0.2 + Math.random() * 0.3) + (Math.random() - 0.5) * 1.2,
          colour: shade(look.ground, 0.75 + Math.random() * 0.45),
          age: 0,
          layer,
        });
    }

    const braking = k.input.throttle < -0.1 && forward > 0.3;
    this.sprites[k.id].setTexture(`kart-body${braking ? "-lit" : ""}-${k.id}`);
    return { x: jitter.x + leanX, y: jitter.y + leanY };
  }
  /** The colour of the track picture at a world point, or undefined. */
  groundColour(x: number, y: number) {
    const key = `track-${this.track.id}${this.easy ? "-easy" : ""}`;
    if (!this.textures.exists(key)) return undefined;
    const tex = this.textures.get(key) as Phaser.Textures.CanvasTexture;
    x = Math.floor(x);
    y = Math.floor(y);
    if (x < 0 || y < 0 || x >= tex.width || y >= tex.height) return undefined;
    const [r, g, b] = tex.context.getImageData(x, y, 1, 1).data;
    return (r << 16) | (g << 8) | b;
  }
  /** Boost flames out of the two exhausts (pixel sprites under the tail):
   * they flicker between lengths and variants about 20 times a second and
   * shorten as the boost runs out. */
  placeFlames(k: Kart, show: boolean) {
    const s = this.sprites[k.id];
    const fx = Math.cos(s.rotation),
      fy = Math.sin(s.rotation);
    const fade = Math.min(1, k.boost / 0.25);
    const tick = Math.floor(this.time.now / 50);
    this.flames[k.id].forEach((flame, n) => {
      flame.setVisible(show && k.boost > 0);
      if (!flame.visible) return;
      // A cheap hash per kart, side and tick: steady between ticks.
      const r = Math.abs(Math.sin(tick * 12.9898 + k.id * 78.233 + n * 37.719)) * 1e4 % 1;
      const length = Phaser.Math.Clamp(
        Math.round(FLAME.min + (FLAME.max - 2 - FLAME.min) * fade + r * 2.4),
        FLAME.min,
        FLAME.max,
      );
      const across = (n ? 1 : -1) * FLAME.across,
        along = KART_POINTS.tail + 1;
      flame
        .setTexture(flameKey(length, Math.floor(r * 7) % 2))
        .setPosition(s.x + fx * along - fy * across, s.y + fy * along + fx * across)
        .setRotation(s.rotation)
        .setDepth(s.depth - 0.1)
        .setAlpha(s.alpha * (0.75 + 0.25 * fade));
    });
  }
  /** Where a boost starts the rear tyres scorch the road: a dark grey
   * smudge behind each rear wheel, on the skid-mark layer. */
  drawScorch(k: Kart, at: { x: number; y: number; a: number }) {
    const upper = this.track.layer[k.segment] === LAYER.over;
    const marks = (upper && this.bridgeMarks) || this.marks;
    const fx = Math.cos(at.a),
      fy = Math.sin(at.a);
    const g = this.skidBrush;
    const { along, across } = KART_POINTS.rearWheel;
    for (const side of [-across, across]) {
      const point = (back: number) => ({
        x: Math.round(at.x + (along - back) * fx - side * fy),
        y: Math.round(at.y + (along - back) * fy + side * fx),
      });
      // Darkest where the tyre bit, thinning and fading behind it.
      const bite = point(-1);
      for (const [width, back, alpha] of [
        [4, 4, 0.2],
        [3, 8, 0.16],
        [2, 13, 0.12],
      ]) {
        const end = point(back);
        g.lineStyle(width, 0x1f2827, alpha).lineBetween(bite.x, bite.y, end.x, end.y);
      }
    }
    marks.draw(g, -marks.x, -marks.y);
    g.clear();
  }
  /** Sparks off the rear tyres while charging a drift boost. */
  drawKartFx(k: Kart) {
    const g = this.fx[this.track.layer[k.segment] === LAYER.over ? 1 : 0];
    const { x, y, rotation } = this.sprites[k.id];
    const fx = Math.cos(rotation),
      fy = Math.sin(rotation);
    const at = (along: number, across: number) => ({
      x: x + fx * along - fy * across,
      y: y + fy * along + fx * across,
    });
    const tail = KART_POINTS.tail;
    // An exhaust pop: a quick orange flash with a hot core off the tail.
    const look = this.look[k.id];
    if (look.pop > 0) {
      const strength = look.pop / MOTION.pop;
      const flash = at(tail - 2, 0);
      const size = 2 + Math.round(strength * 2);
      g.fillStyle(0xff7a2b, 0.85 * strength).fillRect(
        Math.round(flash.x - size / 2),
        Math.round(flash.y - size / 2),
        size,
        size,
      );
      g.fillStyle(0xffe08a, strength).fillRect(
        Math.round(flash.x) - 1,
        Math.round(flash.y) - 1,
        2,
        2,
      );
    }
    if (k.input.drift && k.driftCharge > 0.12) {
      const level = driftLevel(k),
        size = level === 2 ? 2 : 1;
      const { along, across } = KART_POINTS.rearWheel;
      for (const side of [-across - 1.5, across + 1.5]) {
        const wheel = at(along, side);
        if (level > 0)
          g.fillStyle(SPARKS[level], 0.35).fillRect(
            Math.round(wheel.x) - 2,
            Math.round(wheel.y) - 2,
            4,
            4,
          );
        for (let i = 0; i < 2 + level * 2; i++) {
          const spark = at(
            along - Math.random() * (6 + level * 4),
            side + (Math.random() - 0.5) * 7,
          );
          g.fillStyle(SPARKS[level], 1).fillRect(
            Math.round(spark.x),
            Math.round(spark.y),
            size,
            size,
          );
        }
      }
    }
  }
  update(_time: number, delta: number) {
    if (!this.sim) return;
    if (this.stats) this.stats.frame(performance.now());
    if (this.online && this.roomState?.phase === "countdown")
      this.visualCountdown = this.flyoverClock.remaining(performance.now());
    // Music in the menus only; a cheering crowd over the pre-race flyover.
    const racingState =
      this.state === "countdown" ||
      this.state === "race" ||
      this.state === "pause";
    audio.music(!racingState);
    audio.crowd(racingState && this.flyoverAt() !== null);
    if (!racingState && this.state !== "results") audio.stopRaceVoice();
    else audio.updateRaceVoice();
    const pressed = (k: string) => Phaser.Input.Keyboard.JustDown(this.keys[k]);
    // Enter, the arrows and Escape in the menus are handled by src/menu.ts.
    // V and G work in a race (the lobby has selectors for them).
    if (pressed("V") && !this.attracting) {
      this.setKartUp(!this.kartUp);
      // Keep an open settings screen in step with the key.
      const box = document.querySelector<HTMLInputElement>(
        ".room-board .menu-check input[data-view]",
      );
      if (box) box.checked = this.kartUp;
    }
    if (pressed("G") && !this.attracting) {
      this.setManual(!this.options.manual);
      const box = document.querySelector<HTMLInputElement>(
        ".room-board .menu-check input[data-gears]",
      );
      if (box) box.checked = this.options.manual;
    }
    if (pressed("ESC")) {
      if (this.state === "race" || this.state === "countdown") this.pause();
      else if (this.state === "pause") this.resume();
    }
    if (pressed("F2") && !this.online) {
      this.debugOn = !this.debugOn;
      this.showDebug();
    }
    if (pressed("T") && this.state === "race" &&
        this.roomState?.karts[this.playerId]?.finish) {
      this.spectating = !this.spectating;
      this.watchStep = 0;
    }
    if (pressed("R") && this.state === "race" && !this.spectating) {
      const me = this.sim.karts[this.playerId];
      if (me && !me.resetRemaining) audio.reset();
      // A reset puts the kart back in first.
      this.wantGear = 1;
      if (this.online) this.pendingReset = true;
      else this.sim.resetKart(this.sim.karts[0]);
    }
    if (this.state === "countdown") {
      // Every race starts in first.
      this.wantGear = 1;
      if (!this.online) this.countdown -= Math.min(delta, 100) / 1000;
      // Space or Enter skips the flyover (solo, straight to the countdown).
      if (this.skipFlyover && this.flyoverAt() !== null) {
        if (this.online) this.skippedFlyover = this.sim;
        else this.countdown = COUNTDOWN + 0.6;
        audio.stopRaceVoice();
      }
      this.skipFlyover = false;
      const intro = this.flyoverAt();
      if (intro !== null && intro < 0.2) audio.raceVoice("welcome");
      // No numbers until the flyover is over.
      const count =
        this.flyoverAt() !== null
          ? ""
          : this.online
            ? String(Phaser.Math.Clamp(Math.ceil(this.visualCountdown), 1, COUNTDOWN))
            : this.countdown > 0.6
              ? String(Math.ceil(this.countdown - 0.6))
              : "GO!";
      this.banner = count;
      if (count !== this.lastCount) {
        this.lastCount = count;
        if (count === "GO!") audio.go();
        else if (count) audio.beep();
      }
      // Revving on the grid: W revs the engine; the karts stay put.
      const gridInput = {
        throttle: this.keys.W.isDown || this.keys.UP.isDown ? 1 : 0,
        steer: 0,
        drift: false,
      };
      const dt = Math.min(delta, 100) / 1000;
      if (this.online) {
        this.sim.grid(
          gridInput,
          new Map([[this.playerId, gridInput]]),
          dt,
          this.playerId,
        );
        // The server revs our kart for everyone else to hear (and to judge
        // the launch). Sent when it changes, and now and then anyway.
        if (
          this.online.connected &&
          (gridInput.throttle !== this.gridSent.throttle ||
            this.time.now - this.gridSent.at > 100)
        ) {
          this.online.input(gridInput);
          this.gridSent = { throttle: gridInput.throttle, at: this.time.now };
        }
      } else this.sim.grid(gridInput, undefined, dt);
      if (this.countdown <= 0) {
        this.state = "race";
        this.banner = "";
        // Revs in the sweet spot at GO give a short boost off the line.
        this.sim.launch();
      }
    } else {
      this.banner = "";
      this.lastCount = "";
    }
    // Online has no "GO!" frame: the server moves straight to racing.
    if (this.online && this.wasCounting && this.state === "race") audio.go();
    this.wasCounting = this.state === "countdown";
    // Online races keep running (with our kart idle) while the pit menu is open.
    const onlineRunning =
      this.roomState?.phase === "racing" && (this.state === "race" || this.state === "pause");
    if (this.state === "race" || onlineRunning) {
      const rate = this.online ? this.prediction.rate : 1;
      this.accumulator += Math.min(delta, 100) * rate;
      const down = (...ks: string[]) => ks.some((k) => this.keys[k].isDown);
      if (this.state === "race" && !this.spectating)
        this.wantGear = Phaser.Math.Clamp(
          this.wantGear + this.gearStep,
          1,
          GEARS,
        );
      this.gearStep = 0;
      const input: Input =
        this.state === "race" && !this.spectating
          ? {
              throttle: down("W", "UP") ? 1 : down("S", "DOWN") ? -0.65 : 0,
              steer: (down("D", "RIGHT") ? 1 : 0) - (down("A", "LEFT") ? 1 : 0),
              drift: down("SPACE"),
              gear: this.manual ? this.wantGear : 0,
            }
          : { throttle: 0, steer: 0, drift: false };
      while (this.accumulator >= 1000 / 60) {
        if (this.online) {
          // Apply controls now and schedule the same step on the server.
          if (this.online.connected) {
            const tick = Math.round(this.sim.time * 60) + 1;
            const reset = this.pendingReset;
            const seq = this.online.input(input, reset, tick);
            this.pendingReset = false;
            this.prediction.record({ tick, seq, input, reset });
            if (reset && this.roomState?.tick !== undefined) {
              this.sim.resetKart(this.sim.karts[this.playerId]);
              const offset = this.smoothing[this.playerId];
              offset.x = offset.y = offset.a = 0;
            }
            this.stepOnline(input);
          }
        } else this.sim.step(input);
        this.accumulator -= 1000 / 60;
      }
    }
    const attracting = this.attracting;
    if (attracting) this.runAttract(delta);
    if (this.state === "race") {
      const kart = this.sim.karts[this.playerId];
      this.raceVoiceMilestones(kart);
      const laps = kart.lapTimes.length;
      if (laps > this.heardLaps && !kart.finish)
        audio.lap(
          !this.online &&
            !this.tunedSession &&
            (this.records.lap === null ||
              kart.lapTimes[laps - 1] < this.records.lap),
        );
      this.heardLaps = laps;
      if (!this.online && kart.lapTimes.length > this.recordedLaps) {
        const last = kart.lapTimes.at(-1)!;
        const pb =
          !this.tunedSession &&
          (this.records.lap === null || last < this.records.lap);
        this.lapNotice = `${pb ? "PERSONAL BEST" : "LAP " + kart.lap}  ${formatTime(last)}`;
        this.lapNoticeUntil = this.sim.time + 4;
        this.recordedLaps = kart.lapTimes.length;
        if (!this.tunedSession) {
          this.records.lap = improveRecord(this.records.lap, last);
          // Race times only compare over the standard distance.
          if (kart.finish && this.sim.laps === LAPS)
            this.records.race = improveRecord(this.records.race, kart.finish);
          try {
            localStorage.setItem(
              recordKey(this.recordId),
              JSON.stringify(this.records),
            );
          } catch {
            /* Race remains playable. */
          }
        }
      }
      if (kart.finish && !this.online) this.results();
    }
    const player = this.sim.karts[this.playerId] || this.sim.karts[0],
      b = player.body;
    const racingNow = this.state === "race" || this.state === "pause";
    this.trails.clear();
    for (const g of this.fx) g.clear();
    this.drawPads();
    // Knocks against walls and other karts, heard for our own kart only.
    if (this.listeningTo !== this.sim) {
      this.listeningTo = this.sim;
      this.lastSkidTime = -1;
      this.nextSmokeTime = 0;
      this.tyreSmoke = [];
      this.specks = [];
      // Leaning on another kart for a while earns a word from the engineer.
      Matter.Events.on(this.sim.engine, "collisionActive", (event) => {
        if (this.state !== "race" || this.replaying) return;
        const mine = `kart-${this.playerId}`,
          kart = this.sim.karts[this.playerId];
        if (kart.finish || kart.resetRemaining || document.hidden) return;
        for (const pair of event.pairs) {
          const one = pair.bodyA.parent.label,
            other = pair.bodyB.parent.label;
          if (pair.isSensor || (one !== mine && other !== mine)) continue;
          if (!one.startsWith("kart-") || !other.startsWith("kart-")) continue;
          this.collisionAdvice ??= this.coach.contact(this.sim.time);
          break;
        }
      });
      Matter.Events.on(this.sim.engine, "collisionStart", (event) => {
        if (this.state !== "race" || this.replaying) return;
        const mine = `kart-${this.playerId}`;
        for (const pair of event.pairs) {
          const one = pair.bodyA.parent,
            other = pair.bodyB.parent;
          if (pair.isSensor) continue;
          const normal = pair.collision.normal,
            strength =
              Math.abs(
                (one.velocity.x - other.velocity.x) * normal.x +
                  (one.velocity.y - other.velocity.y) * normal.y,
              ) / 4,
            kind =
              one.label === "wall" || other.label === "wall" ? "wall" : "kart";
          if (one.label === mine || other.label === mine) {
            audio.crash(strength, kind);
            const kart = this.sim.karts[this.playerId];
            if (kind === "wall" && !kart.finish && !kart.resetRemaining &&
                !document.hidden)
              this.collisionAdvice ??= this.coach.hit(this.sim.time, strength);
            continue;
          }
          // Someone else's crash, heard from the middle of the screen.
          const kart = one.label === "wall" ? other : one,
            now = performance.now();
          if (now - (this.lastCrash.get(kart.label) ?? 0) < 200) continue;
          this.lastCrash.set(kart.label, now);
          const { distance, pan } = this.heardFrom(
            kart.position.x,
            kart.position.y,
          );
          if (distance < 700)
            audio.crash(strength, kind, 0.7 * (1 - distance / 700) ** 1.4, pan);
        }
      });
    }
    const onTrack = this.state === "race" || this.state === "countdown";
    audio.drive(
      onTrack && !this.spectating
        ? {
            kart: player.id,
            speed: Math.hypot(b.velocity.x, b.velocity.y) * 13,
            gear: player.gear,
            revs:
              this.state === "countdown"
                ? player.gridRevs
                : gearRevs(player.gear, Math.hypot(b.velocity.x, b.velocity.y)),
            shifting: player.shifting > 0,
            throttle: Math.abs(player.input.throttle),
            skid:
              this.state === "race"
                ? Math.max(this.skidIntensity(player), loadSqueal(player))
                : 0,
          }
        : null,
    );
    // Server corrections are drawn as an offset that fades out, so karts
    // glide to their corrected spot with no added steering lag.
    const fade = Math.exp(-Math.min(delta, 100) / SMOOTHING_MS);
    this.renderAlpha = Phaser.Math.Clamp(this.accumulator / (1000 / 60), 0, 1);
    const buffered = this.roomState?.phase === "racing" && racingNow;
    if (buffered) this.remoteCars.advance(performance.now());
    const drawnAt: { x: number; y: number; a: number }[] = [];
    const skidSample = this.state === "race" && this.sim.time !== this.lastSkidTime;
    const makeSmoke = skidSample && this.sim.time >= this.nextSmokeTime;
    if (skidSample) this.lastSkidTime = this.sim.time;
    if (makeSmoke) this.nextSmokeTime = this.sim.time + 0.04;
    const lookDt = this.state === "pause" ? 0 : Math.min(delta, 100) / 1000;
    if (this.state === "race" && this.drawnState === "countdown")
      this.launchAt = this.time.now;
    this.drawnState = this.state;
    for (const k of this.sim.karts) {
      const s = this.sprites[k.id],
        smooth = this.smoothing[k.id],
        pose = this.pose(k);
      smooth.x *= fade;
      smooth.y *= fade;
      smooth.a *= fade;
      const at = (drawnAt[k.id] = {
        x: pose.x + smooth.x,
        y: pose.y + smooth.y,
        a: pose.a + smooth.a,
      });
      if (buffered && k.id !== this.playerId) {
        const remote = this.remoteCars.pose(k.id);
        if (remote) {
          // Close to contact, bring the sprite back to its collision body.
          const distance = Math.hypot(at.x - b.position.x, at.y - b.position.y);
          const mix = Phaser.Math.Clamp((distance - 45) / 120, 0, 1);
          at.x += (remote.x - at.x) * mix;
          at.y += (remote.y - at.y) * mix;
          at.a += Phaser.Math.Angle.Wrap(remote.a - at.a) * mix;
        }
      }
      const body = this.moveKart(k, at, lookDt);
      // Unrounded: SmoothPixels keeps the kart sharp between pixels.
      s.setPosition(body.x, body.y)
        .setRotation(at.a)
        // Karts on the bridge are drawn above its deck; the rest pass below.
        .setDepth(this.track.layer[k.segment] === LAYER.over ? 8 : 5)
        // Karts being reset are ghosted.
        .setAlpha(k.resetRemaining > 0 || k.respawnGrace > 0 || (k.finish && k !== player) ? 0.45 : 1);
      const speed = Math.hypot(k.body.velocity.x, k.body.velocity.y);
      // The menu background gets speed lines and boost flames too.
      const showFx = this.state === "race" || attracting;
      if (showFx && speed > 2.8 && !k.resetRemaining) {
        // Drawn from where the kart is drawn, so they stay attached to it.
        const fx = Math.cos(at.a),
          fy = Math.sin(at.a);
        const length = Math.min(16, (speed - 2.8) * 5);
        for (const side of [-1, 1]) {
          for (let segment = 0; segment < 3; segment++) {
            const start = -KART_POINTS.tail + (length * segment) / 3;
            const end = start + length / 3;
            this.trails.lineStyle(
              1,
              k.boost > 0 ? 0xffd36b : k.draft > 0.1 ? 0xf5d982 : 0xd8e5d4,
              (k.boost > 0 ? 0.7 : k.draft > 0.1 ? 0.45 : 0.2) *
                (1 - segment / 3),
            );
            this.trails.beginPath();
            this.trails.moveTo(
              Math.round(at.x - fx * start - fy * side * 6),
              Math.round(at.y - fy * start + fx * side * 6),
            );
            this.trails.lineTo(
              Math.round(at.x - fx * end - fy * side * 6),
              Math.round(at.y - fy * end + fx * side * 6),
            );
            this.trails.strokePath();
          }
        }
      }
      if (showFx && !k.resetRemaining) this.drawKartFx(k);
      this.placeFlames(k, showFx && !k.resetRemaining);
      // A new boost (pad, drift or launch) scorches the road where it
      // starts, then lays rubber that fades over its first 0.7 s.
      const boostStarts = k.boost > (this.boostSeen[k.id] ?? 0) + 0.05;
      this.boostSeen[k.id] = k.boost;
      if (boostStarts) {
        this.boostFrom[k.id] = this.sim.time;
        this.scorchDue[k.id] = this.state === "race" || this.state === "countdown";
      }
      if (skidSample && !k.resetRemaining) {
        if (this.scorchDue[k.id] && k.boost > 0) this.drawScorch(k, at);
        this.scorchDue[k.id] = false;
        const since = this.sim.time - (this.boostFrom[k.id] ?? -1e9);
        const rubber =
          k.boost > 0 && k.body.speed > 0.5
            ? 0.25 + 0.55 * Math.max(0, 1 - since / 0.7)
            : 0;
        const skid = this.skidIntensity(k);
        if (skid >= rubber && skid > 0) this.drawSkid(k, at, skid, makeSmoke);
        else if (rubber > 0) this.drawSkid(k, at, rubber, false, 1);
      }
    }
    this.drawTyreSmoke(this.state === "pause" ? 0 : Math.min(delta, 100));
    this.sprites.forEach((s, i) => {
      this.shadows[i]
        .setVisible(s.visible)
        .setPosition(s.x + KART_SHADOW.x, s.y + KART_SHADOW.y)
        .setRotation(s.rotation)
        .setDepth(s.depth - 0.2)
        .setAlpha(s.alpha);
      for (const wheel of this.wheels[i])
        wheel.setVisible(s.visible).setDepth(s.depth - 0.05).setAlpha(s.alpha);
      if (!s.visible) for (const flame of this.flames[i]) flame.setVisible(false);
    });
    if (attracting) {
      // runAttract() has placed the camera; the race HUD stays hidden and
      // is not redrawn.
      this.spectating = false;
      this.watching = -1;
      hud.watch("");
      hud.tags([]);
      hud.mode("off");
      audio.traffic([]);
      return;
    }
    const cam = this.cameras.main;
    // Once our own race is over the camera rides with someone still racing;
    // A / D or the arrow keys move on to the next racer.
    let view = player;
    const live =
      this.spectating && racingNow
        ? this.sim.karts.filter((k) => {
            const m = this.roomState?.members.find((p) => p.kart === k.id);
            return !k.finish && !!m?.connected && !m.dnf;
          })
        : [];
    if (live.length) {
      let i = live.findIndex((k) => k.id === this.watching);
      if (i < 0) {
        // Start with whoever is furthest ahead of those still out there.
        const ahead = this.roomState?.order.find((id) =>
          live.some((k) => k.id === id),
        );
        i = Math.max(
          0,
          live.findIndex((k) => k.id === ahead),
        );
      } else if (this.state === "race")
        i = (((i + this.watchStep) % live.length) + live.length) % live.length;
      view = live[i];
      this.watching = view.id;
    } else {
      this.watching = -1;
      this.spectating = false;
    }
    this.watchStep = 0;
    hud.watch(
      this.watching < 0
        ? ""
        : (this.roomState?.members.find((m) => m.kart === this.watching)
            ?.name ?? "RACER"),
    );
    const vb = view.body,
      drawn = drawnAt[view.id];
    const drawnX = drawn.x,
      drawnY = drawn.y;
    // Kart-up view (a setting, V): the camera turns with the kart, so the kart always points
    // up the screen and left / right always mean what they look like.
    const turned = this.kartUp && (racingNow || this.state === "countdown");
    const seen = this.view;
    const heading = drawn.a;
    const tx = turned
        ? // The kart sits below the middle, with more road in view ahead.
          drawnX + Math.cos(heading) * seen.h * 0.2 - cam.width / 2
        : drawnX +
          Phaser.Math.Clamp(vb.velocity.x * 22, -seen.w * 0.25, seen.w * 0.25) -
          cam.width / 2,
      ty = turned
        ? drawnY + Math.sin(heading) * seen.h * 0.2 - cam.height / 2
        : drawnY +
          Phaser.Math.Clamp(vb.velocity.y * 22, -seen.h * 0.25, seen.h * 0.25) -
          cam.height / 2;
    const flyover = this.flyoverAt();
    if (flyover !== null) {
      this.flying = true;
      this.placeFlyover(
        flyover,
        { x: tx + cam.width / 2, y: ty + cam.height / 2 },
        turned ? -Math.PI / 2 - heading : 0,
      );
      // Hand over to the playing camera without a jump when it ends.
      this.lastView = view.id;
      this.turned = turned;
      this.camFloat.x = cam.scrollX;
      this.camFloat.y = cam.scrollY;
    } else {
      if (this.flying) {
        this.flying = false;
        cam.setZoom(this.baseZoom);
        this.fitCamera();
      }
      // Cut straight to a newly chosen kart instead of panning across the map.
      const blend =
        view.id === this.lastView && turned === this.turned
          ? 1 - Math.exp(-Math.min(delta, 100) / 160)
          : 1;
      this.lastView = view.id;
      this.turned = turned;
      const facing = turned ? -Math.PI / 2 - heading : 0;
      this.camTurn +=
        Phaser.Math.Angle.Wrap(facing - this.camTurn) *
        (blend === 1 ? 1 : 1 - Math.exp(-Math.min(delta, 100) / 110));
      cam.setRotation(this.camTurn);
      // The camera eases along unrounded. Something else moved it (a cut, or
      // the map edge holding it): carry on from there.
      const cf = this.camFloat;
      if (
        Math.abs(cf.x - cam.scrollX) > 2 ||
        Math.abs(cf.y - cam.scrollY) > 2
      ) {
        cf.x = cam.scrollX;
        cf.y = cam.scrollY;
      }
      cf.x = Phaser.Math.Linear(cf.x, tx, blend);
      cf.y = Phaser.Math.Linear(cf.y, ty, blend);
      // Unrounded, like the karts: at full resolution there is no pixel
      // grid to snap to, so both glide and the kart holds still on screen.
      cam.setScroll(cf.x, cf.y);
    }
    // Name tags (online): HTML over the canvas, placed after the camera
    // has moved so they stay glued to their karts.
    const zoom = this.scale.zoom;
    const cos = Math.cos(this.camTurn),
      sin = Math.sin(this.camTurn);
    /** Where a point of the world is on screen, allowing for the turn. */
    const onScreen = (x: number, y: number) => {
      const dx = (x - cam.scrollX - cam.width / 2) * cam.zoom,
        dy = (y - cam.scrollY - cam.height / 2) * cam.zoom;
      return {
        x: cam.width / 2 + dx * cos - dy * sin,
        y: cam.height / 2 + dx * sin + dy * cos,
      };
    };
    hud.tags(
      this.online && flyover === null
        ? this.sim.karts.flatMap((k) => {
            const member = this.roomState?.members.find((m) => m.kart === k.id);
            const at = onScreen(this.sprites[k.id].x, this.sprites[k.id].y);
            return member
              ? [
                  {
                    x: at.x * zoom,
                    y: (at.y - 15 * cam.zoom) * zoom,
                    text: member.name + (member.connected ? "" : " (OFFLINE)"),
                    me: k.id === this.playerId,
                  },
                ]
              : [];
          })
        : [],
    );
    // The other karts' engines, heard from the middle of the screen.
    const ear = {
      x: cam.scrollX + cam.width / 2,
      y: cam.scrollY + cam.height / 2,
    };
    const heard = onTrack
        ? this.sim.karts.flatMap((k) =>
            k.id === this.playerId || k.resetRemaining
              ? []
              : [
                  {
                    id: k.id,
                    distance: Math.hypot(
                      k.body.position.x - ear.x,
                      k.body.position.y - ear.y,
                    ),
                    pan:
                      (onScreen(k.body.position.x, k.body.position.y).x -
                        cam.width / 2) /
                      (cam.width / 2),
                    speed: k.body.speed * 13,
                    gear: k.gear,
                    revs:
                      this.state === "countdown"
                        ? k.gridRevs
                        : gearRevs(k.gear, k.body.speed),
                    throttle: Math.abs(k.input.throttle),
                    skid: this.state === "race" ? this.skidIntensity(k) : 0,
                  },
                ],
          )
        : [];
    audio.traffic(heard);
    // A whoosh when another kart starts a boost (pad, drift or launch).
    for (const k of heard) {
      const boost = this.sim.karts[k.id].boost;
      if (this.state === "race" && boost > (this.otherBoost[k.id] ?? 0) + 0.05)
        audio.boostNear(k.distance, k.pan);
      this.otherBoost[k.id] = boost;
    }
    let notice = true;
    if (this.state === "race" && player.resetRemaining > 0)
      this.banner = `RESET PENALTY\n${player.resetRemaining.toFixed(1)}s`;
    else if (this.state === "race" && this.sim.time < this.lapNoticeUntil)
      this.banner = this.lapNotice;
    else notice = false;
    hud.banner(this.banner, notice);
    hud.mode(
      flyover !== null
        ? "off"
        : this.state === "race" ||
            this.state === "countdown" ||
            this.state === "pause"
          ? "race"
          : this.state === "results" && this.online
            ? "status"
            : "off",
    );
    const pos = this.online
      ? (this.roomState?.order.indexOf(this.playerId) ?? 0) + 1
      : this.sim.positions().findIndex((k) => k.id === 0) + 1;
    if (this.state === "race") {
      this.callouts(player);
      if (!player.finish && !this.voiceFinished && !document.hidden) {
        const kerb = !this.easy && kerbPoints(this.track)[player.near.index];
        const roadEdge = this.track.ROAD / 2 + (kerb ? KERB_WIDTH : 0);
        const offTrack = !player.resetRemaining && !player.respawnGrace &&
          player.near.distance > roadEdge + 2;
        const advice = this.coach.track(offTrack, this.sim.time);
        if (advice) audio.raceVoice(advice);
        else if (this.collisionAdvice && !offTrack) audio.raceVoice(this.collisionAdvice);
      }
    }
    this.collisionAdvice = undefined;
    const racing = this.state === "race" || this.state === "pause";
    hud.callout(
      racing && this.sim.time < this.notes.until ? this.notes.text : "",
      this.notes.tone,
    );
    hud.arrow(
      racing && this.sim.time < this.notes.arrowUntil ? this.notes.arrow : 0,
    );
    const finishIn = this.roomState?.finishRemaining;
    const finished = this.roomState?.karts[this.playerId]?.finish;
    const action = this.spectating ? "T TO DRIVE" : "T TO SPECTATE";
    hud.set({
      network: this.online
        ? this.networkMessage ||
          (this.state === "results"
            ? ""
            : finished
              ? `FINISHED / ${action}${typeof finishIn === "number" ? " / " + Math.ceil(finishIn) + "s" : ""}`
              : `ROOM ${this.online.code} / ${this.online.latency}ms${typeof finishIn === "number" ? " / FINISH IN " + Math.ceil(finishIn) + "s" : ""}`)
        : "",
      position: `P${pos}/${this.sim.karts.length}`,
      lap: `LAP ${Math.min(this.sim.laps, player.lap + 1)}/${this.sim.laps}`,
      time: formatTime(finished || this.sim.time),
      track: this.track.name,
      lapTime: formatTime(
        player.finish
          ? player.lapTimes.at(-1)!
          : this.sim.time - player.lapStartedAt,
      ),
      lastLap: formatTime(player.lapTimes.at(-1) ?? null),
      bestLap: formatTime(this.records.lap) + (this.tunedSession ? "*" : ""),
      speed: String(
        Math.round(Math.hypot(b.velocity.x, b.velocity.y) * 13),
      ).padStart(3, "0"),
    });
    const revs =
        this.state === "countdown"
          ? player.gridRevs
          : gearRevs(player.gear, Math.hypot(b.velocity.x, b.velocity.y)),
      manual = this.state === "countdown" ? this.manual : (player.input.gear ?? 0) > 0;
    hud.gearbox(
      player.gear,
      revs,
      manual,
      manual && player.gear < GEARS && revs >= 0.92 && player.input.throttle > 0,
    );
    const level = driftLevel(player);
    if (this.state === "race") {
      if (player.boost > this.lastBoost + 0.05) audio.boost();
      // A clean manual change up (as the rev lights flash) has no dip.
      if (player.gear > this.lastGear && player.shifting === 0)
        audio.cleanShift();
      if (level > this.lastDriftLevel) audio.charge(level);
    }
    this.lastBoost = player.boost;
    this.lastGear = player.gear;
    this.lastDriftLevel = level;
    // Speed only; its colour hints at boost (gold), drift charge (blue,
    // then orange) and slipstream (pale gold).
    hud.speedColor(
      player.boost > 0
        ? "#ffd36b"
        : player.input.drift && level > 0
          ? ["#edf0da", "#7cc8ff", "#ffb057"][level]
          : player.draft > 0.1
            ? "#f5d982"
            : "#edf0da",
    );
    hud.map({
      track: this.track,
      karts: this.sim.karts.map((k) => ({
        x: k.body.position.x,
        y: k.body.position.y,
        color: this.kartColours[k.id],
        me: k.id === this.playerId,
      })),
    });
  }
}
// The canvas has one pixel per device pixel; its CSS size goes through
// Phaser's own zoom (1 / devicePixelRatio) so pointer mapping stays right.
// Pixel art is kept sharp by SmoothPixels, which needs linear filtering,
// so pixelArt is off. (Without WebGL Phaser falls back to canvas, smoothed.)
const game = new Phaser.Game({
  type: Phaser.AUTO,
  parent: "game",
  scale: {
    mode: Phaser.Scale.NONE,
    width: Math.round(innerWidth * devicePixelRatio),
    height: Math.round(innerHeight * devicePixelRatio),
    zoom: 1 / devicePixelRatio,
  },
  pixelArt: false,
  antialias: true,
  roundPixels: false,
  pipeline: { SmoothPixels } as unknown as Phaser.Types.Core.PipelineConfig,
  backgroundColor: "#6e834c",
  scene: Race,
  audio: { noAudio: true },
});
// For looking at the game from the browser console while developing.
if ((import.meta as { env?: { DEV?: boolean } }).env?.DEV)
  Object.assign(window, { slipstream: game });
function resize() {
  game.scale.resize(
    Math.round(innerWidth * devicePixelRatio),
    Math.round(innerHeight * devicePixelRatio),
  );
  // setZoom refreshes the canvas CSS size and pointer scale for the new size.
  game.scale.setZoom(1 / devicePixelRatio);
  document.documentElement.style.setProperty(
    "--p",
    `${menuPixel() / devicePixelRatio}px`,
  );
}
game.canvas.style.outline = "none";
game.canvas.tabIndex = 0;
game.canvas.setAttribute(
  "aria-label",
  "Slipstream racing game. Press Enter to start; WASD to drive, Space to drift, Escape to pause.",
);
game.canvas.addEventListener("pointerdown", () => game.canvas.focus());
game.events.once("ready", resize);
window.addEventListener("resize", resize);
resize();
