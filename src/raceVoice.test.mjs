import assert from "node:assert/strict";
import { test } from "node:test";
import { DrivingCoach, pickTake, VOICE_TIMING, VoiceDirector } from "./raceVoice.ts";

test("wall warnings count separate impacts", () => {
  const coach = new DrivingCoach();
  assert.equal(coach.hit(1, 0.5), undefined);
  assert.equal(coach.hit(1.1, 0.5), undefined);
  assert.equal(coach.hit(2.2, 0.1), undefined);
  assert.equal(coach.hit(3, 0.5), "wall");
  assert.equal(coach.hit(6, 0.5), undefined);
  assert.equal(coach.hit(15, 0.5), undefined);
});

test("the contact warning needs sustained contact and fires once per spell", () => {
  const coach = new DrivingCoach();
  const lean = (from, to) => {
    const heard = [];
    for (let t = from; t <= to + 1e-9; t += 1 / 60) {
      const said = coach.contact(t);
      if (said) heard.push(said);
    }
    return heard;
  };
  // Short bumps, however many, say nothing.
  assert.deepEqual(lean(1, 1.3), []);
  assert.deepEqual(lean(2, 2.5), []);
  assert.deepEqual(lean(3, 3.9), []);
  // Leaning on someone does, once.
  assert.deepEqual(lean(5, 8), ["kart"]);
  assert.deepEqual(lean(10, 11.5), ["kart"]);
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

test("takes are picked without repeating the last one", () => {
  assert.equal(pickTake(1, 0, () => 0.9), 0);
  for (const r of [0, 0.4, 0.99]) {
    assert.notEqual(pickTake(3, 1, () => r), 1);
    assert.ok(pickTake(3, 1, () => r) < 3);
  }
  assert.equal(pickTake(3, -1, () => 0.99), 2);
});

test("the announcer and engineer keep their own timing", () => {
  const voice = new VoiceDirector();
  assert.ok(voice.request("lead", 10));
  assert.deepEqual(voice.due(10), ["lead"]);
  voice.started("lead", 0, 10, 4);
  // The engineer talks over the announcer.
  assert.ok(voice.request("wall", 11));
  assert.deepEqual(voice.due(11), ["wall"]);
  voice.started("wall", 0, 11, 2);
  // A call on a busy channel waits for it, then plays.
  assert.ok(voice.request("offTrack", 12));
  assert.deepEqual(voice.due(12), []);
  assert.deepEqual(voice.due(13 + VOICE_TIMING.rest.radio), ["offTrack"]);
});

test("the announcer waits for the engineer, and stale calls are dropped", () => {
  const voice = new VoiceDirector();
  voice.request("kart", 0);
  voice.due(0);
  voice.started("kart", 0, 0, 2);
  voice.request("lead", 0.5);
  assert.deepEqual(voice.due(1), []);
  assert.deepEqual(voice.due(2), ["lead"]);
  voice.started("lead", 0, 2, 4);
  voice.request("fastest", 3);
  assert.deepEqual(voice.due(3 + VOICE_TIMING.hold.radio + 0.1), []);
});

test("priority calls cut in, and calls respect once and repeat", () => {
  const voice = new VoiceDirector();
  voice.request("wall", 0);
  voice.due(0);
  voice.started("wall", 1, 0, 2);
  assert.ok(voice.request("final", 0.5));
  assert.deepEqual(voice.due(0.5), ["final"]);
  voice.started("final", 0, 0.5, 2);
  assert.equal(voice.request("final", 30), false);
  assert.equal(voice.request("wall", VOICE_TIMING.repeat - 1), false);
  assert.ok(voice.request("wall", VOICE_TIMING.repeat + 1));
  assert.equal(voice.lastTake("wall"), 1);
});
