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

/** The opening race's line: `race` { place, of, seconds }. A run that is not racing stays as it is. */
export function raceDone(run, race, at) {
  if (run.phase !== 'race') return run;
  return { ...run, phase: 'fare', race: { place: race.place, of: race.of, seconds: race.seconds, at } };
}

/** The race ended without the line (unfinished, called off): the run is over with no result. */
export const runOff = (run) => (run.phase === 'off' ? run : createRun());

/**
 * The fare's receipt at Fort Point. `receipt` { amount, quote, late, damage } (cents), `fare` { seconds (on
 * the leg), allowance }. Returns the run with its result, or the run unchanged when it was not on the fare.
 */
export function fareDone(run, receipt, fare, at) {
  if (run.phase !== 'fare' || !run.race) return run;
  const leftSeconds = Math.max(0, (fare.allowance ?? 0) - (fare.seconds ?? 0));
  const f = { cents: receipt.amount, quote: receipt.quote, late: receipt.late ?? 0, damage: receipt.damage ?? 0, depleted: Boolean(receipt.depleted), seconds: fare.seconds ?? 0, leftSeconds };
  // (the loop time: the race's own clock, green light to the line, then the page's clock from the line to the drop-off)
  return { ...run, phase: 'done', fare: f, endedAt: at, result: resultOf(run.race, f, run.race.seconds + Math.max(0, at - run.race.at)) };
}

/** The result: the loop time, the money, the three stars and their reasons. */
export function resultOf(race, fare, seconds) {
  const onTime = fare.late === 0 && !fare.depleted;
  const stars = [
    { id: 'podium', got: race.place <= 3, text: 'Race: top three' },
    { id: 'on-time', got: onTime && fare.damage === 0, text: 'Fare: on time, no damage' },
    { id: 'quick', got: seconds <= RUN.starSeconds, text: 'Loop under ' + clock(RUN.starSeconds) },
  ];
  return { seconds, ms: Math.round(seconds * 1000), cents: 100000 + fare.cents, stars, starCount: stars.filter((s) => s.got).length };
}

/** This device's record: { best (s) | null, bestStars, runs }. */
export function readRecord(storage) {
  try {
    const v = JSON.parse(storage?.getItem?.(RUN.key) ?? 'null');
    if (v && typeof v === 'object') return { best: Number.isFinite(v.best) ? v.best : null, bestStars: v.bestStars | 0, runs: v.runs | 0 };
  } catch { /* a bad record starts again */ }
  return { best: null, bestStars: 0, runs: 0 };
}

/** Keeps a finished run. Returns { record, improved (a faster loop than any before), first }. */
export function saveRun(storage, result) {
  const before = readRecord(storage);
  const improved = before.best === null || result.seconds < before.best;
  const record = { best: improved ? result.seconds : before.best, bestStars: Math.max(before.bestStars, result.starCount), runs: before.runs + 1 };
  try { storage?.setItem?.(RUN.key, JSON.stringify(record)); } catch { /* storage is optional */ }
  return { record, improved, first: before.runs === 0 };
}

/** 523.4 -> "8:43.4" */
export function clock(seconds) {
  const tenths = Math.round(Math.max(0, seconds) * 10);
  const m = Math.floor(tenths / 600);
  return m + ':' + ((tenths - m * 600) / 10).toFixed(1).padStart(4, '0');
}

/** The card's rows: [label, value] in the order they show. */
export function resultRows(run, record, rank = null) {
  const money = (cents) => '$' + (cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const r = run.result, ordinal = (n) => n + (n % 10 === 1 && n % 100 !== 11 ? 'st' : n % 10 === 2 && n % 100 !== 12 ? 'nd' : n % 10 === 3 && n % 100 !== 13 ? 'rd' : 'th');
  const rows = [
    ['Race', ordinal(run.race.place) + ' of ' + run.race.of + ' · ' + clock(run.race.seconds)],
    ['Fare to Fort Point', money(run.fare.cents) + (run.fare.late ? ' · late' : ' · ' + Math.round(run.fare.leftSeconds) + ' s to spare')],
    ['Cash earned', money(r.cents)],
    ['Best loop', record.best === null ? '—' : clock(record.best)],
  ];
  if (rank) rows.push(['Online', '#' + rank.rank + ' of ' + rank.of]);
  return rows;
}
