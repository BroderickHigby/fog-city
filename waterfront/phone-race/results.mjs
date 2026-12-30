// What the small race remembers between two races: the best time of each piece and way, and how hard the rivals drive. A win makes the next
// race harder, a place in the last half (of six cars the last three) makes it easier, and so do three races without a win: in the one after
// them the rivals have a bad day, and it can be won. (Without that a test driver came 2nd or 3rd ten times in a row.) It stays on the device.
//
//   const results = createResults(localStorage, 'piers');
//   race.pace = results.pace;  hud.finish(place, seconds, results.finish(place, seconds, cars));
import { RULES } from './race.mjs';

const KEY = 'fogcity.phone.results';
/**
 * How the rivals drive by level: their pace, how hard they fight for the places in front of the player (RULES.push), how many seconds
 * more they want to be in front of the player at the line (`edge`), how often they go for the player's car (`hard`, rough.mjs), and how
 * much stronger their engines are after a rocket has hit one of them (RULES.answer).
 * A new player starts at `first`. After `dry` races without a win their day is a bad one: `chance` seconds less.
 */
export const LEVELS = Object.freeze({ first: 2, most: 10, easiest: .976, step: .012, calm: .6, push: .9, fight: .15, edge: 1.5, more: .2, dry: 3, chance: 1.5, rough: .3, rougher: .09, answer: 0, louder: .022 });
const over = (level) => level - LEVELS.first;
export const paceAt = (level) => LEVELS.easiest + LEVELS.step * level;
export const pushAt = (level) => Math.max(LEVELS.calm, LEVELS.push + LEVELS.fight * over(level));
export const edgeAt = (level, dry = 0) => LEVELS.edge + LEVELS.more * over(level) - (dry >= LEVELS.dry ? LEVELS.chance : 0);
export const answerAt = (level) => Math.max(0, LEVELS.answer + LEVELS.louder * over(level));
export const hardAt = (level) => Math.max(0, Math.min(1, LEVELS.rough + LEVELS.rougher * over(level)));
const whole = (n) => Number.isInteger(n) && n >= 0 && n <= LEVELS.most;

/**
 * `storage`: localStorage, or null for a race that must not be remembered (it keeps the rivals of RULES.pace). `piece`: of the street
 * (tour.mjs). The times of the first one stand beside the level, where an earlier version kept them, and another one's under its name.
 */
export function createResults(storage = null, piece = 'piers') {
  const best = { there: null, back: null }; let level = LEVELS.first, dry = 0; // (`dry`: races in a row at this level without a win)
  const read = () => { try { return JSON.parse(storage?.getItem(KEY) ?? 'null') ?? {}; } catch { return {}; /* storage is optional */ } };
  const saved = read(), times = piece === 'piers' ? saved : saved[piece] ?? {};
  if (times.best > 0) best.there = times.best;
  if (times.back > 0) best.back = times.back;
  if (whole(saved.level)) level = saved.level;
  if (whole(saved.dry)) dry = saved.dry;
  return {
    get pace() { return storage ? paceAt(level) : RULES.pace; },
    get push() { return storage ? pushAt(level) : RULES.push; },
    get edge() { return storage ? edgeAt(level, dry) : 0; },
    get hard() { return storage ? hardAt(level) : RULES.hard; },
    get answer() { return storage ? answerAt(level) : RULES.answer; },
    get best() { return best.there; },
    /** The player's best times on this piece: { there, back }, null before the first race. */
    get times() { return { ...best }; },
    get level() { return level; },
    /** A race is over (`back`: the way back). Returns what the result screen says: the best time so far, and whether this race beat it. */
    finish(place, seconds, cars = RULES.cars, back = false) {
      const way = back ? 'back' : 'there', before = best[way], record = before !== null && seconds < before;
      if (before === null || record) best[way] = seconds;
      // (a win: one level up. A place in the last half: one down. The third race without a win: one down, and the next one is a chance)
      if (place === 1) { level = Math.min(LEVELS.most, level + 1); dry = 0; }
      else { dry = dry >= LEVELS.dry ? 1 : dry + 1; if (place > cars / 2 || dry === LEVELS.dry) level = Math.max(0, level - 1); }
      const mine = { best: best.there, back: best.back };
      try { storage?.setItem(KEY, JSON.stringify({ ...read(), ...(piece === 'piers' ? mine : { [piece]: mine }), level, dry })); } catch { /* storage is optional */ }
      return storage ? { best: before, record } : {};
    },
  };
}
