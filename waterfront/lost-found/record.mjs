// The lost-and-found record (localStorage 'fog-city-lostfound.v1') and the one object that changes it: the fares
// counted, the generator, the deck of items, the item carried now (its owner's spot and clock), what was given back and
// what was kept, and the pay lines owed (judged, not yet in the wallet) and booked (in the wallet), so that a reload
// pays nothing twice and loses nothing owed. Pure apart from the storage handed in (null: the record lives in memory).
//
// A pay line's id is 'lost:<item>-<serial>.<key>': the serial only grows, and the key is drawn once for each record, so
// a record that was cleared never reuses the id of a line the wallet still remembers.
import { ITEM_IDS, PLACES, itemOf } from './items.mjs';
import { CLOCK_S, PAY_CENTS, XP, leaveVerdict, nearDrop, pickItem, roll, stepCarry, termsFor } from './rules.mjs';

export const STORE_KEY = 'fog-city-lostfound.v1';
/** Booked line ids kept (the wallet itself forgets after 128 lines of every kind). */
export const KEEP_BOOKED = 200;
/** Owed lines kept at most (each is paid at the next quiet moment: there is seldom more than one). */
export const KEEP_OWED = 20;
/** The last few ends, for the Career page; the last owners' spots, which a new one keeps away from. */
export const KEEP_LOG = 8, KEEP_RECENT = 3;

const num = (v) => (Number.isFinite(v) ? v : 0);
const int = (v) => Math.max(0, Math.floor(num(v)));
const count = (v) => (Number.isSafeInteger(v) && v >= 0 ? v : 0);
const text = (v, most = 80) => (typeof v === 'string' ? v.slice(0, most) : '');

/** A new player's record. `seed` starts the generator and draws the key that names this record's pay lines. */
export function freshRecord(seed = 1) {
  const s = (int(seed) >>> 0) || 1;
  return {
    v: 1, key: s.toString(36), rng: s, serial: 0,
    fares: 0, lastLeft: 0, dry: 0, left: 0, deck: { seen: [], last: null },
    carried: null, returned: {}, kept: {}, returns: 0, keeps: 0, paid: 0,
    owed: [], booked: [], lastTrip: null, recent: [], log: [],
  };
}

/** A carried item made safe, or null when it cannot be one. */
function cleanCarried(c) {
  if (!c || typeof c !== 'object' || !itemOf(c.item) || !Number.isFinite(c.x) || !Number.isFinite(c.z) || !Number.isSafeInteger(c.n) || c.n < 1) return null;
  const total = Math.min(CLOCK_S.max * 60, Math.max(60, int(c.total)));
  const cents = Number.isSafeInteger(c.cents) ? Math.min(PAY_CENTS.max, Math.max(PAY_CENTS.min, c.cents)) : PAY_CENTS.min;
  const xpFirst = Math.min(XP.first.max, Math.max(XP.first.min, int(c.xpFirst) || XP.first.min));
  const xpAgain = Math.min(XP.again.max, Math.max(XP.again.min, int(c.xpAgain) || XP.again.min));
  return {
    n: c.n, item: c.item, x: c.x, z: c.z, street: text(c.street, 60), district: text(c.district, 40) || null, place: PLACES.includes(c.place) ? c.place : PLACES[0],
    d: Math.max(0, num(c.d)), left: Math.min(total, int(c.left)), total, cents, xpFirst, xpAgain, trip: text(c.trip, 80) || null, hold: 0,
  };
}

/** The record from what storage holds (JSON text, an object, or null). Never throws: anything strange starts fresh, field by field. */
export function readRecord(raw, seed = 1) {
  const rec = freshRecord(seed);
  let d = null;
  try { d = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch { d = null; }
  if (!d || typeof d !== 'object' || d.v !== 1 || typeof d.key !== 'string' || !/^[0-9a-z]{1,13}$/.test(d.key)) return rec;
  try {
    rec.key = d.key;
    if (Number.isFinite(d.rng)) rec.rng = int(d.rng) >>> 0;
    rec.fares = count(d.fares); rec.left = count(d.left); rec.dry = count(d.dry);
    rec.lastLeft = Math.min(rec.fares, count(d.lastLeft));
    const seen = Array.isArray(d.deck?.seen) ? d.deck.seen.filter((id) => itemOf(id)) : [];
    rec.deck = { seen: [...new Set(seen)].slice(0, ITEM_IDS.length), last: itemOf(d.deck?.last) ? d.deck.last : null };
    for (const id of ITEM_IDS) {
      if (count(d.returned?.[id])) rec.returned[id] = count(d.returned[id]);
      if (count(d.kept?.[id])) rec.kept[id] = count(d.kept[id]);
    }
    rec.returns = count(d.returns); rec.keeps = count(d.keeps); rec.paid = count(d.paid);
    rec.booked = Array.isArray(d.booked) ? d.booked.filter((id) => typeof id === 'string' && id.startsWith('lost:')).slice(-KEEP_BOOKED) : [];
    const booked = new Set(rec.booked);
    rec.owed = Array.isArray(d.owed) ? d.owed.filter((o) => o && typeof o.id === 'string' && o.id.startsWith('lost:') && !booked.has(o.id)
      && Number.isSafeInteger(o.cents) && o.cents > 0 && o.cents <= PAY_CENTS.max && itemOf(o.item)).map((o) => ({ id: o.id, cents: o.cents, item: o.item })).slice(-KEEP_OWED) : [];
    rec.carried = cleanCarried(d.carried);
    // (a serial is never used twice, whatever the record says)
    let top = count(d.serial);
    if (rec.carried) top = Math.max(top, rec.carried.n);
    for (const id of [...rec.booked, ...rec.owed.map((o) => o.id)]) { const n = Number(id.slice(id.lastIndexOf('-') + 1).split('.')[0]); if (Number.isSafeInteger(n)) top = Math.max(top, n); }
    rec.serial = top;
    rec.lastTrip = typeof d.lastTrip === 'string' ? d.lastTrip.slice(0, 80) : null;
    rec.recent = Array.isArray(d.recent) ? d.recent.filter((p) => p && Number.isFinite(p.x) && Number.isFinite(p.z)).map((p) => ({ x: p.x, z: p.z })).slice(-KEEP_RECENT) : [];
    rec.log = Array.isArray(d.log) ? d.log.filter((l) => l && itemOf(l.item) && Number.isSafeInteger(l.n)).map((l) => ({ n: l.n, item: l.item, returned: l.returned === true, cents: count(l.cents), how: text(l.how, 8) })).slice(0, KEEP_LOG) : [];
    return rec;
  } catch { return freshRecord(seed); }
}

/**
 * The lost and found over `storage` (localStorage or a test's stand-in, or null). `seed` starts a new record's generator.
 * Every change returns what was said: [{ type: 'left' | 'returned' | 'kept', c (the item's copy), item (items.mjs), ... }].
 */
export function createLostFound({ storage = null, seed = 1 } = {}) {
  let rec;
  try { rec = readRecord(storage?.getItem(STORE_KEY) ?? null, seed); } catch { rec = freshRecord(seed); }
  let dirty = false, last = null, written = rec.carried?.left;
  const changed = () => { dirty = true; };
  const rand = () => roll(rec);
  const copy = (c) => (c ? { ...c } : null);
  const lineId = (item, n) => 'lost:' + item + '-' + n + '.' + rec.key;
  const logEnd = (c, returned, cents, how) => { rec.log.unshift({ n: c.n, item: c.item, returned, cents, how }); if (rec.log.length > KEEP_LOG) rec.log.length = KEEP_LOG; };

  /** Leave an item now: its owner's spot from `place(drop, rand)` ({ x, z, street, d, district? } or null). */
  function leaveNow(drop, place, force = null, trip = null) {
    let spot = null;
    try { spot = place?.(drop, rand, rec.recent) ?? null; } catch { spot = null; }
    if (!spot || !Number.isFinite(spot.x) || !Number.isFinite(spot.z)) return null;
    const item = pickItem(rec.deck, ITEM_IDS, rand, force);
    const terms = termsFor(spot.d);
    const where = PLACES[Math.min(PLACES.length - 1, Math.floor(rand() * PLACES.length))];
    rec.serial++;
    rec.carried = {
      n: rec.serial, item, x: spot.x, z: spot.z, street: text(spot.street, 60), district: spot.district ? text(spot.district, 40) : null, place: where,
      d: Math.round(num(spot.d)), left: terms.total, total: terms.total, cents: terms.cents, xpFirst: terms.xpFirst, xpAgain: terms.xpAgain, trip, hold: 0,
    };
    rec.left++; rec.lastLeft = rec.fares; rec.dry = 0;
    rec.recent.push({ x: spot.x, z: spot.z });
    if (rec.recent.length > KEEP_RECENT) rec.recent.shift();
    changed();
    return { type: 'left', c: copy(rec.carried), item: itemOf(item), first: rec.left === 1 };
  }

  /** The carried item's end: 'car', 'foot' or 'drop' (handed over), 'clock' or 'chosen' (kept). */
  function resolve(how) {
    const c = rec.carried;
    rec.carried = null;
    changed();
    const item = itemOf(c.item);
    if (how === 'clock' || how === 'chosen') {
      rec.kept[c.item] = (rec.kept[c.item] ?? 0) + 1;
      rec.keeps++;
      logEnd(c, false, 0, how);
      return { type: 'kept', c, item, why: how, id: lineId(c.item, c.n), first: rec.kept[c.item] === 1 };
    }
    const first = !rec.returned[c.item];
    rec.returned[c.item] = (rec.returned[c.item] ?? 0) + 1;
    rec.returns++;
    const id = lineId(c.item, c.n);
    if (!rec.booked.includes(id) && !rec.owed.some((o) => o.id === id)) {
      rec.owed.push({ id, cents: c.cents, item: c.item });
      if (rec.owed.length > KEEP_OWED) rec.owed.shift();
    }
    logEnd(c, true, c.cents, how);
    return { type: 'returned', c, item, how, id, cents: c.cents, xp: first ? c.xpFirst : c.xpAgain, first };
  }

  return {
    /** The item in the cab now (a copy), or null. */
    carried: () => copy(rec.carried),
    /** True while an item is in the cab (cheap: for the frame). */
    carrying: () => Boolean(rec.carried),
    /** The live carried item (the frame reads it without a copy: never change it outside this object). */
    live: () => rec.carried,
    /**
     * A fare was paid (the game's `fare` event `e`). `drop`: where it ended ({ x, z } or null); `claimed`: another
     * module has this rider; `place(drop, rand, avoid)`: the owner's spot for a new item. First the carried item may be
     * handed over at this drop-off, then this rider may leave something. A repeated event changes nothing.
     */
    fare(e, { drop = null, claimed = false, place = null } = {}) {
      if (!e || typeof e !== 'object') return [];
      const trip = typeof e.tripId === 'string' && e.tripId ? e.tripId.slice(0, 80) : null;
      if (trip && trip === rec.lastTrip) return [];
      rec.lastTrip = trip;
      const said = [];
      if (rec.carried && nearDrop(rec.carried, drop)) said.push(resolve('drop'));
      if (e.mode === 'drive' && num(e.cents) > 0) rec.fares++;
      const v = leaveVerdict({ mode: e.mode, cents: e.cents, claimed: Boolean(claimed), drop: Boolean(drop), carried: Boolean(rec.carried) || said.length > 0,
        fares: rec.fares, lastLeft: rec.lastLeft, left: rec.left, dry: rec.dry }, rand);
      const left = v.leave ? leaveNow(drop, place, null, trip) : null;
      if (v.eligible && !left) rec.dry++;
      last = { trip, why: v.why, leave: v.leave, left: Boolean(left), fares: rec.fares, dry: rec.dry };
      changed();
      if (left) said.push(left);
      return said;
    },
    /** One frame (rules.mjs stepCarry): the clock and the judge. Only an end marks the record changed. */
    step(ticks, look) {
      if (!rec.carried) return [];
      const how = stepCarry(rec.carried, look, ticks);
      return how ? [resolve(how)] : [];
    },
    /** Keep the carried item for the shelf (the player's choice). */
    keep() { return rec.carried ? [resolve('chosen')] : []; },
    /** A test's rider leaves `force` (or the next item) now at `drop`; nothing while one is carried. */
    leave(drop, place, force = null) {
      if (rec.carried || !drop) return [];
      const s = leaveNow(drop, place, itemOf(force) ? force : null, null);
      return s ? [s] : [];
    },
    /** Any pay line still to book (cheap: for the frame). */
    hasOwed: () => rec.owed.length > 0,
    /** The pay lines still to book: [{ id, cents, item }]. */
    owed: () => rec.owed.map((o) => ({ ...o })),
    /** A pay line is in the wallet: it moves from owed to booked. False when it was not owed. */
    booked(id) {
      const i = rec.owed.findIndex((o) => o.id === id);
      if (i < 0) return false;
      rec.paid += rec.owed[i].cents;
      rec.owed.splice(i, 1);
      rec.booked.push(id);
      if (rec.booked.length > KEEP_BOOKED) rec.booked.splice(0, rec.booked.length - KEEP_BOOKED);
      changed();
      return true;
    },
    isBooked: (id) => rec.booked.includes(id),
    /** The thirty shelf slots in order: { id, name, glyph, shelf, kept, returned } (counts). */
    shelf: () => ITEM_IDS.map((id) => { const i = itemOf(id); return { id, name: i.name, glyph: i.glyph, shelf: i.shelf, kept: rec.kept[id] ?? 0, returned: rec.returned[id] ?? 0 }; }),
    totals() {
      const kept = ITEM_IDS.filter((id) => rec.kept[id]).length;
      return { returns: rec.returns, keeps: rec.keeps, paid: rec.paid, left: rec.left, fares: rec.fares, shelf: kept, of: ITEM_IDS.length, owed: rec.owed.reduce((s, o) => s + o.cents, 0) };
    },
    /** The last ends, newest first: [{ n, item, returned, cents, how }]. */
    log: () => rec.log.map((l) => ({ ...l })),
    /** For tests: the counters and the last fare's verdict. */
    info: () => ({ key: rec.key, serial: rec.serial, fares: rec.fares, lastLeft: rec.lastLeft, dry: rec.dry, left: rec.left, deck: rec.deck.seen.length, last, owed: rec.owed.length, booked: rec.booked.length }),
    dirty: () => dirty,
    /** The carried item's clock has run since the record was read or written (cheap: for the frame). */
    ticked: () => rec.carried?.left !== written,
    /** Write the record (on a change, now and then while the clock runs, and on pagehide; never every frame). */
    flush() {
      dirty = false; written = rec.carried?.left;
      try { storage?.setItem(STORE_KEY, JSON.stringify(rec)); } catch { /* a full or closed storage: the record lives on in memory */ }
    },
  };
}
