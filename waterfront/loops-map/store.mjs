// The map's own record (waterfront/loops-map): the relics the radar has woken for, so their search circles stay on
// the map after the player drove on. Everything else the map shows is the other modules' own record.
// Pure but for the storage it is handed (localStorage, or null in a private window: then it lives for the session).
// A broken or foreign record never throws: the map starts with no circles of its own.
//
//   fog-city-map.v1 = { v: 1, woke: [relic id, ...] }
// A relic wakes once for ever, so the record is written at most fifty times in all: each time at once.

export const KEY = 'fog-city-map.v1';
/** More than this many ids is no record of this game (fifty relics). */
const MAX_IDS = 200;

/** The ids of a stored record (text), or [] for none, a broken one or a foreign one. */
export function parse(text) {
  let raw = null;
  try { raw = typeof text === 'string' ? JSON.parse(text) : null; } catch { raw = null; }
  if (!raw || typeof raw !== 'object' || raw.v !== 1 || !Array.isArray(raw.woke)) return [];
  return [...new Set(raw.woke.filter((id) => typeof id === 'string' && id.length > 0 && id.length <= 64))].slice(0, MAX_IDS);
}

/** `storage`: localStorage, a fake with getItem/setItem, or null. */
export function createMapStore(storage) {
  let text = null;
  try { text = storage?.getItem(KEY) ?? null; } catch { text = null; }
  const woke = new Set(parse(text));
  let saves = 0;
  function save() {
    if (!storage) return false;
    try { storage.setItem(KEY, JSON.stringify({ v: 1, woke: [...woke] })); saves++; return true; } catch { return false; } // (full or blocked: the session keeps its own)
  }
  return {
    woke: (id) => woke.has(id),
    /** The radar woke for this relic. False when it had before. */
    wake(id) {
      if (typeof id !== 'string' || !id || woke.has(id) || woke.size >= MAX_IDS) return false;
      woke.add(id);
      save();
      return true;
    },
    count: () => woke.size,
    ids: () => [...woke],
    info: () => ({ woke: woke.size, saves, stored: Boolean(storage) }),
  };
}
