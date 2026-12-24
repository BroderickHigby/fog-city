// Flow, the record: the bests, the tips and the hints already shown, kept in this browser (localStorage
// 'fog-city-flow.v1'). With no storage (a private window) it lives for the session. A broken record starts
// fresh. Pure apart from the storage object and the clock handed in.
//
// It is also the book of what the wallet is owed. The wallet (taximeter.mjs) remembers only its last 128
// lines, so: tips under RECORD.carry wait here for the next bank, a line is booked at most once in
// RECORD.every ticks, each line has an id that is never used twice ('flow:<serial>', the serial never
// under the clock's seconds, so a cleared record cannot repeat one), and a line stays `pending` here from
// before it is sent until the wallet has taken it: a page closed in between sends it again, under the
// same id, at the next start.
import { MOVE_TYPES } from './chain.mjs';

export const STORE_KEY = 'fog-city-flow.v1';

export const RECORD = Object.freeze({
  /** Tips under this many cents are carried to the next bank, not booked. */
  carry: 100,
  /** At most one wallet line in this many sim ticks (10 s). */
  every: 600,
});

const whole = (x) => (Number.isFinite(x) && x > 0 ? Math.floor(x) : 0);
const fresh = () => ({
  best: 0, bestMoves: 0, bestMultiplier: 1,
  tips: 0, chains: 0, lost: 0,
  counts: Object.fromEntries(MOVE_TYPES.map((t) => [t, 0])),
  hints: {},
  owed: 0, serial: 0, pending: null,
});

/** A saved record made safe: every number whole and not negative, nothing unknown kept. */
function mend(saved) {
  const d = fresh();
  if (!saved || typeof saved !== 'object') return d;
  d.best = whole(saved.best); d.bestMoves = whole(saved.bestMoves); d.bestMultiplier = Math.max(1, whole(saved.bestMultiplier));
  d.tips = whole(saved.tips); d.chains = whole(saved.chains); d.lost = whole(saved.lost);
  for (const t of MOVE_TYPES) d.counts[t] = whole(saved.counts?.[t]);
  if (saved.hints && typeof saved.hints === 'object') for (const k of Object.keys(saved.hints).slice(0, 40)) if (saved.hints[k] === true) d.hints[k] = true;
  d.owed = whole(saved.owed); d.serial = whole(saved.serial);
  const p = saved.pending;
  if (p && typeof p.id === 'string' && p.id.startsWith('flow:') && Number.isSafeInteger(p.cents) && p.cents > 0) d.pending = { id: p.id, cents: p.cents };
  return d;
}

/** `storage`: localStorage or null. `now`: the clock in ms (for the serial of a wallet line only). */
export function createRecord(storage = null, now = () => Date.now()) {
  let data = fresh();
  try { const raw = storage?.getItem(STORE_KEY); if (raw) data = mend(JSON.parse(raw)); } catch { /* a broken record starts again */ }
  let dirty = false, lastLine = null;
  function save() {
    dirty = false;
    try { storage?.setItem(STORE_KEY, JSON.stringify(data)); } catch { /* full or blocked: it stays in memory */ }
  }
  return {
    /** The record as it is: { best, bestMoves, bestMultiplier, tips, chains, lost, counts, hints, owed }. Read it, do not change it. */
    data: () => data,
    /** Was this hint shown before? */
    seen: (id) => data.hints[id] === true,
    /** Mark a hint as shown. True when it was new. */
    show(id) {
      if (data.hints[id] === true) return false;
      data.hints[id] = true;
      save();
      return true;
    },
    /**
     * A chain was banked (`result` as chain.mjs settle gives it). Returns { best: this is the best chain so
     * far, previous: the best before it (points) }.
     */
    bank(result) {
      const previous = data.best;
      const best = result.points > previous;
      if (best) data.best = whole(result.points);
      if (result.moves > data.bestMoves) data.bestMoves = whole(result.moves);
      if (result.chain > data.bestMultiplier) data.bestMultiplier = whole(result.chain);
      data.tips += whole(result.cents); data.owed += whole(result.cents);
      data.chains += 1;
      for (const t of MOVE_TYPES) data.counts[t] += whole(result.counts?.[t]);
      save();
      return { best, previous };
    },
    /** A chain was lost (kept with the next save: it is only a count). */
    bust() { data.lost += 1; dirty = true; },
    /**
     * The wallet line to book now, { id, cents }, or null: what is owed has reached RECORD.carry, no line is
     * on its way, and the last one is RECORD.every ticks old. `tick` is the sim tick. The line is pending
     * until booked(id).
     */
    line(tick) {
      if (data.pending || data.owed < RECORD.carry) return null;
      if (lastLine !== null && tick - lastLine < RECORD.every && tick >= lastLine) return null;
      lastLine = tick;
      data.serial = Math.max(data.serial + 1, Math.floor(now() / 1000));
      data.pending = { id: 'flow:' + data.serial, cents: data.owed };
      data.owed = 0;
      save();
      return data.pending;
    },
    /** The line the wallet has not confirmed yet (send it again at the start), or null. */
    pending: () => data.pending,
    /** The wallet took the line. */
    booked(id) {
      if (data.pending?.id !== id) return;
      data.pending = null;
      save();
    },
    /** Write what is not written yet (on pagehide). */
    flush() { if (dirty) save(); },
  };
}
