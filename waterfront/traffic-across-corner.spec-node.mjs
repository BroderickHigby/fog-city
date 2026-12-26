// The guided cab at a turn and the cars beyond the corner (traffic.mjs bodyAcrossTheWay): a car standing far down
// the street the cab turns off is not across the cab's way. Past the end of a piece of the route the nearest
// point is the corner itself, and a car 66 m beyond it came out a metre from the line, "on the strip" at the
// corner: Ride Along's driver held at the turn from 3rd St into Toni Stone Xing for the cars queued at the
// Channel St light, and at Divisadero St into Green St, until the game moved it on (playthrough hotspot-east,
// 2026-12-14).
import test from 'node:test';
import assert from 'node:assert/strict';
import { followingSpeed } from './traffic.mjs';
import { makeRoute } from './route.mjs';

const model = { totalWidthM: 1.96, lengthM: 4.65 };
const car = (x, z, heading, speed = 0) => ({ id: 'v', state: { x, z, heading, speed }, model });
// (south along x = 0 to the corner at the origin, then east: a left turn, as at 3rd St into Toni Stone Xing)
const route = makeRoute({ edges: [
  { id: 'third', name: '3rd St', width: 11, lanes: 2, oneway: false, points: [[0, -100], [0, 0]] },
  { id: 'toni', name: 'Toni Stone Xing', width: 11, lanes: 2, oneway: false, points: [[0, 0], [100, 0]] },
], districts: [] });
const cab = { x: -0.2, z: -1.5, heading: 2.03, speed: 0 }; // (mid-turn at the corner, as the playthrough found it)
const pos = route.nearest(cab.x, cab.z), lane = route.lane(pos.s);
const way = { route, pos, lane };

test('cars standing far down the street the cab turns off do not hold it at the corner', () => {
  // (both waited at a red light 66 to 72 m on, in their lane of 3rd St, facing south)
  for (const v of [car(3.1, 66, Math.PI - 0.07), car(3.5, 71, Math.PI - 0.08), car(-2, 60, Math.PI), car(0, 40, Math.PI)])
    assert(followingSpeed(cab, [v], 12, way) > 6, `a car at ${v.state.x}, ${v.state.z} holds the cab to ${followingSpeed(cab, [v], 12, way).toFixed(2)} m/s`);
});

test('a car standing across the cab\'s way just past the corner still holds it', () => {
  // (across the eastbound lane 9 m on, facing north)
  assert(followingSpeed(cab, [car(9, 2, 0)], 12, way) < 5);
  // (and one standing on the corner itself, across the turn)
  assert(followingSpeed(cab, [car(3, 3, 0.8)], 12, way) < 1);
});
