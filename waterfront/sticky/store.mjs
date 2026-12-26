// The sticky loop's own record, stored locally (localStorage, one key): the best shift, the last
// shifts, the opening race's runs and best time, and the player's name. No server. A blocked or
// missing storage is a fresh record every load, and the game plays the same.
import { OPENING_RECORD } from './board.mjs';

export const STORE_KEY = 'fog-city-sticky.v1';
const key = OPENING_RECORD.id;
const fresh = () => ({ bestShift: 0, shifts: [], [key]: { runs: 0, best: null, bestPlace: null }, name: null, rides: 0 });

export function createStore(storage = null) {
  let data = fresh();
  try {
    const saved = JSON.parse(storage?.getItem(STORE_KEY) ?? 'null');
    if (saved && typeof saved === 'object') data = { ...data, ...saved, [key]: { ...data[key], ...saved[key] } };
  }
  catch { data = fresh(); }
  const save = () => { try { storage?.setItem(STORE_KEY, JSON.stringify(data)); } catch { /* storage is optional */ } };
  return {
    // Keep the southbound record at its original key on disk. Callers see
    // only the current course under the existing read().opening API.
    read() {
      const { [key]: opening, ...rest } = data;
      return structuredClone({ ...rest, opening });
    },
    /** A finished shift: kept (the last 20) and the best updated. Returns { best, isBest }. */
    shift(cents, fares) {
      const isBest = cents > data.bestShift;
      data.shifts = [...data.shifts, { cents, fares, at: Date.now() }].slice(-20);
      if (isBest) data.bestShift = cents;
      save();
      return { best: data.bestShift, isBest };
    },
    /** An opening race finished: its time (s) and place, under its record's id (board.mjs courseRecord). */
    opening(seconds, place, id = key) {
      const o = data[id] ?? { runs: 0, best: null, bestPlace: null };
      data[id] = { runs: o.runs + 1, best: o.best === null || seconds < o.best ? seconds : o.best, bestPlace: o.bestPlace === null || place < o.bestPlace ? place : o.bestPlace };
      save();
      return data[id];
    },
    setName(name) { data.name = name; save(); },
    ride() { data.rides++; save(); },
  };
}
