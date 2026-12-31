// The Crissy Field ramp trucks (waterfront/stunts, since Dec 14) as the drive meets them.
//
// main.js makes the two trucks once on its ground (`const stunts = createStuntCourse(ground); const rampTrucks =
// attachRampTrucks(scene, stunts);`) and, each step of the player's car, asks stunts/trucks.js for the deck the car
// rides (`rideSurface: deck?.rideSurface ?? rampTrucks.rideSurface(car)`) and the chassis it meets from below
// (`...rampTrucks.obstacles(car)` after nearbyObjects), both the game's own rampContact (stunts/course.mjs). The core
// makes the same course with the game's module on the slice's ground (`core.stunts`) and hands its contact to the
// same car step. This holds the core's trucks to the ones the game makes on the whole city, and drives the cab up the
// Old Mason truck's deck, off its lip and into its chassis (the drift guard pins main.js's lines). The scenery draws
// the Old Mason truck as the game draws it (capture-scenery.mjs); its aisle runs 39 m from the park ride's way, which
// the free drive keeps once the opening race is left. The East Beach truck stands 148 m from that way, past the slice.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createDriveCore } from '../core/drive-core.mjs';
import { createStuntCourse, rampContact, rampCoordinates, rampPoint, deckProfile, DECK } from '../../waterfront/stunts/course.mjs';
import { roadGround } from '../../waterfront/crossings/streets.mjs';
import { sliceText, city } from './traffic-city.mjs';

test('the ramp trucks the drive meets are the ones main.js makes on the whole city; the headless race has none', { timeout: 600_000 }, async () => {
  const { world } = await city;
  const game = createStuntCourse((x, z) => roadGround(world, x, z));
  const core = createDriveCore(sliceText, { traffic: false });
  assert.deepEqual(core.stunts.trucks, game.trucks, 'the same trucks: place, heading, ground, grade and chassis');
  assert.deepEqual(core.stunts.trucks.map((t) => t.name), ['Old Mason ramp truck', 'East Beach ramp truck']);
  // (stunts/trucks.js's contact, the deck the wheels ride and the chassis met, every 25 cm round each truck and past the
  // box it answers in, for a car at the deck's foot and one high up)
  const mine = rampContact(core.stunts), theirs = rampContact(game);
  let decked = 0, met = 0;
  for (const truck of game.trucks) for (let i = -18; i <= 18; i += 0.25) for (let j = -18; j <= 18; j += 0.25) {
    const x = truck.x + i, z = truck.z + j, base = { h: truck.y, slopeF: 0, slopeR: 0 };
    for (const y of [truck.y, truck.y + 2]) {
      const car = { x, z, y, heading: truck.heading };
      const ride = mine.rideSurface(car), want = theirs.rideSurface(car);
      assert.equal(typeof ride, typeof want, `${truck.id}: a deck asked at ${i}, ${j}`);
      if (want) {
        const got = ride(base, x, z, car.heading, y), wanted = want(base, x, z, car.heading, y);
        assert.deepEqual(got, wanted, `${truck.id}: the deck at ${i}, ${j} for a car at ${y}`);
        if (wanted !== base) decked++;
      }
      const g = theirs.obstacles(car);
      assert.deepEqual(mine.obstacles(car), g, `${truck.id}: the chassis at ${i}, ${j} for a car at ${y}`);
      if (g.length) met++;
    }
  }
  console.log(`# ramp trucks: the deck under ${decked} points, the chassis met at ${met}`);
  assert.ok(decked > 1000 && met > 10000, `${decked} ${met}`);
  assert.equal(createDriveCore(sliceText, { traffic: false, harness: true }).stunts, null, 'none in the headless race');
});

test('after the opening race the cab rides the Old Mason truck\'s deck, flies off its lip and lands, and its chassis stops a cab from the side', { timeout: 900_000 }, () => {
  const core = createDriveCore(sliceText, { traffic: true });
  core.startRace({ rivals: 3, seed: 1 });
  let left = -1;
  for (let t = 0; t < 60 * 60 * 6 && left < 0; t++) {
    core.stepRaceDriver();
    for (const e of core.takeEvents()) if (e.type === 'leave') left = t;
  }
  assert.ok(left > 0, 'the opening race was left at its line: the free drive keeps the park ride\'s way from then');
  const truck = core.stunts.trucks.find((t) => t.id === 'stunt-lot');
  const put = (along, across, turn, speed) => {
    const p = rampPoint(truck, along, across);
    core.placeCar({ x: p.x, y: core.ground(p.x, p.z), z: p.z, heading: truck.heading + turn, speed });
    core.takeEvents();
  };
  // (straight at the deck from 8 m before its toe at 16 m/s, the throttle down)
  put(-8, 0, 0, 16);
  let decked = 0, top = 0, lip = null, landed = null;
  for (let t = 0; t < 170 && !landed; t++) {
    core.step({ throttle: 1, steer: 0 });
    const car = core.car, { along, across } = rampCoordinates(truck, car.x, car.z);
    for (const e of core.takeEvents()) {
      assert.notEqual(e.type, 'recover', `tick ${t}: put back`);
      assert.notEqual(e.type, 'hit', `tick ${t}: the cab struck something on the way up`);
      if (e.type === 'land') landed = { t, along };
    }
    assert.ok(Math.abs(across) < 0.05, `tick ${t}: the cab ran straight up the deck (${across} m across)`);
    if (along > 0.5 && along < DECK.length - 0.5) {
      // (the car's centre stands on the game's deck profile, over the parking aisle's ground under it)
      decked++;
      const deck = truck.y + deckProfile(along, truck.groundGrade).height;
      assert.ok(Math.abs(car.y - deck) < 0.01, `tick ${t}: at ${along.toFixed(2)} m up the deck the cab stands at ${car.y}, the deck at ${deck}`);
    }
    if (!lip && along > DECK.length) lip = { t, speed: car.speed, y: car.y - core.ground(car.x, car.z) };
    top = Math.max(top, car.y - core.ground(car.x, car.z));
  }
  console.log(`# up the deck on ${decked} ticks, off the lip at ${lip?.speed.toFixed(2)} m/s, ${top.toFixed(2)} m over the aisle at the top, down on tick ${landed?.t} ${landed?.along.toFixed(1)} m on`);
  assert.ok(decked >= 10, `${decked} ticks on the deck`);
  assert.ok(lip && lip.y > 2.5, 'off the lip high over the aisle');
  assert.ok(top > 4, `${top} m over the aisle`);
  assert.ok(landed && landed.along > 30, 'down again well past the truck');
  // (back on the park ride's way a moment, as a driver comes back to it: the slice's put-back of a car 3 s off the drive's
  // ways starts over; then from 8 m off the truck's side at the middle of its chassis, turned at it, 6 m/s and the throttle
  // down: the chassis holds the cab)
  const park = core.ways.find((w) => w.id === 'park'), near = park.route.nearest(truck.x, truck.z);
  const p = park.route.at(near.s, 0), a = park.route.at(near.s + 1, 0);
  core.placeCar({ x: p.x, y: core.ground(p.x, p.z), z: p.z, heading: Math.atan2(a.x - p.x, -(a.z - p.z)), speed: 0 });
  for (let t = 0; t < 10; t++) core.step({ brake: 1 });
  core.takeEvents();
  put(DECK.length * 0.8, -8, Math.PI / 2, 6);
  let hit = -1, closest = -Infinity;
  for (let t = 0; t < 120; t++) {
    core.step({ throttle: 1, steer: 0 });
    const { across } = rampCoordinates(truck, core.car.x, core.car.z);
    closest = Math.max(closest, across);
    for (const e of core.takeEvents()) {
      assert.notEqual(e.type, 'recover', `tick ${t}: put back`);
      if (e.type === 'hit' && hit < 0) hit = t;
    }
  }
  console.log(`# from the side: struck the chassis on tick ${hit}, the cab's centre ${(-closest).toFixed(2)} m from the truck's middle at the closest`);
  assert.ok(hit > 0, 'the cab struck the chassis');
  assert.ok(closest < -2, `the cab stopped beside the truck (${closest} m across), not through it`);
  assert.ok(Math.abs(core.car.speed) < 0.2, 'and stands there against it');
});
