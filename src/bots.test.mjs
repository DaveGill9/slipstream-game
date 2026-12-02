import { test } from 'node:test';
import assert from 'node:assert/strict';
import Matter from 'matter-js';
import { Simulation, BOOST } from './simulation.ts';
import { tracks } from './track.ts';
import { racingLine, AI } from './bots.ts';

const idle = { throttle: 0, steer: 0, drift: false };

for (const track of Object.values(tracks)) {
  test(`${track.id}: the racing line stays on the road, uses its width and has no kinks`, () => {
    const line = racingLine(track),
      limit = track.ROAD / 2 - AI.edge;
    const widest = Math.max(...line.offset.map(Math.abs)),
      tightest = 1 / Math.max(...line.bend.map(Math.abs));
    assert.ok(widest <= limit + 0.01, `line runs ${widest} px out (limit ${limit})`);
    assert.ok(widest > limit * 0.9, 'line hardly leaves the centre');
    assert.ok(tightest > 50, `line has a ${Math.round(tightest)} px radius kink`);
  });
}

// Lap times of one hard bot on its own (all of its pace, none of a mixed
// field's), as a guard against slower driving. The old follow-the-centreline
// bots managed about 25.5 / 32 / 34 s.
const pace = { foundry: 24.5, overpass: 30.5, valencia: 32.5 };
for (const track of Object.values(tracks))
  test(`${track.id}: a bot on its own laps quickly and cleanly`, () => {
    const s = new Simulation(1, new Set(), track, 2),
      k = s.karts[0];
    s.botSkill = 'hard';
    let walls = 0;
    Matter.Events.on(s.engine, 'collisionStart', (e) => {
      for (const p of e.pairs) if (p.bodyA.label === 'wall' || p.bodyB.label === 'wall') walls++;
    });
    for (let i = 0; i < 60 * 120 && !k.finish; i++) s.step(idle);
    assert.ok(k.finish > 0, 'did not finish');
    assert.ok(k.lapTimes[1] < pace[track.id], `flying lap ${k.lapTimes[1].toFixed(2)} s`);
    assert.equal(walls, 0, 'touched a wall');
    assert.equal(k.resetCount, 0);
    s.destroy();
  });

test('a field of bots races: passes, boost pads, drift boosts, and the walls left alone', () => {
  let passes = 0,
    pads = 0,
    drifts = 0,
    hardWalls = 0;
  for (const track of Object.values(tracks)) {
    const s = new Simulation(8, new Set(), track, 3);
    Matter.Events.on(s.engine, 'collisionStart', (e) => {
      for (const p of e.pairs) {
        if (p.bodyA.label !== 'wall' && p.bodyB.label !== 'wall') continue;
        const a = p.bodyA.parent,
          b = p.bodyB.parent,
          n = p.collision.normal;
        if (Math.abs((a.velocity.x - b.velocity.x) * n.x + (a.velocity.y - b.velocity.y) * n.y) > 2) hardWalls++;
      }
    });
    const boost = s.karts.map(() => 0);
    // A pass: getting ahead of a kart and staying there for two seconds.
    const ahead = new Map(),
      since = new Map();
    for (let step = 0; step < 60 * 200 && !s.karts.every((k) => k.finish); step++) {
      s.step(idle);
      for (const k of s.karts) {
        if (k.boost > boost[k.id] + 0.05) k.boost > BOOST.pad - 0.02 ? pads++ : drifts++;
        boost[k.id] = k.boost;
      }
      if (step % 15) continue;
      const rank = new Map(s.positions().map((k, i) => [k.id, i]));
      for (const a of s.karts)
        for (const b of s.karts) {
          if (a.id >= b.id || a.finish || b.finish) continue;
          const key = `${a.id}:${b.id}`,
            now = rank.get(a.id) < rank.get(b.id);
          if (!ahead.has(key) || now === ahead.get(key)) {
            ahead.set(key, now);
            since.delete(key);
          } else if (step - (since.get(key) ?? (since.set(key, step), step)) >= 120) {
            ahead.set(key, now);
            since.delete(key);
            if (s.karts.every((k) => k.lap >= 1)) passes++;
          }
        }
    }
    for (const k of s.karts) {
      assert.ok(k.finish > 0, `${track.id} bot ${k.id} did not finish`);
      assert.equal(k.resetCount, 0, `${track.id} bot ${k.id} had to be reset`);
    }
    s.destroy();
  }
  assert.ok(passes >= 15, `only ${passes} passes`);
  assert.ok(pads >= 60, `only ${pads} boost pads taken`);
  assert.ok(drifts >= 20, `only ${drifts} drift boosts`);
  assert.ok(hardWalls <= 3, `${hardWalls} hard hits on walls`);
});

test('skill levels: relaxed bots are slower than normal ones, and normal slower than hard', () => {
  const average = (skill) => {
    const s = new Simulation(8, new Set(), tracks.foundry, 3);
    s.botSkill = skill;
    for (let i = 0; i < 60 * 150 && !s.karts.every((k) => k.finish); i++) s.step(idle);
    const best = s.karts.map((k) => Math.min(...k.lapTimes));
    s.destroy();
    return best.reduce((a, b) => a + b) / best.length;
  };
  const [relaxed, normal, hard] = ['relaxed', 'normal', 'hard'].map(average);
  assert.ok(relaxed > normal * 1.08, `relaxed ${relaxed.toFixed(2)} s vs normal ${normal.toFixed(2)} s`);
  assert.ok(normal > hard * 1.02, `normal ${normal.toFixed(2)} s vs hard ${hard.toFixed(2)} s`);
});
