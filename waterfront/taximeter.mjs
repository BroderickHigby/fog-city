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

export const priceFare = fare => Math.max(0, fare.quoteCents - (fare.damageCents ?? 0)
  - Math.floor((fare.overdue ?? 0) * 50 + 1e-7));

export function scoreRide(fare, before, after) {
  if (fare?.phase !== 'drop') return fare;
  const people = Math.max(0, after.personBumps - before.personBumps);
  const hits = Math.max(0, after.hits - before.hits);
  if (!people && !hits) return fare;
  const charge = people * 1000 + hits * Math.min(800, 200 + Math.round(after.impactSpeed * 35));
  return { ...fare, damageCents: Math.min(fare.quoteCents, (fare.damageCents ?? 0) + charge),
    lastFault: people ? 'Pedestrian contact' : 'Collision' };
}

export function createTaximeter(storage, newId = () => crypto.randomUUID()) {
  let shift = emptyShift();
  let persistent = Boolean(storage);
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
  return {newTrip:newId, settle, adjust, read:() => ({...shift, available:persistent})};
}
