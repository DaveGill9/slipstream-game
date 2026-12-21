/**
 * Every race call, its channel and the script of each recorded take.
 * Take n of a cue is `assets/sounds/race-voices/<cue>-<n>.mp3` (n from 1).
 * `once`: at most one take a race; the others may come back after
 * `REPEAT_GAP` seconds, never the same take twice in a row.
 */
export const raceLines = {
  welcome: { channel: "pa", once: true, lines: [
    "Ladies and gentlemen, the grid is set! Drivers, get ready to race!",
    "Welcome, race fans! Engines are warm, and we're moments from the start!",
    "The cars are lined up, the crowd's on its feet. Let's go racing!",
  ] },
  lead: { channel: "pa", once: false, lines: [
    "Oh, what a move! Down the inside, and we have a brand new race leader!",
    "And there's a change at the front! We have a new race leader!",
    "They've snatched the lead! The order at the front is shuffled!",
  ] },
  win: { channel: "pa", once: true, lines: [
    "And that's the win! What a drive, from start to finish!",
    "Checkered flag, and the victory is theirs! A superb race!",
    "Our winner crosses the line! Take a bow, that was brilliant!",
  ] },
  finish: { channel: "pa", once: true, lines: [
    "Across the line! The checkered flag is out!",
    "And there's the checkered flag! Another race in the books.",
    "Over the line they come! A hard-fought race comes to an end.",
  ] },
  fastest: { channel: "radio", once: false, lines: [
    "That's purple! Nice work.",
    "Fastest lap, mate. Keep it coming.",
    "Good lap. Fastest of the race.",
  ] },
  final: { channel: "radio", once: true, lines: [
    "Last lap! Bring it home.",
    "Final lap! Everything now.",
    "Last lap. Keep it clean to the flag.",
  ] },
  kart: { channel: "radio", once: false, lines: [
    "Careful, careful. Give them room.",
    "Easy! Pick your moment.",
    "Watch the contact, we can't afford damage.",
  ] },
  wall: { channel: "radio", once: false, lines: [
    "That's the wall again. Brake earlier!",
    "Easy on the barriers, brake earlier.",
    "Too hot into the corners. Brake earlier.",
  ] },
  offTrack: { channel: "radio", once: false, lines: [
    "Back on track, we're losing time!",
    "Get it back on the tarmac, quickly.",
    "Off the circuit! Rejoin and push.",
  ] },
} as const;

/** Seconds before a repeatable call may be heard again. */
export const REPEAT_GAP = 25;

/** Pick a take index from `count`, avoiding `last` when there is a choice. */
export function pickTake(count: number, last = -1, random = Math.random) {
  if (count <= 1) return 0;
  if (last < 0 || last >= count) return Math.floor(random() * count);
  const pick = Math.floor(random() * (count - 1));
  return pick >= last ? pick + 1 : pick;
}

export type RaceLine = keyof typeof raceLines;
type CollisionKind = "kart" | "wall";
const HIT_GAP = 0.65;
const HIT_WINDOW = 8;
const OFF_TRACK_TIME = 0.75;

/** Count separate impacts and sustained excursions, using race time. */
export class DrivingCoach {
  private lastHit = { kart: -Infinity, wall: -Infinity };
  private offSince?: number;
  private warnedThisExcursion = false;

  hit(kind: CollisionKind, at: number, strength: number) {
    if (strength < 0.24) return;
    const elapsed = at - this.lastHit[kind];
    if (elapsed < HIT_GAP) return;
    this.lastHit[kind] = at;
    if (elapsed <= HIT_WINDOW) {
      this.lastHit[kind] = -Infinity;
      return kind;
    }
  }

  track(offTrack: boolean, at: number) {
    if (!offTrack) {
      this.offSince = undefined;
      this.warnedThisExcursion = false;
      return;
    }
    this.offSince ??= at;
    if (!this.warnedThisExcursion && at - this.offSince >= OFF_TRACK_TIME) {
      this.warnedThisExcursion = true;
      return "offTrack" as const;
    }
  }
}
