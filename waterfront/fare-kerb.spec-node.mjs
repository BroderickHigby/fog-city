// A booked fare's kerb is a clear loading zone (fare-kerb.mjs). Before, Ride Along's own driver steered
// into the row of kerb-parked cars to reach its rider (Marina Blvd, the first fare from the Marina start:
// two cars hit, 75 s against a 50 s allowance, the fare paid $0).
// LC_ALL=C node --test waterfront/fare-kerb.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeRoute } from './route.mjs';
import { spawnCab, advanceCab, tourInput, startFare, updateFare, fareTarget, DT } from './journey.mjs';
import { priceFare, scoreRide } from './taximeter.mjs';
import { planKerb } from './street-life/plan.mjs';
import { createKerbCars } from './street-life/kerb-cars.mjs';
import { buildWorld } from '../src/sim/world.ts';
import { CAR } from '../src/sim/car.ts';
import { fareClearway, inClearway, clearwayBox, createFareClearways, CLEARWAY_RELEASE_M } from './fare-kerb.mjs';

const flat = buildWorld([]);
/** A straight two-way street north from the origin, its kerbs planned full of parked cars, the hardest case. */
function street(widthM, kind = 'residential', lanes = 2, length = 700) {
  const points = [[0, 0], [0, -length]];
  const roads = { nodes: [], edges: [{ id: 'e1', a: 'n1', b: 'n2', name: 'Test St', kind, widthM, lanes, oneway: false, points }] };
  const route = makeRoute({ edges: [{ id: 'e1', name: 'Test St', width: widthM, lanes, oneway: false, points }], districts: [] });
  const { cars } = planKerb([-250, -800, 250, 100], { roads, rules: new Map(), degree: new Map([['n1', 1], ['n2', 1]]), ground: () => 0, packed: true });
  return { route, cars };
}
/**
 * Ride Along's driver (journey.mjs tourInput, the game's own) takes one fare along the street among
 * `cars`, which it meets as the game's cab does (three circles a car, the body it shoves).
 */
function ride(route, cars, seconds = 150) {
  const kerb = createKerbCars();
  const circles = (c) => {
    const fx = Math.sin(c.angle), fz = Math.cos(c.angle), along = c.half - c.r, body = kerb.body(c);
    return [-along, 0, along].map((a) => ({ x: c.x + fx * a, z: c.z + fz * a, r: c.r, person: false, body }));
  };
  let car = spawnCab(flat, route, 30), fare = { ...startFare(route, 30, () => true), tripId: 'trip' };
  const touched = new Set();
  let dropSeconds = 0;
  for (let t = 0; t < 60 * seconds && fareTarget(fare); t++) {
    const pos = route.nearest(car.x, car.z);
    const input = tourInput(route, car, pos, fareTarget(fare), 17, route.lane(pos.s));
    const contacts = [], before = car;
    car = advanceCab(flat, car, input, cars.filter((c) => Math.abs(c.z - car.z) < 14 && Math.abs(c.x - car.x) < 14).flatMap(circles), contacts);
    for (const k of contacts) touched.add(k.key);
    kerb.hit(contacts);
    kerb.step(flat, DT, (c) => cars.filter((o) => Math.hypot(o.x - c.x, o.z - c.z) < 7));
    if (fare.phase === 'drop') dropSeconds += DT;
    fare = updateFare(scoreRide(fare, before, car), car, DT, false, true, false);
  }
  return { fare, car, touched: touched.size, dropSeconds };
}

test('the kerb the city plans stands in a fare stop: without a clearway the guided cab drives into the parked row', () => {
  const { route, cars } = street(11);
  const fare = startFare(route, 30, () => true);
  // The stop is in the parking strip, 0.54 m inside the line the parked cars stand on.
  const stop = route.nearest(fare.pickup.x, fare.pickup.z), row = cars.filter((c) => c.x > 0);
  assert.ok(row.length > 60, 'the kerb is parked up: ' + row.length);
  assert.ok(Math.abs(row[0].x - stop.d) < 0.6, 'stop ' + stop.d + ' m out, parked row ' + row[0].x);
  const result = ride(route, cars);
  assert.ok(result.touched >= 1, 'the cab met a parked car');
  // (here nothing puts a stuck cab back on the road, as the game does after a few seconds: the ride never ends)
  assert.ok(result.fare.phase !== 'complete' || priceFare(result.fare) < result.fare.quoteCents, 'and the fare is not a ride paid in full');
});

for (const [widthM, kind, lanes] of [[11, 'residential', 2], [11.4, 'collector', 2], [14, 'collector', 2], [18, 'arterial', 4]]) {
  test(`with its two stops' clearways the guided cab takes a fare on a ${widthM} m ${kind} street and touches no parked car`, () => {
    const { route, cars } = street(widthM, kind, lanes);
    const fare = startFare(route, 30, () => true);
    const zone = [...fareClearway(route, fare.pickup), ...fareClearway(route, fare.drop)], box = clearwayBox(zone);
    const left = cars.filter((c) => !inClearway(c, zone, box));
    const result = ride(route, left);
    assert.equal(result.fare.phase, 'complete');
    assert.equal(result.touched, 0, 'parked cars touched');
    assert.equal(result.car.hits, 0);
    assert.ok(result.dropSeconds <= result.fare.allowance, `the ride took ${result.dropSeconds.toFixed(1)} s of its ${result.fare.allowance} s`);
    assert.equal(priceFare(result.fare), result.fare.quoteCents, 'paid in full');
    // The zone is the stop and the cab's way in and out of it, not the block: a few cars a stop, and
    // none from the far kerb.
    const gone = cars.filter((c) => inClearway(c, zone, box));
    assert.ok(gone.length >= 2 && gone.length <= 14, 'cars kept off the two stops: ' + gone.length);
    assert.ok(gone.every((c) => c.x > 0), 'only the stop\'s own kerb');
    for (const c of gone) {
      const along = route.nearest(c.x, c.z).s, from = Math.min(Math.abs(along - fare.pickup.s), Math.abs(along - fare.drop.s));
      assert.ok(from < 30, 'a car ' + from.toFixed(1) + ' m from its stop');
    }
  });
}

test('a clearway covers the cab standing at the stop and leaves the travel lane\'s far side alone', () => {
  const { route } = street(11);
  const fare = startFare(route, 30, () => true), zone = fareClearway(route, fare.pickup), box = clearwayBox(zone);
  const car = (x, z) => ({ x, z, angle: Math.PI, half: 2.4, r: 0.91 });
  const stop = fare.pickup;
  assert.ok(inClearway(car(stop.x + 0.5, stop.z), zone, box), 'a car parked at the stop');
  assert.ok(inClearway(car(stop.x + 0.5, stop.z - 8), zone, box), 'the car the cab would pull out round');
  assert.ok(inClearway(car(stop.x + 0.5, stop.z + 9), zone, box), 'the car it would pull in behind');
  assert.equal(inClearway(car(stop.x + 0.5, stop.z + 45), zone, box), false, 'a car well back along the kerb');
  assert.equal(inClearway(car(stop.x + 0.5, stop.z - 30), zone, box), false, 'a car well on');
  assert.equal(inClearway(car(-stop.x - 0.5, stop.z), zone, box), false, 'the far kerb');
  assert.equal(inClearway(car(stop.x + 0.5, stop.z), []), false, 'no zone, no car kept off');
  assert.equal(clearwayBox([]), null);
  for (const k of zone) assert.ok(k.r > CAR.halfWidth && k.r < CAR.halfWidth + 1);
});

test('a fare\'s clearways are held until the cab has driven away from each stop', () => {
  const { route } = street(11, 'residential', 2, 2400);
  const held = createFareClearways();
  const first = startFare(route, 30, () => true);
  assert.equal(held.book(route, first), 2);
  assert.equal(held.book(route, first), 2, 'booking the same fare again adds nothing');
  const one = fareClearway(route, first.pickup).length + fareClearway(route, first.drop).length;
  assert.equal(held.zone().length, one);
  // During the fare nothing is given up, wherever the cab is.
  assert.equal(held.release({ x: 0, z: 5000 }, first), false);
  // The fare over and the next booked from the drop: the old pickup is far behind, the old drop under the cab.
  const next = startFare(route, first.drop.s, () => true, null, false, 1);
  held.book(route, next);
  assert.equal(held.info().stops, 4);
  assert.equal(held.release({ x: first.drop.x, z: first.drop.z }, next), true);
  assert.equal(held.info().stops, 3, 'the first pickup is given back; the drop the cab stands at is not');
  const away = { x: first.drop.x, z: first.drop.z - CLEARWAY_RELEASE_M - 1 };
  assert.equal(held.release(away, next), true);
  assert.equal(held.info().stops, 2);
  assert.equal(held.release(away, next), false, 'nothing more to give up');
  // No fare: everything goes once the cab is away.
  assert.equal(held.release({ x: 0, z: 5000 }, null), true);
  assert.deepEqual(held.zone(), []);
});
