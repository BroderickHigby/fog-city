import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { cityStarts, createCityDispatch, neighborhoodStart } from './city-dispatch.mjs';
import { prepareWorld } from './world.mjs';
import { makeBallparkRoute } from './route.mjs';
import { spawnCab } from './journey.mjs';
import { quoteRide } from './taximeter.mjs';
import { BEST_FARE_CENTS, LONGEST_RIDE_M } from '../server/leaderboard/daily.mjs';

const tile = (name) => fs.readFileSync(new URL('../public/tiles/sf/' + name, import.meta.url));
const {
  roads,
  route: north,
  world,
} = prepareWorld(
  tile('world.colliders.bin'),
  JSON.parse(tile('roads.json')),
  JSON.parse(tile('boundary.json'))
);
const dispatch = createCityDispatch(roads, world),
  edges = new Map(roads.edges.map((e) => [e.id, e]));

test('consecutive city fares can leave the waterfront in both driving modes', () => {
  const south = makeBallparkRoute(roads);
  for (const manual of [false, true]) {
    let car = spawnCab(world, manual ? south : north, manual ? 740 : 5267.65);
    const drops = [],
      streets = new Set();
    for (let sequence = 1; sequence <= 4; sequence++) {
      const { route, fare } = dispatch.booking(car, sequence, () => true, null, manual, drops);
      const pickup = route.nearest(fare.pickup.x, fare.pickup.z),
        drop = route.nearest(fare.drop.x, fare.drop.z);
      assert(pickup.s >= route.nearest(car.x, car.z).s && drop.s - pickup.s > 250);
      assert(pickup.d > 0 && drop.d > 0);
      // The price is the taximeter's for the route booked, and inside what the daily board accepts for one fare.
      assert.equal(fare.quoteCents, quoteRide(route, fare.pickup, fare.drop).quoteCents);
      assert(drop.s - pickup.s <= LONGEST_RIDE_M && fare.quoteCents <= BEST_FARE_CENTS, 'a ' + (drop.s - pickup.s).toFixed(0) + ' m ride quotes ' + fare.quoteCents);
      assert(fare.allowance > (drop.s - pickup.s) / 30, 'a deadline that needs no more than 30 m/s: ' + fare.allowance + ' s');
      let lastEnd;
      for (const block of route.streets) {
        const street = edges.get(block.id),
          p = route.at(block.s + 0.1);
        const toA = Math.hypot(p.x - street.points[0][0], p.z - street.points[0][1]);
        const toB = Math.hypot(p.x - street.points.at(-1)[0], p.z - street.points.at(-1)[1]);
        const forward = toA < toB;
        assert(forward || !street.oneway, street.name + ' is one-way');
        const start = forward ? street.a : street.b;
        if (lastEnd) assert.equal(start, lastEnd);
        lastEnd = forward ? street.b : street.a;
        streets.add(street.name);
      }
      drops.push(route.street(drop.s).name);
      car = { ...fare.drop, speed: 0 };
    }
    assert(new Set(drops).size >= 3);
    assert(streets.size >= 5);
  }
});
test('dispatch preserves the local hailing rider and rejects an unavailable curb or off-road origin', () => {
  const car = spawnCab(world, north, 5267.65);
  const first = dispatch.booking(car, 1, () => true, null, true, []);
  const hail = { id: 18, stop: first.fare.pickup };
  const next = dispatch.booking(car, 1, () => true, hail, true, []);
  assert.equal(next.fare.riderId, 18);
  assert.equal(next.fare.pickup.x, hail.stop.x);
  assert.equal(
    dispatch.booking(car, 1, () => false, null, false),
    null
  );
  assert.equal(
    dispatch.booking({ x: 50000, z: 50000, heading: 0 }, 1, () => true, null, false),
    null
  );
});

test('each named neighborhood has a reachable fare outside the stairway and tunnel segments', () => {
  for (const id of Object.keys(cityStarts)) {
    const start = neighborhoodStart(roads, id);
    const car = spawnCab(world, start.route, start.s);
    const trip = dispatch.booking(car, 1, () => true, null, false);
    assert(trip, 'no city fare at ' + id);
    assert(trip.fare.quoteCents > 1250 && trip.fare.quoteCents <= BEST_FARE_CENTS, id + ' quotes ' + trip.fare.quoteCents);
    for (const street of trip.route.streets) {
      assert(!['c8591000', 'c6459000'].includes(street.id) && !/tunl|tunnel/i.test(street.name));
    }
  }
});

test('a guided pickup has room to pull over before the passenger and rejoin the lane', () => {
  const start = neighborhoodStart(roads, 'chestnut-shops');
  const car = spawnCab(world, start.route, start.s);
  const original = dispatch.booking(car, 1, () => true, null, false);
  const stop = original.fare.pickup, sin = Math.sin(stop.heading), cos = Math.cos(stop.heading);
  // Leave the boarding point open, with a parked car on the diagonal approach.
  const obstruction = {x:stop.x - 14*sin - .7*cos, z:stop.z + 14*cos - .7*sin, r:1, person:false};
  const withParking = createCityDispatch(roads, world, { nearby: () => [obstruction] });
  const revised = withParking.booking(car, 1, () => true, null, false);
  assert.ok(revised);
  assert.ok(Math.hypot(stop.x - revised.fare.pickup.x, stop.z - revised.fare.pickup.z) > 3);
});

test('no fare route drives the same block twice', () => {
  // The cab's place on a route is the route's nearest point (route.mjs nearest). On a route that drives one block
  // twice, a cab on the second pass is put back on the first: the arrows and the guided driver go round the loop
  // again until the fare runs out. (2026-12-14 playthrough bots: Ride along from Lincoln Boulevard, third fare,
  // Washington Blvd twice; the cab went round twice and the fare paid $0 to lateness.)
  for (const id of ['lincoln-boulevard', 'marina', 'mission']) {
    const start = neighborhoodStart(roads, id);
    if (!start) continue;
    let car = spawnCab(world, start.route, start.s);
    const drops = [];
    for (let sequence = 1; sequence <= 6; sequence++) {
      const trip = dispatch.booking(car, sequence, () => true, null, false, drops);
      if (!trip) break;
      const ids = trip.route.streets.map((b) => b.id);
      const twice = trip.route.streets.filter((b, k) => ids.indexOf(b.id) !== k).map((b) => b.name);
      assert.deepEqual(twice, [], `${id}, fare ${sequence}: the route drives ${twice.join(', ')} twice`);
      drops.push(trip.route.street(trip.fare.drop.s).name);
      car = { ...trip.fare.drop, speed: 0 };
    }
  }
});

test('the streets of a short ride stay made for the next question, and those of a search through the city are gone at its end', () => {
  // (the city's 11,000 streets are numbers, and a question makes the ones that it asks for)
  const own = createCityDispatch(roads, world), car = spawnCab(world, north, 100);
  const ride = (id) => {
    const { route, s } = neighborhoodStart(roads, id), { x, z } = route.at(s);
    return { metres: own.routeTo(car, { x, z }).route.length, made: own.streetsMade() };
  };
  assert.equal(own.streetsMade(), 0);
  const near = ride('district-chinatown'), far = ride('district-lincoln-park');
  assert.ok(near.metres < 2000 && near.made > 100 && near.made < 2000, JSON.stringify(near));
  assert.ok(far.metres > 8000 && far.made === 0, JSON.stringify(far));
});
