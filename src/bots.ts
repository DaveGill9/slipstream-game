// How the computer karts drive.
//
// Each track gets a racing line, worked out once: a smooth path inside the
// road that swings wide into a bend, clips the inside and runs wide out,
// with the fastest safe speed at every point (how tight the line is limits
// it; braking distance to the next bend lowers it further).
//
// Each step a bot then decides where across the road it wants to be (on
// the line, behind a kart to use its slipstream, beside it to pass, or over
// a boost pad), steers for a point a little way ahead there (pure pursuit),
// lifts or brakes to the planned speed, and holds a drift through long
// bends to charge a drift boost. Every bot has its own pace and habits, so
// the field spreads out and the faster ones have someone to catch.
//
// Bots only drive in solo races and the menu background: online rooms are
// all human, so none of this has to match the server.
import { angleDiff, type Track } from "./track";
import {
  tuning,
  steeringLimit,
  steeringMomentum,
  lateralGripLimit,
  steeringResponse,
  EASY,
  BOOST,
  driftLevel,
  MAX_KARTS,
  type Input,
  type Kart,
  type Simulation,
} from "./simulation";

/** Spacing of the racing line's samples, in px of track. */
const SPACING = 10;
export const AI = {
  /** How close to the road edge the line may run (the kart is 22 x 14). */
  edge: 15,
  /** Share of available turn rate to budget for the racing line. */
  turn: 0.92,
  /** Reserve some lateral grip to cope with a changing line and traffic. */
  gripShare: 0.98,
  /** Look farther down the racing line as speed increases. */
  lookBase: 34,
  lookSpeed: 9,
  /** Maximum sideways path change per step, in world pixels. */
  shiftSpeed: 0.95,
  /** Steps to look ahead for outward motion, and projected extra room
   * before that motion forces the bot to lift. */
  edgeLook: 21,
  edgeBrake: 16,
  /** Share of the desired change in turn rate to reach on the next step. */
  driftResponse: 0.55,
  /** Braking the speed plan allows for, px per step per step. */
  brake: 0.1,
  /** Side by side gap to aim for when passing, centre to centre. */
  pass: 30,
  /** Drift only where the bend asks for less than this turn per step:
   * sliding costs grip, so tighter bends lose more than the boost gives. */
  driftBend: 0.024,
};

interface SpeedPlan {
  steering: number;
  fastSteering: number;
  lateralGrip: number;
  gripFade: number;
  powerLimit: number;
  speed: Float64Array;
}

interface Line {
  count: number;
  length: number;
  /** Centreline sample and the unit vector to its right. */
  x: Float64Array;
  y: Float64Array;
  nx: Float64Array;
  ny: Float64Array;
  /** Racing line: offset to the right of the centreline. */
  offset: Float64Array;
  /** Signed curvature of the racing line (+ bends right). */
  bend: Float64Array;
  /** Cached speed plans for standard and easy mode. */
  speedPlans: Map<boolean, SpeedPlan>;
  /** Distance to the end of the bend each sample is in (0 on straights). */
  bendLeft: Float64Array;
  /** Boost pads: distance along the track and offset across it. */
  pads: { at: number; offset: number }[];
  limit: number;
}
const lines = new WeakMap<Track, Line>();

/** The racing line of a track (worked out on first use). */
export function racingLine(track: Track): Line {
  const known = lines.get(track);
  if (known) return known;
  const { atDistance, totalLength, ROAD } = track;
  // A multiple of 64 samples, so every level of refinement below fits the
  // lap exactly.
  const count = Math.max(64, Math.round(totalLength / SPACING / 64) * 64),
    step = totalLength / count,
    mod = (i: number) => ((i % count) + count) % count;
  const x = new Float64Array(count),
    y = new Float64Array(count),
    nx = new Float64Array(count),
    ny = new Float64Array(count);
  for (let i = 0; i < count; i++) {
    const p = atDistance(i * step),
      a = atDistance(i * step - 6),
      b = atDistance(i * step + 6),
      h = Math.atan2(b.y - a.y, b.x - a.x);
    x[i] = p.x;
    y[i] = p.y;
    nx[i] = -Math.sin(h);
    ny[i] = Math.cos(h);
  }
  // How tight the centreline bends at each sample. On the inside of a bend
  // tighter than the road is wide, an offset line would fold back on
  // itself, so the line may only go part of the way to the inside there.
  const centreBend = new Float64Array(count);
  for (let i = 0; i < count; i++) {
    const a = mod(i - 4),
      b = mod(i + 4);
    const turn = Math.atan2(ny[b], nx[b]) - Math.atan2(ny[a], nx[a]);
    centreBend[i] = Math.atan2(Math.sin(turn), Math.cos(turn)) / (8 * step);
  }
  const limit = ROAD / 2 - AI.edge,
    low = new Float64Array(count),
    high = new Float64Array(count);
  for (let i = 0; i < count; i++) {
    let tightest = 0;
    for (let k = -6; k <= 6; k++) {
      const c = centreBend[mod(i + k)];
      if (Math.abs(c) > Math.abs(tightest)) tightest = c;
    }
    const inside = Math.min(limit, 0.7 / Math.max(1e-4, Math.abs(tightest)));
    // A right-hand bend (+) has its inside on the right (+).
    low[i] = tightest < 0 ? -inside : -limit;
    high[i] = tightest > 0 ? inside : limit;
  }
  // The line itself, found the way the K1999 robot (TORCS) does it: make
  // the curvature at every point the average of its neighbours', as far as
  // the road allows, first with points far apart and then closer together.
  // That spreads each bend over the whole width of the road: in wide, clip
  // the inside, out wide.
  const offset = new Float64Array(count),
    ox = (k: number) => x[mod(k)] + nx[mod(k)] * offset[mod(k)],
    oy = (k: number) => y[mod(k)] + ny[mod(k)] * offset[mod(k)];
  /** Signed curvature of the circle through three points (+ bends right). */
  const circle = (
    ax: number,
    ay: number,
    bx: number,
    by: number,
    cx: number,
    cy: number,
  ) => {
    const ux = cx - bx,
      uy = cy - by,
      vx = ax - bx,
      vy = ay - by,
      wx = cx - ax,
      wy = cy - ay;
    const norm = Math.sqrt(
      (ux * ux + uy * uy) * (vx * vx + vy * vy) * (wx * wx + wy * wy),
    );
    return norm ? (-2 * (ux * vy - vx * uy)) / norm : 0;
  };
  const curvature = (a: number, b: number, c: number) =>
    circle(ox(a), oy(a), ox(b), oy(b), ox(c), oy(c));
  for (let gap = 64; gap >= 1; gap /= 2) {
    for (let round = 0; round < 60 * Math.sqrt(gap); round++)
      for (let i = 0; i < count; i += gap) {
        const before = curvature(i - 2 * gap, i - gap, i),
          after = curvature(i, i + gap, i + 2 * gap),
          lb = Math.hypot(ox(i) - ox(i - gap), oy(i) - oy(i - gap)),
          la = Math.hypot(ox(i + gap) - ox(i), oy(i + gap) - oy(i));
        const target = (la * before + lb * after) / (la + lb || 1);
        // Start on the straight line between the neighbours (no bend), then
        // move across by as much as gives the target bend.
        const ax = ox(i - gap),
          ay = oy(i - gap),
          dx = ox(i + gap) - ax,
          dy = oy(i + gap) - ay,
          across = dx * ny[i] - dy * nx[i];
        if (Math.abs(across) < 1e-6) continue;
        let o = ((x[i] - ax) * dy - (y[i] - ay) * dx) / across;
        const probe = 0.5,
          rate =
            circle(
              ax,
              ay,
              x[i] + nx[i] * (o + probe),
              y[i] + ny[i] * (o + probe),
              ax + dx,
              ay + dy,
            ) / probe;
        if (Math.abs(rate) > 1e-9) o += target / rate;
        // Coarse levels keep further from the edges, so the fine levels
        // have room to settle.
        const margin = Math.min(12, gap * 0.4);
        offset[i] = Math.max(low[i] + margin, Math.min(high[i] - margin, o));
      }
    // Fill the points between with straight-line steps for the next level.
    if (gap > 1)
      for (let i = 0; i < count; i += gap)
        for (let k = 1; k < gap; k++)
          offset[mod(i + k)] =
            offset[i] + ((offset[mod(i + gap)] - offset[i]) * k) / gap;
  }
  // Curvature from points 30 px either side, then smoothed a little.
  const raw = new Float64Array(count),
    px = (i: number) => x[mod(i)] + nx[mod(i)] * offset[mod(i)],
    py = (i: number) => y[mod(i)] + ny[mod(i)] * offset[mod(i)];
  for (let i = 0; i < count; i++) {
    const ax = px(i - 3),
      ay = py(i - 3),
      bx = px(i),
      by = py(i),
      cx = px(i + 3),
      cy = py(i + 3);
    const cross = (bx - ax) * (cy - by) - (by - ay) * (cx - bx);
    const lengths =
      Math.hypot(bx - ax, by - ay) *
      Math.hypot(cx - bx, cy - by) *
      Math.hypot(cx - ax, cy - ay);
    raw[i] = lengths ? (2 * cross) / lengths : 0;
  }
  const bend = new Float64Array(count);
  for (let i = 0; i < count; i++) {
    let sum = 0;
    for (let k = -2; k <= 2; k++) sum += raw[mod(i + k)];
    bend[i] = sum / 5;
  }
  // How much of each bend is left, for deciding whether a drift will pay.
  const bendLeft = new Float64Array(count),
    side = (i: number) =>
      Math.abs(bend[mod(i)]) > 0.003 ? Math.sign(bend[mod(i)]) : 0;
  for (let pass = 0; pass < 2; pass++)
    for (let k = count - 1; k >= 0; k--) {
      const s = side(k);
      bendLeft[k] =
        s && side(k + 1) === s ? bendLeft[mod(k + 1)] + step : s ? step : 0;
    }
  const pads = track.pads.map((pad) => {
    const at = track.nearest(pad).progress,
      i = mod(Math.round(at / step));
    return { at, offset: (pad.x - x[i]) * nx[i] + (pad.y - y[i]) * ny[i] };
  });
  const line: Line = {
    count,
    length: totalLength,
    x,
    y,
    nx,
    ny,
    offset,
    bend,
    speedPlans: new Map(),
    bendLeft,
    pads,
    limit,
  };
  lines.set(track, line);
  return line;
}

/** Plan from the line's curvature and current steering, including braking room. */
function plannedSpeeds(line: Line, powerLimit: number, easy: boolean) {
  const { steering, fastSteering, lateralGrip, gripFade } = tuning;
  const cached = line.speedPlans.get(easy);
  if (
    cached?.steering === steering &&
    cached.fastSteering === fastSteering &&
    cached.lateralGrip === lateralGrip &&
    cached.gripFade === gripFade &&
    cached.powerLimit === powerLimit
  ) return cached.speed;

  const speed = line.bend.map((bend) => {
    const curvature = Math.abs(bend);
    // Find where the turn the line demands meets what the steering can supply.
    let low = 0,
      high = Math.max(30, powerLimit * BOOST.speedCap);
    for (let n = 0; n < 12; n++) {
      const mid = (low + high) / 2;
      const turning = mid * curvature;
      if (
        turning <= AI.turn * steeringLimit(mid, powerLimit) &&
        (easy || mid * turning <= AI.gripShare * lateralGripLimit(mid))
      ) low = mid;
      else high = mid;
    }
    return low;
  });
  const step = line.length / line.count;
  for (let pass = 0; pass < 2; pass++)
    for (let i = line.count - 1; i >= 0; i--)
      speed[i] = Math.min(
        speed[i],
        Math.sqrt(speed[(i + 1) % line.count] ** 2 + 2 * AI.brake * step),
      );

  line.speedPlans.set(easy, {
    steering,
    fastSteering,
    lateralGrip,
    gripFade,
    powerLimit,
    speed,
  });
  return speed;
}

const index = (line: Line, at: number) =>
  ((Math.round(at / (line.length / line.count)) % line.count) + line.count) %
  line.count;
/** Distance from a to b along the track, -length/2 to length/2. */
const ahead = (line: Line, a: number, b: number) => {
  const d = (((b - a) % line.length) + line.length) % line.length;
  return d > line.length / 2 ? d - line.length : d;
};
/** How far right of the centreline a point is. */
const across = (line: Line, at: number, p: { x: number; y: number }) => {
  const i = index(line, at);
  return (p.x - line.x[i]) * line.nx[i] + (p.y - line.y[i]) * line.ny[i];
};

/** How hard the bots try in a solo race (chosen in the garage). */
export const SKILLS = ["relaxed", "normal", "hard"] as const;
export type Skill = (typeof SKILLS)[number];
/** Per level: the range of corner pace (1 is the racing line's speed
 * plan, which leaves a little grip in hand: hard bots use some of it), the
 * share of top speed used on the straights, the range of throttle (karts
 * spend most of a lap accelerating, so this is what spreads a field out
 * most), the range of racing-line use, and the share of
 * bots that pass on the inside of bends, drift for boosts and swerve for
 * boost pads. */
export const LEVELS: Record<
  Skill,
  {
    pace: [number, number];
    top: number;
    power: [number, number];
    line: [number, number];
    brave: number;
    drifts: number;
    pads: number;
  }
> = {
  relaxed: {
    pace: [0.72, 0.82],
    top: 0.86,
    power: [0.66, 0.77],
    line: [0.5, 0.8],
    brave: 0.2,
    drifts: 0.25,
    pads: 0.4,
  },
  normal: {
    pace: [0.88, 0.98],
    top: 1,
    power: [0.82, 0.96],
    line: [0.75, 1],
    brave: 0.65,
    drifts: 0.7,
    pads: 0.75,
  },
  hard: {
    pace: [1.02, 1.04],
    top: 1,
    power: [1, 1],
    line: [0.95, 1],
    brave: 1,
    drifts: 1,
    pads: 1,
  },
};

/** Each bot's driving style, fixed by its number and the skill level.
 * Kart numbers are grid slots, front first, and the quicker bots start
 * further back: they spend the race working their way through the field
 * (and arrive late to take on a player starting from pole), rather than
 * clearing off on lap one. */
function style(id: number, easy: boolean, skill: Skill) {
  const roll = (salt: number) => {
    const v = Math.sin(id * 12.9898 + salt * 78.233) * 43758.5453;
    return v - Math.floor(v);
  };
  const speed = Math.max(
      0,
      Math.min(1, id / (MAX_KARTS - 1) + (roll(1) - 0.5) * 0.3),
    ),
    level = LEVELS[skill],
    between = ([low, high]: [number, number], r: number) =>
      low + (high - low) * r;
  return {
    /** Share of the planned corner speed it dares to carry. */
    pace: between(level.pace, speed) * (easy ? 0.95 : 1),
    /** Share of top speed it uses on the straights, and of full throttle. */
    top: level.top,
    power: between(level.power, speed),
    /** How closely it follows the racing line (1 = exactly). */
    line: between(level.line, roll(2)),
    /** Will it pass on the inside of a bend, or only on straights? */
    brave: roll(3) < level.brave,
    /** Does it drift through long bends for the boost? */
    drifts: roll(4) < level.drifts,
    /** Does it swerve for boost pads? */
    pads: roll(5) < level.pads,
  };
}

/** Per-kart memory between steps. */
export interface BotState {
  /** Where across the road it is heading for, relative to the line. */
  shift: number;
  /** The kart it is passing, the side it chose, and until when. */
  passing: number;
  side: number;
  until: number;
  /** Holding a drift, and which way. */
  drift: number;
}
export const freshBot = (): BotState => ({
  shift: 0,
  passing: -1,
  side: 0,
  until: 0,
  drift: 0,
});

/** One step of a computer kart's driving. */
export function drive(sim: Simulation, k: Kart): Input {
  const line = racingLine(sim.track),
    me = style(k.id, sim.easy, sim.botSkill),
    ai = k.bot,
    b = k.body;
  const at = k.near.progress,
    i = index(line, at),
    lineAt = (s: number) => line.offset[index(line, s)] * me.line,
    heading = { x: Math.cos(b.angle), y: Math.sin(b.angle) },
    forward = b.velocity.x * heading.x + b.velocity.y * heading.y,
    speed = Math.hypot(b.velocity.x, b.velocity.y),
    mine = across(line, at, b.position),
    fullTop = tuning.topSpeed * (sim.easy ? EASY.speed : 1),
    top = fullTop * me.top,
    speeds = plannedSpeeds(line, fullTop, sim.easy);

  // Where across the road to be. By default on the racing line.
  let want = 0,
    limitSpeed = Infinity,
    crowded = false;
  // Traffic: line up behind a kart ahead for its slipstream, pull out to
  // pass when close, and keep a car's width from anyone alongside.
  let nearestAhead = Infinity;
  for (const o of sim.karts) {
    if (o === k || o.finish || o.resetRemaining || o.respawnGrace) continue;
    const gap = ahead(line, at, o.near.progress);
    if (gap < -30 || gap > 170) continue;
    const theirs = across(line, o.near.progress, o.body.position),
      planned = lineAt(at + gap) + ai.shift,
      sideways = theirs - planned,
      theirSpeed =
        o.body.velocity.x * heading.x + o.body.velocity.y * heading.y;
    if (gap > 18) {
      if (gap > nearestAhead) continue;
      const closing = forward - theirSpeed;
      if (Math.abs(sideways) > AI.pass || closing < -0.3) continue;
      nearestAhead = gap;
      const bendAhead = line.bend[index(line, at + gap + 60)],
        straight = Math.abs(bendAhead) < 0.003;
      if (gap > 75 + closing * 25 && straight) {
        // Not close enough yet: tuck in behind for the slipstream.
        want = theirs - lineAt(at + gap);
        continue;
      }
      if (ai.passing !== o.id || sim.time > ai.until) {
        // Pick a side: the inside of the next bend if it is brave and there
        // is room, otherwise whichever side has more road.
        const room = (side: number) => line.limit - side * theirs;
        const inside = Math.sign(bendAhead) || (theirs > 0 ? -1 : 1);
        ai.side =
          (me.brave || straight) && room(inside) >= AI.pass
            ? inside
            : room(1) >= room(-1)
              ? 1
              : -1;
        ai.passing = o.id;
      }
      ai.until = sim.time + 1.5;
      const target = theirs + ai.side * AI.pass;
      if (Math.abs(target) > line.limit + 4) {
        // No room to get by: sit behind instead of running into it.
        limitSpeed = Math.min(
          limitSpeed,
          theirSpeed + Math.max(0, gap - 34) * 0.05,
        );
        want = theirs - lineAt(at + gap);
      } else {
        want = target - lineAt(at + gap);
        // Leave braking room until the actual kart has moved out alongside.
        if (Math.abs(theirs - mine) < 22)
          limitSpeed = Math.min(
            limitSpeed,
            theirSpeed + Math.max(0, gap - 26) * 0.065,
          );
      }
    } else if (gap > -26) {
      // Alongside: keep the width of a kart between us.
      crowded = true;
      const apart = mine - theirs;
      if (Math.abs(apart) < 24)
        want += Math.sign(apart || 1) * (24 - Math.abs(apart));
    }
  }
  if (sim.time > ai.until) ai.passing = -1;
  // Boost pads: swerve onto one coming up, if nothing is in the way and
  // there is road enough to get there.
  if (me.pads && nearestAhead === Infinity && !crowded)
    for (const pad of line.pads) {
      const gap = ahead(line, at, pad.at);
      if (gap < 10 || gap > 320) continue;
      const shift = pad.offset - lineAt(pad.at);
      if (Math.abs(pad.offset - mine) < gap * 0.35) want = shift;
      break;
    }
  // Give up a pass or pad when running wide so the same steering controller
  // can follow the racing line back in with a clear target.
  const lateralSpeed = b.velocity.x * line.nx[i] + b.velocity.y * line.ny[i],
    projected = mine + lateralSpeed * AI.edgeLook,
    danger = Math.max(0, Math.abs(projected) - (line.limit - 12)),
    returning = Math.min(1, danger / 20);
  want = want * (1 - returning) - mine * returning * 0.4;
  // Ease across rather than jinking.
  ai.shift += Math.max(-AI.shiftSpeed, Math.min(AI.shiftSpeed, want - ai.shift));

  // Steering: pure pursuit of a point ahead on the chosen path. It aims
  // the kart's direction of travel (not its nose) at the point, and leads
  // with the nose by as much as the tyres' grip needs.
  const look = AI.lookBase + speed * AI.lookSpeed,
    j = index(line, at + look),
    off = Math.max(
      -line.limit,
      Math.min(line.limit, lineAt(at + look) + ai.shift),
    ),
    tx = line.x[j] + line.nx[j] * off,
    ty = line.y[j] + line.ny[j] * off;
  const moving = speed > 1.5 && forward > 0,
    travel = moving ? Math.atan2(b.velocity.y, b.velocity.x) : b.angle,
    aim = angleDiff(Math.atan2(ty - b.position.y, tx - b.position.x), travel),
    turnWant = moving ? (2 * speed * Math.sin(aim)) / look : aim * 0.1,
    // Sliding, the nose may lead by less: past that it only spins.
    reach = ai.drift ? 0.6 : 1,
    lead = Math.max(-reach, Math.min(reach, turnWant / Math.max(k.grip, 0.03))),
    nose = angleDiff(travel + lead, b.angle),
    authority =
      steeringLimit(Math.abs(forward), fullTop, k.input.drift) *
      Math.max(0.25, Math.min(1, Math.abs(forward) / 2.3));
  // Lead the steering command so a kart already turning can unwind before
  // its nose passes the target. Full lock still limits how fast it can react.
  const desiredTurn = turnWant + nose * 0.3,
    carry = steeringMomentum(b.angularVelocity, k.input.drift),
    response = k.input.drift ? AI.driftResponse : 0.8,
    steerRate = carry + (desiredTurn - carry) * (response / steeringResponse(k.input.drift));
  let steer = Math.max(-1, Math.min(1, steerRate / authority));

  // Speed: the line's plan for the next few metres, slower when off the
  // line through a bend (the inside is tighter), never into the kart ahead.
  let plan = Infinity;
  for (let d = 0; d <= speed * 6 + 10; d += SPACING) {
    const n = index(line, at + d),
      tighter = Math.max(
        0.6,
        1 - ai.shift * Math.sign(line.bend[n]) * Math.abs(line.bend[n]),
      );
    plan = Math.min(plan, speeds[n] * tighter);
  }
  // In traffic we may be pushed across the track or leave the planned line.
  // Read the available room in the direction we are actually travelling.
  const edgeSpeed = Math.max(1.5, speed + (AI.edgeBrake - danger) * 0.17);
  let target = Math.min(
    plan * me.pace,
    limitSpeed,
    k.boost > 0 ? fullTop * BOOST.speedCap : top,
  );
  // A boost is no use if it is braked away: ride it out unless a bend
  // really needs the speed off.
  if (k.boost > 0 && plan > forward * 0.9) target = Math.max(target, fullTop);
  const error = Math.min(target, edgeSpeed) - forward;
  // Full power, a little to hold speed, a lift, or the brakes.
  const throttle =
    error > 0.15
      ? me.power
      : error > 0
        ? 0.5 * me.power
        : error > -0.4
          ? 0
          : error > -1
            ? -0.5
            : -1;

  // Drift through long bends to charge a drift boost: only when the bend is
  // gentle enough to be held sideways, long enough to charge, and nobody is
  // alongside. Let go near the exit, or if the line is slipping away.
  const bendHere = line.bend[i],
    left = line.bendLeft[i],
    dir = Math.sign(bendHere),
    offLine = Math.abs(mine - (lineAt(at) + ai.shift));
  if (ai.drift) {
    const level = driftLevel(k),
      // Where the slide will have carried it across the road in a third of
      // a second: letting go then still leaves room to catch it.
      sliding = b.velocity.x * line.nx[i] + b.velocity.y * line.ny[i],
      soon = Math.abs(mine + sliding * 20);
    if (
      dir !== ai.drift ||
      left < forward * 8 ||
      offLine > 26 ||
      soon > sim.track.ROAD / 2 - 12 ||
      // Turned past the bend: it needs opposite lock, so cash in the drift.
      steer * ai.drift < -0.2 ||
      // Cash in the small boost as soon as it is charged. Sliding on for
      // the big one costs more time than the bigger boost gives back
      // (measured on every track), so a good driver lets go.
      level >= 1
    )
      ai.drift = 0;
  } else if (
    me.drifts &&
    !crowded &&
    dir &&
    forward > 4 &&
    left > forward * 36 &&
    Math.abs(bendHere) * forward < AI.driftBend &&
    offLine < 10
  )
    ai.drift = dir;
  // Keep steering into the bend while drifting, or the charge starts over.
  if (ai.drift && steer * ai.drift < 0.12) steer = ai.drift * 0.12;
  return { throttle, steer, drift: ai.drift !== 0 };
}
