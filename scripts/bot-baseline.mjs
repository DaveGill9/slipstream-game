import { pathToFileURL } from 'node:url';
import Matter from 'matter-js';
import { Simulation, BOOST } from '../src/simulation.ts';
import { tracks } from '../src/track.ts';

const idle = { throttle: 0, steer: 0, drift: false };

// Use the same three-lap field and pass criteria for tests and tuning comparisons.
export function measureField(track, skill, rails = false) {
  const s = new Simulation(8, new Set(), track, 3, false, rails);
  s.botSkill = skill;
  let walls = 0, hardWalls = 0, passes = 0, pads = 0, drifts = 0;
  Matter.Events.on(s.engine, 'collisionStart', (e) => {
    for (const p of e.pairs) {
      if (p.bodyA.label !== 'wall' && p.bodyB.label !== 'wall') continue;
      walls++;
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
  const finished = s.karts.filter(k => k.finish).length;
  const resets = s.karts.reduce((sum, k) => sum + k.resetCount, 0);
  const lapTimes = s.karts.map(k => [...k.lapTimes]);
  s.destroy();
  return { lapTimes, finished, walls, hardWalls, passes, resets, pads, drifts };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const rows = [];
  for (const track of Object.values(tracks)) {
    for (const skill of ['relaxed', 'normal', 'hard']) {
      const { lapTimes, ...counts } = measureField(track, skill);
      const meanBest = lapTimes.reduce((sum, laps) => sum + Math.min(...laps), 0) / lapTimes.length;
      rows.push({ track: track.id, skill, meanBest: meanBest.toFixed(2), ...counts });
    }
  }
  console.table(rows);
}
