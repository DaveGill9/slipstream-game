import { test } from "node:test";
import assert from "node:assert/strict";
import Matter from "matter-js";
import {
  Simulation,
  tuning,
  LAPS,
  BOOST,
  CATCH_UP,
  driftLevel,
  tyreSlip,
  tyreGripExcess,
  GEARBOX,
  GRID,
} from "./simulation.ts";
import { tracks, LAYER } from "./track.ts";
const {
  atDistance,
  gatePosition,
  startDistance,
  nearest,
  gridPosition,
  wallVertices,
  points,
} = tracks.foundry;
const idle = { throttle: 0, steer: 0, drift: false };
test("throttle accelerates, brake slows, reset removes velocity without awarding gates", () => {
  const s = new Simulation(),
    k = s.karts[0];
  for (let i = 0; i < 50; i++) s.step({ ...idle, throttle: 1 });
  const speed = k.body.speed;
  assert.ok(speed > 2);
  for (let i = 0; i < 15; i++) s.step({ ...idle, throttle: -1 });
  assert.ok(k.body.speed < speed);
  const gates = k.gates;
  s.resetKart(k);
  assert.equal(k.body.speed, 0);
  assert.equal(k.gates, gates);
  s.destroy();
});
test("catch-up help: only when switched on, only for karts behind, and it raises top speed", () => {
  const topSpeed = (catchUp, behind) => {
    const s = new Simulation(2, new Set([0, 1]), tracks.foundry, LAPS, catchUp);
    const [me, leader] = s.karts;
    // Put the other kart a long way up the road, with its gates counted.
    if (behind) {
      leader.gates = 12;
      leader.nextGate = 13;
      Matter.Body.setPosition(leader.body, gatePosition(12));
    }
    const inputs = new Map([
      [0, { ...idle, throttle: 1 }],
      [1, idle],
    ]);
    let best = 0;
    for (let i = 0; i < 240; i++) {
      s.step(idle, inputs);
      Matter.Body.setVelocity(leader.body, { x: 0, y: 0 });
      best = Math.max(best, me.body.speed);
    }
    const help = [me.help, leader.help];
    s.destroy();
    return { best, help };
  };
  const off = topSpeed(false, true),
    level = topSpeed(true, false),
    helped = topSpeed(true, true);
  assert.deepEqual(off.help, [0, 0]);
  assert.equal(level.help[0], 0);
  assert.deepEqual(helped.help, [1, 0]);
  assert.ok(Math.abs(off.best - level.best) < 0.05);
  assert.ok(helped.best > off.best * (1 + CATCH_UP.topSpeed / 2));
  assert.ok(helped.best < off.best * (1 + CATCH_UP.topSpeed * 1.5));
});
test("finish line shortcuts do not count; ordered gates complete exactly the race distance", () => {
  const s = new Simulation(),
    k = s.karts[0];
  Matter.Body.setPosition(k.body, gatePosition(0));
  s.step(idle);
  assert.equal(k.lap, 0);
  for (let lap = 0; lap < LAPS; lap++)
    for (let i = 1; i <= 24; i++) {
      Matter.Body.setPosition(k.body, gatePosition(i % 24));
      Matter.Body.setVelocity(k.body, { x: 0, y: 0 });
      if (i === 24) Matter.Body.setPosition(k.body, { x: 1361, y: 1330 });
      if (i === 24)
        k.previousPosition = { x: k.body.position.x - 2, y: k.body.position.y };
      s.step(idle);
    }
  assert.equal(k.lap, LAPS);
  assert.ok(k.finish > 0);
  s.destroy();
});
for (const track of Object.values(tracks))
  test(`seven bots navigate a full race on ${track.id} and remain numerically stable`, () => {
    const s = new Simulation(8, new Set([0]), track);
    for (let i = 0; i < 40000; i++) {
      s.step(idle);
      if (s.karts.slice(1).every((k) => k.finish)) break;
    }
    for (const k of s.karts.slice(1)) {
      assert.ok(Number.isFinite(k.body.position.x));
      assert.ok(k.finish > 0, `bot ${k.id}: ${k.lap} laps, ${k.gates} gates`);
      assert.ok(k.resetCount <= 2, `bot ${k.id} reset ${k.resetCount} times`);
    }
    s.destroy();
  });
test("the overpass bridge keeps the two roads apart", () => {
  const track = tracks.overpass;
  assert.ok(track.bridge, "the figure-eight track crosses itself");
  const s = new Simulation(2, new Set([0, 1]), track),
    [low, high] = s.karts;
  const place = (k, distance, speed) => {
    const p = track.atDistance(distance),
      q = track.atDistance(distance + 5);
    Matter.Body.setPosition(k.body, p);
    Matter.Body.setAngle(k.body, Math.atan2(q.y - p.y, q.x - p.x));
    Matter.Body.setVelocity(k.body, {
      x: ((q.x - p.x) / 5) * speed,
      y: ((q.y - p.y) / 5) * speed,
    });
    s.locate(k, track.segmentAt(distance));
  };
  // Both karts reach the crossing point at the same moment.
  place(low, track.bridge.under - 60, 6);
  place(high, track.bridge.over - 60, 6);
  const input = { ...idle, throttle: 1 };
  const drive = () =>
    s.step(
      idle,
      new Map([
        [0, input],
        [1, input],
      ]),
    );
  for (let i = 0; i < 10; i++) drive();
  assert.equal(track.layer[low.segment], LAYER.under);
  assert.equal(track.layer[high.segment], LAYER.over);
  assert.ok(
    Math.hypot(
      low.body.position.x - high.body.position.x,
      low.body.position.y - high.body.position.y,
    ) < 20,
    "the karts overlap at the crossing",
  );
  for (let i = 0; i < 30; i++) drive();
  // Neither was knocked off line or stopped by the other road's walls.
  assert.ok(low.near.progress > track.bridge.under + 100);
  assert.ok(high.near.progress > track.bridge.over + 100);
  assert.ok(low.near.distance < 5 && high.near.distance < 5);
  // A kart that turns hard on the bridge is still held in by its rails.
  place(high, track.bridge.over, 0);
  Matter.Body.setAngle(high.body, high.body.angle + Math.PI / 2);
  for (let i = 0; i < 120; i++)
    s.step(
      idle,
      new Map([
        [0, idle],
        [1, input],
      ]),
    );
  assert.ok(high.near.distance < track.ROAD / 2 + 30, "rail contains the kart");
  assert.equal(track.layer[high.segment], LAYER.over);
  s.destroy();
});
test("rear contact transfers momentum and a barrier contains a kart", () => {
  const s = new Simulation(),
    a = s.karts[0],
    b = s.karts[1];
  Matter.Body.setPosition(a.body, { x: 1000, y: 1330 });
  Matter.Body.setPosition(b.body, { x: 1025, y: 1330 });
  Matter.Body.setVelocity(a.body, { x: 6, y: 0 });
  for (let i = 0; i < 10; i++) Matter.Engine.update(s.engine, 1000 / 60);
  assert.ok(b.body.velocity.x > 1, "rear impact moves target");
  assert.ok(a.body.velocity.x < 6, "striker loses speed");
  Matter.Body.setPosition(a.body, { x: 1200, y: 1330 });
  Matter.Body.setVelocity(a.body, { x: 0, y: 8 });
  for (let i = 0; i < 40; i++) Matter.Engine.update(s.engine, 1000 / 60);
  assert.ok(a.body.position.y < 1424, "barrier prevents escape");
  s.destroy();
});

test("reset moves backwards, holds for 1.5 seconds and cannot stack while held", () => {
  const s = new Simulation(),
    k = s.karts[0];
  Matter.Body.setPosition(k.body, atDistance(startDistance + 240));
  s.resetKart(k);
  assert.ok(
    Math.abs(nearest(k.body.position).progress - (startDistance + 140)) < 1,
  );
  const p = { ...k.body.position };
  for (let i = 0; i < 89; i++) s.step({ ...idle, throttle: 1 });
  assert.deepEqual(k.body.position, p);
  assert.ok(k.resetRemaining > 0);
  s.resetKart(k);
  assert.equal(k.resetCount, 1);
  s.step(idle);
  assert.equal(k.resetRemaining, 0);
  for (let i = 0; i < 30; i++) s.step({ ...idle, throttle: 1 });
  assert.ok(k.body.position.x > p.x + 5);
  assert.equal(
    k.body.isSensor,
    false,
    "walls remain solid during rejoin grace",
  );
  s.destroy();
});
test("engine tapers to the slower top speed without changing steering or drift", () => {
  const s = new Simulation(),
    k = s.karts[0];
  Matter.Composite.remove(
    s.engine.world,
    s.engine.world.bodies.filter((b) => b !== k.body),
  );
  let peak = 0;
  for (let i = 0; i < 600; i++) {
    Matter.Body.setPosition(k.body, { x: 1500, y: 1330 });
    s.step({ ...idle, throttle: 1 });
    peak = Math.max(peak, k.body.speed);
  }
  assert.ok(peak > 3 && peak <= tuning.topSpeed);
  assert.equal(tuning.steering, 0.042);
  assert.equal(tuning.driftGrip, 0.035);
  s.destroy();
});
test("entire grid sits on the flat straight and wall sections share flush endpoints", () => {
  for (let i = 0; i < 8; i++) {
    const p = gridPosition(i),
      n = nearest(p);
    assert.ok(p.x > 1100 && p.x < 1530);
    assert.ok(Math.abs(n.point.y - 1330) < 0.01);
  }
  for (const side of [-1, 1])
    for (let i = 0; i < points.length; i++) {
      const a = wallVertices(i, side),
        b = wallVertices((i + 1) % points.length, side);
      assert.deepEqual(a[1], b[0]);
      assert.deepEqual(a[2], b[3]);
    }
});

test("draft boosts acceleration only behind a moving aligned kart on the same road", () => {
  const s = new Simulation(),
    k = s.karts[0],
    leader = s.karts[1];
  const setup = () => {
    for (const other of s.karts.slice(2))
      Matter.Body.setPosition(other.body, { x: 0, y: 0 });
    Matter.Body.setPosition(k.body, { x: 1400, y: 1330 });
    Matter.Body.setPosition(leader.body, { x: 1460, y: 1330 });
    for (const kart of [k, leader]) {
      Matter.Body.setAngle(kart.body, 0);
      Matter.Body.setVelocity(kart.body, { x: 3, y: 0 });
    }
  };
  setup();
  assert.ok(s.draftStrength(k) > 0.7);
  s.step({ ...idle, throttle: 1 });
  const boosted = k.body.velocity.x;
  setup();
  Matter.Body.setPosition(leader.body, { x: 1460, y: 1370 });
  assert.equal(s.draftStrength(k), 0);
  s.step({ ...idle, throttle: 1 });
  assert.ok(boosted > k.body.velocity.x);
  setup();
  Matter.Body.setVelocity(leader.body, { x: 0, y: 0 });
  assert.equal(s.draftStrength(k), 0);
  setup();
  Matter.Body.setAngle(leader.body, Math.PI);
  assert.equal(s.draftStrength(k), 0);
  setup();
  leader.resetRemaining = 1;
  assert.equal(s.draftStrength(k), 0);
  s.destroy();
});
test("lap timing requires the forward finish-line crossing and includes reset delay", () => {
  const s = new Simulation(),
    k = s.karts[0];
  k.nextGate = 0;
  const line = gatePosition(0);
  Matter.Body.setPosition(k.body, { x: line.x - 40, y: line.y });
  s.step(idle);
  assert.equal(k.lap, 0, "being near the line is not finishing");
  s.resetKart(k);
  for (let i = 0; i < 90; i++) s.step(idle);
  Matter.Body.setPosition(k.body, { x: line.x + 1, y: line.y });
  k.previousPosition = { x: line.x - 1, y: line.y };
  s.step(idle);
  assert.equal(k.lap, 1);
  assert.ok(k.lapTimes[0] >= 1.5);
  const lapEnd = k.lapStartedAt;
  s.step(idle);
  assert.equal(k.lapTimes.length, 1);
  assert.ok(s.time > lapEnd);
  s.destroy();
});
test("a stopped kart can steer off a wall under throttle without stationary free rotation", () => {
  const s = new Simulation(),
    k = s.karts[0];
  Matter.Body.setPosition(k.body, { x: 1500, y: 1410 });
  s.step({ ...idle, throttle: 1, steer: -1 });
  assert.ok(k.body.angularVelocity < -0.005);
  Matter.Body.setPosition(k.body, { x: 1500, y: 1330 });
  Matter.Body.setVelocity(k.body, { x: 0, y: 0 });
  Matter.Body.setAngularVelocity(k.body, 0);
  s.step({ ...idle, steer: 1 });
  assert.equal(k.body.angularVelocity, 0);
  s.destroy();
});
test("a boost pad pushes a kart past its normal top speed for about a second", () => {
  const track = tracks.foundry,
    s = new Simulation(1, new Set([0]), track),
    k = s.karts[0],
    pad = track.pads[0];
  // Line up 150 px before the first pad at 80 km/h (HUD km/h = speed x 13).
  const start = {
    x: pad.x - Math.cos(pad.angle) * 150,
    y: pad.y - Math.sin(pad.angle) * 150,
  };
  Matter.Body.setPosition(k.body, start);
  Matter.Body.setAngle(k.body, pad.angle);
  Matter.Body.setVelocity(k.body, {
    x: Math.cos(pad.angle) * (80 / 13),
    y: Math.sin(pad.angle) * (80 / 13),
  });
  s.locate(k);
  let peak = 0,
    boosted = 0;
  for (let i = 0; i < 90; i++) {
    s.step({ ...idle, throttle: 1 });
    peak = Math.max(peak, k.body.speed);
    if (k.boost > 0) boosted++;
  }
  assert.ok(boosted >= 55 && boosted <= 70, `boosted for ${boosted} steps`);
  assert.ok(peak * 13 > 92, `peak ${peak * 13} km/h`);
  assert.ok(peak <= tuning.topSpeed * BOOST.speedCap);
  s.destroy();
});
test("normal steering responds immediately at speed while deliberate drift still eases in", () => {
  function firstTurn(speed, drift) {
    const s = new Simulation(1, new Set([0]), tracks.foundry);
    const { body } = s.karts[0];
    Matter.Body.setPosition(body, { x: 1120, y: 1290 });
    Matter.Body.setVelocity(body, { x: speed / 13, y: 0 });
    s.step({ throttle: 1, steer: 1, drift });
    const turning = body.angularVelocity;
    s.step(idle);
    const released = body.angularVelocity;
    s.destroy();
    return { turning, released };
  }
  const cruising = firstTurn(67, false);
  assert.ok(cruising.turning > 0.03);
  assert.equal(firstTurn(90, false).turning, cruising.turning);
  assert.ok(cruising.released < cruising.turning * 0.22);
  const drifting = firstTurn(90, true);
  assert.ok(drifting.turning > 0.006 && drifting.turning < 0.012);
});

test("fast turns can saturate the tyres, and lifting or countersteering catches the slide", () => {
  function turn({ steer = 1, boost = 0, recover = null } = {}) {
    const s = new Simulation(1, new Set([0]), tracks.foundry, LAPS);
    const k = s.karts[0];
    Matter.Body.setPosition(k.body, { x: 1120, y: 1290 });
    Matter.Body.setVelocity(k.body, { x: (boost ? 92 : 80) / 13, y: 0 });
    k.gear = boost ? 6 : 5;
    k.boost = boost;
    for (let i = 0; i < 22; i++) s.step({ ...idle, throttle: 1, steer });
    const slip = tyreSlip(k.body);
    assert.equal(k.driftCharge, 0);
    if (!boost) assert.equal(k.boost, 0);
    if (recover)
      for (let i = 0; i < 12; i++) s.step(recover(i));
    const after = tyreSlip(k.body), excess = tyreGripExcess(k);
    s.destroy();
    return { slip, after, excess };
  }
  const held = turn({ recover: () => ({ ...idle, throttle: 1, steer: 1 }) });
  const lifted = turn({ recover: () => ({ ...idle, steer: 1 }) });
  assert.ok(held.slip > turn({ steer: 0.7 }).slip + 0.04);
  assert.ok(held.excess > 0.01, "holding full throttle keeps the tyres saturated");
  assert.equal(lifted.excess, 0, "lifting restores traction with full steering held");
  const caught = turn({
    boost: 0.8,
    recover: (i) => ({ ...idle, steer: i < 5 ? -0.65 : 0 }),
  });
  assert.ok(caught.after < caught.slip / 2);
});

test("holding a hard turn at speed loads the tyres until the rear steps out; slow turns never do", () => {
  // Walls are taken away and the kart is held in place, so only its speed
  // and spin matter.
  function hold(kmh, steer, loadGrip = tuning.loadGrip, throttle = 1) {
    const saved = tuning.loadGrip;
    tuning.loadGrip = loadGrip;
    const s = new Simulation(1, new Set([0]), tracks.foundry, LAPS);
    const k = s.karts[0];
    for (const body of Matter.Composite.allBodies(s.engine.world))
      if (body.label === "wall") Matter.Composite.remove(s.engine.world, body);
    const start = { ...k.body.position };
    const slip = [];
    let load = 0;
    for (let i = 1; i <= 90; i++) {
      Matter.Body.setPosition(k.body, start);
      if (i === 1) {
        Matter.Body.setVelocity(k.body, { x: kmh / 13, y: 0 });
        k.gear = kmh > 86 ? 6 : kmh > 76 ? 5 : kmh > 62 ? 4 : 3;
      }
      s.step({ ...idle, throttle, steer });
      if (i % 15 === 0) slip.push(tyreSlip(k.body));
      load = Math.max(load, k.tyreLoad);
    }
    s.destroy();
    tuning.loadGrip = saved;
    return { slip, load, most: Math.max(...slip) };
  }
  // Flat out (the last few km/h): a hard turn held near the limit loads the
  // tyres and the rear comes round within a second. Below that a hard turn
  // scrubs off speed before the tyres load.
  const loaded = hold(92, 0.7),
    fresh = hold(92, 0.7, 0);
  assert.ok(loaded.slip[0] < 0.16, "the first moment still grips");
  assert.ok(loaded.most > 0.3, "within a second the rear has come round");
  assert.ok(fresh.most < 0.16, "without tyre load the same turn holds");
  assert.ok(hold(92, 0.5).most < 0.16, "a gentler line can be held");
  assert.equal(hold(48, 1, tuning.loadGrip, 0.2).load, 0, "slow corners never load the tyres");
});

test("gearbox: the automatic runs up through six gears, manual waits to change down and engine braking swings the rear", () => {
  // The kart is held in place on a wall-free copy of the track and pointed
  // along x, so only its speed and spin matter.
  function drive(input, { kmh = 0, gear = 1, steps = 60 } = {}) {
    const s = new Simulation(1, new Set([0]), tracks.foundry, LAPS);
    const k = s.karts[0];
    for (const body of Matter.Composite.allBodies(s.engine.world))
      if (body.label === "wall") Matter.Composite.remove(s.engine.world, body);
    const start = { ...k.body.position };
    Matter.Body.setAngle(k.body, 0);
    Matter.Body.setVelocity(k.body, { x: kmh / 13, y: 0 });
    k.gear = gear;
    const gears = new Set(), log = [];
    for (let i = 1; i <= steps; i++) {
      Matter.Body.setPosition(k.body, start);
      if (!input(i).steer) {
        Matter.Body.setAngle(k.body, 0);
        Matter.Body.setAngularVelocity(k.body, 0);
        Matter.Body.setVelocity(k.body, { x: k.body.velocity.x, y: 0 });
      }
      s.step({ ...idle, ...input(i) });
      gears.add(k.gear);
      log.push({ kmh: k.body.speed * 13, gear: k.gear, angle: k.body.angle });
    }
    s.destroy();
    return { gears, log, last: log.at(-1) };
  }
  const flatOut = () => ({ throttle: 1 });
  const auto = drive(flatOut, { steps: 60 * 8 });
  assert.deepEqual([...auto.gears], [1, 2, 3, 4, 5, 6]);
  const cruise = auto.log.findIndex((p) => p.kmh >= 85) / 60;
  assert.ok(cruise > 3.8 && cruise < 4.8, `85 km/h after ${cruise.toFixed(2)} s`);
  // Fifth comes in near 76 km/h; sixth only for the last few km/h.
  const fifth = auto.log.find((p) => p.gear === 5),
    sixth = auto.log.find((p) => p.gear === 6);
  assert.ok(fifth.kmh > 74.5 && fifth.kmh < 77, `fifth at ${fifth.kmh.toFixed(1)} km/h`);
  assert.ok(sixth.kmh > 85 && sixth.kmh < 87, `sixth at ${sixth.kmh.toFixed(1)} km/h`);
  // Back on the throttle at 66 km/h in fifth (out of a bend), the
  // automatic kicks down to fourth; coasting, it stays in fifth.
  assert.equal(drive(flatOut, { kmh: 66, gear: 5, steps: 2 }).last.gear, 4);
  assert.equal(drive(() => ({ throttle: 0 }), { kmh: 66, gear: 5, steps: 2 }).last.gear, 5);
  // Stopped dead in fourth (after a crash), the automatic drops to first.
  const crashed = drive(flatOut, { kmh: 1, gear: 4, steps: 30 });
  assert.equal(crashed.log[20].gear, 1);
  // Held in second, the engine stops at second's limit.
  const second = drive(() => ({ throttle: 1, gear: 2 }), { steps: 60 * 4 });
  assert.ok(second.last.gear === 2 && second.last.kmh < GEARBOX.redline[1] + 1);
  // Changing down from 95 km/h into third waits until third can take it
  // (past its limit, up to tuning.overRev).
  const down = drive(() => ({ throttle: 0, gear: 3 }), { kmh: 95, gear: 6, steps: 90 });
  for (const p of down.log)
    if (p.gear === 3) assert.ok(p.kmh <= GEARBOX.redline[2] * tuning.overRev + 0.5);
  assert.equal(down.last.gear, 3);
  // Off the throttle into a bend, a low gear swings the kart round further.
  const bend = (gear) =>
    drive(() => ({ throttle: 0, steer: 1, gear }), { kmh: 95, gear: 6, steps: 30 }).last.angle;
  assert.ok(bend(3) > bend(6) + 0.1, `${bend(3).toFixed(2)} vs ${bend(6).toFixed(2)} rad`);
});

test("gearbox: a manual change up as the lights flash is clean, and a change down may go past the limit", () => {
  const s = new Simulation(1, new Set([0]), tracks.foundry, LAPS);
  const k = s.karts[0];
  Matter.Body.setAngle(k.body, 0);
  // Third at 95% of its limit: a change up to fourth has no dip.
  Matter.Body.setVelocity(k.body, { x: (GEARBOX.redline[2] * 0.95) / 13, y: 0 });
  k.gear = 3;
  s.step({ ...idle, throttle: 1, gear: 4 });
  assert.equal(k.gear, 4);
  assert.equal(k.shifting, 0);
  // From 70% it dips as usual, and so does the automatic.
  Matter.Body.setVelocity(k.body, { x: (GEARBOX.redline[2] * 0.7) / 13, y: 0 });
  k.gear = 3;
  s.step({ ...idle, throttle: 1, gear: 4 });
  assert.ok(k.shifting > 0);
  // Fifth at 70 km/h into fourth (80): in at once, below tuning.overRev.
  Matter.Body.setVelocity(k.body, { x: 70 / 13, y: 0 });
  k.gear = 5;
  k.shifting = 0;
  s.step({ ...idle, gear: 4 });
  assert.equal(k.gear, 4);
  // Fourth at 82 km/h into third (64): 1.28 of its limit is too far.
  Matter.Body.setVelocity(k.body, { x: 82 / 13, y: 0 });
  k.shifting = 0;
  s.step({ ...idle, gear: 3 });
  assert.equal(k.gear, 4);
  s.destroy();
});

test("revving on the grid: revs climb, fall and bounce off the limiter; the sweet spot at GO gives a boost", () => {
  const s = new Simulation(2, new Set([0]), tracks.foundry, LAPS);
  const [k] = s.karts;
  const start = { ...k.body.position };
  const rev = (throttle, seconds) => {
    for (let i = 0; i < seconds * 60; i++) s.grid({ ...idle, throttle });
  };
  rev(1, 0.3);
  assert.ok(k.gridRevs > 0.45 && k.gridRevs < 0.55, `revs ${k.gridRevs}`);
  rev(0, 0.2);
  assert.ok(k.gridRevs < 0.35);
  rev(1, 2);
  assert.ok(k.gridRevs >= GRID.bounce && k.gridRevs < 1, "held flat out it sits on the limiter");
  assert.deepEqual(k.body.position, start, "the kart stays on the grid");
  s.launch();
  assert.equal(k.boost, 0, "on the limiter at GO: a normal start");
  rev(0, 2);
  rev(1, 0.42);
  assert.ok(k.gridRevs >= GRID.sweet[0] && k.gridRevs <= GRID.sweet[1]);
  s.launch();
  assert.equal(k.boost, GRID.boost);
  assert.equal(k.gridRevs, 0);
  s.destroy();
});

test("holding a slide charges a drift boost that fires on release", () => {
  const s = new Simulation(1),
    k = s.karts[0];
  Matter.Composite.remove(
    s.engine.world,
    s.engine.world.bodies.filter((b) => b !== k.body),
  );
  // Slide in place on the straight so the kart never leaves the road.
  const slide = (steps, input) => {
    for (let i = 0; i < steps; i++) {
      Matter.Body.setPosition(k.body, { x: 1500, y: 1330 });
      if (k.body.speed < 6)
        Matter.Body.setVelocity(k.body, {
          x: Math.cos(k.body.angle) * 6,
          y: Math.sin(k.body.angle) * 6,
        });
      s.step(input);
    }
  };
  const drifting = { throttle: 1, steer: 1, drift: true },
    release = { throttle: 1, steer: 0, drift: false };
  // A short slide earns nothing.
  slide(20, drifting);
  assert.equal(driftLevel(k), 0);
  slide(1, release);
  assert.equal(k.boost, 0);
  // A long slide reaches level 2 and releases the big boost.
  slide(70, drifting);
  assert.equal(driftLevel(k), 2);
  slide(1, release);
  assert.equal(k.driftCharge, 0);
  assert.ok(k.boost > BOOST.driftBoost[1] - 0.05);
  // Weaving left and right never builds a charge, however long it lasts.
  slide(60, release);
  for (let i = 0; i < 8; i++)
    slide(20, { throttle: 1, steer: i % 2 ? 1 : -1, drift: true });
  assert.equal(driftLevel(k), 0);
  slide(1, release);
  assert.equal(k.boost, 0);
  // Straight-line drifting with no steering does not charge.
  slide(60, release);
  slide(100, { throttle: 1, steer: 0, drift: true });
  assert.equal(k.driftCharge, 0);
  s.destroy();
});
test("easy mode: walls stand at the road edge, guard rails steer a kart that never does, at full speed", () => {
  for (const track of Object.values(tracks)) {
    // The rail's inner face is the edge of the road, not beyond the sand.
    const face = track.wallVertices(0, 1, 0)[0],
      normal = track.wallVertices(0, 1)[0];
    assert.ok(Math.abs(track.nearest(face).distance - track.ROAD / 2) < 0.5);
    assert.ok(track.nearest(normal).distance > track.ROAD / 2 + 20);
    // No boost pads here, so the speed is the engine alone.
    const s = new Simulation(
        1,
        new Set([0]),
        { ...track, pads: [] },
        3,
        false,
        true,
      ),
      k = s.karts[0];
    let top = 0,
      outside = -Infinity;
    for (let i = 0; i < 60 * 60; i++) {
      s.step({ throttle: 1, steer: 0, drift: false });
      top = Math.max(top, k.body.speed * 13);
      outside = Math.max(outside, k.near.distance - track.ROAD / 2);
    }
    assert.ok(outside < 0, `${track.id}: the kart never leaves the road`);
    assert.ok(k.gates >= 24, `${track.id}: holding the throttle laps the track`);
    assert.ok(top > 80, `${track.id}: top speed ${top}`);
    s.destroy();
  }
  // Without easy mode the same kart ends up in the sand.
  const s = new Simulation(1, new Set([0]), tracks.foundry, 3),
    k = s.karts[0];
  let outside = -Infinity;
  for (let i = 0; i < 60 * 20; i++) {
    s.step({ throttle: 1, steer: 0, drift: false });
    outside = Math.max(outside, k.near.distance - tracks.foundry.ROAD / 2);
  }
  assert.ok(outside > 0);
  s.destroy();
});

test("both runoff strips count a forward lap only after the ordered gates", () => {
  for (const track of Object.values(tracks)) {
    for (const side of [-1, 1]) {
      const sim = new Simulation(1, new Set([0]), track);
      const kart = sim.karts[0];
      const { x, y } = track.START;
      const cross = (offset, direction = 1) => {
        const crossingY = y + side * (track.ROAD / 2 + offset);
        kart.previousPosition = { x: x - direction, y: crossingY };
        Matter.Body.setPosition(kart.body, { x: x + direction, y: crossingY });
        sim.step(idle);
      };
      cross(10);
      assert.equal(kart.lap, 0);
      kart.nextGate = 0;
      cross(10, -1);
      cross(100);
      assert.equal(kart.lap, 0);
      cross(10);
      assert.equal(kart.lap, 1, track.id);
      sim.destroy();
    }
  }
});

test("guardrails: clear of the rails a car drives exactly as it does without them", () => {
  // Down the start straight and into a slide, with automatic and manual gears.
  const drive = (easy, gear) => {
    const s = new Simulation(1, new Set([0]), tracks.foundry, 3, false, easy),
      k = s.karts[0],
      log = [];
    Matter.Body.setPosition(k.body, { x: 1120, y: 1290 });
    Matter.Body.setAngle(k.body, 0);
    Matter.Body.setVelocity(k.body, { x: 85 / 13, y: 0 });
    k.gear = 5;
    let slid = 0;
    for (let i = 0; i < 30; i++) {
      const steer = i < 14 ? 1 : i < 22 ? -1 : 0;
      s.step({ throttle: i < 22 ? 1 : 0, steer, drift: false, gear });
      slid = Math.max(slid, tyreGripExcess(k));
      const { position, velocity, angle } = k.body;
      log.push([position.x, position.y, velocity.x, velocity.y, angle, k.gear, k.tyreLoad]);
    }
    s.destroy();
    return { log, slid };
  };
  for (const gear of [0, 4]) {
    const rails = drive(true, gear);
    assert.ok(rails.slid > 0, "the tyres let go");
    assert.deepEqual(rails, drive(false, gear));
  }
});

test("guardrails use the same full-throttle power curve as standard driving", () => {
  const peak = (easy) => {
    const sim = new Simulation(1, new Set([0]), tracks.foundry, 3, false, easy);
    const kart = sim.karts[0];
    for (let i = 0; i < 600; i++) {
      Matter.Body.setPosition(kart.body, tracks.foundry.START);
      sim.step({ ...idle, throttle: 1 });
    }
    const speed = kart.body.speed;
    sim.destroy();
    return speed;
  };
  assert.equal(peak(true), peak(false));
});
