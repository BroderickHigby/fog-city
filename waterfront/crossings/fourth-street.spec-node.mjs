// The Fourth Street Bridge over Mission Creek (fourth-street.mjs). The owner's ride of Dec 28
// 2026: "When I tried to enter that little bridge, I died and had to start over ... On Fourth
// Street, heading to or from China Basin to Mission Bay." Before the deck, the cab's nose met
// the creek's water at 96 m past Berry St and the water crash put it back on the bank.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as THREE from 'three';
import { circleHitsWall } from '../../src/sim/boundary.ts';
import { groundWater, meshGroundHeight, surfaceHeight } from '../../src/sim/world.ts';
import { advanceCab, spawnCab, tourInput } from '../journey.mjs';
import { makeRoute } from '../route.mjs';
import { waterEntry, waterLevel } from '../water-crash.mjs';
import { prepareWorld } from '../world.mjs';
import { createCityDispatch } from '../city-dispatch.mjs';
import { FOURTH, FOURTH_HALF_WIDTH, FOURTH_HEIGHT, FOURTH_TRUSS, fourthDeckHeight, fourthStation, fourthXZ, onFourthDeck } from './fourth-street.mjs';
import { roadGround } from './streets.mjs';
import { createFourthStreetBridge } from './fourth-view.js';

const file = name => readFileSync(new URL('../../public/tiles/sf/' + name, import.meta.url));
const { world, roads } = prepareWorld(file('world.colliders.bin'), JSON.parse(file('roads.json')), JSON.parse(file('boundary.json')));
// main.js deckAt: the decks the water test knows (only the one under test matters here).
const levelAt = (x, z) => waterLevel(world, x, z, fourthDeckHeight);
const STREETS = ['c269000', 'c270002', 'c271000', 'c19980000']; // King St to Channel St

function route(north) {
  const records = STREETS.map(id => roads.edges.find(e => e.id === id));
  assert.ok(records.every(Boolean), 'the 4th St edges are in roads.json');
  if (north) records.reverse();
  const edges = records.map(e => ({ ...e, width: e.widthM, points: north ? e.points.toReversed() : e.points }));
  return makeRoute({ edges, districts: [{ s: 0, name: 'Fourth Street Bridge' }] });
}

test('the creek is still open water under the deck, and the deck carries tyres and feet across it', () => {
  const [cx, cz] = fourthXZ(120, 0);
  assert.equal(groundWater(world, cx, cz), true, 'Mission Creek stays water');
  assert.ok(meshGroundHeight(world, cx, cz) < .1);
  for (let s = FOURTH.deckFrom + 4; s < FOURTH.deckTo - 4; s += 1) {
    for (const d of [-9.1, -8, -6.6, -4, -1.5, 0, 1.5, 4, 6.6, 8, 9.1]) {
      const [x, z] = fourthXZ(s, d);
      assert.ok(surfaceHeight(world, x, z, FOURTH_HEIGHT + .2) >= FOURTH_HEIGHT - .001, `deck at ${s} m, ${d} m`);
      assert.equal(levelAt(x, z), null, `no water under the deck at ${s} m, ${d} m`);
      if (Math.abs(Math.abs(d) - FOURTH_TRUSS) > .5) assert.equal(circleHitsWall(world.walls, x, z, .4), false, `no shore wall at ${s} m, ${d} m`);
    }
  }
});

for (const north of [false, true]) {
  test('a cab drives the bridge ' + (north ? 'north to King St' : 'south to Channel St') + ' without a water crash', () => {
    const r = route(north), from = north ? FOURTH.deckTo + 25 : FOURTH.deckFrom - 25, to = north ? FOURTH.deckFrom - 15 : FOURTH.deckTo + 8;
    const [sx, sz] = fourthXZ(from, 0), start = r.nearest(sx, sz).s;
    let car = spawnCab(world, r, start), station = from;
    for (let tick = 0; tick < 1800 && (north ? station > to : station < to); tick++) {
      const pos = r.nearest(car.x, car.z);
      const input = tourInput(r, car, pos, null, 13, r.lane(pos.s));
      assert.equal(waterEntry(car, 1 / 60, levelAt), null, 'water crash at ' + station.toFixed(1));
      car = advanceCab(world, car, input);
      station = fourthStation(car.x, car.z).s;
      if (station > FOURTH.deckFrom + 8 && station < FOURTH.deckTo - 8) assert.ok(Math.abs(car.y - FOURTH_HEIGHT) < .1, 'deck height ' + car.y.toFixed(2) + ' at ' + station.toFixed(1));
      else assert.ok(car.y > 3.2, 'street height ' + car.y.toFixed(2) + ' at ' + station.toFixed(1));
      assert.ok(car.grounded || car.y > 3.2, 'airborne at ' + station.toFixed(1));
      assert.equal(car.hits, 0, 'struck something at ' + station.toFixed(1));
    }
    assert.ok(north ? station <= to : station >= to, 'crossed the creek: reached ' + station.toFixed(1));
  });
}

test('a cab steered at the side of the leaf meets the truss, not the creek', () => {
  const r = route(false), [x, z] = fourthXZ(108, 2), [ax, az] = fourthXZ(116, FOURTH_HALF_WIDTH + 4);
  let car = { ...spawnCab(world, r, 60), x, z, y: FOURTH_HEIGHT, heading: Math.atan2(ax - x, z - az), speed: 9 };
  let hit = false;
  for (let tick = 0; tick < 240; tick++) {
    assert.equal(waterEntry(car, 1 / 60, levelAt), null, 'into the creek at tick ' + tick);
    car = advanceCab(world, car, { throttle: .6, steer: 0, brake: 0, boost: false, actions: 0 });
    hit ||= car.hits > 0;
  }
  assert.ok(hit, 'the truss stopped the cab');
  assert.ok(onFourthDeck(car.x, car.z) && Math.abs(car.y - FOURTH_HEIGHT) < .3, 'still on the deck');
});

test('Ride Along fares may route over the bridge but never stop on it', () => {
  const dispatch = createCityDispatch(roads, world);
  for (const north of [false, true]) {
    const r = route(north), car = spawnCab(world, r, north ? r.length - 215 : 60);
    const trip = dispatch.booking(car, 1, () => true, null, false);
    assert.ok(trip, 'a fare from 4th St');
    for (const stop of [trip.fare.pickup, trip.fare.drop]) assert.equal(onFourthDeck(stop.x, stop.z), false);
  }
});

test('the drawing: leaf trusses, counterweight towers, walks and T Third rails above the creek', () => {
  const scene = new THREE.Scene();
  createFourthStreetBridge(scene, (x, z) => roadGround(world, x, z), false);
  const steel = scene.getObjectByName('Fourth Street Bridge · Strauss trusses and counterweight towers');
  const deck = scene.getObjectByName('Fourth Street Bridge · walks, curbs and light rail');
  assert.ok(steel && deck);
  steel.geometry.computeBoundingBox(); deck.geometry.computeBoundingBox();
  assert.ok(steel.geometry.boundingBox.max.y > FOURTH_HEIGHT + 14, 'the counterweight stands over the road');
  assert.ok(deck.geometry.boundingBox.min.y >= FOURTH_HEIGHT - 1, 'the walks are on the deck, not in the creek');
});
