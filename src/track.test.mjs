import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tracks, WALL_GAP } from './track.ts';
import { sceneryBox, soft } from './scenery.ts';
import { LANDMARKS } from './cityArt.ts';

/** How far a box stays clear of the outside of the walls (negative = on them). */
function clearance(track, box) {
  let nearest = Infinity;
  for (let i = 0; i <= 12; i++)
    for (let j = 0; j <= 12; j++)
      nearest = Math.min(
        nearest,
        track.nearest({ x: box.x + (box.w * i) / 12, y: box.y + (box.h * j) / 12 }).distance,
      );
  return nearest - (track.ROAD / 2 + WALL_GAP + 8);
}

for (const track of Object.values(tracks)) {
  test(`${track.id}: grandstands and scenery stay off the walls and on the map`, () => {
    const items = [
      ...track.grandstands.map((g) => ({ name: 'grandstand', box: { x: g.x, y: g.y, w: g.width, h: g.height }, gap: 8 })),
      // Soft scenery (woods, rocks, flowers) is allowed to fade into the verge.
      ...track.scenery.filter((s) => !soft(s.type)).map((s) => ({ name: s.type, box: sceneryBox(s), gap: 12 })),
    ];
    for (const { name, box, gap } of items) {
      const where = `${name} at ${box.x},${box.y}`;
      assert.ok(clearance(track, box) >= gap, `${where} is ${Math.round(clearance(track, box))} px from a wall (needs ${gap})`);
      assert.ok(box.x >= 0 && box.y >= 0, `${where} starts off the map`);
      assert.ok(box.x + box.w <= track.WORLD.width && box.y + box.h <= track.WORLD.height, `${where} runs off the map`);
    }
  });
}

test('Valencia: landmarks are known and stand behind the pavement', () => {
  const track = tracks.valencia;
  assert.ok(track.city.landmarks.length);
  for (const { type, x, y, w, h } of track.city.landmarks) {
    assert.ok(LANDMARKS[type], `${type} is not a landmark`);
    // The bullring is round: test the square that fits inside it.
    const by = type === 'bullring' ? w * 0.147 : 0;
    const space = clearance(track, { x: x + by, y: y + by, w: w - 2 * by, h: h - 2 * by });
    assert.ok(space >= 26, `${type} at ${x},${y} is ${Math.round(space)} px from a wall (needs 26)`);
    assert.ok(x >= 0 && y >= 0 && x + w <= track.WORLD.width && y + h <= track.WORLD.height, `${type} runs off the map`);
  }
});

test('Foundry reads its scenery from the Tiled map', () => {
  const types = new Set(tracks.foundry.scenery.map((s) => s.type));
  for (const type of ['factory', 'rail', 'containers', 'tanks', 'heaps']) assert.ok(types.has(type), type);
  assert.ok(tracks.foundry.scenery.some((s) => s.type === 'heaps' && s.crop === 'sand'));
});
