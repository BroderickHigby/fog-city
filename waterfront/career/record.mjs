// The career record, kept in this browser (localStorage 'fog-city-career.v1'): the XP, what was already paid
// (so nothing pays twice), the counters, the last XP lines for the panel, the highest rank whose cash is booked
// and whether the back pay for an older save has been given. With no storage (a private window) the record
// lives for the session. A broken record starts fresh and never throws. Pure apart from the storage handed in.
//
//   const career = createCareer(storage);
//   const got = career.take('fare', { metres: 900, cents: 2450 });    // { kind, xp, label, detail } or null
//   career.get().xp
import { award, freshSeen, COUNTERS, DAYS_KEPT } from './xp.mjs';
import { MAX_RANK } from './ranks.mjs';

export const STORE_KEY = 'fog-city-career.v1';
/** The XP lines kept for the panel. */
export const LOG_MAX = 30;
const XP_MOST = 1e9;

export function freshRecord() {
  return { v: 1, xp: 0, paid: 1, backPay: null, by: {}, ...freshSeen(), log: [] };
}

const count = (v, most = XP_MOST) => (Number.isSafeInteger(v) && v >= 0 ? Math.min(v, most) : 0);
const text = (v, most) => (typeof v === 'string' && v ? v.slice(0, most) : null);
const isMap = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
function idMap(raw, ok, most = 400) {
  const out = {};
  if (!isMap(raw)) return out;
  for (const [id, v] of Object.entries(raw).slice(0, most)) if (id && id.length <= 80 && ok(v)) out[id] = v;
  return out;
}

/** The record from stored text. Every field is checked; anything that cannot be read gives a fresh record. */
export function parseRecord(stored) {
  let raw = null;
  try { raw = JSON.parse(stored ?? 'null'); } catch { raw = null; }
  const out = freshRecord();
  if (!isMap(raw) || raw.v !== 1) return out;
  out.xp = count(raw.xp);
  out.paid = Math.max(1, Math.min(MAX_RANK, count(raw.paid)));
  if (isMap(raw.backPay)) out.backPay = { xp: count(raw.backPay.xp), at: Number.isFinite(raw.backPay.at) ? raw.backPay.at : null };
  if (isMap(raw.by)) for (const [k, v] of Object.entries(raw.by).slice(0, 20)) if (k.length <= 20 && count(v)) out.by[k] = count(v);
  if (isMap(raw.counts)) for (const k of COUNTERS) out.counts[k] = count(raw.counts[k]);
  out.medals = idMap(raw.medals, (v) => v === 1 || v === 2 || v === 3);
  out.postcards = idMap(raw.postcards, (v) => v === 1);
  out.relics = idMap(raw.relics, (v) => v === 1);
  out.feats = idMap(raw.feats, (v) => v === 1);
  out.districts = idMap(raw.districts, (v) => Number.isInteger(v) && v >= 1 && v <= 15, 200);
  if (Array.isArray(raw.days)) out.days = raw.days.filter((d) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d)).slice(-DAYS_KEPT);
  if (Array.isArray(raw.log)) {
    for (const l of raw.log.slice(-LOG_MAX)) {
      if (!isMap(l) || !text(l.k, 20) || !text(l.l, 60) || !(count(l.x) > 0)) continue;
      out.log.push({ k: text(l.k, 20), l: text(l.l, 60), d: text(l.d, 60), x: count(l.x), n: Math.max(1, count(l.n)) });
    }
  }
  return out;
}

/**
 * The career on `storage` (localStorage, a fake with getItem and setItem, or null). `now` gives the time (ms)
 * written with the back pay. Changes are kept in memory and written by save(): the caller saves seldom
 * (waterfront/career/index.js: about once a second while something changed, and when the page is left).
 */
export function createCareer(storage = null, { now = () => Date.now() } = {}) {
  let data = freshRecord(), persistent = Boolean(storage), dirty = false;
  if (persistent) { try { data = parseRecord(storage.getItem(STORE_KEY)); } catch { persistent = false; } }

  function save() {
    dirty = false;
    if (!persistent) return false;
    try { storage.setItem(STORE_KEY, JSON.stringify(data)); return true; } catch { persistent = false; return false; }
  }
  function add(a) {
    data.xp = Math.min(XP_MOST, data.xp + a.xp);
    data.by[a.kind] = (data.by[a.kind] ?? 0) + a.xp;
    const last = data.log[data.log.length - 1];
    if (a.merge && last && last.k === a.kind && last.l === a.label) { last.x += a.xp; last.n += 1; if (a.detail) last.d = a.detail; }
    else {
      data.log.push({ k: a.kind, l: a.label, d: a.detail ?? null, x: a.xp, n: 1 });
      if (data.log.length > LOG_MAX) data.log.shift();
    }
  }

  return {
    /** The record itself (read it, do not change it). */
    get: () => data,
    /** One game event (xp.mjs award): its XP is added and its line kept. Returns the line or null. */
    take(type, e, env) {
      const a = award(data, type, e, env);
      if (a && a.xp > 0) add(a);
      dirty = true;
      return a && a.xp > 0 ? a : null;
    },
    /**
     * The back pay for a save made before the career (backpay.mjs), once: its XP, one line, and what it counted
     * marked as paid so the same medal, postcard or day pays nothing when its event comes. Saved at once.
     * Returns false when back pay was already given.
     */
    backPay(pay) {
      if (data.backPay) return false;
      for (const [id, tier] of Object.entries(pay?.medals ?? {})) if (tier > (data.medals[id] ?? 0)) data.medals[id] = tier;
      for (const id of pay?.postcards ?? []) data.postcards[id] = 1;
      for (const day of pay?.days ?? []) if (!data.days.includes(day)) data.days.push(day);
      data.days = data.days.sort().slice(-DAYS_KEPT);
      for (const [k, v] of Object.entries(pay?.counts ?? {})) if (k in data.counts) data.counts[k] += count(v);
      const xp = count(pay?.xp);
      if (xp > 0) add({ kind: 'backpay', xp, label: 'Back pay', detail: 'your earlier driving' });
      data.backPay = { xp, at: now() };
      save();
      return true;
    },
    /** The highest rank whose cash is booked. Saved at once: a rank never pays twice. */
    setPaid(n) { data.paid = Math.max(data.paid, Math.min(MAX_RANK, Math.round(n) || 1)); save(); },
    save,
    dirty: () => dirty,
    persistent: () => persistent,
  };
}
