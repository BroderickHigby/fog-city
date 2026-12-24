// The coin viewers' record (localStorage 'fog-city-viewers.v1'): the looks' serial (each look's wallet lines carry
// it), the looks and the paid looks at each viewer with the best score, the landmarks learned at each viewer (named
// right and seen, or caught and told right), the totals, whether the player was shown how to flag, and the wallet
// lines: owed (judged, not yet in the wallet) and booked (in the wallet), so a reload pays nothing twice and loses
// nothing owed. The quarter is a line of its own, owed from the moment the look starts.
// Pure: no DOM; storage is injected (null: the record lives in memory).
import { VIEWERS } from './places.mjs';
import { COIN_CENTS, PAY, coinId } from './rules.mjs';

export const STORAGE_KEY = 'fog-city-viewers.v1';
/** Booked line ids kept (the wallet itself forgets after 128 lines of every kind). */
export const KEEP_BOOKED = 200;
/** Owed lines kept at most (each is booked at once, so there is seldom more than two). */
export const KEEP_OWED = 20;

const MARKS_OF = new Map(VIEWERS.map((v) => [v.id, new Set(v.marks)]));
const count = (n) => (Number.isSafeInteger(n) && n >= 0 ? n : 0);

const empty = () => ({
  v: 1, serial: 0, looks: 0, paid: 0, unpaid: 0, cents: 0, caught: 0, missed: 0, falseFlags: 0, taught: false,
  viewers: Object.fromEntries(VIEWERS.map((v) => [v.id, { looks: 0, paid: 0, best: 0 }])),
  learned: Object.fromEntries(VIEWERS.map((v) => [v.id, []])),
  owed: [], booked: [],
});

/** A wallet line the record may owe: a look's pay (1 cent to the most a look pays) or its quarter (minus 25). */
function lineOk(o) {
  if (!o || typeof o.id !== 'string' || !/^viewer:[a-z]+-\d+(-coin)?$/.test(o.id) || !Number.isSafeInteger(o.cents)) return false;
  return o.id.endsWith('-coin') ? o.cents === -COIN_CENTS : o.cents > 0 && o.cents <= PAY.most;
}

/** A saved record made safe: unknown viewers and landmarks dropped, bad numbers zero, lists cut to size. */
export function cleanRecord(raw) {
  const r = empty();
  if (!raw || typeof raw !== 'object' || raw.v !== 1) return r;
  for (const k of ['serial', 'looks', 'paid', 'unpaid', 'cents', 'caught', 'missed', 'falseFlags']) r[k] = count(raw[k]);
  r.taught = raw.taught === true;
  for (const v of VIEWERS) {
    const s = raw.viewers?.[v.id];
    if (s) { const looks = count(s.looks); r.viewers[v.id] = { looks, paid: Math.min(count(s.paid), looks), best: count(s.best) }; }
    const seen = raw.learned?.[v.id], marks = MARKS_OF.get(v.id);
    if (Array.isArray(seen)) r.learned[v.id] = [...new Set(seen.filter((id) => typeof id === 'string' && marks.has(id)))];
  }
  // (every line ever owed carries a serial the record has handed out: a new look never reuses one)
  r.booked = Array.isArray(raw.booked) ? raw.booked.filter((id) => typeof id === 'string' && id.startsWith('viewer:')).slice(-KEEP_BOOKED) : [];
  const booked = new Set(r.booked);
  r.owed = Array.isArray(raw.owed) ? raw.owed.filter((o) => lineOk(o) && !booked.has(o.id)).map((o) => ({ id: o.id, cents: o.cents })).slice(-KEEP_OWED) : [];
  const serials = [...r.owed.map((o) => o.id), ...r.booked].map((id) => Number(/-(\d+)(?:-coin)?$/.exec(id)?.[1] ?? 0));
  r.serial = Math.max(r.serial, ...serials, 0);
  return r;
}

/** The record over `storage` (localStorage or a test's stand-in, or null). */
export function createRecord(storage = null) {
  let r = empty(), dirty = false;
  try { const text = storage?.getItem(STORAGE_KEY); if (text) r = cleanRecord(JSON.parse(text)); } catch { r = empty(); }
  const changed = () => { dirty = true; };
  const owe = (id, cents) => {
    if (r.booked.includes(id) || r.owed.some((o) => o.id === id)) return false;
    r.owed.push({ id, cents });
    if (r.owed.length > KEEP_OWED) r.owed.shift();
    return true;
  };
  return {
    /**
     * A look starts at viewer `id`: its serial (write the record at once, so a reload never hands it out again),
     * whether it is the first paid look there (`first`) and the player's first look ever (`firstEver`). The quarter
     * is owed from now. Null for an unknown viewer.
     */
    begin(id) {
      const v = r.viewers[id];
      if (!v) return null;
      const firstEver = r.looks === 0;
      r.serial++; r.looks++; v.looks++;
      owe(coinId(id, r.serial), -COIN_CENTS);
      changed();
      return { serial: r.serial, first: v.paid === 0, firstEver };
    },
    /**
     * A look ended (rules.mjs lookResult). Paid: its pay line is owed until booked. The landmarks learned count
     * either way. Returns false when this look was already judged (a repeated end): nothing changes then.
     */
    judged(result) {
      const v = r.viewers[result?.viewer];
      if (!v || typeof result.id !== 'string' || r.booked.includes(result.id) || r.owed.some((o) => o.id === result.id)) return false;
      const marks = MARKS_OF.get(result.viewer), seen = r.learned[result.viewer];
      for (const m of result.learned ?? []) if (marks.has(m) && !seen.includes(m)) seen.push(m);
      if (result.paid && result.cents > 0) {
        r.paid++; v.paid++;
        v.best = Math.max(v.best, count(result.score));
        r.cents += result.cents;
        r.caught += count(result.caught); r.missed += count(result.missed); r.falseFlags += count(result.falseFlags);
        owe(result.id, Math.min(PAY.most, result.cents));
      } else r.unpaid++;
      changed();
      return true;
    },
    /** Any line still to book (cheap: for the frame). */
    hasOwed: () => r.owed.length > 0,
    /** The lines still to book: [{ id, cents }]. */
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
    /** One viewer: { looks, paid, best, learned: [landmark ids] }, or null. */
    viewer(id) { const v = r.viewers[id]; return v ? { ...v, learned: [...r.learned[id]] } : null; },
    totals() {
      const learned = VIEWERS.reduce((n, v) => n + r.learned[v.id].length, 0);
      const places = VIEWERS.filter((v) => r.viewers[v.id].paid > 0).length;
      return { looks: r.looks, paid: r.paid, unpaid: r.unpaid, cents: r.cents, caught: r.caught, missed: r.missed, falseFlags: r.falseFlags, learned, places };
    },
    /** Was the player shown how to flag a name? */
    taught: () => r.taught,
    teach() { if (!r.taught) { r.taught = true; changed(); } },
    dirty: () => dirty,
    /** Write the record if it changed (never every frame: index.js calls it after a change and on pagehide). */
    flush() {
      if (!dirty) return;
      dirty = false;
      try { storage?.setItem(STORAGE_KEY, JSON.stringify(r)); } catch { /* a full or closed storage: the record lives on in memory */ }
    },
  };
}
