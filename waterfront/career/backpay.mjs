// The back pay: what a save made before the career is worth in XP (waterfront/career). Pure: no DOM; the
// game's hooks and its storage are handed in.
//
// The game kept records long before it had ranks. backPay(old) prices them once, at what xp.mjs pays today:
//   fares       the wallet's ride count: 80 XP each (a fare of about 500 m)
//   Playground  for each challenge with a best: its medal (every step up to it), the first run (40) and 15 for
//               each later run (10 of them at most)
//   postcards   60 each
//   daily       400 for each day in the daily shift's history
//   races       the rival stories keep, for each of the seven rivals, the races the player finished ahead of
//               them. The fewest any rival was beaten is taken as the races won (500 each), the most as the
//               races finished (150 each for the others); each rematch won is a win. The opening race's own
//               record adds its runs, and a best place of 1 is a win.
// It is an estimate, and bounded (BACK), so an edited record cannot buy the top rank. What it counted goes
// into the career record (record.mjs backPay): the same medal, postcard or day pays nothing when its event
// comes later.
//
// readOld({ wallet, hooks, storage }) collects those records: from the game's hooks, and from a module's own
// store when its hook is not there. Read only: nothing here writes.
import { XP, MEDAL_TIER, DAYS_KEPT, medalXp } from './xp.mjs';

/** The bounds of the back pay, and what an old fare is worth. */
export const BACK = Object.freeze({ fare: 80, fares: 500, tries: 10, bests: 100, postcards: 100, wins: 60, races: 120, rivals: 7 });

const isMap = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const whole = (v) => (Number.isSafeInteger(v) && v > 0 ? v : 0);
const isDay = (d) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d);

/**
 * `old`: { rides, bests: { id: { medal, tries } }, postcards: [id], days: ['2026-12-01'], rivals: { id: { beats,
 * rematch } }, opening: { runs, bestPlace } }, every part optional.
 * Returns { xp, parts: [{ kind, label, count, xp }], medals: { id: tier }, postcards: [id], days: [day],
 * counts: { fares, races, wins, runs, dailies } }.
 */
export function backPay(old = {}) {
  const parts = [], medals = {}, counts = { fares: 0, races: 0, wins: 0, runs: 0, dailies: 0 };
  const part = (kind, label, n, xp) => { if (n > 0 && xp > 0) parts.push({ kind, label, count: n, xp }); };
  old = isMap(old) ? old : {};

  counts.fares = Math.min(BACK.fares, whole(old.rides));
  part('fare', 'Fares', counts.fares, counts.fares * BACK.fare);

  let done = 0, runXp = 0, won = 0, wonXp = 0;
  for (const [id, best] of Object.entries(isMap(old.bests) ? old.bests : {}).slice(0, BACK.bests)) {
    if (!id || id.length > 80 || !isMap(best)) continue;
    const tries = Math.max(1, whole(best.tries)), tier = MEDAL_TIER[best.medal] ?? 0;
    done++;
    counts.runs += Math.min(1000, tries);
    runXp += XP.runBest + Math.min(BACK.tries, tries - 1) * XP.run;
    if (tier) { medals[id] = tier; won++; wonXp += medalXp(0, tier); }
  }
  part('challenge', 'Playground runs', done, runXp);
  part('medal', 'Medals', won, wonXp);

  const postcards = [...new Set((Array.isArray(old.postcards) ? old.postcards : []).filter((id) => typeof id === 'string' && id && id.length <= 80))].slice(0, BACK.postcards);
  part('postcard', 'Postcards', postcards.length, postcards.length * XP.postcard);

  const days = [...new Set((Array.isArray(old.days) ? old.days : []).filter(isDay))].sort().slice(-DAYS_KEPT);
  counts.dailies = days.length;
  part('daily', 'Daily shifts', days.length, days.length * XP.daily);

  const rivals = Object.values(isMap(old.rivals) ? old.rivals : {}).filter(isMap).slice(0, BACK.rivals);
  const rematches = rivals.filter((r) => r.rematch === 'won').length;
  // (a rematch won is in the rival's beats too: it is counted on its own)
  const beats = rivals.map((r) => Math.max(0, whole(r.beats) - (r.rematch === 'won' ? 1 : 0)));
  const opening = isMap(old.opening) ? old.opening : {};
  let wins = rivals.length >= BACK.rivals ? Math.min(...beats) : 0;
  if (opening.bestPlace === 1) wins = Math.max(wins, 1);
  wins = Math.min(BACK.wins, wins);
  const finished = Math.min(BACK.races, Math.max(wins, whole(opening.runs), ...beats));
  counts.wins = wins + rematches;
  counts.races = finished + rematches;
  part('race', 'Races', counts.races, counts.wins * XP.raceWin + (finished - wins) * XP.raceFinish);

  return { xp: parts.reduce((sum, p) => sum + p.xp, 0), parts, medals, postcards, days, counts };
}

export const OLD_KEYS = Object.freeze({ playground: 'fog-city-playground.v1', album: 'fogcity.album.v1', progress: 'fog-city-progress.v1', sticky: 'fog-city-sticky.v1', daily: 'fog-city-daily.v1' });

/**
 * The game's older records, as backPay() reads them. `wallet`: the taximeter's read(); `hooks`: { playground
 * (__fogPlayground), album (__album), progress (fogCityProgress), sticky (__sticky), daily (__daily) }, each may
 * be missing or throw; `storage`: localStorage or null, asked only for a record whose hook gave nothing.
 */
export function readOld({ wallet = null, hooks = {}, storage = null } = {}) {
  const ask = (fn) => { try { return fn() ?? null; } catch { return null; } };
  const stored = (key) => ask(() => { const v = JSON.parse(storage?.getItem(key) ?? 'null'); return isMap(v) ? v : null; });
  const bests = ask(() => hooks.playground?.state?.().bests) ?? stored(OLD_KEYS.playground)?.bests ?? {};
  const found = ask(() => hooks.album?.info?.().found), kept = stored(OLD_KEYS.album)?.found;
  const postcards = Array.isArray(found) ? found : isMap(kept) ? Object.keys(kept) : [];
  const progress = ask(() => hooks.progress?.info?.().store) ?? stored(OLD_KEYS.progress);
  // (the sticky store keeps the opening race under the id of its course: its hook calls it `opening`)
  const sticky = ask(() => hooks.sticky?.info?.().store) ?? stored(OLD_KEYS.sticky);
  const opening = isMap(sticky?.opening) ? sticky.opening : Object.values(sticky ?? {}).find((v) => isMap(v) && 'runs' in v && 'bestPlace' in v) ?? null;
  const daily = ask(() => hooks.daily?.info?.().record) ?? stored(OLD_KEYS.daily);
  return {
    rides: whole(ask(() => wallet?.rides)),
    bests: isMap(bests) ? bests : {},
    postcards,
    days: isMap(daily?.days) ? Object.keys(daily.days) : [],
    rivals: isMap(progress?.rivals) ? progress.rivals : {},
    opening,
  };
}
