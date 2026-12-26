// LC_ALL=C node --test waterfront/sticky/first-fare.spec-node.mjs
// S1: a new player's first fare (dispatch booking 1) is a short trip, 300 to 600 m from the pick-up to the
// drop-off by the street route, with the pick-up near the taxi; later bookings keep dispatch's own length in Ride along;
// a ride the player drives is short every time (short-rides.spec-node.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createCityDispatch } from '../city-dispatch.mjs';
import { prepareWorld } from '../world.mjs';
import { spawnCab } from '../journey.mjs';
import { FIRST_FARE, firstFareMetres } from './first-fare.mjs';

const tile = (name) => fs.readFileSync(new URL('../../public/tiles/sf/' + name, import.meta.url));
const { roads, route: north, world } = prepareWorld(tile('world.colliders.bin'), JSON.parse(tile('roads.json')), JSON.parse(tile('boundary.json')));
const dispatch = createCityDispatch(roads, world);

test('only the first booking is short', () => {
  assert.equal(firstFareMetres(1), FIRST_FARE.metres);
  assert.equal(firstFareMetres(2), null);
  assert.equal(firstFareMetres(0), null);
});

test('the first fare rides 300 to 600 m in both driving modes, from starts along the waterfront', () => {
  let booked = 0;
  for (const s of [300, 1200, 2400, 4000, 5267.65]) for (const manual of [false, true]) {
    const car = spawnCab(world, north, s);
    const got = dispatch.booking(car, 1, () => true, null, manual, []);
    if (!got) continue;
    booked++;
    const { route, fare } = got;
    const p = route.nearest(fare.pickup.x, fare.pickup.z).s, d = route.nearest(fare.drop.x, fare.drop.z).s, c = route.nearest(car.x, car.z).s;
    assert.ok(d - p >= FIRST_FARE.min && d - p <= FIRST_FARE.max, `start ${s} ${manual ? 'driver' : 'tour'}: ${(d - p).toFixed(0)} m`);
    assert.ok(p - c <= 150, `pick-up ${(p - c).toFixed(0)} m ahead`);
    const later = dispatch.booking(car, 3, () => true, null, manual, []);
    if (later && !manual) assert.ok(later.route.length > route.length, 'a later booking plans longer');
  }
  assert.equal(booked, 10, 'every start and mode gets a first fare (the checks above ran)');
});
