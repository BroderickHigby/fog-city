// A fare stop needs a straight run-in as long as the cab's slant from its lane to the stop (fare-kerb.mjs
// CLEARWAY_BEFORE_M). Playthrough bots, 2026-12-14: a pickup booked 15 m past a right turn (Taylor St, just
// north of Broadway, Nob Hill) made every driver cut the corner into the parked row. The average, novice
// and expert bots were stuck there at the same metre, and the game's own Ride along driver had to be rescued.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeRoute } from './route.mjs';
import { guidedCurb } from './journey.mjs';
import { CLEARWAY_BEFORE_M } from './fare-kerb.mjs';

const street = { oneway: false, lanes: 2, width: 11 };
// West along one street for 150 m, then a right turn north (as Broadway into Taylor St).
const route = makeRoute({ edges: [{ ...street, points: [[0, 0], [-150, 0]] }, { ...street, points: [[-150, 0], [-150, -300]] }], districts: [] });
const stopAt = (s) => route.at(s, 1.7);

test('no fare stop just past a turn: the cab needs its whole slant in on the new street', () => {
  assert.equal(guidedCurb(route, stopAt(150 + 15)), false, 'a stop 15 m past the corner');
  assert.equal(guidedCurb(route, stopAt(150 + CLEARWAY_BEFORE_M - 6)), false, 'a stop inside the slant');
});

test('a stop with a straight run-in past the turn is still booked', () => {
  assert.equal(guidedCurb(route, stopAt(150 + CLEARWAY_BEFORE_M + 6)), true);
  assert.equal(guidedCurb(route, stopAt(100)), true, 'a stop on the first street, before the turn');
});
