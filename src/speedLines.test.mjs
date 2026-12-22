import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CarPath,
  lineLength,
  linePixels,
  SPEED_LINES,
} from "./speedLines.ts";

const total = (pieces) =>
  pieces.reduce((sum, p) => sum + Math.hypot(p.x2 - p.x1, p.y2 - p.y1), 0);
/** Drives a circle of radius `r`, 6 px a step, and returns the path. */
const circle = (r, steps = 60) => {
  const path = new CarPath();
  for (let i = 0; i <= steps; i++) {
    const t = (i * 6) / r;
    path.add({ x: r * Math.cos(t), y: r * Math.sin(t), a: t + Math.PI / 2, layer: 0 });
  }
  return path;
};

test("speed lines grow with speed up to a limit", () => {
  assert.equal(lineLength(1), 0);
  assert.ok(lineLength(4) > 0 && lineLength(4) < lineLength(5));
  assert.equal(lineLength(20), SPEED_LINES.longest);
});

test("speed lines bend with the car through a corner", () => {
  const r = 120;
  for (const across of [-6, 6]) {
    const line = circle(r).line(-13, across, 46);
    assert.ok(Math.abs(total(line) - 46) < 0.01);
    // Every point stays on the circle that corner of the car drove.
    const own = Math.hypot(r - across, 13);
    for (const p of line)
      assert.ok(Math.abs(Math.hypot(p.x2, p.y2) - own) < 0.6);
    assert.ok(line[0].fade > line.at(-1).fade && line.at(-1).fade > 0);
  }
});

test("speed lines never stretch across a reset", () => {
  const path = circle(120);
  path.add({ x: 900, y: 900, a: 0, layer: 1 });
  assert.equal(total(path.line(-13, 6, 46)), 0);
  path.add({ x: 906, y: 900, a: 0, layer: 1 });
  const line = path.line(-13, 6, 46);
  assert.ok(Math.abs(total(line) - 6) < 0.01);
  assert.ok(line.every((p) => p.layer === 1));
  path.clear();
  assert.deepEqual(path.line(-13, 6, 46), []);
});

test("speed lines are drawn as whole pixels, each once and without gaps", () => {
  const cells = linePixels(circle(60).line(-13, 6, 14));
  assert.ok(cells.length >= 8 && cells.length <= 30);
  assert.equal(new Set(cells.map((p) => `${p.x},${p.y}`)).size, cells.length);
  cells.forEach((p, i) => {
    assert.ok(Number.isInteger(p.x) && Number.isInteger(p.y));
    assert.ok([1, 2, 3].includes(Math.round(p.strength * 3)));
    if (i)
      assert.ok(
        Math.max(Math.abs(p.x - cells[i - 1].x), Math.abs(p.y - cells[i - 1].y)) <= 1,
      );
  });
});
