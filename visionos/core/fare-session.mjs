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
// ride and when, the booking, the settling, the pull-over beside someone hailing. Each piece names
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
import { createTaximeter, priceFare, scoreRide, chargeWaterCrash, controlSeconds, creditTrafficStop, dollars, signedDollars } from '../../waterfront/taximeter.mjs';
import { createPassengerDoor } from '../../waterfront/passenger-door.mjs';
import { localHail, streetHail, clearHail } from '../../waterfront/promenade/crowd.mjs';
import { goalDirection, mapArrow } from '../../waterfront/goal-arrow.mjs';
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
  armSpeed: 2.2, pullOverM: 5.4, pullOverSpeed: 0.45, dwellS: 0.85,
  hailEvery: 6, hailNearM: 28, recent: 4, onRouteM: 20,
  edgeM: 60,
});

/** The dashboard's words for a fare (waterfront/instruments.js paint and main.js's trip meter; a drift guard holds them). */
export const FARE_WORDS = Object.freeze({
  boarding: 'Passenger boarding · stay stopped', beside: 'Stop beside the rider', pickUp: 'Pick up the waiting rider',
  dropIn: (seconds) => 'Drop off passenger · ' + seconds + ' s',
  boardingDir: 'PASSENGER BOARDING', holdBrake: 'HOLD THE BRAKE', pickupDir: 'PICKUP', dropDir: 'DROPOFF',
  turnIn: (distance) => 'TURN IN ' + distance,
  pullOver: 'Pull over to let your passenger out', dropOn: (street) => 'Drop off on ' + street,
  bailed: 'Passenger bailed · $0.00', paid: (amount, quote) => 'Fare paid · ' + dollars(amount) + ' of ' + dollars(quote),
  ranOut: 'Fare ran out · passenger getting out', gettingOut: 'Passenger getting out',
  complete: 'Fare complete', expired: 'Fare expired', ridingAlong: 'Riding along · steer to take over',
  remaining: 'Fare remaining', offered: 'Fare offered', late: 'Late',
  loss: (why, cents) => why + ' · −' + dollars(cents) + ' total',
  hole: 'In the hole', total: 'Shift total', rides: (n) => n + (n === 1 ? ' ride' : ' rides'),
  find: 'Find a fare', pickUpRider: 'Pick up rider', exiting: 'Passenger exiting', cancel: 'Cancel fare',
  wait: 'Wait for your rider',
  // (instruments.js marinaPickup and parkDrop: the ride the game books at a paid finish, marina-fare.mjs)
  marinaPickup: 'Pick up on Marina Boulevard', parkDrop: 'Drop off in Golden Gate Park',
  // (sticky/index.js hud: the arrow's label on the park ride)
  parkArrowPickup: 'Marina Blvd pickup', parkArrowDrop: 'Golden Gate Park',
  urgentS: 12,
});
/** (instruments.js: the streets' names in full) */
const STREET_NAMES = Object.freeze({
  'The Embarcadero': 'The Embarcadero', 'Beach St': 'Beach Street', 'Mason St': 'Mason Street',
  'Bay St': 'Bay Street', 'Laguna St': 'Laguna Street', 'Marina Blvd': 'Marina Boulevard',
});
/** (instruments.js formatDistance) */
const formatDistance = (m) => (m >= 1000 ? (m / 1000).toFixed(1) + ' km' : Math.max(0, Math.round(m / 5) * 5) + ' m');
export const fareWords = Object.freeze({ formatDistance, streetNames: STREET_NAMES });

/**
 * The fare's stop as waterfront/markers.js draws it, a page file (a drift guard holds each number
 * to its line): a bright band on the road round the stop over a faint disc, a column of light
 * that reads from blocks away, a turning beacon over it, and the chevrons of fare-arrows.mjs
 * along the street, all in the pickup's colour or the drop's.
 * - band, disc: the band's inner and outer radius (the disc fills the inner), and each one's lift off the ground
 * - column: its height, its two shells' radii and their opacity from afar
 * - beacon: an octahedron's radius, its height over the ground, its bob (metres, and its rate) and its turn (rad/s)
 * - chevron: a flat one's height over the ground, pitch and scale, then an upright one's
 *   (`pose.rotation.set(upright ? -.08 : -.91, -heading, roll, 'YXZ')`)
 * - rider: the stand-in rider's way out from the stop toward the kerb, its figure's lift off the
 *   ground there (onto the pavement), and its halo's lift over the figure's origin
 */
export const FARE_MARK = Object.freeze({
  pickup: '#97f0c7', drop: '#ffd58c',
  band: Object.freeze([3.5, 4.2]), bandLift: 0.224, discLift: 0.22,
  column: Object.freeze({ height: 60, radii: Object.freeze([1.3, 0.4]), opacity: Object.freeze([0.22, 0.6]) }),
  beacon: Object.freeze({ radius: 0.25, lift: 3.8, bob: 0.16, bobRate: 2.2, turn: 0.8 }),
  chevron: Object.freeze({ flat: Object.freeze({ lift: 4.15, pitch: -0.91, scale: 1 }), upright: Object.freeze({ lift: 3.35, pitch: -0.08, scale: 1.18 }) }),
  rider: Object.freeze({ out: 3.1, lift: 0.4, haloLift: 0.02 }),
});
/**
 * A row of marks(): the stop. `rider`: 1 while markers.js shows its stand-in rider at the kerb (a
 * pickup on empty pavements: main.js gives it `fallbackRider` when there is no crowd), with where it
 * stands and its turn about the vertical as three.js sets it (`rotation.y`); its halo shares the
 * band's paint.
 */
export const MARK_STOP = Object.freeze(['kind', 'x', 'y', 'z', 'band', 'disc', 'beacon', 'beaconY', 'beaconTurn', 'column', 'columnWidth',
  'rider', 'riderX', 'riderY', 'riderZ', 'riderTurn', 'chevrons']);
/** And a row for each chevron after it. */
export const MARK_CHEVRON = Object.freeze(['x', 'y', 'z', 'heading', 'pitch', 'roll', 'scale']);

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
  let stats = { asked: 0, booked: 0, hailed: 0, paid: 0, cents: 0 };

  const crowd = () => host.crowd();
  /** (promenade/index.js passenger()) */
  function rider() {
    const state = crowd(), p = state?.passenger;
    if (!p) return null;
    const t = p.state === 'boarding' ? p.boardT : p.state === 'exiting' ? p.exitT : null;
    return { id: p.id, tripId: p.tripId, state: p.state, entryMode: state.convertible ? 'vault' : 'board', exitMode: state.vaultExit ? 'vault-out' : 'alight', x: p.x, z: p.z, visible: p.visible, t, y: t === null ? undefined : state.surface(p.x, p.z, p.base) };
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
    events.push({ type: 'fare', phase: 'booked', trip: fare.tripId, manual: Boolean(manual), hailed: fare.riderId !== undefined, park: Boolean(fare.parkRide),
      pickup: stopOf(fare.pickup, navigation), drop: stopOf(fare.drop, navigation), quoteCents: fare.quoteCents, allowance: fare.allowance,
      metres: Math.abs(fare.drop.s - fare.pickup.s) });
    return true;
  }
  /** (main.js acceptHail; `manual`: its `mode==='driver'`) */
  function acceptHail(car, hail, manual) {
    if (target() || lettingRiderOut()) return false;
    stats.asked++;
    const sequence = meter.read().rides + 1;
    let trip = dispatch.booking(car, sequence, canLoad, hail, manual, recentDropStreets);
    if (!trip && hail) trip = dispatch.booking(car, sequence, canLoad, null, manual, recentDropStreets);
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
   * main.js step, before its tick is counted: with the driver's own hands on the wheel, pulling
   * over beside someone hailing books their ride. `waitingFor`: what the cab stood for last tick.
   */
  function pullOver(car, tour, waitingFor) {
    if (tour || !canRequestRider()) return;
    if (Math.abs(car.speed) > FARES.armSpeed) pullOverArmed = true;
    const stop = nearbyHail?.stop;
    const close = stop && Math.hypot(car.x - stop.x, car.z - stop.z) < FARES.pullOverM;
    curbDwell = pullOverArmed && close && Math.abs(car.speed) < FARES.pullOverSpeed && !waitingFor ? curbDwell + DT : 0;
    if (curbDwell > FARES.dwellS) acceptHail(car, nearbyHail, true);
  }

  /**
   * main.js step, once its tick is counted (`simTick`) and the road's rule read: a finished ride is
   * paid when its rider is out, and the guided cab (`tour`) with no ride asks for the next. Returns
   * false when it asked and found none.
   */
  function dispatchTick(car, simTick, tour) {
    if (fare?.phase === 'complete' && !fare.settled && (!crowd() || ['alighting', 'walking-off', 'gone'].includes(rider()?.state))) {
      fare.settled = true;
      nextDispatchTick = simTick + FARES.afterSettle;
      lastReceipt = { amount: priceFare(fare), quote: fare.quoteCents, metres: Math.round(fare.metres), depleted: !!fare.depleted };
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
  function after(car, before, advanced, waitingFor, tour) {
    const was = fare?.phase;
    if (tour) fare = creditTrafficStop(fare, waitingFor, car.speed);
    const aboard = rider()?.state === 'boarded';
    fare = updateFare(scoreRide(fare, before, advanced), car, DT, waitingFor !== null, !crowd() || aboard, aboard);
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

  /** The player asks for a ride (main.js requestRider): the person hailing nearby, or one standing near, or the dispatch's. */
  function request(car, manual = true) {
    if (!canRequestRider()) return false;
    const state = crowd();
    return acceptHail(car, nearbyHail ?? (state ? localHail(state, car, canLoad) : undefined), manual);
  }
  /** The player gives the ride up (main.js toggleFare with a ride in hand). A rider aboard is let out where the cab next stands. */
  function cancel() {
    if (lettingRiderOut() || !target()) return false;
    events.push({ type: 'fare', phase: 'cancelled', trip: fare.tripId });
    fare = null;
    pullOverArmed = false;
    curbDwell = 0;
    return true;
  }

  /** The way to the fare's stop from the cab, straight at it (goal-arrow.mjs goalDirection: one arrow, no turn by turn), or null. */
  function direction(car) {
    const stop = target();
    if (!stop) return null;
    return goalDirection(stop, car);
  }

  /**
   * The fare's stop and the chevrons to it as markers.js shows them (its `show(fare, target,
   * seconds, car)`, mirrored under a drift guard), `seconds` on the clock that pulses the band: a
   * row of MARK_STOP (kind 1 a pickup, 2 a drop; the opacities of the band, the disc and the
   * beacon; the beacon's height and turn; the column's strength and width; the stand-in rider),
   * then `chevrons` rows of MARK_CHEVRON. Empty with no stop to make for. `ground(x, z)`: main.js `ground`.
   */
  function marks(car, seconds, ground) {
    const stop = target();
    if (!stop) return [];
    const { x, z } = stop, y = ground(x, z);
    const distance = Math.hypot(car.x - x, car.z - z);
    const approach = MathUtils.smoothstep(distance, 7, 22);
    const far = MathUtils.smoothstep(distance, 12, 40), w = Math.max(1, Math.min(5, distance / 150));
    // (markers.js: no chevrons on the road since the one arrow, 39061b55)
    const arrows = [];
    // (markers.js: the stand-in rider 3.1 m off the stop toward the kerb, shown at a pickup when the
    // game has no crowd: main.js `createMarkers(scene, ground, !promenade)`)
    const { heading } = stop, rx = x + Math.cos(heading) * FARE_MARK.rider.out, rz = z + Math.sin(heading) * FARE_MARK.rider.out;
    const ry = ground(rx, rz) + FARE_MARK.rider.lift;
    const out = [fare.phase === 'pickup' ? 1 : 2, x, y, z,
      0.62 + 0.18 * approach + 0.12 * Math.sin(seconds * 4), 0.12 + 0.1 * approach, 0.8 * approach,
      y + FARE_MARK.beacon.lift + Math.sin(seconds * FARE_MARK.beacon.bobRate) * FARE_MARK.beacon.bob, seconds * FARE_MARK.beacon.turn,
      far, w,
      !crowd() && fare.phase === 'pickup' ? 1 : 0, rx, ry, rz, -heading - Math.PI / 2,
      arrows.length];
    for (const arrow of arrows) {
      const pose = arrow.upright ? FARE_MARK.chevron.upright : FARE_MARK.chevron.flat;
      out.push(arrow.x, ground(arrow.x, arrow.z) + pose.lift, arrow.z, arrow.heading, pose.pitch, arrow.roll, arrow.scale * pose.scale);
    }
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
   * trip meter, shift meter and buttons): { arrow, direction, street, note, meter: { label, price,
   * time, loss, urgent } or null, shift: { total, label, rides, debt }, button, prompt }.
   * `tour`: the guided cab drives; `finished`: the cab has pulled up at the end of its way.
   */
  function text(car, { tour = false } = {}) {
    const route = host.navigation(), stop = target(), r = rider(), riderState = r?.state;
    const pos = route.nearest(car.x, car.z);
    let arrow = null, dir = null, name = null, note = '';
    if (stop) {
      const { metres: distance, bearing: turn } = goalDirection(stop, car);
      const pickup = fare.phase === 'pickup';
      const boarding = pickup && ['approaching', 'boarding'].includes(riderState);
      const close = distance < (fare.manual ? 8 : 5);
      note = pickup ? (boarding ? FARE_WORDS.boarding : close ? FARE_WORDS.beside : fare.parkRide ? FARE_WORDS.marinaPickup : FARE_WORDS.pickUp) : FARE_WORDS.dropIn(Math.ceil(fare.left));
      dir = boarding ? FARE_WORDS.boardingDir : close ? FARE_WORDS.holdBrake : (pickup ? FARE_WORDS.pickupDir : FARE_WORDS.dropDir) + ' · ' + formatDistance(distance);
      arrow = close ? '●' : Math.abs(turn) > 2.35 ? '↶' : Math.abs(turn) < 0.35 ? '↑' : turn > 0 ? '↱' : '↰';
      // (instruments.js setRoute: the route's turns are where its street's name changes)
      const turns = route.streets.filter((seg, i) => i > 0 && seg.name !== route.streets[i - 1].name);
      const next = turns.find((e) => e.s > pos.s + 3), s = pos.s;
      const detached = pos.dist > Math.max(25, route.street(s).width * 0.5 + 10);
      if (!close && !boarding && !detached && next && next.s < stop.s && next.s - s < 175) {
        const delta = route.at(next.s + 8).heading - route.at(next.s - 8).heading;
        const corner = Math.atan2(Math.sin(delta), Math.cos(delta));
        if (Math.abs(corner) > 0.3) {
          arrow = corner > 0 ? '↱' : '↰';
          dir = FARE_WORDS.turnIn(formatDistance(next.s - s));
          name = STREET_NAMES[next.name] ?? next.name;
        }
      }
      if (!pickup && fare.tripId) note = close ? FARE_WORDS.pullOver : fare.parkRide ? FARE_WORDS.parkDrop : FARE_WORDS.dropOn(STREET_NAMES[route.street(stop.s).name] ?? route.street(stop.s).name);
    } else if (lastReceipt) note = lastReceipt.depleted ? FARE_WORDS.bailed : FARE_WORDS.paid(lastReceipt.amount, lastReceipt.quote);
    else if (fare?.depleted) note = FARE_WORDS.ranOut;
    else if (riderState === 'exiting' || riderState === 'alighting') note = FARE_WORDS.gettingOut;
    else if (fare?.phase === 'complete') note = FARE_WORDS.complete;
    else if (fare?.phase === 'expired') note = FARE_WORDS.expired;
    else if (tour) note = FARE_WORDS.ridingAlong;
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
    return {
      arrow, direction: dir, street: name, note: note || null,
      meter: trip,
      shift: { total: signedDollars(shift.cents), label: shift.cents < 0 ? FARE_WORDS.hole : FARE_WORDS.total, rides: FARE_WORDS.rides(shift.rides), debt: shift.cents < 0 },
      // (main.js: the Find a fare button with the driver's own hands on the wheel, and the fare button)
      button: lettingRiderOut() ? FARE_WORDS.exiting : stop ? FARE_WORDS.cancel : !tour ? (nearbyHail?.distance < FARES.hailNearM ? FARE_WORDS.pickUpRider : FARE_WORDS.find) : null,
      // (main.js: `actPrompt = { label: 'Wait for your rider', action: null }`)
      prompt: holdCab() || door.fraction > 0 ? FARE_WORDS.wait : null,
      // (sticky/index.js hud: the park ride's arrow, its stop's name and how far by its streets, the
      // arrow itself hidden within 8 m; its turn is direction()'s bearing)
      park: fare?.parkRide && stop ? parkArrow(stop, car) : null,
    };
  }

  /** sticky/index.js hud's arrow words for the park ride: `label · 120 m` or `· 3.4 km`. */
  function parkArrow(stop, car) {
    const { bearing, metres: d } = goalDirection(stop, car);
    const label = fare.phase === 'drop' ? FARE_WORDS.parkArrowDrop : FARE_WORDS.parkArrowPickup;
    return { words: label + ' · ' + (d < 1000 ? Math.round(d) + ' m' : (d / 1000).toFixed(1) + ' km'), bearing, metres: d, hidden: d < 8 };
  }

  function takeEvents() {
    const out = events;
    events = [];
    return out;
  }

  return {
    pullOver, dispatchTick, doors, standStill, handlingDoor, after, lookForHail, request, cancel, frame, text, marks, takeEvents, direction,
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
