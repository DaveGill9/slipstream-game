import assert from "node:assert/strict";
import { test } from "node:test";
import { DrivingCoach } from "./raceVoice.ts";

test("kart and wall warnings count separate impacts of their own kind", () => {
  const coach = new DrivingCoach();
  assert.equal(coach.hit("kart", 1, 0.5), undefined);
  assert.equal(coach.hit("kart", 1.1, 0.5), undefined);
  assert.equal(coach.hit("wall", 1.2, 0.5), undefined);
  assert.equal(coach.hit("kart", 2.2, 0.1), undefined);
  assert.equal(coach.hit("kart", 3, 0.5), "kart");
  assert.equal(coach.hit("wall", 4, 0.5), "wall");
  assert.equal(coach.hit("wall", 6, 0.5), undefined);
  assert.equal(coach.hit("wall", 15, 0.5), undefined);
});

test("the off-track warning needs a sustained excursion and fires once per excursion", () => {
  const coach = new DrivingCoach();
  assert.equal(coach.track(true, 1), undefined);
  assert.equal(coach.track(false, 1.6), undefined);
  assert.equal(coach.track(true, 2), undefined);
  assert.equal(coach.track(true, 2.5), undefined);
  assert.equal(coach.track(true, 2.8), "offTrack");
  assert.equal(coach.track(true, 4), undefined);
  assert.equal(coach.track(false, 4.1), undefined);
  assert.equal(coach.track(true, 5), undefined);
  assert.equal(coach.track(true, 6), "offTrack");
});
