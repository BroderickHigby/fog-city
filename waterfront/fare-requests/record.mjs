// The riders' requests, the record (localStorage 'fog-city-requests.v1'): how many of each kind were asked and
// met, the kinds asked last (so a rider never asks what the last one did), how many fares in a row went without
// a request, and the tip lines: owed (judged met, not yet in the wallet) and booked (in the wallet), so a reload
// pays nothing twice and loses nothing owed. Pure: no DOM; storage is injected (null: the record lives in memory).
import { KIND_IDS } from './rules.mjs';

export const STORAGE_KEY = 'fog-city-requests.v1';
/** Booked tip ids kept (the wallet itself forgets after 128 lines of every kind). */
export const KEEP_BOOKED = 200;
/** Owed lines kept at most (each is paid at the next quiet moment, so there is seldom more than one). */
export const KEEP_OWED = 20;

const empty = () => ({
  v: 1,
  kinds: Object.fromEntries(KIND_IDS.map((k) => [k, { asked: 0, met: 0 }])),
  last: null, dry: 0, fares: 0, tips: 0,
  owed: [], booked: [],
});

const count = (n) => (Number.isSafeInteger(n) && n >= 0 ? n : 0);

/** A saved record made safe: unknown kinds dropped, bad numbers zero, lists cut to size. */
export function cleanRecord(raw) {
  const r = empty();
  if (!raw || typeof raw !== 'object' || raw.v !== 1) return r;
  for (const k of KIND_IDS) {
    const s = raw.kinds?.[k];
    if (s) { r.kinds[k].asked = count(s.asked); r.kinds[k].met = Math.min(count(s.met), r.kinds[k].asked); }
  }
  r.last = KIND_IDS.includes(raw.last) ? raw.last : null;
  r.dry = count(raw.dry); r.fares = count(raw.fares); r.tips = count(raw.tips);
  r.booked = Array.isArray(raw.booked) ? raw.booked.filter((id) => typeof id === 'string' && id.startsWith('request:')).slice(-KEEP_BOOKED) : [];
  const booked = new Set(r.booked);
  r.owed = Array.isArray(raw.owed) ? raw.owed.filter((o) => o && typeof o.id === 'string' && o.id.startsWith('request:') && !booked.has(o.id)
    && Number.isSafeInteger(o.cents) && o.cents > 0 && KIND_IDS.includes(o.kind)).map((o) => ({ id: o.id, cents: o.cents, kind: o.kind, title: String(o.title ?? ''), line: String(o.line ?? '') })).slice(-KEEP_OWED) : [];
  return r;
}

/** The record over `storage` (localStorage or a test's stand-in, or null). */
export function createRecord(storage = null) {
  let r = empty(), dirty = false;
  try { const text = storage?.getItem(STORAGE_KEY); if (text) r = cleanRecord(JSON.parse(text)); } catch { r = empty(); }
  const changed = () => { dirty = true; };
  return {
    /** A fare was boarded: `kind` asked, or null (no request this fare). */
    boarded(kind) {
      r.fares++;
      if (kind && r.kinds[kind]) { r.last = kind; r.dry = 0; } else r.dry++;
      changed();
    },
    /**
     * A request was judged at the drop-off. Met with `cents` > 0: a tip line `id` is owed until booked. Returns
     * false when this id was already judged (a repeated event): nothing changes then.
     */
    judged({ id, kind, met, cents = 0, title = '', line = '' }) {
      if (!r.kinds[kind] || typeof id !== 'string') return false;
      if (r.booked.includes(id) || r.owed.some((o) => o.id === id)) return false;
      r.kinds[kind].asked++;
      if (met) r.kinds[kind].met++;
      if (met && cents > 0) { r.owed.push({ id, cents, kind, title, line }); if (r.owed.length > KEEP_OWED) r.owed.shift(); }
      changed();
      return true;
    },
    /** Any tip line still to book (cheap: for the frame). */
    hasOwed: () => r.owed.length > 0,
    /** The tip lines still to book: [{ id, cents, kind, title, line }]. */
    owed: () => r.owed.map((o) => ({ ...o })),
    /** A tip line is in the wallet: it moves from owed to booked. */
    booked(id) {
      const i = r.owed.findIndex((o) => o.id === id);
      if (i < 0) return false;
      r.tips += r.owed[i].cents;
      r.owed.splice(i, 1);
      r.booked.push(id);
      if (r.booked.length > KEEP_BOOKED) r.booked.splice(0, r.booked.length - KEEP_BOOKED);
      changed();
      return true;
    },
    isBooked: (id) => r.booked.includes(id),
    last: () => r.last,
    dry: () => r.dry,
    totals() {
      let asked = 0, met = 0;
      for (const k of KIND_IDS) { asked += r.kinds[k].asked; met += r.kinds[k].met; }
      return { asked, met, tips: r.tips, fares: r.fares, kinds: Object.fromEntries(KIND_IDS.map((k) => [k, { ...r.kinds[k] }])) };
    },
    dirty: () => dirty,
    /** Write the record if it changed (never every frame: index.js calls it after a change and on pagehide). */
    flush() {
      if (!dirty) return;
      dirty = false;
      try { storage?.setItem(STORAGE_KEY, JSON.stringify(r)); } catch { /* a full or closed storage: the record lives on in memory */ }
    },
  };
}
