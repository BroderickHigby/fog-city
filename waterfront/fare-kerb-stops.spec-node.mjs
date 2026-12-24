// A fare's stops are booked where no kerb-parked car stands, and no parked car is taken away for one
// (fare-kerb.mjs). Before, a booking cleared the cars at its two stops there and then, 20 m ahead of the
// cab: the player watched parked cars vanish (owner, 2026-12-04).
// LC_ALL=C node --test waterfront/fare-kerb-stops.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import { makeRoute } from './route.mjs';
import { spawnCab, advanceCab, tourInput, startFare, updateFare, fareTarget, DT } from './journey.mjs';
import { priceFare, scoreRide } from './taximeter.mjs';
import { planKerb, pointGrid } from './street-life/plan.mjs';
import { createKerbCars } from './street-life/kerb-cars.mjs';
import { createStreetLife, RANGES } from './street-life/index.js';
import { buildWorld } from '../src/sim/world.ts';
import { cityStarts, createCityDispatch, neighborhoodStart } from './city-dispatch.mjs';
import { prepareWorld } from './world.mjs';
import { FIRST_FARE } from './sticky/first-fare.mjs';
import { fareClearway, inClearway, clearwayBox, createFareClearways, kerbFree, boxDistance, CLEARWAY_RELEASE_M, CLEARWAY_VIEW_M, UNPLANNED_STOP_M, KERB_SIDE_M, LANE_SIDE_M } from './fare-kerb.mjs';

const flat = buildWorld([]);
const edge = (widthM, kind, lanes, length) => ({ id: 'e1', a: 'n1', b: 'n2', name: 'Test St', kind, widthM, lanes, oneway: false, points: [[0, 0], [0, -length]] });
/** A straight two-way street north from the origin, its kerbs planned full of parked cars, the hardest case. */
function street(widthM, kind = 'residential', lanes = 2, length = 700) {
  const e = edge(widthM, kind, lanes, length), roads = { nodes: [], edges: [e] };
  const route = makeRoute({ edges: [{ ...e, width: widthM }], districts: [] });
  const { cars } = planKerb([-250, -length - 100, 250, 100], { roads, rules: new Map(), degree: new Map([['n1', 1], ['n2', 1]]), ground: () => 0, packed: true });
  return { route, cars, roads };
}
const among = (cars) => (box) => cars.filter((c) => c.x > box[0] - 3 && c.x < box[2] + 3 && c.z > box[1] - 3 && c.z < box[3] + 3);
/** The cars that reach into a stop's clearway. */
const inStop = (route, stop, cars) => { const zone = fareClearway(route, stop), box = clearwayBox(zone); return cars.filter((c) => inClearway(c, zone, box)); };
/** Ride Along's driver (journey.mjs tourInput) takes the fare among `cars`, met as the game's cab meets them. */
function ride(route, cars, fare, seconds = 150) {
  const kerb = createKerbCars();
  const circles = (c) => {
    const fx = Math.sin(c.angle), fz = Math.cos(c.angle), along = c.half - c.r, body = kerb.body(c);
    return [-along, 0, along].map((a) => ({ x: c.x + fx * a, z: c.z + fz * a, r: c.r, person: false, body }));
  };
  let car = spawnCab(flat, route, 30), dropSeconds = 0;
  fare = { ...fare, tripId: 'trip' };
  const touched = new Set();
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

for (const [widthM, kind, lanes] of [[11, 'residential', 2], [11.4, 'collector', 2], [14, 'collector', 2], [18, 'arterial', 4]]) {
  test(`a fare booked among the planned kerb cars of a ${widthM} m ${kind} street stops clear of every one, and the guided cab rides it with all of them standing`, () => {
    const { route, cars } = street(widthM, kind, lanes);
    // What a booking that does not look at the kerb gives: a stop a parked car reaches into. This is the
    // overlap the booking below must not have (nothing is removed for it).
    const blind = startFare(route, 30, () => true);
    assert.ok(inStop(route, blind.pickup, cars).length + inStop(route, blind.drop, cars).length >= 1, 'the kerb is parked up at a stop booked blind');
    const fare = startFare(route, 30, (p) => kerbFree(route, p, among(cars)), null, false, 0, undefined, true);
    assert.ok(fare, 'a fare is booked');
    for (const stop of [fare.pickup, fare.drop]) {
      assert.deepEqual(inStop(route, stop, cars).map((c) => c.id), [], 'parked cars in the stop');
      const out = route.street(stop.s).width / 2 - route.nearest(stop.x, stop.z).d;
      assert.ok(Math.abs(out - (stop.curb ? LANE_SIDE_M : KERB_SIDE_M)) < 0.01, 'the stop is in a gap of the row or beside the row: ' + out.toFixed(2) + ' m from the kerb');
    }
    assert.ok(fare.pickup.s >= 70 && fare.pickup.s <= 30 + 226 && fare.drop.s - fare.pickup.s >= 85, 'the stops are where a fare\'s stops go');
    // Every planned car stands, start to finish.
    const result = ride(route, cars, fare);
    assert.equal(result.fare.phase, 'complete');
    assert.equal(result.touched, 0, 'parked cars touched');
    assert.equal(result.car.hits, 0);
    assert.ok(result.dropSeconds <= result.fare.allowance, `the ride took ${result.dropSeconds.toFixed(1)} s of its ${result.fare.allowance} s`);
    assert.equal(priceFare(result.fare), result.fare.quoteCents, 'paid in full');
  });
}

test('a stop takes a gap in the parked row when one is near, and stands beside the row when none is', () => {
  const { route, cars } = street(11);
  const right = cars.filter((c) => c.x > 0);
  const full = startFare(route, 30, (p) => kerbFree(route, p, among(cars)), null, false, 0, undefined, true);
  assert.ok(full.pickup.curb, 'a full row: the pickup is beside it');
  assert.ok(Math.abs(full.pickup.curb.x - (5.5 - KERB_SIDE_M)) < 1e-9 && full.pickup.curb.z === full.pickup.z, 'and knows its kerb place');
  // A driveway's worth of kerb left empty by the place the pickup is wanted (156 m along).
  const gapped = cars.filter((c) => !(c.x > 0 && c.z < -128 && c.z > -172));
  assert.ok(right.length - gapped.filter((c) => c.x > 0).length >= 4);
  const fare = startFare(route, 30, (p) => kerbFree(route, p, among(gapped)), null, false, 0, undefined, true);
  assert.equal(fare.pickup.curb, undefined, 'the pickup is at the kerb');
  assert.ok(Math.abs(fare.pickup.x - (5.5 - KERB_SIDE_M)) < 1e-9 && Math.abs(fare.pickup.s - 156) <= 20, 'in the gap: ' + fare.pickup.s);
  assert.deepEqual(inStop(route, fare.pickup, gapped), []);
  // Without `laneSide` (a caller that knows no kerb cars) a booking is what it always was.
  assert.deepEqual(startFare(route, 30, () => true, null, false, 0, undefined, true), startFare(route, 30, () => true));
});

// ------------------------------------------------------------------ the city's own streets
const tile = (name) => fs.readFileSync(new URL('../public/tiles/sf/' + name, import.meta.url));
const json = (name) => JSON.parse(tile(name));
const { roads, route: north, world } = prepareWorld(tile('world.colliders.bin'), json('roads.json'), json('boundary.json'));
const rules = new Map();
for (const r of json('parking.json').rules) { const k = r.edge + '/' + r.side; if (!rules.has(k)) rules.set(k, new Set()); rules.get(k).add(r.kind); }
const degree = new Map();
for (const e of roads.edges) for (const n of [e.a, e.b]) degree.set(n, (degree.get(n) ?? 0) + 1);
const hydrants = pointGrid(json('hydrants.json').hydrants.map((h) => [h.x, h.z]));
// Every tile planned, with no driveway, building or slope to thin its rows: the fullest kerbs the city can have.
const planned = new Map();
function tileCars(ix, iz) {
  const k = ix + ',' + iz;
  if (!planned.has(k)) planned.set(k, planKerb([ix * 500, iz * 500, ix * 500 + 500, iz * 500 + 500], { roads, rules, degree, ground: () => 0, hydrants, buildings: [], cameras: [], packed: true }).cars);
  return planned.get(k);
}
function standing(box) {
  const out = [];
  for (let i = Math.floor((box[0] - 3) / 500); i <= Math.floor((box[2] + 3) / 500); i++) for (let j = Math.floor((box[1] - 3) / 500); j <= Math.floor((box[3] + 3) / 500); j++)
    for (const c of tileCars(i, j)) if (c.x > box[0] - 3 && c.x < box[2] + 3 && c.z > box[1] - 3 && c.z < box[3] + 3) out.push(c);
  return out;
}

test('across the city no booked stop has a planned kerb car in it, no fare is lost for that, and a booking would have nothing to remove', () => {
  const blind = createCityDispatch(roads, world), dispatch = createCityDispatch(roads, world, null, { standing });
  let fares = 0, blindHits = 0, beside = 0;
  for (const id of Object.keys(cityStarts)) {
    const start = neighborhoodStart(roads, id);
    if (!start) continue;
    for (const manual of [false, true]) {
      let car = spawnCab(world, start.route, start.s);
      for (let sequence = 1; sequence <= 2; sequence++) {
        const was = blind.booking(car, sequence, () => true, null, manual, []);
        const got = dispatch.booking(car, sequence, () => true, null, manual, []);
        if (was) for (const stop of [was.fare.pickup, was.fare.drop]) if (!kerbFree(was.route, stop, standing)) blindHits++;
        assert.equal(!!got, !!was, `${id} booking ${sequence}: a fare with the kerb cars as without`);
        if (!got) continue;
        fares++;
        const { route, fare } = got;
        for (const stop of [fare.pickup, fare.drop]) {
          const zone = fareClearway(route, stop), box = clearwayBox(zone);
          assert.deepEqual(standing(box).filter((c) => inClearway(c, zone, box)).map((c) => c.id), [], `${id} booking ${sequence}: parked cars in a stop on ${route.street(stop.s).name}`);
          if (stop.curb) beside++;
        }
        // The clearways the game holds for the fare (main.js acceptHail) cover no car that stands.
        const held = createFareClearways();
        held.book(route, fare);
        const zone = held.zone(), box = clearwayBox(zone);
        assert.equal(standing(box).filter((c) => inClearway(c, zone, box)).length, 0);
        const p = fare.pickup.s, d = fare.drop.s, c = route.nearest(car.x, car.z).s;
        assert.ok(p >= c - (manual ? 30 : 0) && p - c <= 230 && Math.abs(d - p) >= 75, `${id} booking ${sequence}: pickup ${(p - c).toFixed(0)} m on, ride ${(d - p).toFixed(0)} m`);
        if (was && sequence === 1) {
          // (a first fare is 300 to 600 m, sticky/first-fare: the kerb cars move a stop no further out of that than it was)
          const before = was.fare.drop.s - was.fare.pickup.s, inRule = (m) => m >= FIRST_FARE.min && m <= FIRST_FARE.max;
          assert.ok(inRule(d - p) || !inRule(before), `${id}: first fare ${(d - p).toFixed(0)} m (${before.toFixed(0)} m without kerb cars)`);
          assert.ok(p - c <= 150, `${id}: first pickup ${(p - c).toFixed(0)} m ahead`);
        }
        const on = route.at(fare.drop.s, route.lane(fare.drop.s));
        car = { ...car, x: on.x, z: on.z, heading: on.heading };
      }
    }
  }
  assert.ok(fares >= 150, 'fares booked: ' + fares);
  // (the test has teeth: booked without looking, most stops have a parked car in them)
  assert.ok(blindHits > fares, 'stops booked blind with a car in them: ' + blindHits);
  assert.ok(beside > 0 && beside < fares * 2, 'stops beside the row: ' + beside);
});

test('the first fare still rides 300 to 600 m from the waterfront starts with the kerbs parked up', () => {
  const dispatch = createCityDispatch(roads, world, null, { standing });
  let booked = 0;
  for (const s of [300, 1200, 2400, 4000, 5267.65]) for (const manual of [false, true]) {
    const car = spawnCab(world, north, s);
    const got = dispatch.booking(car, 1, () => true, null, manual, []);
    assert.ok(got, `start ${s}: a first fare`);
    booked++;
    const { route, fare } = got;
    const p = route.nearest(fare.pickup.x, fare.pickup.z).s, d = route.nearest(fare.drop.x, fare.drop.z).s, c = route.nearest(car.x, car.z).s;
    assert.ok(d - p >= FIRST_FARE.min && d - p <= FIRST_FARE.max, `start ${s} ${manual ? 'driver' : 'tour'}: ${(d - p).toFixed(0)} m`);
    assert.ok(p - c <= 150, `pick-up ${(p - c).toFixed(0)} m ahead`);
    for (const stop of [fare.pickup, fare.drop]) assert.ok(kerbFree(route, stop, standing));
  }
  assert.equal(booked, 10);
});

test('someone hailing from behind a parked row is picked up beside it, not passed over and not driven into', () => {
  const blind = createCityDispatch(roads, world), dispatch = createCityDispatch(roads, world, null, { standing });
  let hailed = 0;
  for (const id of Object.keys(cityStarts)) {
    const start = neighborhoodStart(roads, id);
    if (!start) continue;
    const car = spawnCab(world, start.route, start.s);
    const was = blind.booking(car, 1, () => true, null, true, []);
    if (!was || kerbFree(was.route, was.fare.pickup, standing)) continue;
    // (a walker's hail is a kerb stop, promenade localHail: here in a parked row)
    const hail = { id: 18, stop: was.fare.pickup };
    const got = dispatch.booking(car, 1, () => true, hail, true, []);
    if (!got || got.fare.riderId !== 18) continue;
    hailed++;
    const stop = got.fare.pickup;
    assert.ok(kerbFree(got.route, stop, standing), id + ': the pickup is clear of the row');
    assert.deepEqual([stop.curb.x, stop.curb.z], [hail.stop.x, hail.stop.z], 'beside the place hailed from');
    assert.ok(Math.abs(Math.hypot(stop.x - hail.stop.x, stop.z - hail.stop.z) - (LANE_SIDE_M - KERB_SIDE_M)) < 0.01);
  }
  assert.ok(hailed >= 10, 'hails taken from a parked kerb: ' + hailed);
});

// ------------------------------------------------------------------ what the player sees: street-life itself
test('booking, riding and finishing a fare never takes a parked car from, or adds one to, a street already planned; a street planned later is planned round the stop', async () => {
  // A street 1.4 km long over three 500 m tiles; the cab at its south end. The near tiles are planned
  // (their cars are drawn to RANGES.carFar), the far one has not streamed in.
  const length = 1400, e = edge(11, 'residential', 2, length), cityRoads = { nodes: [], edges: [e] };
  const route = makeRoute({ edges: [{ ...e, width: 11 }], districts: [] });
  const life = createStreetLife(new THREE.Group(), { roads: cityRoads, streetJson: () => ({}) });
  const geometry = new THREE.BufferGeometry();
  geometry.userData.fcBuildings = [];
  const camera = new THREE.PerspectiveCamera();
  const look = (z) => { camera.position.set(2, 60, z); camera.updateMatrixWorld(); life.update(camera); };
  const stream = (id) => life.prepare(id, geometry, null, new THREE.Group(), new Map());
  const everything = [-50, -length - 50, 50, 50];
  const ids = () => life.standingCars(everything).map((c) => c.id).sort();
  for (const id of ['t0_-1', 't-1_-1', 't0_-2', 't-1_-2']) stream(id);
  await new Promise((done) => setTimeout(done, 20)); // (street-life's shared data: none here, but loaded as a promise)
  for (let i = 0; i < 6; i++) look(-30);
  assert.equal(life.info().planned, 4);
  const before = ids();
  assert.ok(before.length > 60, 'cars standing on the planned street: ' + before.length);

  // Street-life takes no standing car away for a clearway, whatever is asked of it: a clearway laid over
  // a stop booked blind, a parked car in it, leaves that car drawn and in the cab's way as it was.
  const redraw = () => { look(-45); look(-30); return life.info().shown.cars; };
  const drawn = redraw(), blind = startFare(route, 30, () => true);
  const there = inStop(route, blind.pickup, life.standingCars(everything)).map((c) => c.id);
  assert.ok(there.length >= 1 && drawn > 40, 'cars in the blind stop: ' + there.length + ', drawn: ' + drawn);
  const met = () => life.kerbCarsNear({ x: blind.pickup.x, z: blind.pickup.z }, 12).length;
  const metBefore = met();
  assert.ok(metBefore >= there.length);
  life.clearway(fareClearway(route, blind.pickup));
  assert.equal(redraw(), drawn, 'a car in view was taken away');
  assert.equal(met(), metBefore);
  assert.deepEqual(ids(), before);
  life.clearway([]);
  assert.equal(redraw(), drawn);

  // The game's booking (main.js acceptHail): stops clear of what stands, then the clearways held.
  const kerb = { standing: (box) => life.standingCars(box) };
  const fare = startFare(route, 30, (p) => kerbFree(route, p, kerb.standing), null, false, 5, 1200, true);
  assert.ok(fare.pickup.s < 300 && fare.drop.s > 1050, 'a pickup near the cab and a drop on the street not streamed in: ' + fare.pickup.s + ', ' + fare.drop.s);
  const held = createFareClearways();
  held.book(route, fare);
  life.clearway(held.zone());
  look(-30);
  // Every car within the distance parked cars are drawn at (and every other planned car) still stands.
  const cab = route.at(30, route.lane(30));
  const inView = life.standingCars(everything).filter((c) => Math.hypot(c.x - cab.x, c.z - cab.z) < RANGES.carFar);
  assert.ok(inView.length > 40, 'cars within view of the cab: ' + inView.length);
  assert.deepEqual(ids(), before, 'the booking removed or added a car');
  assert.equal(redraw(), drawn, 'as many cars drawn from the cab as before the booking');
  assert.deepEqual(inStop(route, fare.pickup, life.standingCars(everything)), [], 'and the pickup has none in it');

  // The cab drives on; the far tiles stream in and are planned round the drop.
  for (const id of ['t0_-3', 't-1_-3']) stream(id);
  for (let i = 0; i < 4; i++) look(-400);
  assert.equal(life.info().planned, 6);
  const all = life.standingCars(everything), after = ids();
  assert.ok(before.every((id) => after.includes(id)), 'a car that stood is gone');
  assert.ok(after.length > before.length + 30, 'the far street has its cars: ' + (after.length - before.length));
  assert.deepEqual(inStop(route, fare.drop, all), [], 'none in the drop');
  assert.ok(life.info().clearwayLeftOut >= 1, 'cars left out of the plan at the drop: ' + life.info().clearwayLeftOut);
  // Without the clearway that tile's plan does put cars there (so the drop was a kerb stop in a full row).
  const unheld = planKerb([-500, -1500, 500, -1000], { roads: cityRoads, rules: new Map(), degree: new Map([['n1', 1], ['n2', 1]]), ground: () => 0 }).cars;
  assert.ok(!fare.drop.curb && inStop(route, fare.drop, unheld).length >= 1);

  // The fare over: the clearways are given up as the cab leaves, and no car comes back while the
  // street stays planned (it would appear in view of a cab 90 m off, as it did before).
  assert.ok(CLEARWAY_RELEASE_M > RANGES.carFar, 'a clearway is held past the distance cars are drawn at');
  const drop = { x: fare.drop.x, z: fare.drop.z };
  assert.equal(held.release({ x: drop.x, z: drop.z - 120 }, null), true, '(the pickup, far behind)');
  assert.equal(held.info().stops, 1, 'the drop is still held 120 m on');
  life.clearway(held.zone());
  look(-1300);
  assert.deepEqual(ids(), after);
  assert.equal(held.release({ x: drop.x, z: drop.z - CLEARWAY_RELEASE_M - 1 }, null), true);
  life.clearway(held.zone());
  look(-1390);
  assert.deepEqual(ids(), after, 'giving a clearway up put a car back');
  life.dispose();
});

test('a clearway never leaves out a car within sight of the camera, and a stop whose kerb is not planned is booked only out of sight', async () => {
  assert.ok(CLEARWAY_VIEW_M > RANGES.carFar && UNPLANNED_STOP_M > CLEARWAY_VIEW_M);
  const length = 1400, e = edge(11, 'residential', 2, length), cityRoads = { nodes: [], edges: [e] };
  const route = makeRoute({ edges: [{ ...e, width: 11 }], districts: [] });
  const life = createStreetLife(new THREE.Group(), { roads: cityRoads, streetJson: () => ({}) });
  const geometry = new THREE.BufferGeometry();
  geometry.userData.fcBuildings = [];
  const camera = new THREE.PerspectiveCamera();
  const look = (z) => { camera.position.set(2, 60, z); camera.updateMatrixWorld(); life.update(camera); };
  const stream = (id) => life.prepare(id, geometry, null, new THREE.Group(), new Map());
  for (const id of ['t0_-1', 't-1_-1']) stream(id);
  await new Promise((done) => setTimeout(done, 20));
  for (let i = 0; i < 4; i++) look(-30);
  assert.equal(life.info().planned, 2);
  assert.equal(life.plannedOver([0, -400, 10, -300]), true);
  assert.equal(life.plannedOver([0, -520, 10, -480]), false, 'a box reaching into the tile not streamed');

  // The game's booking from 30 m along: a stop on the street not planned yet (past 500 m) is booked only
  // UNPLANNED_STOP_M or more from the cab; nearer than that it is not booked at all.
  const cab = route.at(30, route.lane(30));
  const settled = (box) => life.plannedOver(box) || boxDistance(box, cab.x, cab.z) > UNPLANNED_STOP_M;
  const free = (p) => kerbFree(route, p, (box) => life.standingCars(box), settled);
  for (const want of [560, 700, 1200]) {
    const fare = startFare(route, 30, free, null, false, 5, want, true);
    assert.ok(fare, 'a fare to ' + want + ' m');
    for (const stop of [fare.pickup, fare.drop]) {
      const box = clearwayBox(fareClearway(route, stop));
      assert.ok(life.plannedOver(box) || boxDistance(box, cab.x, cab.z) > UNPLANNED_STOP_M,
        `a stop ${stop.s.toFixed(0)} m along, on a kerb not planned, ${boxDistance(box, cab.x, cab.z).toFixed(0)} m from the cab`);
      assert.deepEqual(inStop(route, stop, life.standingCars(box)), []);
    }
  }
  assert.equal(kerbFree(route, { ...route.at(505, 3.75), side: 1 }, () => [], settled), false, 'a stop 475 m on, its kerb not planned');

  // A clearway over a kerb planned while the camera is near it (the cab drove there before the tile
  // streamed in): the cars in it are planned where they stand, all of them seen and met as ever.
  // (the test street's kerb is planned from its ends' tiles: the far one, t0_-3 and t-1_-3)
  const stop = { ...route.at(1200, 3.75), side: 1 };
  life.clearway(fareClearway(route, stop));
  for (let i = 0; i < 4; i++) look(-1200 + 100);
  for (const id of ['t0_-2', 't-1_-2', 't0_-3', 't-1_-3']) stream(id);
  for (let i = 0; i < 6; i++) look(-1200 + 100);
  assert.equal(life.info().planned, 6);
  const unheld = planKerb([-500, -1500, 500, -1000], { roads: cityRoads, rules: new Map(), degree: new Map([['n1', 1], ['n2', 1]]), ground: () => 0 }).cars;
  const wanted = inStop(route, stop, unheld).map((c) => c.id).sort();
  assert.ok(wanted.length >= 1, 'the plan puts cars in that stop');
  assert.deepEqual(inStop(route, stop, life.standingCars(clearwayBox(fareClearway(route, stop)))).map((c) => c.id).sort(), wanted, 'cars in sight left out of the plan');
  assert.equal(life.info().clearwayLeftOut, 0);
  assert.ok(life.info().clearwayKeptInView >= wanted.length);
  life.dispose();
});
