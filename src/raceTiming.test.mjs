import { test } from "node:test";
import assert from "node:assert/strict";
import { FlyoverClock, Prediction, RemoteCars } from "./raceTiming.ts";

test("flyover progresses every frame through gaps and bunched updates", () => {
  const clock = new FlyoverClock();
  clock.sync(0, 12, true);
  let previous = 12;
  for (let now = 10; now <= 6000; now += 10) {
    if (now === 220) clock.sync(now, 11.95, false);
    if (now % 250 === 0) clock.sync(now, 12 - now / 1000, false);
    const remaining = clock.remaining(now);
    assert.ok(previous - remaining > 0.009 && previous - remaining < 0.011);
    previous = remaining;
  }
  assert.ok(Math.abs(previous - 6) < 0.01);
});

test("late snapshots replay to the same local tick despite varying acknowledgement counts", () => {
  const prediction = new Prediction();
  const held = { steer: 0 };
  prediction.replay({ tick: 0 }, -1, 0, 35, held, () => {});
  for (let tick = 6; tick <= 20; tick++)
    prediction.record({ tick, seq: tick, input: { steer: tick }, reset: tick === 17 });
  for (const tick of [6, 9, 12, 15, 18]) {
    const steps = [];
    prediction.replay({ tick }, tick, 20, 35, held, (input, reset) => {
      steps.push(input.steer);
      assert.equal(reset, input.steer === 17);
    });
    assert.equal(steps.length, 20 - tick);
    assert.equal(steps[0], tick + 1);
    assert.equal(steps.at(-1), 20);
    assert.equal(prediction.rate, 1);
  }
});

test("remote poses interpolate across angle wrap and coast only briefly", () => {
  const cars = new RemoteCars();
  for (let ms = 0; ms <= 150; ms += 50) {
    cars.push({ time: ms / 1000, karts: [{
      x: ms, y: 0, angle: ms ? -3.1 : 3.1, vx: 1000 / 60, vy: 0, angular: 0,
    }] }, ms);
    cars.advance(ms);
  }
  const pose = cars.pose(0);
  assert.ok(pose.x > 15 && pose.x < 40);
  assert.ok(Math.abs(pose.a) > 3);
  cars.advance(1000);
  assert.equal(cars.pose(0).x, 200);
});
