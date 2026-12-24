// The cold chain record (localStorage 'fog-city-coldchain.v1'): the runs' serial (each run's wallet lines carry it),
// each run's counts and bests, the runs delivered on the current game day (a repeat pays less), the notes already
// shown (the first time near a pickup, how a run works), and the wallet lines: owed (judged, not yet in the wallet) and
// booked (in the wallet), so a reload pays nothing twice and loses nothing owed. The starter's $6 is a line of its own,
// owed from the moment the run starts.
// Pure: no DOM; storage is injected (null: the record lives in memory).
import { PAY, RUNS, RUN_IDS, buyId, gradeOf, payId } from './runs.mjs';

export const STORAGE_KEY = 'fog-city-coldchain.v1';
/** Booked line ids kept (the wallet itself forgets after 128 lines of every kind). */
export const KEEP_BOOKED = 200;
/** Owed lines kept at most (each is booked at once, so there are seldom more than two). */
export const KEEP_OWED = 20;

const count = (n) => (Number.isSafeInteger(n) && n >= 0 ? n : 0);
const LINE = /^cold:(dough|bricks)-(\d+)(-buy)?$/;

const emptyRun = () => ({ started: 0, delivered: 0, lost: 0, best: 0, bestGrade: null, fastest: 0, cents: 0, near: false });
const empty = () => ({
  v: 1, serial: 0, taught: false,
  runs: Object.fromEntries(RUN_IDS.map((id) => [id, emptyRun()])),
  today: { day: 0, dough: 0, bricks: 0 },
  owed: [], booked: [],
  /** The runs judged with no line to owe (lost, or delivered for nothing): an end told twice changes nothing. */
  judged: [],
});
/** Judged ids kept. */
const KEEP_JUDGED = 20;

/** A wallet line the record may owe: a run's pay (1 cent to the most a run pays) or the starter's price (minus $6). */
function lineOk(o) {
  const m = o && typeof o.id === 'string' ? LINE.exec(o.id) : null;
  if (!m || !Number.isSafeInteger(o.cents)) return false;
  return m[3] ? o.cents === -RUNS[m[1]].cost && RUNS[m[1]].cost > 0 : o.cents > 0 && o.cents <= PAY.most;
}

/** A saved record made safe: unknown runs dropped, bad numbers zero, lists cut to size, the serial never back. */
export function cleanRecord(raw) {
  const r = empty();
  if (!raw || typeof raw !== 'object' || raw.v !== 1) return r;
  r.serial = count(raw.serial);
  r.taught = raw.taught === true;
  for (const id of RUN_IDS) {
    const s = raw.runs?.[id];
    if (!s || typeof s !== 'object') continue;
    const started = count(s.started);
    const delivered = Math.min(count(s.delivered), started), lost = Math.min(count(s.lost), started - delivered);
    const best = Math.min(100, count(s.best));
    r.runs[id] = { started, delivered, lost, best, bestGrade: delivered > 0 ? gradeOf(best) : null, fastest: delivered > 0 ? count(s.fastest) : 0,
      cents: count(s.cents), near: s.near === true };
  }
  const t = raw.today;
  if (t && Number.isSafeInteger(t.day) && t.day > 0) r.today = { day: t.day, dough: count(t.dough), bricks: count(t.bricks) };
  r.booked = Array.isArray(raw.booked) ? raw.booked.filter((id) => typeof id === 'string' && LINE.test(id)).slice(-KEEP_BOOKED) : [];
  const booked = new Set(r.booked);
  r.owed = Array.isArray(raw.owed) ? raw.owed.filter((o) => lineOk(o) && !booked.has(o.id)).map((o) => ({ id: o.id, cents: o.cents })).slice(-KEEP_OWED) : [];
  r.judged = Array.isArray(raw.judged) ? raw.judged.filter((id) => typeof id === 'string' && LINE.test(id) && !id.endsWith('-buy')).slice(-KEEP_JUDGED) : [];
  // (every line ever owed carries a serial the record handed out: a new run never reuses one)
  const serials = [...r.owed.map((o) => o.id), ...r.booked, ...r.judged].map((id) => Number(LINE.exec(id)?.[2] ?? 0));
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
  /** The runs of kind `id` delivered on game day `day` (a new day starts the count again). */
  const doneToday = (id, day) => (r.today.day === day ? r.today[id] ?? 0 : 0);
  return {
    /**
     * Run `id` starts on game day `day`: its serial (write the record at once, so a reload never hands it out again),
     * `repeat` (the runs of this kind delivered today: the pay's share) and `first` (never delivered before). The
     * starter's price is owed from now. Null for an unknown run.
     */
    begin(id, day) {
      const s = r.runs[id];
      if (!s) return null;
      r.serial++; s.started++;
      if (RUNS[id].cost > 0) owe(buyId(id, r.serial), -RUNS[id].cost);
      changed();
      return { serial: r.serial, repeat: doneToday(id, day), first: s.delivered === 0 };
    },
    /**
     * A run ended (runs.mjs endRun) on game day `day`. Delivered: its pay is owed until booked, the bests and today's
     * count move. Returns false when this run was already judged (an end told twice): nothing changes then.
     */
    judged(result, day) {
      const s = r.runs[result?.run];
      if (!s || typeof result.id !== 'string' || result.id !== payId(result.run, Number(LINE.exec(result.id)?.[2] ?? -1))) return false;
      if (r.booked.includes(result.id) || r.owed.some((o) => o.id === result.id) || r.judged.includes(result.id)) return false;
      if (result.delivered) {
        s.delivered++;
        const points = Math.min(100, count(result.points));
        if (points >= s.best) { s.best = points; s.bestGrade = gradeOf(points); }
        const secs = count(result.seconds);
        if (secs > 0 && (s.fastest === 0 || secs < s.fastest)) s.fastest = secs;
        if (r.today.day !== day) r.today = { day, dough: 0, bricks: 0 };
        r.today[result.run]++;
        if (result.cents > 0) { s.cents += Math.min(PAY.most, result.cents); owe(result.id, Math.min(PAY.most, result.cents)); }
        else r.judged.push(result.id);
      } else {
        s.lost++;
        r.judged.push(result.id);
      }
      if (r.judged.length > KEEP_JUDGED) r.judged.splice(0, r.judged.length - KEEP_JUDGED);
      changed();
      return true;
    },
    /** Runs of kind `id` delivered on game day `day`. */
    doneToday,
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
    /** One run's counts: { started, delivered, lost, best (points), bestGrade, fastest (s), cents, near }, or null. */
    run(id) { const s = r.runs[id]; return s ? { ...s } : null; },
    totals() {
      let started = 0, delivered = 0, lost = 0, cents = 0;
      for (const id of RUN_IDS) { const s = r.runs[id]; started += s.started; delivered += s.delivered; lost += s.lost; cents += s.cents; }
      return { started, delivered, lost, cents, kinds: RUN_IDS.filter((id) => r.runs[id].delivered > 0).length };
    },
    /** Was the note near pickup `id` shown (once ever)? */
    nearShown: (id) => r.runs[id]?.near === true,
    showNear(id) { const s = r.runs[id]; if (s && !s.near) { s.near = true; changed(); } },
    /** Was the player shown how a run works (the first run's note)? */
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
