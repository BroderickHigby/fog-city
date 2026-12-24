// What the small race remembers between two races: the best time, and how hard the rivals drive. A win makes the next race
// a little harder, a place in the last quarter (of six cars the last two) makes it easier. It stays on the device.
//
//   const results = createResults(localStorage);
//   race.pace = results.pace;  hud.finish(place, seconds, results.finish(place, seconds, cars));
import { RULES } from './race.mjs';

const KEY = 'fogcity.phone.results';
/** The rivals' pace by level: a new player starts at `first`. */
export const LEVELS = Object.freeze({ first: 2, most: 6, easiest: .89, step: .018 });
export const paceAt = (level) => LEVELS.easiest + LEVELS.step * level;
const whole = (n) => Number.isInteger(n) && n >= 0 && n <= LEVELS.most;

/** `storage`: localStorage, or null for a race that must not be remembered (it keeps the rivals of RULES.pace). */
export function createResults(storage = null) {
  let best = null, level = LEVELS.first;
  try {
    const saved = JSON.parse(storage?.getItem(KEY) ?? 'null');
    if (saved?.best > 0) best = saved.best;
    if (whole(saved?.level)) level = saved.level;
  } catch { /* storage is optional */ }
  return {
    get pace() { return storage ? paceAt(level) : RULES.pace; },
    get best() { return best; },
    get level() { return level; },
    /** A race is over. Returns what the result screen says: the best time so far, and whether this race beat it. */
    finish(place, seconds, cars = RULES.cars) {
      const before = best, record = before !== null && seconds < before;
      if (before === null || record) best = seconds;
      level = Math.max(0, Math.min(LEVELS.most, level + (place === 1 ? 1 : place > cars * .75 ? -1 : 0)));
      try { storage?.setItem(KEY, JSON.stringify({ best, level })); } catch { /* storage is optional */ }
      return storage ? { best: before, record } : {};
    },
  };
}
