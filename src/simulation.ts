import Matter from "matter-js";
import { angleDiff, defaultTrack, PAD, WALL_GAP, type Track } from "./track";
import { drive, freshBot, type Skill } from "./bots";
/**
 * Boosts. Driving over a pad gives `pad` seconds of boost. Holding a slide
 * (Space + steering one way, at speed, on the road) charges a drift boost:
 * release after `driftLevels[0]` seconds for a small kick, or after
 * `driftLevels[1]` for a bigger one. Switching steering direction mid-slide
 * starts the charge again, so weaving down a straight earns nothing.
 */
export const BOOST = {
  pad: 1,
  driftLevels: [0.5, 1],
  driftBoost: [0.45, 0.85],
  /** Extra push while boosting (a force, like `tuning.acceleration`, but
   * fixed so a softer engine does not soften boosts). From cruising speed
   * a boost peaks near 100 km/h. */
  force: 0.00042,
  /** The boost push fades out at this multiple of `tuning.topSpeed`. */
  speedCap: 0.82,
};
/** 0 = no charge yet, 1 = small boost ready, 2 = big boost ready. */
export const driftLevel = (k: { driftCharge: number }) =>
  k.driftCharge >= BOOST.driftLevels[1]
    ? 2
    : k.driftCharge >= BOOST.driftLevels[0]
      ? 1
      : 0;
/** Seconds of the pre-race flyover of the track (see intro in src/main.ts),
 * then of the countdown to the start, in every mode. A race's countdown
 * runs for both: the numbers show for the last COUNTDOWN seconds. */
export const INTRO = 6;
export const COUNTDOWN = 6;
/** Default race distance; online hosts can pick 1 to MAX_LAPS. */
export const LAPS = 6;
export const MAX_LAPS = 10;
/** Most karts on one grid (online rooms; solo practice uses 8). */
export const MAX_KARTS = 10;
/** Room leaderboard: points for a win. Each place below scores one less. */
export const WIN_POINTS = 10;
/** Bonus for the fastest single lap of the race. */
export const FASTEST_LAP_POINTS = 1;
/** Championship lengths a host can pick: 0 is free play (no end). */
export const SERIES = [0, 3, 5];
/**
 * Catch-up help (online rooms only, so solo lap records stay fair). A kart
 * more than `from` px of track behind the leader gets a little more top
 * speed and power and a longer pad boost, growing to the full amounts at
 * `fullAt` px behind. Nobody has to do anything: it just keeps races close.
 */
export const CATCH_UP = {
  from: 150,
  fullAt: 1500,
  /** Extra top speed (and power curve) at full help: 8% faster. */
  topSpeed: 0.08,
  power: 0.2,
  /** Extra pad boost time at full help: 0.6 makes 1 s into 1.6 s. */
  padBoost: 0.6,
};
/**
 * Easy mode, GUARDRAILS in the menus (a host option online), for people who
 * do not play many games. The walls stand at the edge of the road, in front
 * of the sand, and work like the guard rails in bowling: a kart that reaches
 * one is pushed back towards the road and turned to face along it, losing a
 * little speed on contact. That is the only difference: engine, tyres and
 * gearbox are the same as without it.
 */
export const EASY = {
  /** A kart is bounced when its body comes this close to the wall. */
  reach: 2,
  /** Sideways speed off the rail: this share of the speed it arrived with,
   * and never less than `push`. */
  bounce: 0.5,
  push: 1.3,
  /** Share of the speed along the road that is kept. */
  keep: 0.85,
  /** How far towards the middle of the road the kart is left pointing. */
  aim: 0.22,
  /** Share of the turn still to do that is made each step. */
  turn: 0.2,
};
// Collision categories. Where the road crosses itself, karts and walls on
// the bridge ignore the ones underneath it, and the other way round.
const WALL = 1,
  KART = 2,
  KART_OVER = 4,
  KART_UNDER = 8,
  WALL_OVER = 16,
  WALL_UNDER = 32;
export interface Input {
  throttle: number;
  steer: number;
  drift: boolean;
  /** Gearbox: 0 (or left out) is automatic; 1 to GEARS is the gear a
   * manual driver has asked for. The kart moves towards it one gear at a
   * time, and changes down only once that will not over-rev the engine. */
  gear?: number;
}
/**
 * The gearbox: six gears, automatic unless the driver picks manual
 * (Q / E). Each gear has a rev limit (`redline`, in km/h); the engine pulls
 * hardest at `peak` of it, a little less near the limit, much less low in
 * the revs (except first, which slips its clutch), and not at all at the
 * limit. Every change takes `shift` seconds with only `shiftDrive` of the
 * pull. The automatic revs each gear out and changes up at `autoUp` of
 * the limit, so the engine is heard working through every gear: fifth at
 * 76 km/h, and sixth (tall, so a boost reaches 100) only at 86, the tail
 * end of a long straight, so a race is mostly fourth and fifth. It changes
 * down when a lower gear pulls harder, and back on the throttle kicks down
 * as soon as the lower gear has room (`kickdown`), so bends are taken a gear
 * lower instead of in the gear a boost left it in. A manual change up while the
 * rev lights flash (from `perfect` of the limit) is clean: no dip at all.
 * A manual change down goes in even past the limit, up to
 * `tuning.overRev` (the limiter chops the engine until the revs fall).
 * Off the throttle the engine brakes the kart, harder at high revs, and
 * high revs make the rear go light: changing down hard into a bend swings
 * the kart in (the automatic never sits that high off the throttle).
 */
export const GEARBOX = {
  redline: [34, 50, 64, 80, 90.5, 105],
  peak: 0.85,
  /** How much pull is lost low in the revs (at none, `1 - bog`). */
  bog: 0.5,
  shift: 0.08,
  /** Share of the pull kept through a change (drag is strong at speed). */
  shiftDrive: 0.6,
  autoUp: 0.95,
  autoDown: 0.8,
  /** On the throttle the automatic changes down once the lower gear would
   * be at this share of its limit or less (see `gearbox()`). */
  kickdown: 0.85,
  /** The automatic always changes down below this share of the limit (well
   * under where a change up lands, so it never hunts). */
  lugging: 0.3,
  /** Manual changes up from this share of the limit are clean. */
  perfect: 0.92,
  /** Engine braking at the rev limit, as a share of `tuning.braking`. */
  engineBrake: 0.15,
  /** Off the throttle above 50 km/h, from `lightFrom` revs up to
   * `tuning.overRev`, the rear goes light: it loses up to `lightRear` of its
   * sideways grip and swings into the turn by up to `tuning.swing` radians
   * a step at full steering. */
  lightFrom: 0.8,
  lightRear: 0.35,
};
/** How light engine braking makes the rear, 0 to 1. */
export function engineBrakeLight(k: Kart, forwardSpeed: number) {
  if (k.input.throttle > 0 || forwardSpeed < 50 / 13) return 0;
  const revs = gearRevs(k.gear, forwardSpeed);
  return Math.min(
    1,
    Math.max(
      0,
      (revs - GEARBOX.lightFrom) /
        Math.max(0.05, tuning.overRev - GEARBOX.lightFrom),
    ),
  );
}
/** Share of sideways grip the rear keeps under engine braking. */
export const engineBrakeGrip = (k: Kart, forwardSpeed: number) =>
  1 - GEARBOX.lightRear * engineBrakeLight(k, forwardSpeed);
export const GEARS = GEARBOX.redline.length;
/** Reversing push: fixed, so a softer engine does not make backing off a
 * wall sluggish. */
const REVERSE = 0.00042;
/**
 * Revving on the grid during the countdown (the karts do not move). Revs
 * climb at `rise` a second with the throttle down, fall at `fall` with it
 * up, and bounce off the limiter to `bounce`. Revs inside `sweet` (the
 * amber rev lights) at GO give a short `boost` off the line; anything else
 * just starts normally.
 */
export const GRID = {
  rise: 1.7,
  fall: 1.2,
  bounce: 0.93,
  sweet: [0.6, 0.85],
  boost: 0.4,
};
/** Engine revs as a share of the gear's limit at a speed (px per step). */
export const gearRevs = (gear: number, speed: number) =>
  (Math.abs(speed) * 13) / GEARBOX.redline[gear - 1];
/** Share of the engine's full pull in a gear at these revs. */
export function gearPower(gear: number, revs: number) {
  if (revs >= 1) return 0;
  if (gear === 1) return 1;
  const below = (GEARBOX.peak - revs) / GEARBOX.peak;
  return 1 - GEARBOX.bog * below * below;
}
export const tuning = {
  acceleration: 0.00032,
  // Engine taper limit (HUD km/h = speed x 13). The main power curve
  // fades towards it.
  topSpeed: 9.75,
  // Past that a top end keeps pulling: power holds at `topEnd` of full power
  // and tapers off towards `topEndReach` times `topSpeed`. With the
  // automatic gearbox (second at 32 km/h, third at 48, fourth at 61) a kart
  // reaches 60 km/h in 1.6 s, changes into fifth at 76 (2.7 s), 80 in
  // 3.4 s, 85 in 4.4 s, sixth at 86 (4.7 s),
  // flat out near 90 (a boost peaks near 100).
  topEnd: 0.9,
  topEndReach: 1.5,
  braking: 0.0009,
  steering: 0.042,
  fastSteering: 1,
  grip: 0.2,
  lateralGrip: 0.22,
  // Share of that sideways grip lost at speed: none up to 65 km/h, all of
  // it by 90 (`GRIP_FADE`). Going in too fast makes the rear step out.
  gripFade: 0.18,
  // Holding a hard turn at speed loads the tyres (`Kart.tyreLoad`, see
  // `TYRE_LOAD`): fully loaded they lose `loadGrip` of their sideways grip,
  // so the rear starts to come round. Load builds at `loadBuild` per second
  // (about 1.1 s from fresh to full) and drains at `loadRelax` per second
  // once the turn eases or the throttle lifts.
  loadGrip: 0.25,
  loadBuild: 0.9,
  loadRelax: 3,
  // Gearbox (see GEARBOX): how far past the limit a manual change down may
  // take the revs, and the most the rear swings in a step under hard
  // engine braking at full steering.
  overRev: 1.15,
  swing: 0.022,
  driftGrip: 0.035,
  recovery: 0.035,
  bounce: 0.25,
  angularDamping: 0.8,
};
const FULL_LOCK_SPEED = 2.3;
/** Speeds (px per step) between which `tuning.gripFade` takes effect:
 * 65 and 90 km/h. */
const GRIP_FADE = { from: 65 / 13, to: 90 / 13 };
/** Tyre load: it only builds while more than `usage` of the sideways grip
 * is in use, and builds fully only at speed: not at all below 45 km/h,
 * in full from 80 km/h. Hairpins taken slowly never load the tyres. */
export const TYRE_LOAD = { usage: 0.6, from: 45 / 13, to: 80 / 13 };

/** Sideways grip a kart has left after the tyre load. */
export const loadedGrip = (k: { tyreLoad: number }) =>
  1 - tuning.loadGrip * k.tyreLoad;

/** Where tyre load is heading from the share of grip in use and the speed. */
export function loadTarget(usage: number, forwardSpeed: number) {
  const fast = Math.min(
    1,
    Math.max(0, (forwardSpeed - TYRE_LOAD.from) / (TYRE_LOAD.to - TYRE_LOAD.from)),
  );
  return Math.max(0, (Math.min(1, usage) - TYRE_LOAD.usage) / (1 - TYRE_LOAD.usage)) * fast;
}
const DRIFT_STEERING = 1.2;
const DRIFT_FAST_STEERING = 0.7;
const DRIFT_STEERING_RESPONSE = 0.25;

/** Max turn rate at this speed. Drifting keeps its gentler steering. */
export function steeringLimit(speed: number, powerLimit: number, drift = false) {
  // With road drag the engine's taper limit is higher than cruising speed.
  const range = Math.max(0.1, powerLimit * 0.78 - FULL_LOCK_SPEED);
  const fast = Math.min(1, Math.max(0, (speed - FULL_LOCK_SPEED) / range));
  const highSpeedShare = drift ? DRIFT_FAST_STEERING : tuning.fastSteering;
  return (
    tuning.steering *
    (drift ? DRIFT_STEERING : 1) *
    (1 + (highSpeedShare - 1) * fast)
  );
}

export function steeringResponse(drift: boolean) {
  return drift ? DRIFT_STEERING_RESPONSE : tuning.angularDamping;
}

/** Sideways speed the tyres can scrub per step. Low speed leaves more grip. */
export function lateralGripLimit(forwardSpeed: number, throttle = 1) {
  // Easing off frees grip for cornering even before the kart slows.
  const coastGrip = 0.045 * (1 - Math.abs(throttle));
  // Past 65 km/h the tyres hold a little less, so speed costs grip.
  const fast = Math.min(
    1,
    Math.max(0, (forwardSpeed - GRIP_FADE.from) / (GRIP_FADE.to - GRIP_FADE.from)),
  );
  return (
    (tuning.lateralGrip + coastGrip) * (1 - tuning.gripFade * fast) +
    0.1 * Math.max(0, 5.2 - forwardSpeed)
  );
}

/** Sideways speed as a fraction of total speed, from the current physics pose. */
export function tyreSlip(body: Matter.Body) {
  const { x, y } = body.velocity;
  const speed = Math.hypot(x, y);
  return speed > 0
    ? Math.abs(y * Math.cos(body.angle) - x * Math.sin(body.angle)) / speed
    : 0;
}

/** Lateral grip demand beyond the available grip, measured at the current pose. */
export function tyreGripExcess(k: Kart) {
  const { angle, velocity } = k.body;
  const c = Math.cos(angle), s = Math.sin(angle);
  const forward = velocity.x * c + velocity.y * s;
  const lateral = Math.abs(velocity.y * c - velocity.x * s);
  return Math.max(
    0,
    lateral * k.grip -
      lateralGripLimit(forward, k.input.throttle) *
        loadedGrip(k) *
        engineBrakeGrip(k, forward),
  );
}

/** The slower drift response needs a cap on carried collision spin. */
export function steeringMomentum(angularVelocity: number, drift: boolean) {
  if (!drift) return angularVelocity;
  const limit = tuning.steering * DRIFT_STEERING;
  return Math.max(-limit, Math.min(limit, angularVelocity));
}

/** The kart's collision body: as long as the car is drawn (src/kartArt.ts),
 * a little narrower than its wheels. */
export const KART_SIZE = { length: 26, width: 14 };
/** Turning inertia of the original 22 x 14 body at the kart's mass, kept
 * so handling did not change when the body grew to match the car. */
const KART_INERTIA = Matter.Bodies.rectangle(0, 0, 22, 14, { mass: 1.1 })
  .inertia;
export class Kart {
  body: Matter.Body;
  previousPosition: { x: number; y: number };
  input: Input = { throttle: 0, steer: 0, drift: false };
  grip = tuning.grip;
  nextGate = 1;
  gates = 0;
  lap = 0;
  finish = 0;
  stuck = 0;
  resetRemaining = 0;
  resetCount = 0;
  respawnGrace = 0;
  draft = 0;
  /** Catch-up help in use, 0 (none) to 1 (full); see CATCH_UP. */
  help = 0;
  /** Seconds of boost left. */
  boost = 0;
  /** Seconds the current slide has been charging a drift boost. */
  driftCharge = 0;
  /** How worked the tyres are from holding a hard turn at speed, 0 to 1
   * (see `tuning.loadGrip`). */
  tyreLoad = 0;
  /** Gear engaged (1 to GEARS) and seconds left of a gear change. */
  gear = 1;
  shifting = 0;
  /** Engine revs while waiting on the grid (see GRID), 0 to 1. */
  gridRevs = 0;
  /** Steering direction of the current slide: -1 left, 1 right, 0 none. */
  driftDir = 0;
  /** Easy mode: turn (radians) a guard rail still has to give this kart. */
  railTurn = 0;
  /** Centreline segment the kart is on; keeps it on its own stretch of
   * road where the track crosses itself. */
  segment = 0;
  near = { distance: 0, index: 0, progress: 0, point: { x: 0, y: 0 } };
  /** A computer kart's plans (see src/bots.ts). */
  bot = freshBot();
  lapTimes: number[] = [];
  lapStartedAt = 0;
  constructor(
    public id: number,
    x: number,
    y: number,
  ) {
    this.previousPosition = { x, y };
    this.body = Matter.Bodies.rectangle(x, y, KART_SIZE.length, KART_SIZE.width, {
      mass: 1.1,
      frictionAir: 0.012,
      friction: 0.03,
      restitution: tuning.bounce,
      label: `kart-${id}`,
      collisionFilter: { category: 2, mask: 0xffffffff, group: 0 },
    });
    // Turning keeps the weight of the old 22 x 14 body, so only the
    // collision shape grew with the car's picture.
    Matter.Body.setInertia(this.body, KART_INERTIA);
  }
}
export class Simulation {
  engine = Matter.Engine.create({ gravity: { x: 0, y: 0, scale: 0 } });
  karts: Kart[] = [];
  time = 0;
  gateCount = 24;
  /** Seconds spent revving on the grid (computer karts' throttle blips). */
  gridTime = 0;
  /** How hard the computer karts try (see SKILLS in src/bots.ts). */
  botSkill: Skill = "normal";
  constructor(
    public count = 8,
    public humans = new Set([0]),
    public track: Track = defaultTrack,
    public laps = LAPS,
    /** Give karts behind the leader a little help (see CATCH_UP). */
    public catchUp = false,
    /** Guard rails at the road edge (see EASY). */
    public easy = false,
  ) {
    const { points, wallVertices, gridPosition } = track;
    for (let side of [-1, 1])
      for (let i = 0; i < points.length; i++) {
        const vertices = wallVertices(i, side, easy ? 0 : undefined);
        const options = {
          isStatic: true,
          friction: 0,
          frictionStatic: 0,
          restitution: 0.05,
          label: "wall",
          collisionFilter: {
            category: [WALL, WALL_UNDER, WALL_OVER][track.layer[i]],
            mask: 0xffffffff,
            group: 0,
          },
        };
        // On the inside of a tight bend several sections share one corner
        // point (see edge() in track.ts), which leaves triangles and
        // sections with no area at all. Triangulate so Matter never
        // substitutes a convex hull, and drop the empty pieces.
        const area = (p: Matter.Vector[]) =>
          Math.abs(
            (p[1].x - p[0].x) * (p[2].y - p[0].y) -
              (p[2].x - p[0].x) * (p[1].y - p[0].y),
          ) / 2;
        const triangles = [
          [vertices[0], vertices[1], vertices[2]],
          [vertices[0], vertices[2], vertices[3]],
        ];
        const solid = triangles.filter((t) => area(t) > 0.5);
        if (!solid.length) continue;
        const polygons =
          solid.length === 2 && Matter.Vertices.isConvex(vertices)
            ? [vertices]
            : solid;
        const parts = polygons.map((polygon) => {
          const centre = Matter.Vertices.centre(polygon);
          return Matter.Bodies.fromVertices(
            centre.x,
            centre.y,
            [polygon],
            options,
          );
        });
        const wall =
          parts.length === 1
            ? parts[0]
            : Matter.Body.create({ ...options, parts });
        Matter.Composite.add(this.engine.world, wall);
      }
    for (let i = 0; i < count; i++) {
      const p = gridPosition(i);
      const k = new Kart(i, p.x, p.y);
      this.locate(k);
      this.karts.push(k);
      Matter.Composite.add(this.engine.world, k.body);
    }
  }
  /** Refreshes which piece of road the kart is on. */
  locate(k: Kart, hint?: number) {
    k.near = this.track.nearest(k.body.position, hint);
    k.segment = k.near.index;
  }
  resetKart(k: Kart) {
    if (k.resetRemaining > 0) return;
    const { atDistance, segmentAt } = this.track;
    this.locate(k, k.segment);
    const n = k.near;
    const p = atDistance(n.progress - 100),
      q = atDistance(n.progress - 85);
    k.resetRemaining = 1.5;
    k.draft = 0;
    k.boost = 0;
    k.driftCharge = 0;
    k.driftDir = 0;
    k.railTurn = 0;
    k.tyreLoad = 0;
    k.gear = 1;
    k.shifting = 0;
    k.resetCount++;
    // A held kart is ghosted so traffic cannot move it or become blocked by it.
    Matter.Body.setStatic(k.body, true);
    k.body.isSensor = true;
    Matter.Body.setPosition(k.body, p);
    this.locate(k, segmentAt(n.progress - 100));
    k.previousPosition = { ...p };
    Matter.Body.setAngle(k.body, Math.atan2(q.y - p.y, q.x - p.x));
    Matter.Body.setVelocity(k.body, { x: 0, y: 0 });
    Matter.Body.setAngularVelocity(k.body, 0);
    k.stuck = 0;
  }
  /** A computer kart's input for this step (see src/bots.ts). */
  bot(k: Kart): Input {
    return drive(this, k);
  }
  draftStrength(k: Kart) {
    if (k.resetRemaining || k.respawnGrace || k.finish || k.body.speed < 1.5)
      return 0;
    const { ROAD, totalLength } = this.track;
    const n = this.track.nearest(k.body.position, k.segment);
    if (n.distance > ROAD / 2) return 0;
    let strength = 0;
    for (const leader of this.karts) {
      if (
        leader === k ||
        leader.resetRemaining ||
        leader.respawnGrace ||
        leader.finish ||
        leader.body.speed < 2
      )
        continue;
      if (Math.abs(angleDiff(k.body.angle, leader.body.angle)) > 0.35) continue;
      const dx = leader.body.position.x - k.body.position.x;
      const dy = leader.body.position.y - k.body.position.y;
      const along =
        dx * Math.cos(leader.body.angle) + dy * Math.sin(leader.body.angle);
      const across = Math.abs(
        -dx * Math.sin(leader.body.angle) + dy * Math.cos(leader.body.angle),
      );
      if (along < 24 || along > 130 || across > 17) continue;
      const ln = this.track.nearest(leader.body.position, leader.segment);
      const gap = (ln.progress - n.progress + totalLength) % totalLength;
      // Nearby parallel sections separated by a wall cannot share a draft.
      if (ln.distance > ROAD / 2 || gap > 150 || Math.abs(gap - along) > 30)
        continue;
      const forward =
        leader.body.velocity.x * Math.cos(leader.body.angle) +
        leader.body.velocity.y * Math.sin(leader.body.angle);
      if (forward < 2) continue;
      strength = Math.max(
        strength,
        (1 - across / 20) * (1 - (0.4 * (along - 24)) / 106),
      );
    }
    return strength;
  }
  step(player: Input, inputs?: Map<number, Input>) {
    const { ROAD, START, gatePosition } = this.track;
    this.time += 1 / 60;
    for (const k of this.karts) this.locate(k, k.segment);
    if (this.catchUp) {
      const lead = Math.max(...this.karts.map((k) => this.progress(k)));
      for (const k of this.karts)
        k.help = k.finish
          ? 0
          : Math.max(
              0,
              Math.min(
                1,
                (lead - this.progress(k) - CATCH_UP.from) /
                  (CATCH_UP.fullAt - CATCH_UP.from),
              ),
            );
    }
    const drafts = this.karts.map((k) => this.draftStrength(k));
    for (const k of this.karts) {
      const b = k.body;
      k.draft = drafts[k.id];
      if (k.resetRemaining > 0) {
        k.resetRemaining = Math.max(0, k.resetRemaining - 1 / 60);
        k.input = { throttle: 0, steer: 0, drift: false };
        if (k.resetRemaining < 1e-8) {
          k.resetRemaining = 0;
          Matter.Body.setStatic(b, false);
          k.respawnGrace = 1;
          b.isSensor = false;
          b.collisionFilter.mask = 1;
        }
        continue;
      }
      // Brief collision grace lets the recovering kart safely rejoin traffic.
      if (k.respawnGrace > 0)
        k.respawnGrace = Math.max(0, k.respawnGrace - 1 / 60);
      k.input = this.humans.has(k.id)
        ? (inputs?.get(k.id) ??
          (k.id === 0 ? player : { throttle: 0, steer: 0, drift: false }))
        : this.bot(k);
      const n = k.near,
        off = n.distance > ROAD / 2;
      const f = { x: Math.cos(b.angle), y: Math.sin(b.angle) },
        r = { x: -f.y, y: f.x };
      const forward = b.velocity.x * f.x + b.velocity.y * f.y,
        side = b.velocity.x * r.x + b.velocity.y * r.y;
      const drifting = k.input.drift && !off;
      const targetGrip = drifting ? tuning.driftGrip : tuning.grip;
      k.grip += (targetGrip - k.grip) * tuning.recovery * 10;
      // At the tyre limit the same sideways force has to correct increasing
      // slip. The rear steps out, adding yaw in the direction of the turn.
      const wantedGrip = side * k.grip;
      const cornering = !off && !drifting && k.driftCharge === 0,
        tyreLimit = cornering
          ? lateralGripLimit(forward, k.input.throttle)
          : Infinity;
      // Holding a hard turn at speed loads the tyres, which then hold less:
      // load heads for a level set by the grip in use and the speed, rising
      // slowly and falling quickly. A drift or the sand lets the tyres
      // recover.
      const load = cornering ? loadTarget(Math.abs(wantedGrip) / tyreLimit, forward) : 0;
      k.tyreLoad =
        load > k.tyreLoad
          ? Math.min(load, k.tyreLoad + tuning.loadBuild / 60)
          : Math.max(load, k.tyreLoad - tuning.loadRelax / 60);
      const gripLimit = tyreLimit * loadedGrip(k) * engineBrakeGrip(k, forward);
      const correction = Math.max(-gripLimit, Math.min(gripLimit, wantedGrip));
      const excess = wantedGrip - correction;
      const oversteer = -0.05 * Math.max(-0.4, Math.min(0.4, excess));
      Matter.Body.setVelocity(b, {
        x: b.velocity.x - r.x * correction,
        y: b.velocity.y - r.y * correction,
      });
      b.frictionAir = off ? 0.055 : 0.01;
      b.restitution = tuning.bounce;
      const ahead = Math.max(0, forward);
      this.gearbox(k, ahead);
      const revs = gearRevs(k.gear, ahead),
        drive =
          k.shifting > 0
            ? GEARBOX.shiftDrive * gearPower(k.gear, revs)
            : gearPower(k.gear, revs);
      // Off the throttle the engine holds the kart back, more at high revs.
      if (k.input.throttle <= 0 && forward > 0.5) {
        const hold =
          tuning.braking * GEARBOX.engineBrake * Math.min(1.2, revs) ** 2;
        Matter.Body.applyForce(b, b.position, { x: -f.x * hold, y: -f.y * hold });
      }
      const accel =
        k.input.throttle < 0
          ? forward > 0.5
            ? tuning.braking
            : REVERSE
          : tuning.acceleration;
      const topSpeed =
        tuning.topSpeed *
        (1 + CATCH_UP.topSpeed * k.help);
      // Smooth power taper limits engine speed without clamping impact momentum.
      const power =
          k.input.throttle > 0
            ? Math.max(
                0,
                1 - (ahead / topSpeed) ** 4,
                tuning.topEnd *
                  (1 - (ahead / (topSpeed * tuning.topEndReach)) ** 4),
              ) *
              drive *
              (1 + CATCH_UP.power * k.help)
            : 1;
      const slipstream = k.input.throttle > 0 ? 1 + 0.2 * k.draft : 1;
      Matter.Body.applyForce(b, b.position, {
        x: f.x * accel * k.input.throttle * power * slipstream,
        y: f.y * accel * k.input.throttle * power * slipstream,
      });
      // Boost pads: a kart touching a pad gets a full pad boost.
      for (const pad of this.track.pads) {
        const dx = b.position.x - pad.x,
          dy = b.position.y - pad.y;
        const along = dx * Math.cos(pad.angle) + dy * Math.sin(pad.angle),
          across = -dx * Math.sin(pad.angle) + dy * Math.cos(pad.angle);
        if (
          Math.abs(along) < PAD.length / 2 + 6 &&
          Math.abs(across) < PAD.width / 2 + 6
        )
          k.boost = Math.max(
            k.boost,
            BOOST.pad * (1 + CATCH_UP.padBoost * k.help),
          );
      }
      // Drift boost: charge while sliding through a turn, spend on release.
      if (k.input.drift && !off && forward > 3) {
        const dir = Math.sign(k.input.steer);
        if (dir !== 0) {
          if (dir !== k.driftDir) k.driftCharge = 0;
          k.driftDir = dir;
          k.driftCharge += 1 / 60;
        }
      } else {
        const level = driftLevel(k);
        if (!k.input.drift && level > 0)
          k.boost = Math.max(k.boost, BOOST.driftBoost[level - 1]);
        k.driftCharge = 0;
        k.driftDir = 0;
      }
      if (k.boost > 0) {
        k.boost = Math.max(0, k.boost - 1 / 60);
        const cap = topSpeed * BOOST.speedCap;
        const push =
          BOOST.force *
          Math.max(0, 1 - (Math.max(0, forward) / cap) ** 4);
        Matter.Body.applyForce(b, b.position, { x: f.x * push, y: f.y * push });
      }
      // Let a kart turn away from a wall under throttle without changing
      // normal moving steering or allowing free rotation at a standstill.
      const wallRecovery =
        n.distance > ROAD / 2 && Math.abs(k.input.throttle) > 0.1 ? 0.22 : 0;
      const rollingSteer = Math.min(1, Math.abs(forward) / FULL_LOCK_SPEED);
      // A kart pinned against a wall still needs to turn promptly to get free.
      const turnResponse = steeringResponse(k.input.drift);
      const response =
        wallRecovery > rollingSteer
          ? Math.max(0.8, turnResponse)
          : turnResponse;
      // Engine braking at high revs swings the rear into the turn.
      const swing = cornering
          ? k.input.steer * tuning.swing * engineBrakeLight(k, forward)
          : 0;
      const steering =
        k.input.steer *
        steeringLimit(Math.abs(forward), topSpeed, k.input.drift) *
        Math.max(wallRecovery, rollingSteer) *
        Math.sign(forward || 1);
      Matter.Body.setAngularVelocity(
        b,
        steeringMomentum(b.angularVelocity, k.input.drift) * (1 - response) +
          (steering + oversteer + swing) * response,
      );
      if (this.easy) this.guardRail(k);
      const gate = gatePosition(k.nextGate, this.gateCount);
      const crossed =
        k.nextGate === 0
          // The timing line spans the runoff on both sides of the paint.
          ? k.previousPosition.x < START.x &&
            b.position.x >= START.x &&
            Math.abs(b.position.y - START.y) <= ROAD / 2 + WALL_GAP
          : Math.hypot(b.position.x - gate.x, b.position.y - gate.y) < 85;
      if (!k.finish && crossed) {
        k.gates++;
        k.nextGate = (k.nextGate + 1) % this.gateCount;
        if (k.nextGate === 1) {
          k.lap++;
          k.lapTimes.push(this.time - k.lapStartedAt);
          k.lapStartedAt = this.time;
          if (k.lap === this.laps && !k.finish) k.finish = this.time;
        }
      }
      // Finishers can keep driving against the walls without blocking racers.
      const level = this.track.layer[k.segment];
      b.collisionFilter.category = [KART, KART_UNDER, KART_OVER][level];
      b.collisionFilter.mask =
        (k.finish || k.respawnGrace > 0 ? WALL | WALL_OVER | WALL_UNDER : 0xffffffff) &
        ~[0, KART_OVER | WALL_OVER, KART_UNDER | WALL_UNDER][level];
      k.previousPosition = { ...b.position };
      if (!this.humans.has(k.id)) {
        k.stuck = Math.abs(forward) < 0.6 ? k.stuck + 1 / 60 : 0;
        if (k.stuck > 2.5) this.resetKart(k);
      }
    }
    Matter.Engine.update(this.engine, 1000 / 60);
  }
  /** Revving on the grid: call during the countdown instead of step().
   * Only the revs change. Computer karts blip their throttle now and
   * then. With `only`, just that kart (an online client's own). */
  grid(player: Input, inputs?: Map<number, Input>, dt = 1 / 60, only?: number) {
    this.gridTime += dt;
    for (const k of this.karts) {
      if (only !== undefined && k.id !== only) continue;
      let throttle: number;
      if (this.humans.has(k.id))
        throttle = Math.max(
          0,
          (inputs?.get(k.id) ?? (k.id === 0 ? player : undefined))?.throttle ?? 0,
        );
      else {
        const phase = this.gridTime * (0.7 + (k.id % 3) * 0.2) + k.id * 1.7;
        throttle =
          Math.sin(phase * Math.PI * 2) + 0.6 * Math.sin(phase * 7.1) > 0.9 ? 1 : 0;
      }
      k.input = { throttle, steer: 0, drift: false };
      k.gridRevs =
        throttle > 0
          ? k.gridRevs + GRID.rise * throttle * dt
          : Math.max(0, k.gridRevs - GRID.fall * dt);
      if (k.gridRevs >= 1) k.gridRevs = GRID.bounce;
    }
  }
  /** GO: karts revving in the sweet spot get a short boost off the line. */
  launch() {
    for (const k of this.karts) {
      if (k.gridRevs >= GRID.sweet[0] && k.gridRevs <= GRID.sweet[1])
        k.boost = Math.max(k.boost, GRID.boost);
      k.gridRevs = 0;
    }
  }
  /** Changes gear: towards a manual driver's choice, or by itself. */
  gearbox(k: Kart, speed: number) {
    if (k.shifting > 0) {
      k.shifting = Math.max(0, k.shifting - 1 / 60);
      return;
    }
    const want = Math.round(k.input.gear ?? 0),
      revs = gearRevs(k.gear, speed);
    let next = k.gear;
    if (want <= 0) {
      if (k.gear < GEARS && revs >= GEARBOX.autoUp) next++;
      else if (k.gear > 1) {
        // Down when a lower gear pulls harder, or once revs are very low (after
        // a crash every gear bogs alike, and a high gear would crawl away).
        // Kickdown: back on the throttle (out of a bend), it drops a gear
        // as soon as the lower one has room to rev, so bends are taken a
        // gear lower and the engine climbs out of them. Never off the
        // throttle, where high revs would make the rear go light.
        const lower = gearRevs(k.gear - 1, speed);
        if (
          (k.input.throttle > 0.5 && lower <= GEARBOX.kickdown) ||
          (lower <= GEARBOX.autoDown &&
            (revs < GEARBOX.lugging ||
              gearPower(k.gear - 1, lower) > gearPower(k.gear, revs) + 0.02))
        )
          next--;
      }
    } else if (want > k.gear && k.gear < GEARS) next++;
    else if (
      want < k.gear &&
      k.gear > 1 &&
      gearRevs(k.gear - 1, speed) <= tuning.overRev
    )
      next--;
    if (next === k.gear) return;
    // A manual change up as the rev lights flash is clean: no dip.
    const clean = want > 0 && next > k.gear && revs >= GEARBOX.perfect;
    k.gear = next;
    k.shifting = clean ? 0 : GEARBOX.shift;
  }
  /** Easy mode's guard rails: a kart that drifts out to the wall is sent
   * back towards the road and turned to face along it. */
  guardRail(k: Kart) {
    const { ROAD, atDistance } = this.track;
    const b = k.body,
      n = k.near;
    // Unit vector out from the centreline, and how far the kart's body
    // reaches that way: more nose-on than side-on.
    const out = {
      x: (b.position.x - n.point.x) / (n.distance || 1),
      y: (b.position.y - n.point.y) / (n.distance || 1),
    };
    const cos = Math.cos(b.angle),
      sin = Math.sin(b.angle);
    const body =
      Math.abs(cos * out.x + sin * out.y) * (KART_SIZE.length / 2) +
      Math.abs(-sin * out.x + cos * out.y) * (KART_SIZE.width / 2);
    if (n.distance + body > ROAD / 2 - EASY.reach) {
      const a = atDistance(n.progress - 8),
        c = atDistance(n.progress + 8),
        length = Math.hypot(c.x - a.x, c.y - a.y) || 1;
      const along = { x: (c.x - a.x) / length, y: (c.y - a.y) / length };
      const leaving = b.velocity.x * out.x + b.velocity.y * out.y;
      if (leaving > 0.05) {
        const speed = b.velocity.x * along.x + b.velocity.y * along.y;
        const back = Math.max(EASY.push, leaving * EASY.bounce);
        Matter.Body.setVelocity(b, {
          x: along.x * speed * EASY.keep - out.x * back,
          y: along.y * speed * EASY.keep - out.y * back,
        });
        // Point the kart down the road, angled a little away from the rail.
        const side = Math.sign(along.x * out.y - along.y * out.x) || 1;
        const target = Math.atan2(along.y, along.x) - side * EASY.aim;
        k.railTurn = angleDiff(target, b.angle);
      }
    }
    if (k.railTurn) {
      const turn = k.railTurn * EASY.turn;
      Matter.Body.setAngle(b, b.angle + turn);
      k.railTurn = Math.abs(k.railTurn - turn) < 0.01 ? 0 : k.railTurn - turn;
    }
  }
  /** Roughly how far a kart has raced, in px of track. It counts timing
   * gates, so reversing over the start line gains nothing. */
  progress(k: Kart) {
    if (k.finish) return this.laps * this.track.totalLength;
    const spacing = this.track.totalLength / this.gateCount;
    const target = this.track.gatePosition(k.nextGate, this.gateCount);
    return (
      k.gates * spacing -
      Math.min(
        spacing,
        Math.hypot(k.body.position.x - target.x, k.body.position.y - target.y),
      )
    );
  }
  positions() {
    return [...this.karts].sort((a, b) => {
      if (a.finish || b.finish)
        return (a.finish || Infinity) - (b.finish || Infinity);
      const progress = (k: Kart) => {
        const target = this.track.gatePosition(k.nextGate, this.gateCount);
        return (
          k.gates * 10000 -
          Math.hypot(k.body.position.x - target.x, k.body.position.y - target.y)
        );
      };
      return progress(b) - progress(a);
    });
  }
  destroy() {
    Matter.Engine.clear(this.engine);
    Matter.Composite.clear(this.engine.world, false);
  }
}
