// The Presidio run: one complete ten-minute loop from the Ferry Building (owner, 2026-12-24: "build one
// polished, complete 10-minute gameplay loop ... Ferry Building to Presidio"). The opening race along the
// waterfront to Marina Blvd, then the first fare from Marina Blvd through the Presidio to Fort Point
// (marina-fare.mjs), then one results card: the race, the fare, the loop time, three stars, the best run.
// Pure: plain data in and out, times are passed in (seconds), no DOM, no clock, no Math.random.
// The storage is passed in (localStorage or null).

export const RUN = Object.freeze({
  /** The leaderboard course id (server/leaderboard/courses.mjs) and this device's record key. */
  id: 'presidio-run',
  name: 'Ferry Building to Fort Point',
  key: 'fogcity.presidioRun.v1',
  /** The third star: the whole loop, green light to drop-off, inside this time (s). The average bot drives
   * the race in about 3:30 and the 4.1 km fare at about 12 m/s: 9 min. */
  starSeconds: 8 * 60,
});

/** A run that has not started. */
export const createRun = () => ({ phase: 'off' });

/** The green light of the opening race: the loop clock starts (`at`: seconds on the page's clock). */
export const startRun = (at) => ({ phase: 'race', startedAt: at, race: null, fare: null, endedAt: null });

/** The opening race's line: `race` { place, of, seconds, cents? }; `next`: what follows, the 'mission' (second-game.mjs) or the
 * old 'fare'. A run that is not racing stays as it is. */
export function raceDone(run, race, at, next = 'fare') {
  if (run.phase !== 'race') return run;
  return { ...run, phase: next, race: { place: race.place, of: race.of, seconds: race.seconds, at, ...(race.cents === undefined ? {} : { cents: race.cents }) } };
}

/** After a loop that ended early: how long the Start race press runs the loop again (s), and the line that says so. */
export const AGAIN_S = 60;
/** How long its note stays (s): time to stop, read and tap. */
export const AGAIN_NOTE_S = 20;
export const againText = (device) => (device === 'touch' ? 'Tap Race again' : (device === 'pad' ? 'View' : 'T') + ' · Race again');
/** The race ended without the line (unfinished, called off): the run is over with no result. */
export const runOff = (run) => (run.phase === 'off' ? run : createRun());

/**
 * The fare's receipt at Fort Point. `receipt` { amount, quote, late, damage } (cents), `fare` { seconds (on
 * the leg), allowance }. Returns the run with its result, or the run unchanged when it was not on the fare.
 */
export function fareDone(run, receipt, fare, at) {
  if (run.phase !== 'fare' || !run.race) return run;
  // (the rider got out before Fort Point: no loop time, no stars, nothing for the board. Else a crash that
  // empties the fare early makes a fast loop)
  if (receipt.depleted) return runOff(run);
  const leftSeconds = Math.max(0, (fare.allowance ?? 0) - (fare.seconds ?? 0));
  const f = { cents: receipt.amount, quote: receipt.quote, late: receipt.late ?? 0, damage: receipt.damage ?? 0, seconds: fare.seconds ?? 0, leftSeconds };
  // (the loop time: the race's own clock, green light to the line, then the page's clock from the line to the drop-off)
  return { ...run, phase: 'done', fare: f, endedAt: at, result: resultOf(run.race, f, run.race.seconds + Math.max(0, at - run.race.at)) };
}

/** The result: the loop time, the money, the three stars and their reasons. */
export function resultOf(race, fare, seconds) {
  const stars = [
    { id: 'podium', got: race.place <= 3, text: 'Race: top three', next: 'Next star: top three in the race' },
    // (a dent costs money, not the star: a first loop that ends in time has something to show)
    { id: 'on-time', got: fare.late === 0, text: 'Fare: on time', next: 'Next star: drop off on time' },
    { id: 'quick', got: seconds <= RUN.starSeconds, text: 'Loop under ' + clock(RUN.starSeconds), next: 'Next star: loop under ' + clock(RUN.starSeconds) },
  ];
  // (the card lights stars from the left by count, and names one missing goal: a phone has no hover title)
  const next = stars.find((s) => !s.got)?.next ?? null;
  return { seconds, ms: Math.round(seconds * 1000), cents: 100000 + fare.cents, stars, starCount: stars.filter((s) => s.got).length, next };
}

/** This device's record: { best (s) | null, bestStars, runs }. */
export function readRecord(storage, key = RUN.key) {
  try {
    const v = JSON.parse(storage?.getItem?.(key) ?? 'null');
    if (v && typeof v === 'object') return { best: Number.isFinite(v.best) ? v.best : null, bestStars: v.bestStars | 0, runs: v.runs | 0 };
  } catch { /* a bad record starts again */ }
  return { best: null, bestStars: 0, runs: 0 };
}

/** Keeps a finished run (a time counts as a best only when the run was `won`). Returns { record, improved (a faster loop than any before), first }. */
export function saveRun(storage, result, key = RUN.key) {
  const before = readRecord(storage, key);
  const improved = result.won !== false && (before.best === null || result.seconds < before.best);
  const record = { best: improved ? result.seconds : before.best, bestStars: Math.max(before.bestStars, result.starCount), runs: before.runs + 1 };
  try { storage?.setItem?.(key, JSON.stringify(record)); } catch { /* storage is optional */ }
  return { record, improved, first: before.runs === 0 };
}

/** 523.4 -> "8:43.4" */
export function clock(seconds) {
  const tenths = Math.round(Math.max(0, seconds) * 10);
  const m = Math.floor(tenths / 600);
  return m + ':' + ((tenths - m * 600) / 10).toFixed(1).padStart(4, '0');
}

/** The card's rows: [label, value], three at most (owner, 2026-12-24: less text, above all on a phone). */
export function resultRows(run, record, rank = null) {
  const money = (cents) => '$' + (cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const ordinal = (n) => n + (n % 10 === 1 && n % 100 !== 11 ? 'st' : n % 10 === 2 && n % 100 !== 12 ? 'nd' : n % 10 === 3 && n % 100 !== 13 ? 'rd' : 'th');
  return [
    ['Race', ordinal(run.race.place) + ' of ' + run.race.of],
    // (caught: the card's headline says so)
    ...(run.mission ? (run.mission.won ? [['Getaway', '+' + money(run.mission.cents)]] : []) : [['Fare', money(run.fare.cents) + (run.fare.late ? ' · late' : '')]]),
    ['Best', (record.best === null ? '—' : clock(record.best)) + (rank ? ' · #' + rank.rank + ' online' : '')],
  ];
}
