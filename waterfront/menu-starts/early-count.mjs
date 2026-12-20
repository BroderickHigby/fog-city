// The countdown begins while the street is still being built (2026-12-20).
//
// A player who pressed Start before the first frame used to wait for the street, and then for the whole
// countdown (3, 2, 1 at one-second steps and Go 0.6 s later: 2.6 s). The first two chimes can sound
// during the wait instead, timed from the loading bar's estimate so that the first frame comes about when
// "1" is due: the race then goes on from where the early count stopped (race/state.mjs startNow lead).
//   - "3" sounds when the first frame is at most two steps away, less ETA_LATE_MS. "2" follows exactly one
//     step later, whatever the estimate says by then (near the frame the estimate runs out, and a "2" that
//     waited for it left "3" on screen for up to 2.5 s on the Mac). "1" and Go always come from the race.
//   - Without an estimate (no loading bar) nothing sounds early and the start is as before.
//   - An estimate that was too short leaves a longer gap before "1"; one that was too long means fewer
//     early chimes. Neither can make Go come before the street is drawn.
/**
 * Measured on an M5 Max (2026-12-20): the first frame came 0.46 to 0.57 s after the estimate said, and the
 * race showed its own digit 0.25 to 0.3 s after the frame. The count begins later by the first of the two (the race now shows the digit it reached at once) to keep its steps even.
 */
export const ETA_LATE_MS = 500;
/** Chimes that may sound before the first frame. */
export const EARLY_CHIMES = 2;

/** Is the next early chime due now? counted: chimes so far; etaS: seconds to the first frame, or null. Pure. */
export function earlyChimeDue({ counted, lastAt, now, etaS, intervalMs }) {
  if (counted >= EARLY_CHIMES) return false;
  if (counted > 0) return now - lastAt >= intervalMs;
  if (etaS === null || etaS === undefined || !(etaS >= 0)) return false;
  return etaS * 1000 + ETA_LATE_MS <= EARLY_CHIMES * intervalMs;
}

/**
 * How far into the countdown the race begins, in ticks after its first chime: the steps already counted
 * and the time since the last chime, kept short of the next chime's own tick so that the race sounds it.
 * null when nothing was counted. Pure.
 */
export function countedLead({ counted, sinceLastMs, intervalMs, hz }) {
  if (!counted) return null;
  const gap = Math.round(intervalMs * hz / 1000);
  const since = Math.max(0, Math.min(gap - 1, Math.round(sinceLastMs * hz / 1000)));
  return (Math.min(counted, EARLY_CHIMES) - 1) * gap + since;
}
