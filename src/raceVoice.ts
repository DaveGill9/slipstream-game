export const raceLines = {
  welcome: ["pa", "Grid’s set. Let’s race!"],
  lead: ["pa", "New race leader!"],
  win: ["pa", "That’s the win!"],
  finish: ["pa", "Across the line!"],
  fastest: ["radio", "Fastest lap. Nice work."],
  final: ["radio", "One lap left."],
  kart: ["radio", "A little more room."],
  wall: ["radio", "Brake a touch earlier."],
  offTrack: ["radio", "Back on track. We’re losing time."],
} as const;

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
