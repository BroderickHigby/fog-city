// The save record of the relics: which were found and when, and which bonuses were paid.
// Pure but for the storage it is handed (localStorage, or null in a private window: then it lives
// for the session). A broken or foreign record never throws: the collection starts empty.
//
//   fog-city-relics.v1 = { v: 1, found: { <relic id>: <time, ms> }, bonus: { <set id> | 'all': <time, ms> }, met: 1? }
//   (`met`: the player has been shown what the radar is, once)

export const KEY = 'fog-city-relics.v1';

const stamps = (o, keep) => {
  const out = new Map();
  if (!o || typeof o !== 'object' || Array.isArray(o)) return out;
  for (const [k, v] of Object.entries(o)) {
    if (keep && !keep(k)) continue;
    out.set(k, Number.isFinite(v) && v > 0 ? v : 0);
  }
  return out;
};

/**
 * Read a stored record. `known(id)` (optional) counts only the relic ids of this version of the game, so a
 * relic that was taken out later does not count for ever; the others are kept aside (`other`) and written
 * back unchanged, so an older copy of the game in another tab or a rollback does not erase newer finds.
 */
export function parse(text, known = null) {
  let raw = null;
  try { raw = typeof text === 'string' ? JSON.parse(text) : null; } catch { raw = null; }
  if (!raw || typeof raw !== 'object' || raw.v !== 1) return { found: new Map(), other: new Map(), bonus: new Map(), met: false };
  return { found: stamps(raw.found, known), other: known ? stamps(raw.found, (id) => !known(id)) : new Map(), bonus: stamps(raw.bonus, null), met: Boolean(raw.met) };
}

/** `storage`: localStorage or null. `now()`: the clock (ms). `known(id)`: see parse. */
export function createRelicStore(storage, { now = Date.now, known = null } = {}) {
  let text = null;
  try { text = storage?.getItem(KEY) ?? null; } catch { text = null; }
  const rec = parse(text, known);
  let saves = 0;
  function save() {
    saves++;
    if (!storage) return false;
    try {
      const body = { v: 1, found: Object.fromEntries([...rec.other, ...rec.found]), bonus: Object.fromEntries(rec.bonus) };
      if (rec.met) body.met = 1;
      storage.setItem(KEY, JSON.stringify(body));
      return true;
    } catch { return false; } // (full or blocked: the session keeps its own count)
  }
  return {
    has: (id) => rec.found.has(id),
    /** When it was found (ms), or 0. */
    at: (id) => rec.found.get(id) ?? 0,
    /** Mark a relic found. False when it already was. */
    add(id) {
      if (rec.found.has(id)) return false;
      rec.found.set(id, now());
      save();
      return true;
    },
    count: () => rec.found.size,
    ids: () => [...rec.found.keys()],
    bonusPaid: (key) => rec.bonus.has(key),
    /** Mark a bonus paid (a set id, or 'all'). False when it already was. */
    payBonus(key) {
      if (rec.bonus.has(key)) return false;
      rec.bonus.set(key, now());
      save();
      return true;
    },
    met: () => rec.met,
    setMet() { if (!rec.met) { rec.met = true; save(); } },
    info: () => ({ found: rec.found.size, bonus: [...rec.bonus.keys()], met: rec.met, saves, stored: Boolean(storage) }),
  };
}
