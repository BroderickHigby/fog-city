// The mixer's record (localStorage 'fog-city-mixer.v1'): the runs' serial (each run's wallet line carries it), how
// the runs ended, the best times, the pay, which tips the player has seen, and the wallet lines: owed (judged, not
// yet in the wallet) and booked (in the wallet), so a reload pays nothing twice and loses nothing owed.
// Pure: no DOM; storage is injected (null: the record lives in memory).
import { PAY_MOST } from './rules.mjs';

export const STORAGE_KEY = 'fog-city-mixer.v1';
/** Booked line ids kept (the wallet itself forgets after 128 lines of every kind). */
export const KEEP_BOOKED = 200;
export const KEEP_OWED = 20;
/** The tips shown once: passing near the lawn, the first "?", the first corner. */
export const TIPS = Object.freeze(['near', 'look', 'corner']);

const count = (n) => (Number.isSafeInteger(n) && n >= 0 ? n : 0);
const time = (t) => (typeof t === 'number' && Number.isFinite(t) && t > 0 && t < 3600 ? Math.round(t * 10) / 10 : null);

const empty = () => ({
  v: 1, serial: 0, runs: 0, escapes: 0, clean: 0, unseen: 0, caught: 0, late: 0, left: 0, corners: 0, cents: 0,
  best: null, bestClean: null, bestUnseen: null, tips: [], owed: [], booked: [],
});

const lineOk = (o) => o && typeof o.id === 'string' && /^mixer:\d+$/.test(o.id) && Number.isSafeInteger(o.cents) && o.cents > 0 && o.cents <= PAY_MOST;

/** A saved record made safe: bad numbers zero, unknown tips dropped, lists cut to size. */
export function cleanRecord(raw) {
  const r = empty();
  if (!raw || typeof raw !== 'object' || raw.v !== 1) return r;
  for (const k of ['serial', 'runs', 'escapes', 'clean', 'unseen', 'caught', 'late', 'left', 'corners', 'cents']) r[k] = count(raw[k]);
  r.escapes = Math.min(r.escapes, r.runs); r.clean = Math.min(r.clean, r.escapes); r.unseen = Math.min(r.unseen, r.clean);
  for (const k of ['best', 'bestClean', 'bestUnseen']) r[k] = time(raw[k]);
  r.tips = Array.isArray(raw.tips) ? [...new Set(raw.tips.filter((t) => TIPS.includes(t)))] : [];
  r.booked = Array.isArray(raw.booked) ? raw.booked.filter((id) => typeof id === 'string' && /^mixer:\d+$/.test(id)).slice(-KEEP_BOOKED) : [];
  const booked = new Set(r.booked);
  r.owed = Array.isArray(raw.owed) ? raw.owed.filter((o) => lineOk(o) && !booked.has(o.id)).map((o) => ({ id: o.id, cents: o.cents })).slice(-KEEP_OWED) : [];
  // (every line ever owed carries a serial the record has handed out: a new run never reuses one)
  r.serial = Math.max(r.serial, r.runs, ...[...r.owed.map((o) => o.id), ...r.booked].map((id) => Number(id.slice(6))), 0);
  return r;
}

/** The record over `storage` (localStorage or a test's stand-in, or null). */
export function createRecord(storage = null) {
  let r = empty(), dirty = false;
  try { const text = storage?.getItem(STORAGE_KEY); if (text) r = cleanRecord(JSON.parse(text)); } catch { r = empty(); }
  const changed = () => { dirty = true; };
  const better = (a, b) => (a === null || b < a ? b : a);
  return {
    /** A run starts: its serial (write the record at once, so a reload never hands it out again) and whether it is the first. */
    begin() {
      const first = r.runs === 0;
      r.serial++; r.runs++;
      changed();
      return { serial: r.serial, first };
    },
    /**
     * A run ended (rules.mjs resultOf). Paid: its line is owed until booked. Returns false when this run was already
     * judged (a repeated end): nothing changes then.
     */
    judged(result) {
      if (!result || typeof result.id !== 'string' || !/^mixer:\d+$/.test(result.id)) return false;
      if (r.booked.includes(result.id) || r.owed.some((o) => o.id === result.id) || r.judgedLast === result.id) return false;
      r.judgedLast = result.id;
      r.corners += count(result.cornered);
      if (result.escaped) {
        r.escapes++;
        r.best = better(r.best, result.seconds);
        if (result.clean) { r.clean++; r.bestClean = better(r.bestClean, result.seconds); }
        if (result.unseen) { r.unseen++; r.bestUnseen = better(r.bestUnseen, result.seconds); }
      } else if (result.how === 'caught') r.caught++;
      else if (result.how === 'late') r.late++;
      else r.left++;
      if (result.escaped && result.cents > 0) {
        r.cents += result.cents;
        r.owed.push({ id: result.id, cents: Math.min(PAY_MOST, result.cents) });
        if (r.owed.length > KEEP_OWED) r.owed.shift();
      }
      changed();
      return true;
    },
    hasOwed: () => r.owed.length > 0,
    owed: () => r.owed.map((o) => ({ ...o })),
    /** A line is in the wallet: it moves from owed to booked. */
    booked(id) {
      const i = r.owed.findIndex((o) => o.id === id);
      if (i < 0) return false;
      r.owed.splice(i, 1);
      r.booked.push(id);
      if (r.booked.length > KEEP_BOOKED) r.booked.splice(0, r.booked.length - KEEP_BOOKED);
      changed();
      return true;
    },
    isBooked: (id) => r.booked.includes(id),
    totals: () => ({
      runs: r.runs, escapes: r.escapes, clean: r.clean, unseen: r.unseen, caught: r.caught, late: r.late, left: r.left,
      corners: r.corners, cents: r.cents, best: r.best, bestClean: r.bestClean, bestUnseen: r.bestUnseen,
    }),
    /** Has the player seen tip `id` (TIPS)? */
    told: (id) => r.tips.includes(id),
    tell(id) { if (TIPS.includes(id) && !r.tips.includes(id)) { r.tips.push(id); changed(); } },
    dirty: () => dirty,
    /** Write the record if it changed (never every frame: index.js calls it after a change and on pagehide). */
    flush() {
      if (!dirty) return;
      dirty = false;
      const { judgedLast, ...out } = r;
      try { storage?.setItem(STORAGE_KEY, JSON.stringify(out)); } catch { /* a full or closed storage: the record lives on in memory */ }
    },
  };
}
