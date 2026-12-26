// The gripman's record (localStorage 'fog-city-gripman.v1'): the run serial, runs done and let go early, stops served,
// riders moved, let-gos and bells done, the best score and medal by leg, the medals, the last few runs, and the pay
// lines: owed (a run reached its turntable, not yet in the wallet) and booked (in the wallet), so a reload pays nothing
// twice and loses nothing owed. Pure: no DOM; storage is injected (null: the record lives in memory).

export const STORAGE_KEY = 'fog-city-gripman.v1';
export const PREFIX = 'grip:';
/** Booked pay ids kept (the wallet itself forgets after 128 lines of every kind). */
export const KEEP_BOOKED = 200;
/** Owed lines kept at most (each is paid at the next quiet frame, so there is seldom more than one). */
export const KEEP_OWED = 20;
/** Runs kept for the Career page. */
export const KEEP_RECENT = 5;
export const LEG_IDS = Object.freeze(['outbound', 'inbound']);
export const MEDAL_IDS = Object.freeze(['gold', 'silver', 'bronze']);
const RANK = { gold: 3, silver: 2, bronze: 1 };

const empty = () => ({
  v: 1, serial: 0, runs: 0, full: 0, early: 0, served: 0, moved: 0, letgos: 0, bells: 0, earned: 0,
  best: { outbound: null, inbound: null },
  medals: { gold: 0, silver: 0, bronze: 0 },
  recent: [], owed: [], booked: [],
});

const count = (n) => (Number.isSafeInteger(n) && n >= 0 ? n : 0);
const score = (n) => (Number.isFinite(n) ? Math.max(0, Math.min(100, Math.round(n))) : 0);
const medal = (m) => (MEDAL_IDS.includes(m) ? m : null);
const leg = (l) => (LEG_IDS.includes(l) ? l : null);
const isPayId = (id) => typeof id === 'string' && id.startsWith(PREFIX) && id.length > PREFIX.length && id.length < 40;

function cleanBest(b) {
  if (!b || typeof b !== 'object') return null;
  return { score: score(b.score), medal: medal(b.medal), seconds: count(b.seconds), serial: count(b.serial) };
}
function cleanRecent(x) {
  if (!x || typeof x !== 'object' || !leg(x.leg)) return null;
  return {
    serial: count(x.serial), leg: x.leg, full: Boolean(x.full), scored: Boolean(x.scored), early: Boolean(x.early),
    score: score(x.score), medal: medal(x.medal), cents: count(x.cents), served: count(x.served), called: count(x.called),
  };
}

/** A saved record made safe: bad numbers zero, unknown legs and medals dropped, lists cut to size. */
export function cleanRecord(raw) {
  const r = empty();
  if (!raw || typeof raw !== 'object' || raw.v !== 1) return r;
  for (const k of ['serial', 'runs', 'full', 'early', 'served', 'moved', 'letgos', 'bells', 'earned']) r[k] = count(raw[k]);
  for (const l of LEG_IDS) r.best[l] = cleanBest(raw.best?.[l]);
  for (const m of MEDAL_IDS) r.medals[m] = count(raw.medals?.[m]);
  r.recent = Array.isArray(raw.recent) ? raw.recent.map(cleanRecent).filter(Boolean).slice(-KEEP_RECENT) : [];
  r.booked = Array.isArray(raw.booked) ? raw.booked.filter(isPayId).slice(-KEEP_BOOKED) : [];
  const booked = new Set(r.booked);
  r.owed = Array.isArray(raw.owed) ? raw.owed.filter((o) => o && isPayId(o.id) && !booked.has(o.id) && Number.isSafeInteger(o.cents) && o.cents > 0)
    .map((o) => ({ id: o.id, cents: o.cents, title: String(o.title ?? '').slice(0, 80), line: String(o.line ?? '').slice(0, 120) })).slice(-KEEP_OWED) : [];
  // (a serial is never used twice: past every run the record remembers)
  for (const x of r.recent) r.serial = Math.max(r.serial, x.serial);
  for (const id of [...r.booked, ...r.owed.map((o) => o.id)]) { const n = Number(id.slice(PREFIX.length)); if (Number.isSafeInteger(n) && n > 0) r.serial = Math.max(r.serial, n); }
  return r;
}

/** The record over `storage` (localStorage or a test's stand-in, or null). */
export function createRecord(storage = null) {
  let r = empty(), dirty = false;
  try { const text = storage?.getItem(STORAGE_KEY); if (text) r = cleanRecord(JSON.parse(text)); } catch { r = empty(); }
  const changed = () => { dirty = true; };
  const known = (serial) => r.recent.some((x) => x.serial === serial) || r.owed.some((o) => o.id === PREFIX + serial) || r.booked.includes(PREFIX + serial);
  const remember = (x) => { r.recent.push(x); if (r.recent.length > KEEP_RECENT) r.recent.shift(); };
  return {
    /** A new run: its serial (1, 2, ...), never one used before. */
    start() { r.serial++; changed(); return r.serial; },
    /**
     * A run reached its turntable (run.mjs result()). Scored with cents > 0: the pay line 'grip:<serial>' is owed until
     * booked. Returns false when this serial was already recorded (a repeated call): nothing changes then.
     */
    finish(res, { title = '', line = '' } = {}) {
      if (!res || !Number.isSafeInteger(res.serial) || res.serial < 1 || !leg(res.leg) || known(res.serial)) return false;
      r.runs++;
      if (res.full) r.full++;
      r.served += count(res.served); r.moved += count(res.moved); r.letgos += count(res.letgos); r.bells += count(res.bells);
      const m = medal(res.medal);
      if (res.scored && res.full) {
        if (m) r.medals[m]++;
        const b = r.best[res.leg];
        const better = !b || score(res.score) > b.score || (score(res.score) === b.score && (RANK[m] ?? 0) > (RANK[b.medal] ?? 0));
        if (better) r.best[res.leg] = { score: score(res.score), medal: m, seconds: count(res.seconds), serial: res.serial };
      }
      const cents = res.scored ? count(res.cents) : 0;
      if (cents > 0) { r.owed.push({ id: PREFIX + res.serial, cents, title: String(title).slice(0, 80), line: String(line).slice(0, 120) }); if (r.owed.length > KEEP_OWED) r.owed.shift(); }
      remember({ serial: res.serial, leg: res.leg, full: Boolean(res.full), scored: Boolean(res.scored), early: false, score: score(res.score), medal: res.scored && res.full ? m : null, cents, served: count(res.served), called: count(res.called) });
      changed();
      return true;
    },
    /** A run let go before its turntable: no pay. Its stops served still count. Returns false when already recorded. */
    early({ serial, leg: l, served = 0, called = 0, moved = 0, letgos = 0, bells = 0 }) {
      if (!Number.isSafeInteger(serial) || serial < 1 || !leg(l) || known(serial)) return false;
      r.early++;
      r.served += count(served); r.moved += count(moved); r.letgos += count(letgos); r.bells += count(bells);
      remember({ serial, leg: l, full: false, scored: false, early: true, score: 0, medal: null, cents: 0, served: count(served), called: count(called) });
      changed();
      return true;
    },
    /** Any pay line still to book (cheap: for the frame). */
    hasOwed: () => r.owed.length > 0,
    /** The pay lines still to book: [{ id, cents, title, line }]. */
    owed: () => r.owed.map((o) => ({ ...o })),
    /** A pay line is in the wallet: it moves from owed to booked. */
    booked(id) {
      const i = r.owed.findIndex((o) => o.id === id);
      if (i < 0) return false;
      r.earned += r.owed[i].cents;
      r.owed.splice(i, 1);
      r.booked.push(id);
      if (r.booked.length > KEEP_BOOKED) r.booked.splice(0, r.booked.length - KEEP_BOOKED);
      changed();
      return true;
    },
    isBooked: (id) => r.booked.includes(id),
    best: (l) => (r.best[l] ? { ...r.best[l] } : null),
    recent: () => r.recent.map((x) => ({ ...x })),
    totals: () => ({ runs: r.runs, full: r.full, early: r.early, served: r.served, moved: r.moved, letgos: r.letgos, bells: r.bells, earned: r.earned, medals: { ...r.medals }, serial: r.serial }),
    dirty: () => dirty,
    /** Write the record if it changed (never every frame: index.js calls it after a change and on pagehide). */
    flush() {
      if (!dirty) return;
      dirty = false;
      try { storage?.setItem(STORAGE_KEY, JSON.stringify(r)); } catch { /* a full or closed storage: the record lives on in memory */ }
    },
  };
}
