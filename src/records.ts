export interface Records {
  lap: number | null;
  race: number | null;
}
/** Which records a race counts towards: guard rails keep their own. ("-easy"
 * times are from when easy mode's tyres never slid, so they are not read.) */
export const recordId = (trackId: string, rails: boolean) =>
  trackId + (rails ? "-rails" : "");
// v6: a softer engine that takes 4.4 s to reach fifth gear at 85 km/h, so
// older times (v5: 85 km/h in 2.4 s) no longer compare. Older versions stay in
// storage but are not read. Each track keeps its own records.
export const recordKey = (trackId = "foundry") =>
  `slipstream.${trackId}.v6.records`;
export function readRecords(
  storage: Pick<Storage, "getItem">,
  trackId?: string,
): Records {
  try {
    const data = JSON.parse(storage.getItem(recordKey(trackId)) || "{}");
    const valid = (value: unknown): value is number =>
      typeof value === "number" && Number.isFinite(value) && value > 0;
    return {
      lap: valid(data?.lap) ? data.lap : null,
      race: valid(data?.race) ? data.race : null,
    };
  } catch {
    return { lap: null, race: null };
  }
}
export function improveRecord(previous: number | null, time: number) {
  return Number.isFinite(time) && time > 0
    ? Math.min(previous ?? Infinity, time)
    : previous;
}
export function formatTime(seconds: number | null) {
  if (seconds === null) return "--:--.--";
  const centiseconds = Math.floor(seconds * 100 + 1e-7);
  return `${Math.floor(centiseconds / 6000)}:${String(Math.floor(centiseconds / 100) % 60).padStart(2, "0")}.${String(centiseconds % 100).padStart(2, "0")}`;
}
