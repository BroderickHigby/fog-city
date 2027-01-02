// The taxi shift round the visionOS drive's car: the web game's fares.
//
// Every rule is the game's own module: where a ride goes and where it may stop
// (waterfront/city-dispatch.mjs over the street graph, journey.mjs startFare and clearFareStop,
// fare-kerb.mjs kerbFree), what it pays and what a blow or a late minute costs (taximeter.mjs),
// when the rider is aboard and when the ride is over (journey.mjs updateFare), the rider on the
// pavement, at the cab's side and walking off again (promenade/crowd.mjs: localHail, streetHail
// and, inside stepCrowd, the passenger), and the cab's door (passenger-door.mjs).
//
// What is written here is the glue waterfront/main.js keeps inline round those: who is asked for a
// ride and when (short rides in a row, short-rides.mjs, as the fare run counts them; the next rider
// just ahead when the fare run offers one), the booking, the settling, the pull-over beside someone
// hailing (hail-dwell.mjs), a pickup driven past (pickup-left.mjs) and the rider let out. Each piece names
// the lines it mirrors, and visionos/tests/drift-guard.spec-node.mjs fails when main.js changes them.
//
// The app's own limits, and nothing else of its own: fares are booked over the streets of the
// drive's course (the slice carries no other street's world), and no stop is booked within
// FARES.edgeM of the drive's far end.
//
// Pure: no DOM, no clock, no Math.random, and of three.js only its smoothstep (markers.js's own,
// for the stop's mark; core/no-three.mjs has it for the bundle).
import { DT } from '../../src/sim/contract.ts';
import { fareTarget, updateFare, startFare, clearFareStop } from '../../waterfront/journey.mjs';
import { createCityDispatch } from '../../waterfront/city-dispatch.mjs';
import { kerbFree } from '../../waterfront/fare-kerb.mjs';
import { createTaximeter, priceFare, scoreRide, chargeWaterCrash, controlSeconds, creditTrafficStop, dollars, signedDollars, LATE_CENTS_PER_S } from '../../waterfront/taximeter.mjs';
import { hailDwell, HAIL_DWELL } from '../../waterfront/hail-dwell.mjs';
import { stepPickup } from '../../waterfront/pickup-left.mjs';
import { createReceiptLine } from '../../waterfront/fare-receipt.mjs';
import { walletLabel } from '../../waterfront/wallet-label.mjs';
import { distanceText } from '../../waterfront/units.mjs';
import { riderNear } from '../../waterfront/sticky/next-tip.mjs';
import { createPassengerDoor } from '../../waterfront/passenger-door.mjs';
import { localHail, streetHail, clearHail } from '../../waterfront/promenade/crowd.mjs';
import { goalDirection, mapArrow } from '../../waterfront/goal-arrow.mjs';
import { pickupCard, STOP_WORDS } from '../../waterfront/sticky/pickup-card.mjs';
import { MathUtils } from 'three';

/** A fare's phase as the frame's `farePhase` (journey.mjs: fare.phase). */
export const FARE_PHASES = Object.freeze({ none: 0, pickup: 1, drop: 2, complete: 3, expired: 4 });
/** What the rider is doing as the frame's `rider` (promenade/crowd.mjs: the passenger's state). */
export const RIDER_STATES = Object.freeze({ none: 0, waiting: 1, hailing: 2, approaching: 3, boarding: 4, boarded: 5, exiting: 6, alighting: 7, 'walking-off': 8, leaving: 9, gone: 10 });

/**
 * main.js's own numbers for a shift (a drift guard holds each to its line):
 * - firstDispatch: a new drive asks for its first ride after this many ticks (`nextDispatchTick = simTick + 18`)
 * - afterSettle, retry: the guided cab asks again this long after a ride is paid, and after an ask that found none
 * - armSpeed, pullOverM, pullOverSpeed, dwellS: the driver's own pull-over beside someone hailing
 *   (once it has been going `armSpeed` m/s: within `pullOverM` of their stop, slower than
 *   `pullOverSpeed`, for `dwellS` seconds)
 * - hailEvery: the dashboard looks for someone hailing every 0.1 s (`seconds - lastHud > 0.1`), here in ticks
 * - hailNearM: "Pick up rider" when they are this near
 * - recent: how many of the last drop streets the dispatch steers away from
 * - onRouteM: off the street graph, a ride along the route itself is booked from this near it
 * And the app's own: edgeM, no stop this near the far end of the drive (the slice's world ends there).
 */
export const FARES = Object.freeze({
  firstDispatch: 18, afterSettle: 120, retry: 60,
  armSpeed: 2.2, pullOverM: 5.4, pullOverSpeed: 0.45, dwellS: HAIL_DWELL,
  hailEvery: 6, hailNearM: 28, recent: 4, onRouteM: 20,
  edgeM: 60, letOutAfter: 90,
});

/** The dashboard's words for a fare (waterfront/instruments.js paint and main.js's trip meter and buttons; a drift guard holds them). */
export const FARE_WORDS = Object.freeze({
  boarding: 'Passenger boarding · stay stopped', beside: 'Stop beside the rider',
  dropIn: (seconds) => 'Drop off passenger · ' + seconds + ' s',
  boardingDir: 'Passenger boarding', holdBrake: 'Hold the brake', pickupDir: 'Pickup', dropDir: 'Drop-off', next: 'Next: ',
  pullOver: 'Pull over to let your passenger out',
  ranOut: 'Fare ran out · passenger getting out', gettingOut: 'Passenger getting out',
  complete: 'Fare complete', expired: 'Fare expired', ridingAlong: 'Riding along · steer to take over',
  remaining: 'Fare remaining', offered: 'Fare offered', late: 'Late',
  loss: (why, cents) => why + ' · −' + dollars(cents) + ' total',
  rides: (n) => n + (n === 1 ? ' ride' : ' rides'),
  find: 'Find a fare', pickUpRider: 'Pick up rider', exiting: 'Passenger exiting', cancel: 'Cancel fare',
  // (main.js: the same button lets the rider out with a fare in hand, `withKey(... 'Let rider out' : 'Cancel pickup', 'E')`)
  letOut: 'Let rider out', cancelPickup: 'Cancel pickup', noRider: 'No rider here',
  wait: 'Wait for your rider',
  // (instruments.js marinaPickup and parkDrop: the ride the game books at a paid finish, marina-fare.mjs)
  marinaPickup: 'Pick up on Marina Boulevard', parkDrop: 'Drop off at Fort Point',
  // (sticky/index.js hud: the arrow's label on the park ride, its drop's label else this)
  parkArrowPickup: 'Marina Blvd pickup', parkArrowDrop: 'Fort Point', dropArrow: 'Drop-off', pickupArrow: 'Pick-up',
  // (the calm ride from Crissy Field, issue 911: instruments.js `'Pick up at ' + fare.pickup.label`, sticky/index.js hud
  // `'Passenger at ' + g.fare.pickup.label`)
  calmPickup: (label) => 'Pick up at ' + label, calmArrow: (label) => 'Passenger at ' + label,
  urgentS: 12, noRiderMs: 3000,
});
/** (instruments.js formatDistance: feet, then miles, units.mjs; never broken between the number and its unit) */
const formatDistance = (m) => distanceText(m).replace(' ', '\u00a0');
/** (instruments.js greenNote: "Green in 5 s", behind the note of the drive when there is one) */
const greenNote = (note, seconds) => [note, 'Green in ' + seconds + ' s'].filter(Boolean).join(' · ');
export const fareWords = Object.freeze({ formatDistance, greenNote });
/**
 * The headset's own words for stopping, in STOP_WORDS' form (sticky/pickup-card.mjs names a keyboard, a controller, a phone's
 * thumbs, a trainer and the hands-off ride): its look and pinch, whose Brake stops the cab.
 */
export const HEADSET_STOP = 'Pinch Brake to stop in the green circle';
/**
 * sticky/index.js calmCardFrame's card (pickup-card.mjs pickupCard): { kicker, title, line, how } while a calm ride is on, else
 * null, and `pickup`, the leg: on the way to the rider the game hides the trip meter (`body.calm-pickup #trip-meter`). `hands`:
 * 'pad', 'gaze' (the headset's look and pinch, HEADSET_STOP) or 'keys'.
 */
export function calmCard(fare, left, hands = 'keys') {
  const card = pickupCard({ fare, left, device: hands === 'gaze' ? 'keys' : hands });
  if (!card) return null;
  if (card.how && hands === 'gaze') card.how = card.how.replace(STOP_WORDS.keys.split(' in the ')[0], HEADSET_STOP.split(' in the ')[0]);
  return { ...card, pickup: fare.phase === 'pickup' };
}

/**
 * The fare's stop as waterfront/markers.js draws it, a page file (a drift guard holds each number
 * to its line): a bright band on the road round the stop over a pool of light, a low curtain of
 * light rising from the band, one soft beam that reads from blocks away, a turning beacon over it,
 * all in the pickup's colour or the drop's (owner, 2026-12-24: "The color of the drop off should
 * look a lot better"; no chevrons on the road since the one arrow, 39061b55).
 * - band: the band's inner and outer radius and its lift off the ground; the pool's lift
 * - pool: the disc's radius, and its shader: `r = length(vP) / edge`, `band = exp(-pow((r - 1.0) *
 *   sharp, 2.0))`, `pool = smoothstep(reach, 0.0, r) * depth`, alpha `clamp((pool + band) * opacity
 *   * gain)`; `peak` the most `pool + band` comes to (the app's picture holds it over this)
 * - curtain: its open cylinder's radius and height, its lift, and its shader: `fade = pow(1.0 -
 *   vU.y, fade)`, `shimmer = shimmer[0] + shimmer[1] * sin(vU.x * waves + time * rate)`
 * - beam: its open cylinder's height and radius, and its shader: `mid = abs(dot(normalize(vN.xz),
 *   normalize(vV.xz)))`, alpha `pow(mid, middle) * pow(1.0 - vH, fade) * opacity`, opacity `strength * far`
 * - beacon: an octahedron's radius, its height over the ground, its bob (metres, and its rate) and its turn (rad/s)
 * - rider: the stand-in rider's way out from the stop toward the kerb, its figure's lift off the
 *   ground there (onto the pavement), and its halo's lift over the figure's origin
 */
const POOL = Object.freeze({ radius: 5.2, edge: 3.85, sharp: 9, reach: 1.35, depth: 0.45, gain: 2.4 });
/** GLSL's smoothstep, edges either way round (the pool's falls: `smoothstep(1.35, 0.0, r)`; three.js's MathUtils one would not). */
export function glslSmoothstep(e0, e1, x) {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}
/** `pool + band` at a radius over the band's own (markers.js's fill shader). */
export function poolLight(r) {
  const band = Math.exp(-(((r - 1) * POOL.sharp) ** 2));
  return glslSmoothstep(POOL.reach, 0, r) * POOL.depth + band;
}
const CURTAIN = Object.freeze({ radius: 3.85, height: 2.6, lift: 0.2, fade: 1.8, shimmer: Object.freeze([0.82, 0.18]), waves: 75.398, rate: 2.5 });
/** The curtain's turn (three.js `rotation.y`) that shows the shimmer of time 0 as the game's shader shows it at `seconds` (see MARK_STOP). */
export const curtainTurn = (seconds) => -((seconds * CURTAIN.rate) / CURTAIN.waves) * 2 * Math.PI;
export const FARE_MARK = Object.freeze({
  pickup: '#5df2a8', drop: '#ff9f1c',
  band: Object.freeze([3.5, 4.2]), bandLift: 0.224, discLift: 0.22,
  pool: Object.freeze({ ...POOL, peak: Array.from({ length: 4001 }, (_, i) => poolLight((i / 4000) * (POOL.radius / POOL.edge))).reduce((a, v) => Math.max(a, v), 0) }),
  curtain: CURTAIN,
  beam: Object.freeze({ height: 60, radius: 1.5, middle: 2, fade: 1.3, strength: 0.95 }),
  beacon: Object.freeze({ radius: 0.25, lift: 3.8, bob: 0.16, bobRate: 2.2, turn: 0.8 }),
  rider: Object.freeze({ out: 3.1, lift: 0.4, haloLift: 0.02 }),
});
/**
 * A row of marks(): the stop. `band`, `disc`, `curtain`, `beacon`: each one's opacity as markers.js
 * sets it (the disc's and the curtain's in their shaders' `opacity`); `curtainTurn`: the turn about
 * the vertical (three.js `rotation.y`) that puts the curtain's shimmer where the game's `time`
 * puts it (`sin(vU.x * waves + time * rate)` is the shimmer of time 0 turned by `-time * rate /
 * waves` of a whole turn: the app's curtain wears the shimmer of time 0 and turns); `column` the
 * beam's strength from afar (`far`) and `columnWidth` its widening. `rider`: 1 while markers.js
 * shows its stand-in rider at the kerb (a pickup on empty pavements: main.js gives it
 * `fallbackRider` when there is no crowd), with where it stands and its turn about the vertical as
 * three.js sets it (`rotation.y`); its halo shares the band's paint.
 */
export const MARK_STOP = Object.freeze(['kind', 'x', 'y', 'z', 'band', 'disc', 'curtain', 'curtainTurn', 'beacon', 'beaconY', 'beaconTurn', 'column', 'columnWidth',
  'rider', 'riderX', 'riderY', 'riderZ', 'riderTurn']);

/** Where the device keeps how many trips it has booked: each trip's id must be new to the wallet (taximeter.mjs book). */
export const TRIPS_KEY = 'fog-city-vision.trips';

/**
 * The streets fares are booked over: the course's own, from its first to the last that begins
 * inside the drive, as the street graph has them (`roads`: the slice's, or the whole city's).
 */
export function courseStreets(roads, course, def) {
  const ids = new Set(course.streets.filter((street) => street.s < def.to).map((street) => street.id));
  const edges = roads.edges.filter((edge) => ids.has(edge.id));
  const ends = new Set(edges.flatMap((edge) => [edge.a, edge.b]));
  return { ...roads, nodes: roads.nodes.filter((node) => ends.has(node.id)), edges };
}

/**
 * `host`: { course (the drive's route), drive (the slice's drive block), roads, world, curbs (main.js
 * `curbs`), parked (the game's parked fleet, or null), standing(box) -> the kerb cars in or near a
 * box (street-life standingCars), settled?(box, car) -> false for a kerb not planned yet that would be
 * planned in sight of the cab (main.js settledKerb), holdStops?(route, fare) -> a booked fare's stops
 * held clear of the kerb cars planned from now on (main.js holdStops), crowd() -> the game's crowd
 * state now or null, navigation() -> the route the cab is on, rules() -> its signals and stop signs,
 * changeLeg(route) }.
 * `options`: { kept: what the device remembers ({ [key]: text }; 'store' events say what to keep) }.
 */
export function createFareSession(host, options = {}) {
  const { course, drive: def, world, curbs, standing } = host;
  const settled = host.settled ?? null;
  // (clearFareStop asks the parked fleet whether a place is open; a street without one has every place open)
  const parked = host.parked ?? null, anyParked = parked ?? { open: () => true };
  let events = [];
  const kept = { ...(options.kept ?? {}) };
  // (`options.storage`: the drive's one store, shared as the page's localStorage is; else the shift's own copy)
  const storage = options.storage ?? { getItem: (k) => kept[k] ?? null, setItem: (k, text) => { kept[k] = text; events.push({ type: 'store', key: k, text }); } };
  // The wallet (taximeter.mjs: one balance for fares, under the game's own key). A trip's id is
  // new to it: the device counts its trips. (The game's own ids are random; here nothing is.)
  let trips = Math.max(0, Math.floor(Number(storage.getItem(TRIPS_KEY)) || 0));
  const meter = createTaximeter(storage, () => { trips++; storage.setItem(TRIPS_KEY, String(trips)); return 'vision-' + trips; });
  // (main.js: `const dispatch=createCityDispatch(roads,world,parked,{ standing: standingKerbCars, settled: settledKerb })`)
  const dispatch = createCityDispatch(courseStreets(host.roads, course, def), world, parked, settled ? { standing, settled } : { standing });
  const door = createPassengerDoor();
  const recentDropStreets = [];
  // (main.js: `fare = null`, `let lastReceipt=null, nextDispatchTick = 0, nearbyHail = null, pullOverArmed = false, curbDwell = 0`,
  // and its new drive: `nextDispatchTick = simTick + 18`)
  let fare = null, lastReceipt = null, nextDispatchTick = (options.tick ?? 0) + FARES.firstDispatch, nearbyHail = null, pullOverArmed = false, curbDwell = 0;
  // (main.js `let bookedAt = -Infinity, pickupNear = null;` and its `noRiderUntil`; `now`: the game's tick, main.js simTick,
  // as the last call that knew it left it)
  let bookedAt = -Infinity, pickupNear = null, noRiderUntil = -Infinity, now = options.tick ?? 0;
  // (instruments.js: the note under the car for a fare not paid in full, fare-receipt.mjs, on the drive's own clock)
  const receiptLine = createReceiptLine();
  let stats = { asked: 0, booked: 0, hailed: 0, paid: 0, cents: 0 };

  const crowd = () => host.crowd();
  /** (promenade/index.js passenger()) */
  function rider() {
    const state = crowd(), p = state?.passenger;
    if (!p) return null;
    const t = p.state === 'boarding' ? p.boardT : p.state === 'exiting' ? p.exitT : null;
    return { id: p.id, tripId: p.tripId, state: p.state, entryMode: state.doorMove ? 'door-in' : 'board', exitMode: state.doorMove ? 'door-out' : 'alight', x: p.x, z: p.z, visible: p.visible, t, y: t === null ? undefined : state.surface(p.x, p.z, p.base) };
  }
  /** (promenade/index.js holdCab()) */
  const holdCab = () => { const p = crowd()?.passenger; return !!p && (p.state === 'approaching' || p.state === 'boarding' || p.state === 'exiting'); };
  const target = () => fareTarget(fare);
  /** (main.js lettingRiderOut) */
  function lettingRiderOut() {
    const state = rider()?.state;
    return !target() && (state === 'boarded' || state === 'exiting' || state === 'alighting');
  }
  /** (main.js canRequestRider: the cab's own driver is never on foot here, nor in another car) */
  const canRequestRider = () => !target() && !lettingRiderOut();
  // (main.js canLoad: `clearFareStop(world, curbs, parked, target)`, and the drive's own far end)
  const inDrive = (place) => course.nearest(place.x, place.z).s <= def.to - FARES.edgeM;
  const canLoad = (place) => inDrive(place) && clearFareStop(world, curbs, anyParked, place);

  const stopOf = (stop, route) => ({ x: stop.x, z: stop.z, heading: stop.heading, side: stop.side ?? 1, s: stop.s, street: route.street(stop.s).name, ...(stop.label ? { label: stop.label } : {}) });

  /** (main.js bookTrip) */
  function bookTrip(trip, manual) {
    if (!trip) return false;
    host.changeLeg(trip.route);
    bookedAt = now;
    const navigation = host.navigation();
    // (the guided driver stops at every sign on the way: its deadline has the time for them, taximeter.mjs)
    fare = { ...trip.fare, allowance: trip.fare.allowance + (manual ? 0 : controlSeconds(host.rules(), trip.fare.pickup, trip.fare.drop)), streetRoute: navigation, tripId: meter.newTrip() };
    host.holdStops?.(navigation, fare);
    recentDropStreets.push(navigation.street(fare.drop.s).name);
    if (recentDropStreets.length > FARES.recent) recentDropStreets.shift();
    lastReceipt = null;
    nearbyHail = null;
    pullOverArmed = false;
    curbDwell = 0;
    stats.booked++;
    if (fare.riderId !== undefined) stats.hailed++;
    // (`park`: the ride the game books at a paid finish, marina-fare.mjs, its stops named)
    events.push({ type: 'fare', phase: 'booked', trip: fare.tripId, manual: Boolean(manual), hailed: fare.riderId !== undefined, park: Boolean(fare.parkRide), row: bookedRow,
      pickup: stopOf(fare.pickup, navigation), drop: stopOf(fare.drop, navigation), quoteCents: fare.quoteCents, allowance: fare.allowance,
      metres: Math.abs(fare.drop.s - fare.pickup.s) });
    return true;
  }
  let bookedRow = 0;
  /** (main.js acceptHail; `manual`: its `mode==='driver'`; the rides in a row, short-rides.mjs: the fare run's `row()`, sticky/index.js) */
  function acceptHail(car, hail, manual) {
    if (target() || lettingRiderOut()) return false;
    stats.asked++;
    const sequence = meter.read().rides + 1;
    const row = host.row?.() ?? 0;
    bookedRow = row;
    let trip = dispatch.booking(car, sequence, canLoad, hail, manual, recentDropStreets, row);
    if (!trip && hail) trip = dispatch.booking(car, sequence, canLoad, null, manual, recentDropStreets, row);
    // (main.js: "A wharf apron can connect to the original approach outside the street graph.")
    if (!trip && host.navigation() === course) {
      const pos = course.nearest(car.x, car.z);
      if (pos.dist < FARES.onRouteM) {
        const next = startFare(course, pos.s, (p) => canLoad(p) && kerbFree(course, p, standing, settled ? (box) => settled(box, car) : null), null, manual, sequence, undefined, true);
        if (next) trip = { route: course, fare: next };
      }
    }
    return bookTrip(trip, manual);
  }

  /**
   * main.js step, before its tick is counted (`simTick`, the core's tick): with the driver's own
   * hands on the wheel, pulling over beside someone hailing books their ride (hail-dwell.mjs; the
   * app has no pause menu open while it drives), and a pickup the cab drives past ends by itself
   * (pickup-left.mjs: its rider is let out of the booking, and the fare run's shift with it).
   * `waitingFor`: what the cab stood for last tick.
   */
  function pullOver(car, tour, waitingFor, simTick = now) {
    now = simTick;
    if (!tour && canRequestRider()) {
      if (Math.abs(car.speed) > FARES.armSpeed) pullOverArmed = true;
      const stop = nearbyHail?.stop;
      const close = stop && Math.hypot(car.x - stop.x, car.z - stop.z) < FARES.pullOverM;
      curbDwell = hailDwell(curbDwell, { armed: pullOverArmed, close, speed: car.speed, waitingFor, menuOpen: false }, DT);
      if (curbDwell > HAIL_DWELL) acceptHail(car, nearbyHail, true);
    }
    // (main.js: `const who = walking.player ?? car, r = stepPickup(pickupNear, { trip: fare.tripId, metres: ..., onWay: pos.dist < 20 && pos.s < fare.pickup.s, ... })`)
    if (!tour && fare?.phase === 'pickup') {
      const pos = host.navigation().nearest(car.x, car.z);
      const r = stepPickup(pickupNear, { trip: fare.tripId, metres: Math.hypot(fare.pickup.x - car.x, fare.pickup.z - car.z),
        onWay: pos.dist < FARES.onRouteM && pos.s < fare.pickup.s, speed: Math.abs(car.speed), dt: DT });
      pickupNear = r.near;
      if (r.left) letRiderOut('passed');
    }
  }

  /**
   * main.js step, once its tick is counted (`simTick`) and the road's rule read: a finished ride is
   * paid when its rider is out, and the guided cab (`tour`) with no ride asks for the next. Returns
   * false when it asked and found none.
   */
  function dispatchTick(car, simTick, tour) {
    now = simTick;
    if (fare?.phase === 'complete' && !fare.settled && (!crowd() || ['alighting', 'walking-off', 'gone'].includes(rider()?.state))) {
      fare.settled = true;
      nextDispatchTick = simTick + FARES.afterSettle;
      // (what damage and lateness took: priceFare)
      lastReceipt = { amount: priceFare(fare), quote: fare.quoteCents, metres: Math.round(fare.metres), depleted: !!fare.depleted,
        damage: fare.damageCents ?? 0, late: Math.floor((fare.overdue ?? 0) * LATE_CENTS_PER_S + 1e-7) };
      // (main.js: `if (lastReceipt.amount > 0) streetAudio?.effect('reward');` the sound bank's reward, street-audio.js effect)
      if (lastReceipt.amount > 0) events.push({ type: 'effect', id: 'reward' });
      // (main.js: `emitGameEvent('fare',{mode:mode==='tour'?'ride_along':'drive',cents:lastReceipt.amount,quote:lastReceipt.quote,metres:lastReceipt.metres,tripId:fare.tripId});`:
      // the drive's bus, host.emit; host.tour() whether the guided cab drives)
      host.emit?.('fare', { mode: host.tour?.() ? 'ride_along' : 'drive', cents: lastReceipt.amount, quote: lastReceipt.quote, metres: lastReceipt.metres, tripId: fare.tripId });
      // (taximeter.mjs settle books at once where there are no Web Locks: JavaScriptCore, Node 22)
      meter.settle(fare);
      stats.paid++;
      stats.cents += lastReceipt.amount;
      const shift = meter.read();
      events.push({ type: 'fare', phase: 'paid', trip: fare.tripId, ...lastReceipt, seconds: fare.seconds ?? 0, overdue: fare.overdue ?? 0,
        damageCents: fare.damageCents ?? 0, fault: fare.lastFault ?? null, shiftCents: shift.cents, rides: shift.rides });
    }
    if (tour && !target() && !lettingRiderOut() && simTick >= nextDispatchTick) {
      nextDispatchTick = simTick + FARES.retry;
      const state = crowd();
      return acceptHail(car, state ? localHail(state, car, canLoad, true) : undefined, false);
    }
    return true;
  }

  /** main.js step: the rider as the crowd's last tick left them, and the cab's door a tick on. Returns the rider. */
  function doors() {
    const r = rider();
    // (main.js ends a pickup whose rider's character failed to load, `cab.occupants.riderFailed`: a page's trouble)
    const event = door.step(r);
    // (main.js: `if (doorEvent) streetAudio?.passenger(doorEvent);`)
    if (event) events.push({ type: 'door', event });
    return r;
  }
  /** (main.js step: `const standStill = lettingRiderOut() || promenade?.holdCab() || door.fraction > 0;`) */
  const standStill = () => lettingRiderOut() || holdCab() || door.fraction > 0;
  /** (main.js step: `handlingDoor`, of the rider as doors() returned them; the driver has no door of their own here) */
  const handlingDoor = (r) => r?.state === 'boarding' || r?.state === 'exiting' || (r?.state === 'boarded' && !target());

  /**
   * main.js step, after the car and the crowd have moved: a stop for traffic is given a sign's time
   * (the guided cab), a blow is charged, and the ride moves on (journey.mjs updateFare).
   * `before`, `advanced`: the car before its step and as the sim's step left it.
   */
  function after(car, before, advanced, waitingFor, tour, tipped = false) {
    const was = fare?.phase;
    if (tour) fare = creditTrafficStop(fare, waitingFor, car.speed);
    const aboard = rider()?.state === 'boarded';
    // (main.js: `scoreRide(fare, before, advanced, bumps?.tipped(contacts))`: a bump the meter's tip answers for leaves the fare whole)
    fare = updateFare(scoreRide(fare, before, advanced, tipped), car, DT, waitingFor !== null, !crowd() || aboard, aboard);
    // (main.js: with no crowd there is no rider to work the door, and the game plays it shut as the
    // ride is taken on and as it ends: `streetAudio?.passenger();`)
    if (!crowd() && ((was === 'pickup' && fare?.phase === 'drop') || (was === 'drop' && fare?.phase === 'complete'))) events.push({ type: 'door', event: 'shut' });
    if (was === 'pickup' && fare?.phase === 'drop') events.push({ type: 'fare', phase: 'aboard', trip: fare.tripId, left: fare.left });
    if (was === 'drop' && fare?.phase === 'complete') events.push({ type: 'fare', phase: 'arrived', trip: fare.tripId, depleted: !!fare.depleted });
  }

  /**
   * main.js frame, every tenth of a second: with the driver's own hands on the wheel and no ride,
   * who is hailing nearby (promenade streetHail: that person waves); else no one is.
   */
  function lookForHail(car, tour) {
    const state = crowd();
    const canHail = !tour && canRequestRider();
    if (!canHail && state) clearHail(state);
    nearbyHail = canHail && state ? streetHail(state, car, canLoad) ?? null : null;
  }

  /** (main.js askForRider: a press that finds nobody says so for a few seconds) */
  function askForRider(car, hail, manual) {
    const booked = acceptHail(car, hail, manual);
    noRiderUntil = !manual || target() ? -Infinity : now + FARE_WORDS.noRiderMs / 1000 / DT;
    return booked;
  }
  /**
   * The player asks for a ride (main.js requestRider, E or the controller's X): the person hailing
   * nearby, or one standing near, or the dispatch's. With a ride in hand the same press lets the
   * rider out (owner, 2026-12-24), not in the first moment after the booking, when it is the key's
   * second press (`simTick - bookedAt > 90`).
   */
  function request(car, manual = true) {
    if (manual && target()) { if (now - bookedAt > FARES.letOutAfter) letRiderOut('asked'); return false; }
    if (!canRequestRider()) return false;
    const state = crowd();
    return askForRider(car, nearbyHail ?? (state ? localHail(state, car, canLoad) : undefined), manual);
  }
  /** The fare run offers the next rider just ahead (sticky/index.js offerNext: main.js `act.nextRider`). */
  function next(car) {
    if (!canRequestRider()) return false;
    return acceptHail(car, null, true);
  }
  /**
   * The player is done with this fare (main.js letRiderOut; owner, 2026-12-24: "drop off the
   * passenger if you don't want to keep doing the fare"): no pay, no card. The rider gets out as
   * soon as the cab stands; no new rider is called (the fare run's shift ends: sticky stopShift).
   * `why`: 'asked' (a press), 'passed' (a pickup driven past, pickup-left.mjs) or 'menu'.
   */
  function letRiderOut(why = 'menu') {
    if (!target()) return false;
    events.push({ type: 'fare', phase: 'cancelled', trip: fare.tripId, why });
    fare = null;
    pullOverArmed = false;
    curbDwell = 0;
    host.stopShift?.();
    return true;
  }
  /** The fare button (main.js toggleFare): with a ride in hand it lets the rider out, else it asks for one (a forward dispatch). */
  function toggle(car) {
    if (lettingRiderOut()) return false;
    if (letRiderOut('menu')) return true;
    askForRider(car, null, true);
    return Boolean(target());
  }

  /** The way to the fare's stop from the cab, straight at it (goal-arrow.mjs goalDirection: one arrow, no turn by turn), or null. */
  function direction(car) {
    const stop = target();
    if (!stop) return null;
    return goalDirection(stop, car);
  }

  /**
   * The fare's stop as markers.js shows it (its `show(fare, target, seconds, car)`, mirrored under
   * a drift guard), `seconds` on the clock that pulses the band and the curtain: a row of MARK_STOP
   * (kind 1 a pickup, 2 a drop). Empty with no stop to make for. `ground(x, z)`: main.js `ground`.
   */
  function marks(car, seconds, ground) {
    const stop = target();
    if (!stop) return [];
    const { x, z } = stop, y = ground(x, z);
    const distance = Math.hypot(car.x - x, car.z - z);
    const approach = MathUtils.smoothstep(distance, 7, 22);
    const far = MathUtils.smoothstep(distance, 12, 40), w = Math.max(1, Math.min(5, distance / 150));
    // (markers.js: the stand-in rider 3.1 m off the stop toward the kerb, shown at a pickup when the
    // game has no crowd: main.js `createMarkers(scene, ground, !promenade)`)
    const { heading } = stop, rx = x + Math.cos(heading) * FARE_MARK.rider.out, rz = z + Math.sin(heading) * FARE_MARK.rider.out;
    const ry = ground(rx, rz) + FARE_MARK.rider.lift;
    const out = [fare.phase === 'pickup' ? 1 : 2, x, y, z,
      0.62 + 0.18 * approach + 0.12 * Math.sin(seconds * 4), 0.16 + 0.12 * approach,
      0.22 + 0.4 * approach, curtainTurn(seconds),
      0.8 * approach,
      y + FARE_MARK.beacon.lift + Math.sin(seconds * FARE_MARK.beacon.bobRate) * FARE_MARK.beacon.bob, seconds * FARE_MARK.beacon.turn,
      far, w,
      !crowd() && fare.phase === 'pickup' ? 1 : 0, rx, ry, rz, -heading - Math.PI / 2];
    return out;
  }

  /** The shift's part of a frame. */
  function frame(car) {
    const stop = target(), way = stop ? direction(car) : null, shift = meter.read(), r = rider();
    const onboard = fare?.phase === 'drop';
    return {
      farePhase: FARE_PHASES[fare?.phase] ?? 0,
      // (main.js: `const left = Math.ceil(onboard ? fare.left : fare.allowance);`)
      fareLeft: stop ? Math.ceil(onboard ? fare.left : fare.allowance) : 0,
      farePrice: fare && fare.phase !== 'expired' ? priceFare(fare) : 0,
      fareQuote: fare?.quoteCents ?? 0,
      fareMetres: way ? way.metres : -1,
      fareBearing: way ? way.bearing : 0,
      rider: RIDER_STATES[r?.state] ?? 0,
      door: door.fraction,
      shiftCents: shift.cents, shiftRides: shift.rides,
      // (someone hailing: 1 in sight, 2 near enough to pull over for)
      hail: nearbyHail ? (nearbyHail.distance < FARES.hailNearM ? 2 : 1) : 0,
    };
  }

  /**
   * The dashboard's lines for the shift as the game words them (instruments.js paint, main.js's
   * trip meter, cash meter and buttons): { arrow, direction, street, note, meter: { label, price,
   * time, loss, urgent } or null, shift: { total, label, rides, debt }, button, prompt, park }.
   * The card says where the cab is, always: the street (`street`, large: street-map.js streets'
   * `here`, else the district), and above it what comes next: the fare's stop, straight ahead of
   * the arrow, else the next cross street ("Next: Bay St"). No turn is told: the player finds the
   * way (owner, 2026-12-25, goal-arrow.mjs). The street map is the app's (host.streets): without
   * it the card has the district alone. `tour`: the guided cab drives.
   */
  function text(car, { tour = false } = {}) {
    const stop = target(), r = rider(), riderState = r?.state;
    // (instruments.js: `const { here, ahead } = map.streets(car, !target);` and its `place`, the district)
    const { here = null, ahead = null } = host.streets?.(car, !stop) ?? {};
    const place = host.place?.(car) ?? null;
    let dir = ahead ? FARE_WORDS.next + ahead.name : place, arrow = '↑', note = '';
    if (stop) {
      const { metres: distance, bearing: turn } = goalDirection(stop, car);
      const pickup = fare.phase === 'pickup';
      const boarding = pickup && ['approaching', 'boarding'].includes(riderState);
      const close = distance < (fare.manual ? 8 : 5);
      note = pickup ? (boarding ? FARE_WORDS.boarding : close ? FARE_WORDS.beside : fare.calm ? FARE_WORDS.calmPickup(fare.pickup.label) : fare.parkRide ? FARE_WORDS.marinaPickup : '') : FARE_WORDS.dropIn(Math.ceil(fare.left));
      // (the calm ride's card says how to stop: one instruction at a time)
      if (fare.calm) note = boarding ? FARE_WORDS.boardingDir : '';
      dir = boarding ? FARE_WORDS.boardingDir : close && !fare.calm ? FARE_WORDS.holdBrake : (pickup ? FARE_WORDS.pickupDir : FARE_WORDS.dropDir) + ' · ' + formatDistance(distance);
      arrow = close ? '●' : mapArrow(turn);
      if (!pickup && fare.tripId && !fare.calm) note = close ? FARE_WORDS.pullOver : fare.parkRide ? FARE_WORDS.parkDrop + ' · ' + Math.ceil(fare.left) + ' s' : '';
    } else if (lastReceipt) note = receiptLine(lastReceipt, now * DT);
    else if (fare?.depleted) note = FARE_WORDS.ranOut;
    else if (riderState === 'exiting' || riderState === 'alighting') note = FARE_WORDS.gettingOut;
    else if (fare?.phase === 'complete') note = FARE_WORDS.complete;
    else if (fare?.phase === 'expired') note = FARE_WORDS.expired;
    else if (tour) note = FARE_WORDS.ridingAlong;
    const signalWait = host.signalWait?.() ?? null;
    if (signalWait && !(lastReceipt && note)) note = greenNote(fare?.phase === 'drop' ? note : '', signalWait);
    // (main.js frame: 'No rider here' for a few seconds after a press that found nobody)
    if (now < noRiderUntil && !target()) note = FARE_WORDS.noRider;
    // (main.js frame: the trip meter)
    const onboard = fare?.phase === 'drop', quoted = onboard || fare?.phase === 'pickup';
    let trip = null;
    if (quoted) {
      const left = Math.ceil(onboard ? fare.left : fare.allowance), deduction = fare.quoteCents - priceFare(fare);
      trip = {
        label: onboard ? FARE_WORDS.remaining : FARE_WORDS.offered,
        price: dollars(priceFare(fare)),
        time: left ? Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0') : FARE_WORDS.late,
        loss: deduction > 0 ? FARE_WORDS.loss(fare.overdue > 0 ? FARE_WORDS.late : fare.lastFault, deduction) : null,
        urgent: left <= FARE_WORDS.urgentS,
      };
    }
    const shift = meter.read();
    // (main.js: the hail button, with a fare the rider let out by the same press)
    const letOut = !tour && Boolean(stop);
    return {
      arrow, direction: dir || null, street: here ?? place, note: note || null,
      meter: trip,
      // (the wallet's meter says "Cash", or "In the hole" below zero: wallet-label.mjs)
      shift: { total: signedDollars(shift.cents), label: walletLabel(shift.cents), rides: FARE_WORDS.rides(shift.rides), debt: shift.cents < 0 },
      button: lettingRiderOut() ? FARE_WORDS.exiting : letOut ? (fare.phase === 'drop' ? FARE_WORDS.letOut : FARE_WORDS.cancelPickup) : stop ? FARE_WORDS.cancel : !tour ? (riderNear(nearbyHail) ? FARE_WORDS.pickUpRider : FARE_WORDS.find) : null,
      // (main.js: `actPrompt = { label: 'Wait for your rider', action: null }`)
      prompt: holdCab() || door.fraction > 0 ? FARE_WORDS.wait : null,
      // (sticky/index.js hud: the goal arrow over the road, its stop's name and how far)
      goal: stop ? goalArrow(stop, car, tour) : null,
      // (sticky/index.js calmCardFrame: the calm ride's card, for the player at the wheel)
      card: stop && !tour ? calmCard(fare, Math.hypot(stop.x - car.x, stop.z - car.z), host.hands?.() ?? 'keys') : null,
    };
  }

  /**
   * sticky/index.js hud's goal arrow (goal-arrow.mjs): with a rider in the car, the whole ride (a
   * pickup has its light and no arrow; the park ride has it to its pickup too), for the player's
   * own hands on the wheel: its words, `label · 450 ft` or `· 0.3 mi`, the stop's bearing (rad, +
   * to the right of the cab's heading) and distance, the arrow itself hidden within 8 m.
   */
  function goalArrow(stop, car, tour) {
    if (tour || !(fare.phase === 'drop' || fare.parkRide)) return null;
    const { bearing, metres: d } = goalDirection(stop, car);
    const label = fare.parkRide ? (fare.phase === 'drop' ? (fare.drop?.label ?? FARE_WORDS.parkArrowDrop) : fare.calm ? FARE_WORDS.calmArrow(fare.pickup.label) : FARE_WORDS.parkArrowPickup) : (fare.phase === 'drop' ? FARE_WORDS.dropArrow : FARE_WORDS.pickupArrow);
    return { words: label + ' · ' + distanceText(d), bearing, metres: d, hidden: d < 8 };
  }

  function takeEvents() {
    const out = events;
    events = [];
    return out;
  }

  return {
    pullOver, dispatchTick, doors, standStill, handlingDoor, after, lookForHail, request, next, letRiderOut, toggle, frame, text, marks, takeEvents, direction,
    /** (the older name of letRiderOut, the app's give-up) */
    cancel: () => letRiderOut('menu'),
    target, rider, lettingRiderOut, holdCab, canLoad, canRequestRider,
    /** main.js after a water crash with a fare on: `if(onFare && !riding) fare=chargeWaterCrash(fare);`, the fee when the rider is aboard. */
    chargeWater: () => { fare = chargeWaterCrash(fare); },
    /** A trip made elsewhere booked as the game books it (main.js bookTrip: startParkRide's park ride). */
    book: (trip, manual = true) => bookTrip(trip, manual),
    get fare() { return fare; },
    get door() { return door.fraction; },
    get receipt() { return lastReceipt; },
    get hail() { return nearbyHail; },
    wallet: () => meter.read(),
    /** The wallet's signed change under its own id (taximeter.mjs adjust: the fare run's tips, main.js `meter.adjust`). */
    adjust: (id, cents) => meter.adjust(id, cents),
    /** What the device keeps for the shift ('store' events as each is written): the fare run's record beside the wallet. */
    storage,
    kept: () => (options.storage?.snapshot ? options.storage.snapshot() : { ...kept }),
    stats: () => ({ ...stats }),
    dispatch,
    info: () => ({ phases: FARE_PHASES, riders: RIDER_STATES, mark: FARE_MARK, wallet: (({ cents, rides }) => ({ cents, rides }))(meter.read()), streets: dispatch ? courseStreets(host.roads, course, def).edges.length : 0 }),
  };
}
