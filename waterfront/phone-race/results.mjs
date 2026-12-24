// What the small race remembers between two races: the best time, and how hard the rivals drive. A win makes the next race
// a little harder, a place in the last quarter (of six cars the last two) makes it easier. It stays on the device.
//
//   const results = createResults(localStorage);
//   race.pace = results.pace;  hud.finish(place, seconds, results.finish(place, seconds, cars));
import { RULES } from './race.mjs';

const KEY = 'fogcity.phone.results';
/**
 * How the rivals drive by level: their pace, and how hard they fight for the places in front of the player (RULES.push). A
 * new player starts at `first`. Measured with four kinds of thumbs, two or three races each: at `first` one who steers
 * roughly and never boosts ends 2nd to 4th, one who boosts wins; at `most` he ends 3rd, and a very good one 1st or 2nd.
 */
export const LEVELS = Object.freeze({ first: 2, most: 6, easiest: .89, step: .018, calm: .1, fight: .3 });
export const paceAt = (level) => LEVELS.easiest + LEVELS.step * level;
export const pushAt = (level) => Math.max(LEVELS.calm, RULES.push + LEVELS.fight * (level - LEVELS.first));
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
    get push() { return storage ? pushAt(level) : RULES.push; },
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
