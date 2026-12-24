// What the small race remembers between two races: the best time of each way, and how hard the rivals drive. A win makes the next race
// a little harder, a place in the last half (of six cars the last three) makes it easier, and so do three races without a win.
// (Without that a test driver came 2nd or 3rd ten times in a row.) It stays on the device.
//
//   const results = createResults(localStorage);
//   race.pace = results.pace;  hud.finish(place, seconds, results.finish(place, seconds, cars));
import { RULES } from './race.mjs';

const KEY = 'fogcity.phone.results';
/**
 * How the rivals drive by level: their pace, and how hard they fight for the places in front of the player (RULES.push). A
 * new player starts at `first`. Measured with test thumbs, four races each: at `first` one who steers roughly and never
 * boosts and one who holds Boost end 1st or 2nd. At 6 the first ends 3rd to 5th and the second 2nd to 4th, at `most` 5th or
 * 6th and 2nd to 4th. In fourteen races in a row, there and back, each of them wins one in three or four.
 */
export const LEVELS = Object.freeze({ first: 2, most: 10, easiest: .89, step: .018, calm: .1, fight: .3, dry: 3 });
export const paceAt = (level) => LEVELS.easiest + LEVELS.step * level;
export const pushAt = (level) => Math.max(LEVELS.calm, RULES.push + LEVELS.fight * (level - LEVELS.first));
const whole = (n) => Number.isInteger(n) && n >= 0 && n <= LEVELS.most;

/** `storage`: localStorage, or null for a race that must not be remembered (it keeps the rivals of RULES.pace). */
export function createResults(storage = null) {
  const best = { there: null, back: null }; let level = LEVELS.first, dry = 0; // (`dry`: races in a row at this level without a win)
  try {
    const saved = JSON.parse(storage?.getItem(KEY) ?? 'null');
    if (saved?.best > 0) best.there = saved.best;
    if (saved?.back > 0) best.back = saved.back;
    if (whole(saved?.level)) level = saved.level;
    if (whole(saved?.dry)) dry = saved.dry;
  } catch { /* storage is optional */ }
  return {
    get pace() { return storage ? paceAt(level) : RULES.pace; },
    get push() { return storage ? pushAt(level) : RULES.push; },
    get best() { return best.there; },
    get level() { return level; },
    /** A race is over (`back`: the way back). Returns what the result screen says: the best time so far, and whether this race beat it. */
    finish(place, seconds, cars = RULES.cars, back = false) {
      const way = back ? 'back' : 'there', before = best[way], record = before !== null && seconds < before;
      if (before === null || record) best[way] = seconds;
      const step = place === 1 ? 1 : place > cars / 2 || ++dry >= LEVELS.dry ? -1 : 0;
      if (step) { level = Math.max(0, Math.min(LEVELS.most, level + step)); dry = 0; }
      try { storage?.setItem(KEY, JSON.stringify({ best: best.there, back: best.back, level, dry })); } catch { /* storage is optional */ }
      return storage ? { best: before, record } : {};
    },
  };
}
