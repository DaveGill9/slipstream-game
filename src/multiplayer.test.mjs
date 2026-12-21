import { test } from "node:test";
import assert from "node:assert/strict";
import Matter from "matter-js";
import { WebSocket } from "ws";
import { Room } from "../server/rooms.mjs";
import { startServer } from "../server/index.mjs";
import { INTRO, COUNTDOWN, Simulation, tyreSlip } from "./simulation.ts";
import { DEFAULT_CAR } from "./cars.ts";
/** Ticks from the start of a race until the karts can drive. */
const START = (INTRO + COUNTDOWN) * 60;
function setup() {
  const room = new Room("ABC123");
  const a = room.join("Dave", null, () => {}),
    b = room.join("Friend", null, () => {});
  return { room, a, b };
}
function start(room, a, b) {
  room.message(a, { type: "ready", ready: true });
  room.message(b, { type: "ready", ready: true });
  room.message(a, { type: "start" });
  for (let i = 0; i < START; i++) room.tick();
}
test("rooms require two ready players and host permission; inputs control distinct karts", () => {
  const { room, a, b } = setup();
  assert.throws(() => room.message(b, { type: "start" }), /host/);
  assert.throws(() => room.message(a, { type: "start" }), /ready/);
  assert.throws(
    () => room.message(b, { type: "track", track: "overpass" }),
    /host/,
  );
  room.message(a, { type: "track", track: "nowhere" });
  assert.equal(room.snapshot().track, "foundry");
  room.message(a, { type: "track", track: "overpass" });
  assert.equal(room.snapshot().track, "overpass");
  assert.throws(() => room.message(b, { type: "laps", laps: 3 }), /host/);
  for (const bad of [0, 11, 2.5, "4"])
    room.message(a, { type: "laps", laps: bad });
  assert.equal(room.snapshot().laps, 6);
  room.message(a, { type: "laps", laps: 3 });
  assert.equal(room.snapshot().laps, 3);
  start(room, a, b);
  assert.equal(room.sim.track.id, "overpass");
  assert.equal(room.sim.laps, 3);
  assert.equal(room.phase, "racing");
  assert.equal(room.sim.karts.length, 2);
  const before = room.sim.karts.map((k) => k.body.position.x);
  for (let i = 0; i < 60; i++) {
    room.message(a, { type: "input", seq: i, throttle: 1, steer: 0 });
    room.message(b, { type: "input", seq: i, throttle: -0.65, steer: 0 });
    room.tick();
  }
  assert.ok(room.sim.karts[0].body.position.x > before[0] + 50);
  assert.ok(room.sim.karts[1].body.position.x < before[1] - 20);
  assert.equal(room.sim.humans.size, 2);
  room.destroy();
});
test("on the grid the server revs each kart from its throttle, ignores resets and judges the launch", () => {
  const { room, a, b } = setup();
  room.message(a, { type: "ready", ready: true });
  room.message(b, { type: "ready", ready: true });
  room.message(a, { type: "start" });
  for (let i = 0; i < START - 60; i++) room.tick();
  const [ka, kb] = room.sim.karts;
  const start = { ...ka.body.position };
  for (let i = 1; i <= 25; i++) {
    room.message(a, { type: "input", seq: i, throttle: 1, steer: 0, reset: i === 1 });
    room.tick();
  }
  const snap = room.snapshot();
  assert.ok(snap.karts[ka.id].gridRevs > 0.6, "revving is heard by everyone");
  assert.equal(snap.karts[ka.id].input.throttle, 1);
  assert.equal(snap.karts[kb.id].gridRevs, 0);
  assert.equal(ka.resetCount, 0, "no resets on the grid");
  assert.deepEqual(ka.body.position, start);
  // Lift so the revs sit in the sweet spot at GO.
  for (let i = 26; i <= 60 && room.phase === "countdown"; i++) {
    const throttle = ka.gridRevs < 0.7 ? 1 : 0;
    room.message(a, { type: "input", seq: i, throttle, steer: 0 });
    room.tick();
  }
  assert.equal(room.phase, "racing");
  assert.ok(ka.boost > 0, "a launch in the sweet spot boosts");
  assert.equal(kb.boost, 0);
  room.destroy();
});
test("server snapshot replay preserves steering momentum through an oversteer recovery", () => {
  const { room, a, b } = setup();
  start(room, a, b);
  const serverKart = room.sim.karts[0];
  Matter.Body.setPosition(serverKart.body, { x: 1120, y: 1290 });
  Matter.Body.setVelocity(serverKart.body, { x: 92 / 13, y: 0 });
  serverKart.gear = 5;
  serverKart.boost = 0.8;
  for (let i = 1; i <= 22; i++) {
    room.message(a, { type: "input", seq: i, throttle: 1, steer: 1 });
    room.tick();
  }

  const snapshot = room.snapshot();
  const replay = new Simulation(2, new Set([0, 1]), room.sim.track, snapshot.laps, true);
  try {
    assert.ok(tyreSlip(serverKart.body) > 0.17, "the replay must start mid-slide");
    assert.ok(snapshot.karts[0].angular > 0.02, "the kart must still be turning");
    replay.time = snapshot.time;
    for (const remote of snapshot.karts) {
      const k = replay.karts[remote.id];
      Matter.Body.setPosition(k.body, { x: remote.x, y: remote.y });
      Matter.Body.setVelocity(k.body, { x: remote.vx, y: remote.vy });
      Matter.Body.setAngle(k.body, remote.angle);
      Matter.Body.setAngularVelocity(k.body, remote.angular);
      k.previousPosition = { ...k.body.position };
      for (const key of ["grip", "segment", "boost", "driftCharge", "driftDir", "railTurn", "tyreLoad", "gear", "shifting"])
        k[key] = remote[key];
    }
    const idle = { throttle: 0, steer: 0, drift: false };
    // 16 steps: past that the kart reaches a wall, which the rounded
    // snapshot cannot replay exactly.
    for (let i = 1; i <= 16; i++) {
      const input = { ...idle, steer: i <= 5 ? 0 : i <= 10 ? -0.65 : 0 };
      room.message(a, { type: "input", seq: 22 + i, ...input });
      room.tick();
      replay.step(input, new Map([[0, input], [1, idle]]));
      const predicted = replay.karts[0].body, authoritative = serverKart.body;
      assert.ok(Math.abs(predicted.angularVelocity - authoritative.angularVelocity) < 0.0001);
      assert.ok(Math.abs(predicted.angle - authoritative.angle) < 0.001);
      assert.ok(Math.hypot(
        predicted.position.x - authoritative.position.x,
        predicted.position.y - authoritative.position.y,
      ) < 0.1);
    }
  } finally {
    replay.destroy();
    room.destroy();
  }
});
test("stale controls stop, forged state is ignored, and reconnect tokens keep the correct seat", () => {
  const { room, a, b } = setup();
  start(room, a, b);
  room.message(a, { type: "input", seq: 1, throttle: 99, steer: -99 });
  assert.equal(a.input.throttle, 1);
  assert.equal(a.input.steer, -1);
  room.message(a, { type: "input", seq: 0, throttle: -1, steer: 1 });
  assert.equal(a.seq, 1);
  room.message(a, { type: "finish", time: 1 });
  assert.equal(room.sim.karts[0].finish, 0);
  for (let i = 0; i < 40; i++) room.tick();
  assert.equal(room.sim.karts[0].input.throttle, 0);
  room.disconnect(a);
  assert.equal(room.hostId, b.id);
  assert.equal(a.input.throttle, 0);
  assert.throws(() => room.join("Intruder", "wrong", () => {}), /racing/);
  const back = room.join("Dave", a.token, () => {});
  assert.equal(back.id, a.id);
  assert.equal(back.kart, 0);
  assert.throws(
    () => room.join("Other tab", a.token, () => {}),
    /already connected/,
  );
  room.destroy();
});
test("server orders podium by finish times, marks timeouts DNF and rematches in the same room", () => {
  const { room, a, b } = setup();
  start(room, a, b);
  room.sim.karts[1].finish = 10;
  room.sim.karts[0].finish = 12;
  room.tick();
  assert.equal(room.phase, "podium");
  assert.deepEqual(room.snapshot().order, [1, 0]);
  // 10 points for the win, 9 for second.
  assert.deepEqual([a.points, b.points], [9, 10]);
  assert.equal(room.snapshot().results.fastestLap, null);
  room.message(b, { type: "rematch" });
  assert.equal(room.phase, "lobby");
  room.message(a, { type: "rematch" });
  assert.equal(room.phase, "lobby");
  assert.ok(room.members.every((m) => !m.ready));
  start(room, a, b);
  room.sim.karts[0].finish = 1;
  room.sim.karts[0].lapTimes = [31, 30];
  room.sim.karts[1].lapTimes = [29.5];
  room.tick();
  room.sim.time = room.endAt;
  room.tick();
  assert.equal(room.phase, "podium");
  assert.equal(b.dnf, true);
  // Points carry over. a wins (+10); b did not finish, so scores nothing
  // for the place but still takes the fastest-lap point.
  assert.deepEqual([a.points, b.points], [19, 11]);
  const { results } = room.snapshot();
  assert.deepEqual(results.fastestLap, { kart: 1, time: 29.5 });
  assert.equal(results.final, false);
  assert.deepEqual(
    results.rows.map((r) => [r.name, r.points, r.total]),
    [
      [a.name, 10, 19],
      [b.name, 1, 11],
    ],
  );
  room.destroy();
});
test("a cup ends after its last race, names a champion and then starts again from zero", () => {
  const { room, a, b } = setup();
  assert.throws(() => room.message(b, { type: "series", series: 3 }), /host/);
  room.message(a, { type: "series", series: 4 });
  assert.equal(room.series, 0);
  a.points = 7;
  room.message(a, { type: "series", series: 3 });
  assert.deepEqual([room.series, room.round, a.points], [3, 0, 0]);
  for (let race = 1; race <= 3; race++) {
    start(room, a, b);
    // b wins the first race, a the next two.
    room.sim.karts[race === 1 ? 1 : 0].finish = 10;
    room.sim.karts[race === 1 ? 0 : 1].finish = 12;
    room.tick();
    const { results } = room.snapshot();
    assert.deepEqual(
      [results.round, results.series, results.final],
      [race, 3, race === 3],
    );
    if (race < 3) room.message(a, { type: "rematch" });
  }
  assert.deepEqual([a.points, b.points], [29, 28]);
  assert.equal(room.snapshot().champion, a.name);
  room.message(b, { type: "rematch" });
  assert.deepEqual([room.round, a.points, b.points], [0, 0, 0]);
  assert.equal(room.snapshot().champion, a.name);
  room.destroy();
});
test("between the races of a cup everyone readies up on the podium and the next race starts by itself", () => {
  const { room, a, b } = setup();
  const c = room.join("Third", null, () => {});
  room.message(a, { type: "series", series: 3 });
  room.message(c, { type: "ready", ready: true });
  start(room, a, b);
  const finish = () => {
    room.sim.karts.forEach((k, i) => (k.finish = 10 + i));
    room.tick();
  };
  finish();
  assert.equal(room.phase, "podium");
  // Being ready in the lobby does not count as ready for the next race.
  assert.ok(room.members.every((m) => !m.ready));
  // The host can line up a different track for the next race.
  assert.throws(
    () => room.message(b, { type: "track", track: "overpass" }),
    /host/,
  );
  room.message(a, { type: "track", track: "overpass" });
  room.message(a, { type: "ready", ready: true });
  room.message(b, { type: "ready", ready: true });
  assert.equal(room.phase, "podium");
  const race = room.raceId;
  // The last racer leaving does not strand the two who are ready.
  room.disconnect(c);
  assert.equal(room.phase, "countdown");
  assert.equal(room.raceId, race + 1);
  assert.equal(room.sim.track.id, "overpass");
  assert.equal(room.sim.karts.length, 2);
  assert.deepEqual([a.points, b.points], [10, 9]);
  for (let i = 0; i < START; i++) room.tick();
  finish();
  room.message(a, { type: "ready", ready: true });
  room.message(b, { type: "ready", ready: true });
  for (let i = 0; i < START; i++) room.tick();
  finish();
  // After the last race there is no next race to ready up for.
  assert.equal(room.snapshot().results.final, true);
  room.message(a, { type: "ready", ready: true });
  room.message(b, { type: "ready", ready: true });
  assert.equal(room.phase, "podium");
  // In free play the podium still leads back to the lobby.
  room.message(a, { type: "rematch" });
  room.message(a, { type: "series", series: 0 });
  start(room, a, b);
  finish();
  room.message(a, { type: "ready", ready: true });
  room.message(b, { type: "ready", ready: true });
  assert.equal(room.phase, "podium");
  room.destroy();
});
test("room isolation, capacity, reset penalty and disconnect expiry", () => {
  const { room, a, b } = setup();
  const other = new Room("ZZZZZZ");
  other.join("Other", null, () => {});
  for (let i = 2; i < 10; i++) room.join("R" + i, null, () => {});
  assert.throws(() => room.join("Eleventh", null, () => {}), /full/);
  for (const m of room.members) room.message(m, { type: "ready", ready: true });
  room.message(a, { type: "start" });
  for (let i = 0; i < START; i++) room.tick();
  room.message(a, {
    type: "input",
    seq: 0,
    throttle: 0,
    steer: 0,
    reset: true,
  });
  assert.equal(room.sim.karts[0].resetRemaining, 1.5);
  assert.equal(other.phase, "lobby");
  room.disconnect(b);
  for (let i = 0; i < 1801; i++) room.tick();
  assert.equal(b.dnf, true);
  assert.throws(() => room.join("Friend", b.token, () => {}), /expired/);
  room.destroy();
  other.destroy();
});
test("two real WebSocket clients join, ready and receive the same countdown", async () => {
  const server = startServer({ port: 0 });
  const address = await server.ready;
  const sockets = [];
  const connect = () =>
    new Promise((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${address.port}/race`);
      sockets.push(ws);
      ws.once("open", () => resolve(ws));
      ws.once("error", reject);
    });
  const wait = (ws, predicate) =>
    new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        ws.off("message", listener);
        reject(Error("Timed out waiting for server"));
      }, 5000);
      const listener = (raw) => {
        const data = JSON.parse(raw);
        if (predicate(data)) {
          clearTimeout(timeout);
          ws.off("message", listener);
          resolve(data);
        }
      };
      ws.on("message", listener);
    });
  try {
    const a = await connect(),
      b = await connect();
    let welcome = wait(a, (d) => d.type === "welcome");
    a.send(JSON.stringify({ type: "create", name: "Dave" }));
    const joined = await welcome;
    welcome = wait(b, (d) => d.type === "welcome");
    b.send(JSON.stringify({ type: "join", code: joined.code, name: "Friend" }));
    await welcome;
    a.send(JSON.stringify({ type: "ready", ready: true }));
    const ready = wait(
      a,
      (d) =>
        d.type === "state" &&
        d.members.length === 2 &&
        d.members.every((m) => m.ready),
    );
    b.send(JSON.stringify({ type: "ready", ready: true }));
    await ready;
    const sa = wait(a, (d) => d.type === "state" && d.phase === "countdown"),
      sb = wait(b, (d) => d.type === "state" && d.phase === "countdown");
    a.send(JSON.stringify({ type: "start" }));
    const [x, y] = await Promise.all([sa, sb]);
    assert.equal(x.raceId, y.raceId);
    assert.equal(x.code, y.code);
    assert.deepEqual(x.karts, y.karts);
  } finally {
    for (const ws of sockets) ws.terminate();
    await server.close();
  }
});
test("easy mode is the host's choice in the lobby; every race opens with the flyover and a six second countdown", () => {
  const { room, a, b } = setup();
  assert.equal(room.snapshot().easy, false);
  assert.throws(() => room.message(b, { type: "easy", easy: true }), /host/);
  room.message(a, { type: "easy", easy: true });
  assert.equal(room.snapshot().easy, true);
  room.message(a, { type: "ready", ready: true });
  room.message(b, { type: "ready", ready: true });
  room.message(a, { type: "start" });
  assert.equal(room.countdown, INTRO + COUNTDOWN);
  assert.equal(COUNTDOWN, 6);
  assert.equal(room.sim.easy, true);
  for (let i = 0; i < (INTRO + COUNTDOWN) * 60 - 10; i++) room.tick();
  assert.equal(room.phase, "countdown");
  for (let i = 0; i < 20; i++) room.tick();
  assert.equal(room.phase, "racing");
  // Not while a race is on.
  room.message(a, { type: "easy", easy: false });
  assert.equal(room.easy, true);
  assert.equal(typeof room.snapshot().karts[0].railTurn, "number");
  room.destroy();
});
test("each racer brings a car; name and car can change in the lobby only", () => {
  const room = new Room("CARS01");
  const a = room.join("Dave", null, () => {}, {
      colour: 3,
      trim: 4,
      body: 1,
      stripes: 2,
    }),
    b = room.join("Friend", null, () => {}, { colour: 99, trim: -1, body: "x" });
  const cars = () => room.snapshot().members.map((m) => m.car);
  assert.deepEqual(cars()[0], { colour: 3, trim: 4, body: 1, stripes: 2 });
  // Anything out of range falls back to the default car.
  assert.deepEqual(cars()[1], DEFAULT_CAR);
  // Two racers may pick the same colour.
  room.message(b, { type: "profile", name: "Pal<>!", car: { ...cars()[0] } });
  assert.equal(room.snapshot().members[1].name, "Pal");
  assert.deepEqual(cars()[1], cars()[0]);
  room.message(a, { type: "ready", ready: true });
  room.message(b, { type: "ready", ready: true });
  room.message(a, { type: "start" });
  room.message(a, { type: "profile", name: "Late", car: DEFAULT_CAR });
  assert.equal(room.snapshot().members[0].name, "Dave");
  assert.deepEqual(cars()[0], { colour: 3, trim: 4, body: 1, stripes: 2 });
});

test("batched steering matches uninterrupted local physics on the scheduled ticks", () => {
  const { room, a, b } = setup();
  start(room, a, b);
  const local = new Simulation(2, new Set([0, 1]), room.sim.track, room.laps, true);
  const idle = { throttle: 0, steer: 0, drift: false, gear: 0 };
  try {
    for (let tick = 1; tick <= 90; tick += 3) {
      const inputs = [0, 1, 2].map(i => ({
        ...idle,
        throttle: 1,
        steer: tick < 40 ? 0 : [1, 0, -1][i],
      }));
      inputs.forEach((input, i) => room.message(a, {
        type: "input", ...input, tick: tick + i, seq: tick + i,
      }));
      assert.ok(a.seq < tick);
      for (const [i, input] of inputs.entries()) {
        local.step(input, new Map([[0, input], [1, idle]]));
        room.tick();
        assert.equal(a.seq, tick + i);
        assert.equal(room.snapshot().tick, tick + i);
        assert.deepEqual(room.sim.karts[0].body.position, local.karts[0].body.position);
      }
    }
  } finally {
    local.destroy();
    room.destroy();
  }
});

test("late controls preserve a reset and disconnect discards future inputs", () => {
  const { room, a, b } = setup();
  start(room, a, b);
  const command = { type: "input", throttle: 1, steer: 0 };
  room.message(a, { ...command, seq: 1, tick: 0, reset: true });
  room.message(a, { ...command, seq: 2, tick: 1 });
  room.message(a, { ...command, seq: 3, tick: 4 });
  room.tick();
  assert.equal(a.seq, 2);
  assert.equal(room.sim.karts[0].resetCount, 1);
  room.disconnect(a);
  room.join("Dave", a.token, () => {});
  for (let i = 0; i < 5; i++) room.tick();
  assert.equal(a.seq, 2);
  assert.equal(a.input.throttle, 0);
  room.destroy();
});

test("finishers can drive without changing results or blocking other racers", () => {
  const { room, a, b } = setup();
  start(room, a, b);
  const [winner, other] = room.sim.karts;
  winner.lap = room.laps - 1;
  winner.nextGate = 0;
  const { x, y } = room.sim.track.START;
  winner.previousPosition = { x: x - 1, y };
  Matter.Body.setPosition(winner.body, { x: x + 1, y });
  room.tick();
  const finish = winner.finish;
  assert.ok(finish > 0);
  const gates = winner.gates;
  for (let seq = 0; seq < 60; seq++) {
    room.message(a, { type: "input", seq, throttle: 1, steer: 0 });
    room.tick();
  }
  assert.equal(room.phase, "racing");
  assert.ok(winner.body.position.x > x + 50);
  assert.equal(winner.body.isSensor, false);
  assert.equal(winner.body.collisionFilter.mask & other.body.collisionFilter.category, 0);
  assert.ok(winner.body.collisionFilter.mask & 1, "retains wall contact");
  assert.equal(winner.finish, finish);
  assert.equal(winner.gates, gates);
  assert.deepEqual(winner.lapTimes, [finish]);
  assert.equal(room.snapshot().order[0], a.kart);
  other.finish = room.sim.time;
  room.tick();
  assert.equal(room.results.rows[0].finish, finish);
  room.destroy();
});
