// The regulars, the record (localStorage 'fog-city-regulars.v1'): each regular's story (the round, this round's
// answers and which of them were quiet, the endings reached, the wallet lines paid), the plain fares since the
// last regular, the last regular, and the tip lines owed (a ride judged at its drop-off, not yet in the wallet).
// A tip line is owed before ctx.meter.adjust and paid after it, so a reload pays nothing twice and loses nothing
// owed (the wallet pays a line id once: taximeter.mjs). Two tabs: before each write the stored record is read and
// merged in (mergeRecords), and a write from the other tab is merged as it comes (absorb), so neither tab undoes
// the other's rides. Pure: no DOM; storage is injected (null: the record lives in memory).
import { CAST, IDS, KEYS, QUIET, RIDES, mostOf } from './cast.mjs';

export const STORAGE_KEY = 'fog-city-regulars.v1';
/** Owed lines kept at most (each is paid at the next quiet moment, so there is seldom more than one). */
export const KEEP_OWED = 20;
/** Rounds of one story at most ("Ride again" on the Career page starts the next round). */
export const MAX_ROUND = 99;
const MAX_CENTS = 100000;

/** The wallet line of a regular's ride `n` (1 to 4 the first time round, 5 to 8 the second, ...). */
export const lineId = (rid, n) => 'regular:' + rid + ':' + n;
const LINE = /^regular:([a-z]+):(\d{1,4})$/;
/** { rid, n } of a wallet line id, or null. */
export function parseLine(id) {
  const m = typeof id === 'string' ? LINE.exec(id) : null;
  if (!m || !IDS.includes(m[1])) return null;
  const n = Number(m[2]);
  return n >= 1 ? { rid: m[1], n } : null;
}

const freshRegular = () => ({ round: 0, answers: [], quiet: [], endings: [], at: 0, paid: {} });
const empty = () => ({ v: 1, cast: Object.fromEntries(IDS.map((id) => [id, freshRegular()])), gap: 0, last: null, serial: 0, owed: [] });
const int = (n, max = Number.MAX_SAFE_INTEGER) => (Number.isSafeInteger(n) && n >= 0 ? Math.min(n, max) : 0);
const text = (s, max) => String(s ?? '').slice(0, max);

function cleanRegular(c) {
  const out = freshRegular();
  if (!c || typeof c !== 'object') return out;
  out.round = int(c.round, MAX_ROUND);
  const answers = Array.isArray(c.answers) ? c.answers : [];
  for (const a of answers) { if (!KEYS.includes(a) || out.answers.length >= RIDES) break; out.answers.push(a); }
  // (no answer takes the quiet one: a quiet mark on the other answer is a broken record's)
  out.quiet = out.answers.map((a, i) => Array.isArray(c.quiet) && c.quiet[i] === true && a === KEYS[QUIET]);
  for (const k of KEYS) if (Array.isArray(c.endings) && c.endings.includes(k)) out.endings.push(k);
  // (a story told to the end has reached its ending, whatever the saved list says)
  if (out.answers.length === RIDES) { const e = mostOf(out.answers); if (!out.endings.includes(e)) { out.endings.push(e); out.endings.sort(); } }
  out.at = int(c.at);
  const most = (out.round + 1) * RIDES;
  if (c.paid && typeof c.paid === 'object' && !Array.isArray(c.paid)) {
    for (const [key, cents] of Object.entries(c.paid)) {
      const n = Number(key);
      if (Number.isSafeInteger(n) && n >= 1 && n <= most && Number.isSafeInteger(cents) && cents >= 0 && cents <= MAX_CENTS) out.paid[n] = cents;
    }
  }
  return out;
}

/** A saved record made safe: unknown regulars dropped, bad values reset, lists cut to size. A record of another version is a new one. */
export function cleanRecord(raw) {
  const r = empty();
  if (!raw || typeof raw !== 'object' || raw.v !== 1) return r;
  for (const id of IDS) r.cast[id] = cleanRegular(raw.cast?.[id]);
  r.gap = int(raw.gap, 9999);
  r.last = IDS.includes(raw.last) ? raw.last : null;
  r.serial = Math.max(int(raw.serial), ...IDS.map((id) => r.cast[id].at));
  const seen = new Set();
  for (const o of Array.isArray(raw.owed) ? raw.owed : []) {
    const at = parseLine(o?.id);
    if (!at || seen.has(o.id) || Object.hasOwn(r.cast[at.rid].paid, at.n)) continue;
    if (!Number.isSafeInteger(o.cents) || o.cents <= 0 || o.cents > MAX_CENTS) continue;
    seen.add(o.id);
    r.owed.push({ id: o.id, rid: at.rid, n: at.n, cents: o.cents, step: Math.min(RIDES, Math.max(1, int(o.step) || 1)), title: text(o.title, 80), line: text(o.line, 200), ending: KEYS.includes(o.ending) ? o.ending : null });
  }
  r.owed = r.owed.slice(-KEEP_OWED);
  return r;
}

const ahead = (a, b) => a.round !== b.round ? a.round > b.round : a.answers.length > b.answers.length;
/**
 * Two records made one (both clean; `mine` wins a tie): for each regular the story further on (a later round, or more
 * rides in it), the endings and the paid lines of both; the last regular and the gap of the record with the later
 * ride; the owed lines of both that neither has paid.
 */
export function mergeRecords(mine, theirs) {
  const out = empty();
  for (const id of IDS) {
    const a = mine.cast[id], b = theirs.cast[id];
    const lead = ahead(b, a) ? b : a;
    out.cast[id] = {
      round: lead.round, answers: [...lead.answers], quiet: [...lead.quiet], at: lead.at,
      endings: KEYS.filter((k) => a.endings.includes(k) || b.endings.includes(k)),
      paid: { ...b.paid, ...a.paid },
    };
  }
  const later = theirs.serial > mine.serial ? theirs : mine;
  out.serial = later.serial; out.gap = later.gap; out.last = later.last;
  const seen = new Set();
  for (const o of [...mine.owed, ...theirs.owed]) {
    if (seen.has(o.id) || Object.hasOwn(out.cast[o.rid].paid, o.n)) continue;
    seen.add(o.id);
    out.owed.push({ ...o });
  }
  out.owed = out.owed.slice(-KEEP_OWED);
  return out;
}

function parse(textIn) {
  try { return textIn ? cleanRecord(JSON.parse(textIn)) : null; } catch { return null; }
}

/** The record over `storage` (localStorage or a test's stand-in, or null). */
export function createRecord(storage = null) {
  let r = empty(), dirty = false;
  try { r = parse(storage?.getItem(STORAGE_KEY)) ?? empty(); } catch { r = empty(); }
  const changed = () => { dirty = true; };
  const stepOf = (c) => c.answers.length;
  const view = (id) => {
    const c = r.cast[id];
    return c && { step: stepOf(c), round: c.round, answers: [...c.answers], quiet: [...c.quiet], endings: [...c.endings], at: c.at, n: c.round * RIDES + stepOf(c) };
  };
  return {
    /** One regular's story now: { step (rides done this round), round, answers, quiet, endings, at, n (rides done in all) }. */
    regular: view,
    /** Every regular's story, for rules.mjs openCast: { [id]: { step, round, at, endings } }. */
    states: () => Object.fromEntries(IDS.map((id) => [id, view(id)])),
    gap: () => r.gap,
    last: () => r.last,
    /** Has any regular ridden yet? */
    met: () => r.serial > 0,
    /** A fare the player drove to its end with no regular aboard. */
    plain() { if (r.gap < 9999) { r.gap++; changed(); } },
    /**
     * A regular's ride came to its drop-off (rules.mjs finishRide, with the tip it pays now in `cents`). Returns the
     * ride's wallet line { id, n }, or null when this ride is not the story's next one (told already: in another tab,
     * or a repeated event): nothing changes then. A tip over 0 is owed until booked().
     */
    rode({ id: rid, step, round = 0, choice, quiet = false, cents = 0, title = '', line = '' }) {
      const c = r.cast[rid];
      if (!c || round !== c.round || step !== stepOf(c) + 1 || step > RIDES || !KEYS.includes(choice)) return null;
      const n = c.round * RIDES + step, id = lineId(rid, n);
      if (Object.hasOwn(c.paid, n) || r.owed.some((o) => o.id === id)) return null;
      c.answers.push(choice);
      c.quiet.push(Boolean(quiet) && choice === KEYS[QUIET]);
      // (the ending is the record's own: the answer given most in this round, rules.mjs endingOf)
      const reached = step === RIDES ? mostOf(c.answers) : null;
      if (reached && !c.endings.includes(reached)) { c.endings.push(reached); c.endings.sort(); }
      c.at = ++r.serial;
      r.last = rid; r.gap = 0;
      const tip = Number.isSafeInteger(cents) && cents > 0 ? Math.min(cents, MAX_CENTS) : 0;
      if (tip > 0) {
        r.owed.push({ id, rid, n, cents: tip, step, title: text(title, 80), line: text(line, 200), ending: reached });
        if (r.owed.length > KEEP_OWED) r.owed.shift();
      } else c.paid[n] = 0; // (no tip: nothing to book, the line is done)
      changed();
      return { id, n };
    },
    /** A regular's fare ended without the ride counting (it went away, Ride along drove it, the meter ran out). */
    missed(rid) {
      if (!r.cast[rid]) return;
      r.last = rid; r.gap = 0;
      changed();
    },
    /** "Ride again": a story told to its end starts over (its endings stay). */
    again(rid) {
      const c = r.cast[rid];
      if (!c || stepOf(c) < RIDES || c.round >= MAX_ROUND) return false;
      c.round++; c.answers = []; c.quiet = [];
      changed();
      return true;
    },
    /** Any tip line still to book (cheap: for the frame). */
    hasOwed: () => r.owed.length > 0,
    /** The tip lines still to book: [{ id, rid, n, cents, step, title, line, ending }]. */
    owed: () => r.owed.map((o) => ({ ...o })),
    /** A tip line is in the wallet: it moves from owed to paid. */
    booked(id) {
      const i = r.owed.findIndex((o) => o.id === id);
      if (i < 0) return false;
      const o = r.owed[i];
      r.cast[o.rid].paid[o.n] = o.cents;
      r.owed.splice(i, 1);
      changed();
      return true;
    },
    isPaid(id) { const at = parseLine(id); return Boolean(at) && Object.hasOwn(r.cast[at.rid].paid, at.n); },
    totals() {
      let rides = 0, tips = 0, stories = 0, endings = 0;
      for (const id of IDS) {
        const c = r.cast[id];
        rides += c.round * RIDES + stepOf(c);
        for (const cents of Object.values(c.paid)) tips += cents;
        if (c.endings.length) stories++;
        endings += c.endings.length;
      }
      return { rides, tips, stories, endings, of: CAST.length };
    },
    dirty: () => dirty,
    /** Another tab wrote the record (the 'storage' event's newValue): its rides are merged in. */
    absorb(textIn) {
      const theirs = parse(textIn);
      if (theirs) r = mergeRecords(r, theirs);
    },
    /** Write the record if it changed, merged with what is stored (never every frame: after a change and on pagehide). */
    flush() {
      if (!dirty) return;
      dirty = false;
      try {
        const theirs = parse(storage?.getItem(STORAGE_KEY));
        if (theirs) r = mergeRecords(r, theirs);
        storage?.setItem(STORAGE_KEY, JSON.stringify(r));
      } catch { /* a full or closed storage: the record lives on in memory */ }
    },
    /** A copy of the whole record (tests). */
    raw: () => JSON.parse(JSON.stringify(r)),
  };
}
