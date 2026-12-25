// The way to the player's own goal as the guides read it (way-line.mjs), with the fare's arrows over it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { wayLine, nextTurn } from './way-line.mjs';
import { fareArrows } from '../fare-arrows.mjs';

// (200 m north, then 100 m east, then 50 m south)
const points = [[0, 0], [0, -200], [100, -200], [100, -150]];
const route = { points, cum: [0, 200, 300, 350], length: 350 };
const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) < e, a + ' is ' + b);

test('a metre of the way is a place and a heading, and the right side is the right side', () => {
  const line = wayLine(route);
  near(line.at(50).x, 0); near(line.at(50).z, -50); near(line.at(50).heading, 0);
  near(line.at(250).x, 50); near(line.at(250).z, -200); near(line.at(250).heading, Math.PI / 2);
  near(line.at(50, 2).x, 2); near(line.at(250, 2).z, -198);
  near(line.at(-5).z, 0); near(line.at(900).z, -150);
});

test('the nearest metre is looked for from where the player has got to', () => {
  let reached = 0;
  const line = wayLine(route, () => reached);
  near(line.nearest(3, -80).s, 80); near(line.nearest(3, -80).dist, 3);
  reached = 320;
  assert.ok(line.nearest(100, -170).s > 300);
});

test('the next corner: how far, and to which side', () => {
  const line = wayLine(route);
  assert.equal(nextTurn(line, 0), null); // (200 m on: too far to say yet)
  const first = nextTurn(line, 120);
  assert.equal(first.side, 1); assert.ok(Math.abs(first.metres - 80) <= 10, String(first.metres));
  assert.equal(nextTurn(line, 230).side, 1);
  assert.equal(nextTurn(wayLine({ points: points.map(([x, z]) => [-x, z]), cum: route.cum, length: 350 }), 120).side, -1);
  assert.equal(nextTurn(line, 320), null);
});

test('the arrows of a fare stand over it: along the street, and sideways at the corner', () => {
  const line = wayLine(route), goal = { x: 100, z: -150, s: route.length };
  const straight = fareArrows(line, goal, { x: 0, z: -20, heading: 0 });
  assert.ok(straight.length >= 2);
  for (const a of straight.filter((a) => !a.upright)) { near(a.x, 0); near(a.heading, 0); }
  assert.ok(fareArrows(line, goal, { x: 0, z: -130, heading: 0 }).some((a) => a.upright && a.roll < 0), 'a corner to the right');
  // (off the way, in a park: one arrow that points back to it)
  const lost = fareArrows(line, goal, { x: -60, z: -100, heading: 0 });
  assert.equal(lost.length, 1);
});
