// Fictional in-game fares, accounted in integer cents.
// One balance for fares and race money (waterfront/race). It can go below zero, so it lives
// under a new key: an older build resets a negative value, and the v1 key stays as it was.
const storageKey = 'fog-city-waterfront.wallet.v2';
const legacyKey = 'fog-city-waterfront.shift.v1';
const emptyShift = () => ({ cents: 0, rides: 0, recent: {} });
export const dollars = cents => '$' + (cents / 100).toFixed(2);
const grouped = whole => String(whole).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
/** The balance for the meter: "$1,234.50" at zero or more, "$1,000 down" below zero. */
export function signedDollars(cents) {
  const size = Math.abs(Math.round(cents)), whole = Math.floor(size / 100), part = size % 100;
  const text = '$' + grouped(whole) + (cents < 0 && part === 0 ? '' : '.' + String(part).padStart(2, '0'));
  return cents < 0 ? text + ' down' : text;
}

// The passenger books the length of the planned street route once.
export function quoteRide(route, pickup, drop) {
  const from = Math.min(pickup.s, drop.s), to = Math.max(pickup.s, drop.s);
  const distance = to - from;
  let turns = 0;
  for (const street of route.streets) {
    if (street.s <= from || street.s >= to) continue;
    const delta = route.at(street.s + 6).heading - route.at(street.s - 6).heading;
    if (Math.abs(Math.atan2(Math.sin(delta), Math.cos(delta))) > .65) turns++;
  }
  return { quoteCents: 1250 + Math.round(distance * 1.25),
    allowance: Math.ceil(7 + distance / 15.2 + turns * 1.8) };
}

// The guided driver (Ride Along) makes every stop the street asks for, and the deadline above has no
// time for one: it is the length at 15.2 m/s and 1.8 s a turn. Braking to a stop sign's line and
// pulling away again costs the game's own driver about 3.5 s of running clock (the wait at the line
// is free: journey.mjs updateFare), so on the Marina's stop-signed blocks a ride with nothing hit and
// no time lost still came in 14 s late over four signs and paid two thirds of its quote. A fare booked
// for the guided driver has this much more time: each stop sign on the way, and each signal at half
// (it stops for the red ones). A fare the player books to drive keeps the deadline as it was.
export const STOP_SIGN_S = 4.5, SIGNAL_S = 2.25;
/** Seconds the route's stop signs and signals between a fare's two stops add (`rules`: intersections.mjs forRoute). */
export function controlSeconds(rules, pickup, drop) {
  const from = Math.min(pickup.s, drop.s), to = Math.max(pickup.s, drop.s);
  let seconds = 0;
  for (const rule of rules ?? []) if (rule.s > from && rule.s < to) seconds += rule.kind === 'stop' ? STOP_SIGN_S : rule.kind === 'signal' ? SIGNAL_S : 0;
  return Math.ceil(seconds);
}

// A stop the guided driver makes for traffic or for people crossing costs it the braking and the pulling
// away that a stop sign does, and its wait is free as a sign's is (journey.mjs updateFare, main.js
// waitingFor). It cannot be counted at the booking, so the fare is given a sign's time when the cab comes to
// a stand for it, once for each stop (the cab must have been going at RUNNING_MS since the last one).
// (2026-12-04, the first Ride Along fare from the Marina start, 591 m against 68 s: with no traffic the guided
// cab comes in with 4 s to spare, and stopping for a car turning out of Beach St at the jog on Scott St costs
// it about 3 s of running clock, so a ride that touched nothing could pay less than its quote.)
export const TRAFFIC_STOP_S = STOP_SIGN_S;
const RUNNING_MS = 3;
/** The fare with `seconds` more to go. (The deadline ran out before: the time first pays back what it has gone over, the rest is left.) */
function moreTime(fare, seconds) {
  const overdue = fare.overdue ?? 0, repaid = Math.min(overdue, seconds);
  return { ...fare, overdue: overdue - repaid, left: fare.left + seconds - repaid };
}
/** A guided fare given the time for a stop for traffic (`waiting`: main.js waitingFor) as the cab comes to stand for it. */
export function creditTrafficStop(fare, waiting, speed) {
  if (fare?.phase !== 'drop' || fare.manual || !fare.tripId) return fare;
  if (Math.abs(speed) > RUNNING_MS) return fare.rolling ? fare : { ...fare, rolling: true };
  if (!fare.rolling || (waiting !== 'traffic' && waiting !== 'crosswalk')) return fare;
  return { ...moreTime(fare, TRAFFIC_STOP_S), rolling: false, trafficStops: (fare.trafficStops ?? 0) + 1 };
}
/**
 * A guided fare booked before the stop signs of the far streets were in (main.js renewStops) gets their time, as a booking
 * with them would have given it. `known`, `rules`: the route's stop places before and after; `metres`: where the cab is.
 */
export function creditNewStops(fare, known, rules, metres) {
  if (!['pickup', 'drop'].includes(fare?.phase) || fare.manual || !fare.tripId) return fare;
  const aboard = fare.phase === 'drop', from = aboard ? { s: Math.max(fare.pickup.s, metres) } : fare.pickup;
  const seconds = controlSeconds(rules, from, fare.drop) - controlSeconds(known, from, fare.drop);
  if (seconds <= 0) return fare;
  return { ...(aboard ? moreTime(fare, seconds) : fare), allowance: fare.allowance + seconds };
}

// What lateness and a light touch cost (2026-12-24, the damage crew's options B and F, reports/damage.md: in
// every $0 fare the bots drove, lateness took more than damage, and a slow push past one car was charged as a
// full hit at each touch). A fare pays LATE_CENTS_PER_S less for each second past its deadline (was 50), and a
// touch under TOUCH_MS costs TOUCH_CENTS (was $2 and 35 cents for each m/s, $2.70 at 2 m/s). On the 21 fares the
// crew measured, a novice driver kept 74% of the quotes (was 46%) with no fare at $0 (was 3 of 13); an average
// driver 99% (was 96%).
export const LATE_CENTS_PER_S = 25;
export const TOUCH_MS = 4, TOUCH_CENTS = 100;
/** What one hit at `speed` m/s (the impact speed) costs, cents. */
export const hitCents = (speed) => (speed < TOUCH_MS ? TOUCH_CENTS : Math.min(800, 200 + Math.round(speed * 35)));

export const priceFare = fare => Math.max(0, fare.quoteCents - (fare.damageCents ?? 0)
  - Math.floor((fare.overdue ?? 0) * LATE_CENTS_PER_S + 1e-7));

// A crash into the bay with the rider aboard costs one fixed fee, and the fare goes on from the street lane the cab
// is put back on (main.js, water-crash.mjs crashSpawn). The on-foot crew's finding F1 (reports/on-foot.md), settled
// 2026-12-24 on the crew's pick: at Marina Green a crash with a rider took most of the fare, and the cab came back on
// the lawn behind the cars parked along Marina Green Dr, so the drive back to the street touched one and the fare
// ended at $0. (The hits before the water were the cab pushing one of those parked cars: they cost what a hit costs.)
export const WATER_CRASH_CENTS = 500;
/** The fare after a crash into the water: the fee, when the rider is aboard. */
export function chargeWaterCrash(fare) {
  if (fare?.phase !== 'drop') return fare;
  return { ...fare, damageCents: Math.min(fare.quoteCents, (fare.damageCents ?? 0) + WATER_CRASH_CENTS), lastFault: 'Water crash' };
}

/** `tipped`: what was hit is a car and the passenger's tip answers for it (the bump meter, waterfront/bumps): the fare stays. */
export function scoreRide(fare, before, after, tipped = false) {
  if (fare?.phase !== 'drop') return fare;
  const people = Math.max(0, after.personBumps - before.personBumps);
  const hits = tipped ? 0 : Math.max(0, after.hits - before.hits);
  if (!people && !hits) return fare;
  const charge = people * 1000 + hits * hitCents(after.impactSpeed);
  return { ...fare, damageCents: Math.min(fare.quoteCents, (fare.damageCents ?? 0) + charge),
    lastFault: people ? 'Pedestrian contact' : 'Collision' };
}

export function createTaximeter(storage, newId = () => crypto.randomUUID()) {
  let shift = emptyShift();
  let persistent = Boolean(storage);
  const watchers = [];
  function restore() {
    if (!persistent) return;
    try {
      const wallet = storage.getItem(storageKey);
      // (first load of this build: the v1 fares move over once; v1 never held a negative value)
      const saved = JSON.parse(wallet ?? storage.getItem(legacyKey) ?? 'null');
      if (saved && Number.isSafeInteger(saved.cents) && (wallet !== null || saved.cents >= 0) &&
          Number.isSafeInteger(saved.rides) && saved.rides >= 0) {
        shift = {cents:saved.cents, rides:saved.rides, recent:saved.recent ?? {}};
      }
    } catch { persistent = false; }
  }
  restore();
  /** One booking under a unique id: a repeated id changes nothing (a fare's tripId, a race's money line). */
  async function book(id, amount, ride) {
    const credit = () => {
      restore();
      if (Object.hasOwn(shift.recent, id)) return;
      const recent = Object.fromEntries(Object.entries(shift.recent).slice(-127));
      recent[id] = amount;
      shift = {cents:shift.cents + amount, rides:shift.rides + (ride ? 1 : 0), recent};
      if (persistent) {
        try { storage.setItem(storageKey, JSON.stringify(shift)); }
        catch { persistent = false; }
      }
      for (const fn of watchers) { try { fn({ id, cents: amount, ride }); } catch { /* a listener never breaks the wallet */ } }
    };
    if (globalThis.navigator?.locks && persistent) {
      try { await globalThis.navigator.locks.request(storageKey, credit); }
      catch { credit(); }
    } else credit();
  }
  async function settle(fare) {
    if (!fare?.tripId || fare.phase !== 'complete') return;
    await book(fare.tripId, priceFare(fare), true);
  }
  /** Race money (waterfront/race): a signed change in cents under its own id, not a ride. */
  async function adjust(id, deltaCents) {
    if (!id || !Number.isSafeInteger(deltaCents)) return;
    await book(id, deltaCents, false);
  }
  /** Tells `fn({ id, cents, ride })` each time a new line is booked: the money that flies to the cash (street-events/pay.js). */
  const watch = (fn) => { watchers.push(fn); };
  return {newTrip:newId, settle, adjust, watch, read:() => ({...shift, available:persistent})};
}
