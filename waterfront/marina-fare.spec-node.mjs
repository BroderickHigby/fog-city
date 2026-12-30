import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { propsFromStreetDetail, propsNear } from '../src/sim/props.ts';
import { prepareWorld, prepareStreetDetail } from './world.mjs';
import { makeCurbs } from './curbs.mjs';
import { trimJunctionCurbs } from './embarcadero/curbs.mjs';
import { createNeighborhoodCurbs } from './neighborhood-curbs.mjs';
import { createParked } from './parked.mjs';
import { districtLookup, planKerb } from './street-life/plan.mjs';
import { createCityDispatch } from './city-dispatch.mjs';
import { makeMarinaFare, CRISSY_PICKUP, PRESIDIO_DROP, PRESIDIO_PACE } from './marina-fare.mjs';
import { clearFareStop, spawnCab, advanceCab, DT, fareTarget, tourInput, updateFare } from './journey.mjs';
import { stepCurb, wheelSupports, restingSuspension } from './suspension.mjs';
import { quoteRide } from './taximeter.mjs';

const tile = name => fs.readFileSync(new URL('../public/tiles/sf/' + name, import.meta.url));
const file = name => JSON.parse(tile(name + '.json'));
const { roads, world, route: north } = prepareWorld(tile('world.colliders.bin'), file('roads'), file('boundary'));
const { furniture, markings, signs } = prepareStreetDetail({ furniture: file('street-furniture'), markings: file('street-markings'), signs: file('street-signs') });
world.props = propsFromStreetDetail({ furniture, trees: file('street-trees'), signs });
const curb = trimJunctionCurbs(makeCurbs(north, roads, world), { roads, world });
const stream = createNeighborhoodCurbs(roads, world, { route: north, markings });
const curbs = { contact: (x, z) => curb.contact(x, z) || stream.plannedContact(x, z) };
const parked = createParked(world, roads, north, file('parking'));
const canLoad = p => clearFareStop(world, curbs, parked, p);
const dispatch = createCityDispatch(roads, world, parked, { standing: () => [] });
const finish = 4870.03;
const car = spawnCab(world, north, finish);
const request = { dispatch, car, canLoad, sequence: 1 };

test('the pickup stays ahead on Marina Blvd and the ride follows joined streets through the Presidio to Fort Point', () => {
  const { route, fare } = makeMarinaFare(request);
  const { pickup, drop } = fare;
  assert.equal(fare.parkRide, true);
  assert.ok(fare.allowance >= (drop.s - pickup.s) / PRESIDIO_PACE);
  // (one ten-minute loop: the ride is 3.5 to 5 km and its clock asks for more than a crawl)
  assert.ok(drop.s - pickup.s > 3500 && drop.s - pickup.s < 5000, String(drop.s - pickup.s));
  assert.ok(fare.allowance < (drop.s - pickup.s) / 7, String(fare.allowance));
  assert.equal(fare.phase, 'pickup');
  assert.equal(route.street(pickup.s).name, 'Marina Blvd');
  assert.equal(route.street(drop.s).name, 'Marine Dr');
  assert.equal(districtLookup(file('districts'))(drop.x, drop.z), 'Presidio');
  assert.ok(Math.hypot(drop.x - PRESIDIO_DROP.x, drop.z - PRESIDIO_DROP.z) < 170);
  assert.equal(drop.label, PRESIDIO_DROP.label);
  const streets = new Set(route.dirs.map((dir) => dir.street.edge.name));
  for (const name of ['Marina Blvd', 'Mason St', 'Marine Dr']) assert.ok(streets.has(name), name);
  assert.equal(fare.quoteCents, quoteRide(route, pickup, drop).quoteCents);
  assert.deepEqual(makeMarinaFare(request).fare, fare);
  for (const stop of [pickup, drop]) {
    assert(canLoad(stop));
    assert.equal(stop.side, 1);
    assert(route.nearest(stop.x, stop.z).d > 0);
  }
  let previous;
  for (const dir of route.dirs) {
    const edge = dir.street.edge;
    assert(!edge.pedestrian && (!edge.oneway || dir.forward), edge.name);
    if (previous) {
      assert.equal(dir.start, previous.end);
      assert.deepEqual(dir.line[0], previous.line.at(-1));
    }
    previous = dir;
  }
});

test('the calm ride (issue 911): the passenger waits on Mason St at Crissy Field and rides to Fort Point in the Presidio', () => {
  const { route, fare } = makeMarinaFare({ ...request, at: 'crissy' });
  const { pickup, drop } = fare;
  assert.equal(route.street(pickup.s).name, 'Mason St');
  assert.ok(Math.hypot(pickup.x - CRISSY_PICKUP.x, pickup.z - CRISSY_PICKUP.z) < CRISSY_PICKUP.within + 60, `${pickup.x}, ${pickup.z}`);
  assert.equal(pickup.label, 'Crissy Field');
  assert.equal(fare.calm, true);
  const from = route.nearest(car.x, car.z).s;
  // (from the opening race's line: a short drive to the passenger, then a calm few minutes to Fort Point)
  assert.ok(pickup.s - from > 1500 && pickup.s - from < 2100, String(pickup.s - from));
  assert.ok(drop.s - pickup.s > 2000 && drop.s - pickup.s < 3000, String(drop.s - pickup.s));
  assert.equal(route.street(drop.s).name, 'Marine Dr');
  assert.equal(districtLookup(file('districts'))(drop.x, drop.z), 'Presidio');
  assert.equal(drop.label, PRESIDIO_DROP.label);
  assert(canLoad(pickup) && pickup.side === 1);
  assert.deepEqual(makeMarinaFare({ ...request, at: 'crissy' }).fare, fare);
  // (the old loop's ride, without the option, is as it was)
  const old = makeMarinaFare(request).fare;
  assert.equal(old.pickup.label, 'Marina Boulevard');
  assert.equal(old.calm, undefined);
});

test('a late finish or a parked row still gets a forward stop, never a blocked or wrong-way booking', () => {
  const degree = new Map();
  for (const edge of roads.edges) for (const id of [edge.a, edge.b]) degree.set(id, (degree.get(id) ?? 0) + 1);
  const { cars } = planKerb([-3800, -1300, -3440, -975], { roads, rules: new Map(), degree, ground: () => 0, packed: true });
  const busy = createCityDispatch(roads, world, parked, { standing: () => cars });
  for (const [delta, side] of [[-6, -2], [0, 1.75], [20, 4]]) {
    const at = north.at(finish + delta, side);
    const { route, fare } = makeMarinaFare({ ...request, dispatch: busy, car: at });
    const ahead = fare.pickup.s - route.nearest(at.x, at.z).s;
    assert(ahead >= 100 && ahead <= 140);
    assert(Math.cos(fare.pickup.heading - at.heading) > .95);
    assert(fare.pickup.curb, 'stops alongside the standing row');
  }
  assert.equal(makeMarinaFare({ ...request, canLoad: () => false }), null);
  assert.equal(makeMarinaFare({ ...request, canLoad: p => p.x > -5000 }), null); // (no curb free in the Presidio)
  assert.equal(makeMarinaFare({ ...request, car: { ...car, heading: car.heading + Math.PI } }), null);
  assert.equal(makeMarinaFare({ ...request, car: spawnCab(world, north, 150) }), null);
});

test('the guided cab can drive both legs without a teleport or a collision with static scenery', () => {
  const trip = makeMarinaFare({ ...request, manual: false });
  const { route } = trip, flat = () => 0;
  let fare = { ...trip.fare, tripId: 1 }, cab = car, suspension = restingSuspension(wheelSupports(car, flat));
  for (let i = 0; i < 720 / DT && fareTarget(fare); i++) {
    const input = tourInput(route, cab, route.nearest(cab.x, cab.z), fareTarget(fare));
    const fixtures = propsNear(world, cab.x, cab.z, 9).map(({ x, z, r }) => ({ x, z, r, person: false }));
    const advanced = advanceCab(world, cab, input, [...fixtures, ...parked.nearby(cab)], [], .88 * suspension.traction);
    const result = stepCurb(advanced, suspension, flat, DT, cab);
    cab = result.car;
    suspension = result.suspension;
    fare = updateFare(fare, cab, DT);
  }
  assert.equal(fare.phase, 'complete');
  assert.equal(cab.hits, 0);
  assert(Math.hypot(cab.x - fare.drop.x, cab.z - fare.drop.z) < 3.25);
});

test('reserve the pickup before the curb streams in, never remove a visible parked car', () => {
  const fresh = createCityDispatch(roads, world, parked, {
    standing: () => [],
    settled: (box, viewer) => Math.hypot(box[0] - viewer.x, box[1] - viewer.z) > 460,
  });
  assert.equal(makeMarinaFare({ ...request, dispatch: fresh }), null);
  const viewer = spawnCab(world, north, 60);
  const trip = makeMarinaFare({ ...request, viewer, dispatch: fresh });
  assert.equal(trip.fare.pickup.label, 'Marina Boulevard');
});
