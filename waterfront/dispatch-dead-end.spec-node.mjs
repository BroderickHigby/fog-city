// A cab that faces a dead end gets a fare the other way along its street (city-dispatch.mjs booking).
// Fort Point start: the cab stands on Marine Dr facing the fort, where the street ends; before, E booked no fare
// (playthrough bots, starts, Dec 14).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createCityDispatch } from './city-dispatch.mjs';

const roads = JSON.parse(readFileSync(new URL('../public/tiles/sf/roads.json', import.meta.url)));
const dispatch = createCityDispatch(roads, null, null);
const fortPoint = { x: -7247.9, z: -1542.5, speed: 0 }; // (the start's place; heading -0.81 faces the fort)

test('Fort Point: a fare for a cab that faces the dead end, and for one that faces the way out', () => {
  for (const heading of [-0.81, -0.81 + Math.PI]) {
    for (let sequence = 1; sequence <= 4; sequence++) {
      const trip = dispatch.booking({ ...fortPoint, heading }, sequence, () => true, null, true, []);
      assert.ok(trip, `heading ${heading.toFixed(2)}, fare ${sequence}`);
      // (the pickup is ahead on the fare's route, away from the dead end)
      const pos = trip.route.nearest(fortPoint.x, fortPoint.z);
      assert.ok(trip.fare.pickup.s > pos.s);
      assert.equal(trip.route.streets[0].name, 'Marine Dr');
    }
  }
});

test('a cab with a street ahead keeps the fare ahead of it (Marina Blvd)', () => {
  const at = roads.edges.find((e) => e.name === 'Marina Blvd' && e.points.length >= 2);
  const [a, b] = at.points;
  const heading = Math.atan2(b[0] - a[0], a[1] - b[1]);
  const trip = dispatch.booking({ x: a[0], z: a[1], heading, speed: 0 }, 2, () => true, null, true, []);
  assert.ok(trip);
  const first = trip.route.at(0), second = trip.route.at(5);
  const along = Math.atan2(second.x - first.x, first.z - second.z);
  assert.ok(Math.abs(Math.atan2(Math.sin(along - heading), Math.cos(along - heading))) < 1, 'the route goes the way the cab faces');
});
