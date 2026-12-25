// The save record of the feats: which are done and when, and the counts that must last (hilltops reached, districts
// driven in, medal districts, album pages, relic sets, weathers with a fare, courses won, fares, jumps, requests,
// happenings, metres driven). Pure but for the storage it is handed (localStorage, or null in a private window:
// then it lives for the session). A broken or foreign record never throws: the feats start again.
//
//   fog-city-feats.v1 = { v: 1, done: { <feat id>: <time, ms> }, hills: { <id>: 1 }, districts, medals, pages, sets,
//                         weathers, courses, endings ('<regular>:a'), legs (cable car), lookouts, coldruns
//                         (today's cold chain runs: '<day>:<run>'): { <id>: 1 },
//                         n: { fares, jumps, requests, happenings, metres, returns } }
//
// Written seldom: a feat done is written at once (it must never be told twice), a count that went up at most once
// a second, the metres alone at most every 30 s, and everything on pagehide (flush()).

export const KEY = 'fog-city-feats.v1';
const MAPS = Object.freeze(['hills', 'districts', 'medals', 'pages', 'sets', 'weathers', 'courses', 'endings', 'legs', 'lookouts', 'coldruns']);
const COUNTERS = Object.freeze(['fares', 'jumps', 'requests', 'happenings', 'metres', 'returns']);
/** The most ids kept in one map: a guard far above what the game has. */
const MOST = 400;
const SAVE = Object.freeze({ change: 1000, soft: 30000 });

export function freshRecord() {
  const rec = { done: {}, n: {} };
  for (const k of MAPS) rec[k] = {};
  for (const k of COUNTERS) rec.n[k] = 0;
  return rec;
}

const idOk = (k) => typeof k === 'string' && k.length > 0 && k.length <= 80;

/** Read a stored record (text or null). Unknown feat ids are kept: an older copy of the game in another tab loses nothing. */
export function parse(text) {
  const rec = freshRecord();
  let raw = null;
  try { raw = typeof text === 'string' ? JSON.parse(text) : null; } catch { raw = null; }
  if (!raw || typeof raw !== 'object' || raw.v !== 1) return rec;
  if (raw.done && typeof raw.done === 'object' && !Array.isArray(raw.done)) {
    let n = 0;
    for (const [k, t] of Object.entries(raw.done)) if (idOk(k) && n++ < MOST) rec.done[k] = Number.isFinite(t) && t > 0 ? t : 1;
  }
  for (const m of MAPS) {
    const o = raw[m];
    if (!o || typeof o !== 'object' || Array.isArray(o)) continue;
    let n = 0;
    for (const [k, v] of Object.entries(o)) if (idOk(k) && v && n++ < MOST) rec[m][k] = 1;
  }
  const n = raw.n && typeof raw.n === 'object' ? raw.n : {};
  for (const k of COUNTERS) rec.n[k] = Number.isFinite(n[k]) && n[k] > 0 ? (k === 'metres' ? Math.round(n[k]) : Math.floor(n[k])) : 0;
  return rec;
}

/** `storage`: localStorage or null; `now()`: the clock of the dates (ms). */
export function createFeatStore(storage, { now = Date.now } = {}) {
  let text = null;
  try { text = storage?.getItem(KEY) ?? null; } catch { text = null; }
  const rec = parse(text);
  let dirty = false, soft = false, last = -Infinity, saves = 0;
  function save(at = null) {
    dirty = false; soft = false;
    if (at !== null) last = at;
    saves++;
    if (!storage) return false;
    try {
      storage.setItem(KEY, JSON.stringify({ v: 1, ...rec }));
      return true;
    } catch { return false; } // (full or blocked: the session keeps its own record)
  }
  return {
    /** The record's data (judge.mjs reads and changes it). */
    data: rec,
    has: (id) => Boolean(rec.done[id]),
    /** When it was done (ms), or 0. */
    at: (id) => rec.done[id] ?? 0,
    /** Mark a feat done and write the record at once. False when it already was. */
    mark(id, at = null) {
      if (!idOk(id) || rec.done[id]) return false;
      rec.done[id] = now();
      save(at);
      return true;
    },
    /** A count went up: write within a second. */
    touch() { dirty = true; },
    /** Only the metres went up: write within 30 s. */
    soft() { soft = true; },
    /** Once a frame with the time (ms, any clock that goes up): writes when it is due. Returns true when it wrote. */
    tick(ms) {
      if (dirty && ms - last >= SAVE.change) { save(ms); return true; }
      if (soft && ms - last >= SAVE.soft) { save(ms); return true; }
      return false;
    },
    /** Is a write due at this time (ms)? (the game then writes in an idle moment: tick()) */
    due: (ms) => (dirty && ms - last >= SAVE.change) || (soft && ms - last >= SAVE.soft),
    /** Write now if anything waits (pagehide). */
    flush() { if (dirty || soft) save(); },
    count: (ids) => { let n = 0; for (const id of ids) if (rec.done[id]) n++; return n; },
    info: () => ({ done: Object.keys(rec.done).length, saves, stored: Boolean(storage), dirty, soft }),
  };
}
