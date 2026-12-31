// How many cars this computer can race, measured before the first race (issue: a race on a Surface Book 3 with Intel
// Iris Plus ran at 4 frames a second with 24 cars). Later races go by the frames the player drove (field.mjs
// fieldSizeFor); the first race from the start menu has none yet, so behind the menu the field on the grid drives a few
// ticks of its race on a copy nobody sees, and the time each tick takes says how many cars the race can carry. It is
// decided before the grid, and a race never changes its number of cars once it has them.
// Pure: the caller times the ticks (index.js trialField) and hands the milliseconds in.
import { FIELD_SIZE } from './field.mjs';

/**
 * `ticks`: timed ticks, after `skip` that are not counted (the first ones compile code and fill caches). The answer is
 * the tick at `at` (a quarter of the way up from the fastest), so a busy moment of the computer (another program, a
 * garbage collection) does not cost it its cars. Ticks that vary by more than `steady` times between the quarter and
 * three quarters mark are measured again, up to `again` times. `budget`: milliseconds one tick of the rivals may take; a
 * race runs 60 ticks a second and still has to draw its picture. A field within `close` of the budget keeps its size:
 * when it is close, the larger field. A size kept from an earlier visit changes only past `margin` of its limit.
 */
export const TRIAL = Object.freeze({ ticks: 20, skip: 4, at: .25, steady: 2, again: 2, budget: 5, close: 1.15, margin: 1.25 });

const quantile = (list, q) => { const s = [...list].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(q * s.length))]; };

/**
 * The cars a race may have when one rival's share of a tick is `perCar` ms: the full field, FIELD_SIZE.slow, or .slowest.
 * `kept`: the size this device chose on an earlier visit (KEPT_KEY). It stays unless the new measurement is clearly on
 * the other side: a computer near a limit does not change its race from one visit to the next.
 */
export function fieldSizeForTrial(perCar, phone = false, kept = null) {
  const most = phone ? FIELD_SIZE.phone : FIELD_SIZE.full;
  if (!(perCar > 0)) return kept ?? most;
  const fits = (cars, room = TRIAL.close) => perCar * (cars - 1) <= TRIAL.budget * room; // (the rivals are stepped; the player's car is not among them)
  const size = fits(most) ? most : fits(FIELD_SIZE.slow) ? FIELD_SIZE.slow : FIELD_SIZE.slowest;
  if (!(kept > 1) || kept > most || size === kept) return size;
  // (fewer cars than before only when the kept size is well over the limit; more only when the new size is well under it)
  return size < kept ? (fits(kept, TRIAL.close * TRIAL.margin) ? kept : size) : (fits(size, 1 / TRIAL.margin) ? size : kept);
}

/** Where a device keeps the size it chose (localStorage). */
export const KEPT_KEY = 'fog-city-race-field.v1';
export function keptSize(storage = globalThis.localStorage) {
  try { const n = Number(JSON.parse(storage?.getItem(KEPT_KEY) ?? 'null')?.cars); return n > 1 ? n : null; } catch { return null; }
}
export function keepSize(cars, storage = globalThis.localStorage) {
  try { storage?.setItem(KEPT_KEY, JSON.stringify({ cars })); } catch { /* full or blocked: chosen again next visit */ }
}

/** The measurement: feed(ms, rivals) once a timed tick; done() once it has a steady answer; perCar() ms per rival. */
export function createFieldTrial({ ticks = TRIAL.ticks, skip = TRIAL.skip, again = TRIAL.again } = {}) {
  let seen = [], skipped = 0, tries = 0, answer = null;
  return {
    feed(ms, rivals) {
      if (answer !== null || !(ms >= 0) || !(rivals > 0)) return;
      if (skipped < skip) { skipped++; return; }
      seen.push(ms / rivals);
      if (seen.length < ticks) return;
      const low = quantile(seen, TRIAL.at), high = quantile(seen, 1 - TRIAL.at);
      // (an uneven run is measured again; the last one counts whatever it is)
      if (high > TRIAL.steady * low && tries < again) { tries++; seen = []; return; }
      answer = low;
    },
    done: () => answer !== null,
    perCar: () => answer,
    info: () => ({ ticks: seen.length, tries: tries + 1, perCar: answer }),
  };
}
