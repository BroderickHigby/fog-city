// The sticky loop's own record, stored locally (localStorage, one key): the best shift, the last
// shifts, the opening race's runs and best time, and the player's name. No server. A blocked or
// missing storage is a fresh record every load, and the game plays the same.
export const STORE_KEY = 'fog-city-sticky.v1';
const fresh = () => ({ bestShift: 0, shifts: [], opening: { runs: 0, best: null, bestPlace: null }, name: null, rides: 0 });

export function createStore(storage = null) {
  let data = fresh();
  try { const saved = JSON.parse(storage?.getItem(STORE_KEY) ?? 'null'); if (saved && typeof saved === 'object') data = { ...fresh(), ...saved, opening: { ...fresh().opening, ...(saved.opening ?? {}) } }; }
  catch { data = fresh(); }
  const save = () => { try { storage?.setItem(STORE_KEY, JSON.stringify(data)); } catch { /* storage is optional */ } };
  return {
    read: () => structuredClone(data),
    /** A finished shift: kept (the last 20) and the best updated. Returns { best, isBest }. */
    shift(cents, fares) {
      const isBest = cents > data.bestShift;
      data.shifts = [...data.shifts, { cents, fares, at: Date.now() }].slice(-20);
      if (isBest) data.bestShift = cents;
      save();
      return { best: data.bestShift, isBest };
    },
    /** An opening race finished: its time (s) and place. */
    opening(seconds, place) {
      const o = data.opening;
      data.opening = { runs: o.runs + 1, best: o.best === null || seconds < o.best ? seconds : o.best, bestPlace: o.bestPlace === null || place < o.bestPlace ? place : o.bestPlace };
      save();
      return data.opening;
    },
    setName(name) { data.name = name; save(); },
    ride() { data.rides++; save(); },
  };
}
