// The streets record in this browser (localStorage 'fog-city-streets.v1'): which blocks are driven and which
// milestones are told and paid. Pure apart from the storage object handed in; with none (a private window) the
// count lives for the session. A damaged record starts fresh and never throws.
//
//   { v: 1, n: '<the driven blocks>', x: [ids of another shape], d: { districtId: step }, c: step }
//
// The blocks are stored by their stable ids (`c<CNN>`), not by their place in the road file, so a record made
// with an older road graph still loads. `n` holds the numbers of the ids in rising order, each as the step from
// the one before, in base 32 with five bits a character and a sixth bit for "more follows" (the VLQ of source
// maps). All 15,670 blocks of the city take about 34 KB (store.spec-node.mjs checks: under 100 KB).

export const STORE_KEY = 'fog-city-streets.v1';
/** Ids that are not `c<digits>` are kept as text, up to this many (no road graph has had one yet). */
const MAX_ODD = 2000;
const DIGITS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const VALUE = new Int8Array(128).fill(-1);
for (let i = 0; i < DIGITS.length; i++) VALUE[DIGITS.charCodeAt(i)] = i;

/** Whole numbers in rising order as text. A repeat, a number out of order and anything that is no whole number are left out. */
export function packNumbers(sorted) {
  let out = '', last = -1;
  for (let i = 0; i < sorted.length; i++) {
    const v = sorted[i];
    if (!Number.isSafeInteger(v) || v <= last) continue;
    let step = last < 0 ? v : v - last;
    last = v;
    do { const digit = step % 32; step = (step - digit) / 32; out += DIGITS[step > 0 ? digit + 32 : digit]; } while (step > 0);
  }
  return out;
}

/** The numbers of packNumbers(). Text damaged at some point gives the numbers before that point. */
export function unpackNumbers(text) {
  const out = [];
  if (typeof text !== 'string') return out;
  let value = 0, scale = 1, last = -1;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i), digit = code < 128 ? VALUE[code] : -1;
    if (digit < 0) return out;
    value += (digit & 31) * scale;
    if (digit & 32) { scale *= 32; if (scale > 2 ** 45) return out; continue; }
    last = last < 0 ? value : last + value;
    if (!Number.isSafeInteger(last)) return out;
    out.push(last);
    value = 0; scale = 1;
  }
  return out;
}

/** A stored record as { ids: [edge ids], d: { districtId: step }, c: step }; anything malformed is an empty record. */
export function parseRecord(text) {
  const fresh = { ids: [], d: {}, c: 0 };
  try {
    const r = JSON.parse(text ?? 'null');
    if (!r || typeof r !== 'object' || r.v !== 1) return fresh;
    const ids = unpackNumbers(r.n).map((v) => 'c' + v);
    if (Array.isArray(r.x)) for (const id of r.x.slice(0, MAX_ODD)) if (typeof id === 'string' && id && id.length <= 40) ids.push(id);
    const d = {};
    if (r.d && typeof r.d === 'object' && !Array.isArray(r.d)) {
      for (const [id, step] of Object.entries(r.d)) if (Number.isSafeInteger(step) && step > 0 && step <= 100) d[id] = step;
    }
    return { ids, d, c: Number.isSafeInteger(r.c) && r.c > 0 && r.c <= 100 ? r.c : 0 };
  } catch { return fresh; }
}

/** The text to store for a snapshot { nums (sorted), odd, d, c } (tally.snapshot()). */
export function formatRecord({ nums = [], odd = [], d = {}, c = 0 } = {}) {
  return JSON.stringify({ v: 1, n: packNumbers(nums), x: odd.slice(0, MAX_ODD), d, c });
}

/** storage: a localStorage-like object, or null. */
export function createStreetStore(storage = null) {
  let persistent = Boolean(storage), record = parseRecord(null), written = null;
  if (persistent) { try { record = parseRecord(storage.getItem(STORE_KEY)); } catch { persistent = false; } }
  return {
    /** The record as it was at the start: { ids, d, c }. */
    read: () => record,
    /** Store a snapshot. Returns true when it is in storage (false: no storage, or it is full or blocked; the count goes on in memory). */
    write(snapshot) {
      if (!persistent) return false;
      try {
        const text = formatRecord(snapshot);
        if (text !== written) { storage.setItem(STORE_KEY, text); written = text; }
        return true;
      } catch { return false; }
    },
    persistent: () => persistent,
  };
}
