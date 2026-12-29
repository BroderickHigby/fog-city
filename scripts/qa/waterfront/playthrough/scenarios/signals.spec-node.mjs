// The checks of the scenario `signals`: the order of the colors, the cars that come on red, and where the robot parks.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { JUNCTIONS, comesIn, curbBefore, lightFaults, overLanes, phases, reds } from './signals.mjs';

const looks = (text) => text.split(' ').map((lit, k) => [k / 2, lit === '-' ? [] : lit.split('+')]);

test('a light goes from green through yellow to red, with one lamp on', () => {
  const good = phases(looks('red red green green green yellow red red'));
  assert.deepEqual(good.map((p) => [p.lit, p.from, p.to]), [['red', 0, .5], ['green', 1, 2], ['yellow', 2.5, 2.5], ['red', 3, 3.5]]);
  assert.deepEqual(lightFaults(good), []);
  assert.deepEqual(lightFaults(phases(looks('green green red red'))), ['green, then red']);
  assert.deepEqual(lightFaults(phases(looks('green green+red red'))), ['lamps on: green+red']);
  assert.deepEqual(lightFaults(phases(looks('green - red'))), ['lamps on: none']);
  // (a red counts from its first look to the first look at the green after it; one that was on already, or still is, does not)
  assert.deepEqual(reds(phases(looks('red red green yellow red red red green green yellow red'))), [1.5]);
});

test('a car counts when it comes from the street of the light into the middle, with the color it had then', () => {
  const middle = { x: 0, z: 0 }, north = [0, -1], list = phases([[0, ['green']], [4, ['yellow']], [6, ['red']], [30, ['red']]]);
  // (10 m a second north, from 60 m south; one from the east that never counts; one that waits)
  const looks = Array.from({ length: 30 }, (_, t) => ({ t, cars: [['early', 3, 40 - t * 10, 0, 10], ['late', 6, 170 - t * 10, 0, 10], ['east', 60 - t * 10, -3, -Math.PI / 2, 10], ['waits', 3, Math.max(16, 60 - t * 10), 0, 0]] }));
  assert.deepEqual(comesIn(looks, middle, north, list), [{ id: 'early', t: 4, lit: 'yellow', since: 0 }, { id: 'late', t: 17, lit: 'red', since: 11 }]);
  // (the traffic was laid again when the robot went to the other side: a car that is in the middle then did not drive there)
  assert.deepEqual(comesIn(looks.map((l) => ({ ...l, laid: true })), middle, north, list), []);
});

test('the robot parks at the right curb of the street that comes in, and a light over the lanes is told from one beside them', () => {
  // (a street from the south to the junction and a one-way pair to the east of it)
  const edges = [{ a: 'south', b: 'n', name: 'Up', widthM: 10, points: [[0, 100], [0, 0]] }, { a: 'n', b: 'south', name: 'Down', widthM: 10, points: [[0, 0], [-14, 20], [-14, 100]] }, { a: 'n', b: 'east', name: 'Side', widthM: 10, points: [[0, 0], [100, 0]] }];
  const seat = curbBefore(edges, 'n', [0, -1]);
  assert.equal(seat.name, 'Up');
  assert.ok(Math.abs(seat.x - 3.4) < 1e-9 && Math.abs(seat.z - 45) < 1e-9 && Math.abs(seat.heading) < 1e-9, JSON.stringify(seat));
  assert.equal(curbBefore(edges, 'n', [0, 1]), null);
  assert.equal(overLanes(edges, 'n', { x: 3, z: 30 }), -2);
  assert.equal(overLanes(edges, 'n', { x: 8, z: 30 }), 3);
});

test('every junction of the list is in the streets, with an arm that reaches over them', () => {
  const read = (name) => JSON.parse(readFileSync(new URL('../../../../../public/tiles/sf/' + name, import.meta.url), 'utf8'));
  const { signals } = read('street-furniture.json'), { edges } = read('roads.json');
  assert.equal(JUNCTIONS.length, 5);
  for (const { name, node } of JUNCTIONS) {
    assert.ok(edges.filter((e) => e.a === node || e.b === node).length >= 4, name);
    assert.ok(signals.filter((s) => s.node === node && s.arm > 6).length >= 3, name);
  }
});
