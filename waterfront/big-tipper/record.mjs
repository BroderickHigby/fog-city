// The big tipper's record on this device ('fog-city-bigtip.v1'): paid fares since the last big tip, and the trips already
// paid one (so a reload or a repeated event never pays it twice). Storage is optional: without it the count lives for the visit.
export const KEY = 'fog-city-bigtip.v1';
const KEEP = 64;

export function createBigTipRecord(storage = null) {
  let data = { since: 0, paid: [], total: 0, count: 0 };
  try {
    const saved = JSON.parse(storage?.getItem?.(KEY) ?? 'null');
    if (saved && Number.isSafeInteger(saved.since) && saved.since >= 0 && Array.isArray(saved.paid)) {
      data = { since: saved.since, paid: saved.paid.filter((t) => typeof t === 'string').slice(-KEEP), total: Math.max(0, saved.total | 0), count: Math.max(0, saved.count | 0) };
    }
  } catch { /* a broken record starts again */ }
  const save = () => { try { storage?.setItem?.(KEY, JSON.stringify(data)); } catch { /* storage is optional */ } };
  return {
    data: () => ({ ...data, paid: data.paid.slice() }),
    /** Was this trip already paid a big tip? */
    has: (tripId) => data.paid.includes(String(tripId)),
    /** A paid fare that was no big tipper. */
    plain() { data.since += 1; save(); },
    /** A big tip for `tripId` of `cents`. False when that trip already had one. */
    tipped(tripId, cents) {
      const id = String(tripId);
      if (data.paid.includes(id)) return false;
      data = { since: 0, paid: [...data.paid, id].slice(-KEEP), total: data.total + cents, count: data.count + 1 };
      save();
      return true;
    },
  };
}
