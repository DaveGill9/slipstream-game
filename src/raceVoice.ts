/**
 * Every race call, its channel and the script of each recorded take.
 * Take n of a cue is `assets/sounds/race-voices/<cue>-<n>.mp3` (n from 1).
 * `once`: at most one take a race; the others may come back after
 * `VOICE_TIMING.repeat` seconds, never the same take twice in a row.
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

/** Pick a take index from `count`, avoiding `last` when there is a choice. */
export function pickTake(count: number, last = -1, random = Math.random) {
  if (count <= 1) return 0;
  if (last < 0 || last >= count) return Math.floor(random() * count);
  const pick = Math.floor(random() * (count - 1));
  return pick >= last ? pick + 1 : pick;
}

export type RaceLine = keyof typeof raceLines;
export type VoiceChannel = "pa" | "radio";

/**
 * Timing for the race voices, in seconds. The announcer and the engineer
 * each keep their own timing. The engineer may talk over the announcer
 * (who is ducked), and the announcer waits for the engineer to finish.
 * - `repeat`: before the same call may be heard again.
 * - `rest`: quiet on a channel after one of its lines.
 * - `hold`: how long a call waits for its channel before it is dropped.
 */
export const VOICE_TIMING = {
  repeat: 12,
  rest: { pa: 1.5, radio: 1.5 },
  hold: { pa: 5, radio: 4 },
};
/** Calls that cut in on their own channel at once. */
const PRIORITY: ReadonlySet<RaceLine> = new Set(["final", "win", "finish"]);

/** Decides when each race call is heard. Times are in seconds. */
export class VoiceDirector {
  /** When each channel stops talking, and when it may talk again. */
  private talking = { pa: -Infinity, radio: -Infinity };
  private free = { pa: -Infinity, radio: -Infinity };
  private pending: Partial<Record<VoiceChannel, { cue: RaceLine; until: number }>> = {};
  private spoken = new Map<RaceLine, { at: number; take: number }>();

  reset() {
    this.talking = { pa: -Infinity, radio: -Infinity };
    this.free = { pa: -Infinity, radio: -Infinity };
    this.pending = {};
    this.spoken.clear();
  }
  /** Lines stopped early (pause, skipped flyover): free both channels. */
  silence(now: number) {
    this.pending = {};
    for (const channel of ["pa", "radio"] as const) {
      this.talking[channel] = Math.min(this.talking[channel], now);
      this.free[channel] = Math.min(this.free[channel], now);
    }
  }
  /** Ask for a call. False if it has had its turn (once a race, or too
   * recently); otherwise it is due now or held until its channel is free. */
  request(cue: RaceLine, now: number) {
    const line = raceLines[cue], last = this.spoken.get(cue);
    if (last && (line.once || now < last.at + VOICE_TIMING.repeat)) return false;
    const channel = line.channel, waiting = this.pending[channel];
    // A held priority call is not pushed aside by an ordinary one.
    if (waiting && PRIORITY.has(waiting.cue) && !PRIORITY.has(cue)) return false;
    this.pending[channel] = { cue, until: now + VOICE_TIMING.hold[channel] };
    return true;
  }
  /** Calls to start now, at most one a channel; each is marked as heard
   * once `started` is told how long its take runs. */
  due(now: number) {
    const ready: RaceLine[] = [];
    for (const channel of ["radio", "pa"] as const) {
      const waiting = this.pending[channel];
      if (!waiting) continue;
      if (now > waiting.until) {
        delete this.pending[channel];
        continue;
      }
      const priority = PRIORITY.has(waiting.cue);
      const clear = now >= this.free[channel] &&
        (channel === "radio" || now >= this.talking.radio);
      if (!priority && !clear) continue;
      delete this.pending[channel];
      ready.push(waiting.cue);
    }
    return ready;
  }
  lastTake(cue: RaceLine) {
    return this.spoken.get(cue)?.take ?? -1;
  }
  started(cue: RaceLine, take: number, now: number, duration: number) {
    const channel = raceLines[cue].channel;
    this.spoken.set(cue, { at: now, take });
    this.talking[channel] = now + duration;
    this.free[channel] = now + duration + VOICE_TIMING.rest[channel];
  }
  /** Whether a channel is talking (the announcer ducks under the radio). */
  speaking(channel: VoiceChannel, now: number) {
    return now < this.talking[channel];
  }
}
const HIT_GAP = 0.65;
const HIT_WINDOW = 8;
const OFF_TRACK_TIME = 0.75;
/** Kart contact: how long you must stay against another kart before the
 * engineer speaks, and the break that ends one spell of contact. */
const CONTACT_TIME = 1.2;
const CONTACT_GAP = 0.35;

/** Count separate wall impacts, and time sustained excursions and kart
 * contact, using race time. */
export class DrivingCoach {
  private lastHit = -Infinity;
  private offSince?: number;
  private warnedThisExcursion = false;
  private contactSince = -Infinity;
  private lastContact = -Infinity;
  private warnedThisContact = false;

  /** A wall impact: the second separate one within `HIT_WINDOW`. */
  hit(at: number, strength: number) {
    if (strength < 0.24) return;
    const elapsed = at - this.lastHit;
    if (elapsed < HIT_GAP) return;
    this.lastHit = at;
    if (elapsed <= HIT_WINDOW) {
      this.lastHit = -Infinity;
      return "wall" as const;
    }
  }

  /** Each physics step your kart touches another: warns once it has
   * leaned on them for `CONTACT_TIME`, once a spell of contact. */
  contact(at: number) {
    if (at - this.lastContact > CONTACT_GAP) {
      this.contactSince = at;
      this.warnedThisContact = false;
    }
    this.lastContact = at;
    if (!this.warnedThisContact && at - this.contactSince >= CONTACT_TIME) {
      this.warnedThisContact = true;
      return "kart" as const;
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
