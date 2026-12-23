// The lost-and-found rules (waterfront/lost-found): when a rider leaves something in the cab, which thing, where the
// owner waits, the clock, the pay and the XP, and how a return is judged. Pure: no DOM, no clock (the caller counts
// sim ticks), no Math.random (the generator is seeded and its state lives in the record), no storage.
//
// Decided here, and why:
//   - An item is left after a fare the player drove and was paid for (the game's `fare` event, mode 'drive', cents > 0),
//     one fare in five. Never on the player's first fare (it is busy enough), never two fares in a row, never while an
//     item is carried, never by a rider another module has (regulars/: 'rider:<tripId>'). The first item comes on the
//     third fare at the latest, so a new player meets it; after that, never more than eight fares without one.
//   - The owner is not at the drop-off: the cab stands there when the item is found, and the return would be over before
//     it began. They went on to a place 400 m to 1.5 km away, on a named street (spots.mjs): a short drive with a reason.
//   - Given back: stop within 15 m of the owner below 2.5 m/s for half a second (a drop-off's own feel), or walk up to
//     them, or end any fare within 150 m of them (a block away: the driver runs it over).
//   - The clock: 5 minutes for 400 m to 8 minutes for 1.5 km of game time. It runs while the player plays (at the wheel,
//     on foot, or riding along while the game drives) and stops in a hold (the start screen, a menu, a race, a Playground
//     run or card, the city map) and in a fare shift or the daily shift, whose own clocks own the player then (a stop
//     by the owner still counts in a shift: the detour is the player's choice).
//   - The return pays $8 to $30 by the distance, and XP: 110 to 170 the first time that item goes back, 40 to 70 after.
//     Kept (the clock ran out, or the player chose to): no cash, no XP, a place on the shelf.

/** One fare in five leaves something; the first comes by the third fare; never more than eight fares in a row without. */
export const LEAVE = Object.freeze({ odds: 0.2, firstBy: 3, pity: 8 });
/** How far the owner went on from the drop-off (straight line, m). */
export const RING = Object.freeze({ min: 400, max: 1500 });
/** Given back: within this many metres, slower than this (m/s), for this many ticks; on foot within FOOT_M. */
export const REACH_M = 15, SLOW_MPS = 2.5, HOLD_TICKS = 30, FOOT_M = 15;
/** A fare that ends this near the owner hands the item over too. */
export const DROP_M = 150;
/** The clock (s of game time) and the pay (cents) at the near and the far end of the ring. */
export const CLOCK_S = Object.freeze({ min: 300, max: 480 });
export const PAY_CENTS = Object.freeze({ min: 800, max: 3000 });
/** XP for a return: the first time that item goes back, and every time after. */
export const XP = Object.freeze({ first: Object.freeze({ min: 110, max: 170 }), again: Object.freeze({ min: 40, max: 70 }) });
/** The HUD line stays this long after the end (sim ticks, 5 s) to say how it went. */
export const AFTER_TICKS = 300;
/** The clock turns to a warning this near the end (ticks, 30 s). */
export const LATE_TICKS = 1800;

const num = (v) => (Number.isFinite(v) ? v : 0);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// ---------------------------------------------------------------- the generator
/** The generator (mulberry32): the next number in [0, 1); its state is `rec.rng`, kept in the record. */
export function roll(rec) {
  rec.rng = (rec.rng + 0x6d2b79f5) >>> 0;
  let t = rec.rng;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

// ---------------------------------------------------------------- the gate
/**
 * What may happen this frame, from the loops' state (loops/state.mjs) and the game (ctx.get()), written into `out`:
 * { clock (the carried item's clock runs), judge (the car can hand it over), foot (the walker can) }.
 */
export function gateOf(state, g, out = {}) {
  const s = state ?? {};
  const busy = Boolean(s.hold) || Boolean(s.menu) || Boolean(s.intro);
  const riding = g?.mode === 'tour' && Boolean(g?.car) && !g?.walking;
  // (a fare shift or the daily shift has a clock of its own: this one waits, but a stop by the owner still counts)
  out.clock = !busy && !s.shift && (Boolean(s.driving) || Boolean(s.onFoot) || riding);
  out.judge = !busy && (Boolean(s.driving) || riding);
  out.foot = !busy && Boolean(s.onFoot);
  return out;
}

// ---------------------------------------------------------------- does this rider leave something?
/**
 * The verdict for one paid fare. `f`: { mode, cents, claimed (another module has the rider), drop (known: true),
 * carried (an item is in the cab now), fares (the fares the player drove and was paid for, this one counted), lastLeft
 * (that count when the last item was left; 0: never), left (items ever left), dry (fares that could have left one and
 * did not, since the last) }. `rand()` is called only when the dice decide.
 * Returns { leave, eligible, why }: eligible fares count toward the dry run.
 */
export function leaveVerdict(f, rand) {
  if (f?.mode !== 'drive') return { leave: false, eligible: false, why: 'ride-along' };
  if (!(num(f.cents) > 0)) return { leave: false, eligible: false, why: 'unpaid' };
  if (f.claimed) return { leave: false, eligible: false, why: 'claimed' };
  if (!f.drop) return { leave: false, eligible: false, why: 'nowhere' };
  if (f.carried) return { leave: false, eligible: false, why: 'carrying' };
  if (num(f.fares) <= 1) return { leave: false, eligible: false, why: 'first fare' };
  if (num(f.lastLeft) > 0 && num(f.fares) - num(f.lastLeft) < 2) return { leave: false, eligible: false, why: 'in a row' };
  if (num(f.left) === 0 && num(f.fares) >= LEAVE.firstBy) return { leave: true, eligible: true, why: 'first' };
  if (num(f.dry) + 1 >= LEAVE.pity) return { leave: true, eligible: true, why: 'pity' };
  return rand() < LEAVE.odds ? { leave: true, eligible: true, why: 'odds' } : { leave: false, eligible: true, why: 'odds' };
}

// ---------------------------------------------------------------- which thing
/**
 * The next item from the deck (the record's { seen: [ids of this round], last }): none again until every one of `ids`
 * has come, and never the same twice in a row across a new round. `force`: a test's choice (any id of `ids`).
 * Changes `deck` and returns the id.
 */
export function pickItem(deck, ids, rand, force = null) {
  const seen = new Set(deck.seen);
  let id = ids.includes(force) ? force : null;
  if (!id) {
    let pool = ids.filter((x) => !seen.has(x));
    if (!pool.length) { deck.seen = []; seen.clear(); pool = ids.filter((x) => x !== deck.last); }
    if (!pool.length) pool = [...ids];
    id = pool[Math.min(pool.length - 1, Math.floor(rand() * pool.length))];
  }
  if (!seen.has(id)) {
    if (deck.seen.length >= ids.length) deck.seen = [];
    deck.seen.push(id);
  }
  deck.last = id;
  return id;
}

// ---------------------------------------------------------------- the terms
/** Where `d` (m, the owner's distance from the drop-off) lies in the ring, 0 to 1. */
const share = (d) => clamp((num(d) - RING.min) / (RING.max - RING.min), 0, 1);
/**
 * The terms of a return `d` m away: { cents (whole dollars, $8 to $30), total (the clock, ticks), xpFirst, xpAgain }.
 */
export function termsFor(d) {
  const t = share(d);
  return {
    cents: Math.round((PAY_CENTS.min + (PAY_CENTS.max - PAY_CENTS.min) * t) / 100) * 100,
    total: Math.round(CLOCK_S.min + (CLOCK_S.max - CLOCK_S.min) * t) * 60,
    xpFirst: Math.round(XP.first.min + (XP.first.max - XP.first.min) * t),
    xpAgain: Math.round(XP.again.min + (XP.again.max - XP.again.min) * t),
  };
}

// ---------------------------------------------------------------- the judge
/**
 * One frame of a carried item `c` ({ x, z, left, hold }): `look` = { clock, judge, foot (gateOf), car ({ x, z, speed }
 * or null), walker ({ x, z } or null) }, `ticks` the sim ticks since the last frame. Changes c.left and c.hold.
 * Returns 'car' or 'foot' (handed over this frame), 'clock' (the clock ran out) or null.
 */
export function stepCarry(c, look, ticks) {
  const n = Math.max(0, Math.floor(num(ticks)));
  const car = look?.car, walker = look?.walker;
  if (look?.judge && car && Number.isFinite(car.x) && Number.isFinite(car.z)) {
    const near = Math.hypot(car.x - c.x, car.z - c.z) <= REACH_M && Math.abs(num(car.speed)) < SLOW_MPS;
    c.hold = near ? num(c.hold) + n : 0;
    if (near && c.hold >= HOLD_TICKS) return 'car';
  } else c.hold = 0;
  if (look?.foot && walker && Number.isFinite(walker.x) && Number.isFinite(walker.z) && Math.hypot(walker.x - c.x, walker.z - c.z) <= FOOT_M) return 'foot';
  if (look?.clock && n > 0) {
    c.left = Math.max(0, num(c.left) - n);
    if (c.left <= 0) return 'clock';
  }
  return null;
}

/** A fare that ended at `drop` ({ x, z }) hands the item `c` over when it is this near and the clock is still going. */
export function nearDrop(c, drop) {
  return Boolean(c && drop && Number.isFinite(drop.x) && Number.isFinite(drop.z) && num(c.left) > 0 && Math.hypot(drop.x - c.x, drop.z - c.z) <= DROP_M);
}

// ---------------------------------------------------------------- words
/** Ticks as a clock: "4:10". */
export function clockText(ticks) {
  const s = Math.max(0, Math.ceil(num(ticks) / 60));
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
}
/** Metres as a driver reads them: "350 m", "1.2 km". */
export function distanceText(m) {
  const d = Math.max(0, num(m));
  return d < 950 ? Math.round(d / 10) * 10 + ' m' : (d / 1000).toFixed(1) + ' km';
}
/** Where the owner is, as a note says it: "a pitch practice on Fillmore St". */
export function whereText(c) {
  if (!c) return '';
  const street = c.street ? ' on ' + c.street : '';
  return (c.place ?? 'their next stop') + street;
}
