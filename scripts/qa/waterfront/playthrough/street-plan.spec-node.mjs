// The street route planner and the San Francisco calendar of the daily and album scenarios.
import test from 'node:test';
import assert from 'node:assert/strict';
import { streetGraph, planRoute, wayOn, densify, sfTime, nearestOn } from './scenarios/street-plan.mjs';

// A small grid: two-way A-B-C east along z = 0, one-way C-D south, two-way B-E south, E-D east.
//   A ---- B ---- C
//          |      v
//          E ---- D
const node = { A: [0, 0], B: [100, 0], C: [200, 0], D: [200, 100], E: [100, 100] };
const edge = (id, a, b, oneway = false) => ({ id, a, b, oneway, points: [node[a], node[b]] });
const roads = { edges: [edge('ab', 'A', 'B'), edge('bc', 'B', 'C'), edge('cd', 'C', 'D', true), edge('be', 'B', 'E'), edge('ed', 'E', 'D')] };

test('a route follows one-way streets the legal way', () => {
  const g = streetGraph(roads);
  assert.ok(!g.byId.has('cd:r'), 'a one-way street has one direction');
  const r = planRoute(g, { x: 0, z: 0, heading: Math.PI / 2 }, { dir: 'ed:f', metres: 50 });
  assert.deepEqual(r.dirs, ['ab:f', 'be:f', 'ed:f']);
  assert.equal(r.metres, 250);
  // (from D to C: cd is one-way south, so the way back is D-E-B-C)
  const back = planRoute(g, { dir: 'ed:r', metres: 0 }, { dir: 'bc:f', metres: 100 });
  assert.deepEqual(back.dirs, ['ed:r', 'be:r', 'bc:f']);
});

test('no U-turn on a street unless asked, and then from where the car stands', () => {
  const g = streetGraph(roads);
  // (facing east on A-B, to a spot behind the car on the same street: the legal way is the loop B-C-D-E-B)
  const plain = planRoute(g, { dir: 'ab:f', metres: 80 }, { dir: 'ab:r', metres: 70 });
  assert.deepEqual(plain.dirs, ['ab:f', 'bc:f', 'cd:f', 'ed:r', 'be:r', 'ab:r']);
  const turn = planRoute(g, { dir: 'ab:f', metres: 80 }, { dir: 'ab:r', metres: 70 }, { uTurn: true });
  assert.ok(turn.uTurn);
  assert.equal(turn.metres, 50);
});

test('the route points start at the car and end at the spot', () => {
  const g = streetGraph(roads);
  const r = planRoute(g, { dir: 'ab:f', metres: 20 }, { dir: 'bc:f', metres: 30 });
  assert.deepEqual(r.points[0], [20, 0]);
  assert.deepEqual(r.points.at(-1), [130, 0]);
  assert.equal(r.metres, 110);
});

test('the way on keeps to the street, takes the crossing exit that turns least, and ends where the streets end', () => {
  const g = streetGraph(roads);
  // (east on A-B, straight over B into B-C; at C only the one-way street south goes on, a turn of 90 degrees)
  assert.deepEqual(wayOn(g, { x: 20, z: 2, heading: Math.PI / 2 }, 150), { points: [[20, 0], [100, 0], [170, 0]], metres: 150 });
  assert.deepEqual(wayOn(g, { x: 20, z: 2, heading: Math.PI / 2 }, 400), { points: [[20, 0], [100, 0], [200, 0]], metres: 180 });
  assert.equal(wayOn(g, { x: 20, z: 2, heading: Math.PI / 2 }, 400, { sharpest: 1.6 }).metres, 400, 'round the corner at C, along D-E, and north to B');
  assert.equal(wayOn(g, { x: 20, z: 300, heading: 0 }, 150), null, 'no street within 40 m');
});

test('densify puts a point every few metres and keeps the corners', () => {
  const pts = densify([[0, 0], [10, 0], [10, 10]], 4);
  assert.deepEqual(pts[0], [0, 0]);
  assert.ok(pts.some((p) => p[0] === 10 && p[1] === 0));
  assert.deepEqual(pts.at(-1), [10, 10]);
  for (let i = 1; i < pts.length; i++) assert.ok(Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]) <= 4.01);
});

test('nearestOn measures along the line', () => {
  const n = nearestOn([[0, 0], [0, 100]], 3, 40);
  assert.equal(n.metres, 40);
  assert.equal(n.off, 3);
});

test('sfTime is San Francisco wall time in winter and summer', () => {
  assert.equal(new Date(sfTime('2026-12-14', '23:59:00')).toISOString(), '2026-12-15T07:59:00.000Z');
  assert.equal(new Date(sfTime('2026-07-01', '00:30:00')).toISOString(), '2026-07-01T07:30:00.000Z');
  assert.throws(() => sfTime('2026-03-08', '02:30:00'), /No such San Francisco time/); // (the spring-forward hour)
});
