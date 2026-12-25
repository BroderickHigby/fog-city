// LC_ALL=C node --test waterfront/short-rides.spec-node.mjs
// Rides that the player drives are short, from every start of the menu, and the next rider waits close to the last drop-off.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { cityStarts, createCityDispatch, neighborhoodStart } from './city-dispatch.mjs';
import { spawnCab } from './journey.mjs';
import { prepareWorld } from './world.mjs';
import { LONGEST_M, RIDE_METRES, rideFits, rideMetres, rideSeconds, rowPay } from './short-rides.mjs';

test('the first three rides in a row are the shortest, the pay grows to twice as much', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 9].map(rideMetres), [340, 340, 380, 520, 680, 680]);
  assert.ok(Math.max(...RIDE_METRES) * 1.2 <= LONGEST_M);
  assert.deepEqual([0, 1, 2, 3, 4, 9].map(rowPay), [1, 1.25, 1.5, 1.75, 2, 2]);
  assert.ok(rideFits(360, 340) && !rideFits(700, 340) && rideFits(700, 340, true) && !rideFits(1200, 340, true));
  assert.ok(rideSeconds(340) >= 40 && rideSeconds(340) <= 48 && rideSeconds(5000) === 90);
});

test('six rides one after the other from every start: short, and the next pickup is less than 200 yards ahead', () => {
  const tile = (name) => fs.readFileSync(new URL('../public/tiles/sf/' + name, import.meta.url));
  const { roads, world } = prepareWorld(tile('world.colliders.bin'), JSON.parse(tile('roads.json')), JSON.parse(tile('boundary.json')));
  const dispatch = createCityDispatch(roads, world), first = [];
  let booked = 0, asked = 0;
  for (const id of Object.keys(cityStarts)) {
    const start = neighborhoodStart(roads, id), before = [];
    let car = spawnCab(world, start.route, start.s);
    for (let row = 0; row < 6; row++) {
      asked++;
      const trip = dispatch.booking(car, row + 1, () => true, null, true, before, row);
      if (!trip) break; // (the last street of a small island, a park road)
      booked++;
      const { route, fare } = trip, metres = fare.drop.s - fare.pickup.s;
      assert.ok(metres >= 240 && metres <= LONGEST_M, id + ' ride ' + (row + 1) + ': ' + metres);
      assert.ok(fare.pickup.s - route.nearest(car.x, car.z).s <= 183, id + ': the next rider waits too far away');
      assert.ok(fare.allowance >= rideSeconds(metres) && fare.allowance <= 90, id + ': ' + fare.allowance + ' s');
      if (row < 3) first.push(metres);
      before.push(route.street(fare.drop.s).name);
      car = { ...fare.drop, speed: 0 };
    }
  }
  assert.ok(booked / asked > .97, booked + ' of ' + asked);
  first.sort((a, b) => a - b);
  assert.ok(first[Math.floor(first.length * .98)] <= 420, 'nearly every first ride is under a quarter mile');
});
