// The stations of the level streets are kept as whole numbers, and a tile's own are worked out when the tile asks for them.
import assert from 'node:assert/strict';
import test from 'node:test';
import { asBefore, packStreets, unpackStations, unpackStreets } from './pack.mjs';
import { STATIONS } from './stations.mjs';
import { indexStations } from './surface.mjs';

test('the streets come out of the string as they went in', () => {
  const streets = [{ half: 5.25, own: true, sharp: false, points: [[-1.2, 3.4, 5.67, 0.012], [3.8, 3.4, 5.9, -0.004], [8.8, 3.5, 6.2, 0]] }, { half: 3, own: false, sharp: false, points: [[0, 0, 0, 0], [5, 0, 0, 0]] },
    { half: 4, own: true, sharp: true, points: [[100, -200, 12, 0], [102.5, -200, 12.5, 0]] }];
  assert.deepEqual(unpackStreets(packStreets(streets)), streets);
  assert.equal(packStreets(unpackStreets(STATIONS)), STATIONS);
  const { starts, half, columns } = unpackStations(STATIONS);
  assert.ok(half.length > 4000 && starts.at(-1) > 100000, `${half.length} streets, ${starts.at(-1)} stations`);
  for (const all of columns) assert.equal(all.length, starts.at(-1));
  assert.deepEqual(unpackStreets(''), []);
});

test('a tile gets the stations that reach it, each with its direction, its slope and its dead end', () => {
  // (a street of 40 m over the line between two tiles that climbs 1 in 10 to the east, and one that only guards its ground)
  const climb = Array.from({ length: 9 }, (_, i) => [480 + 5 * i, 250, 10 + 0.5 * i, 0.02]);
  const all = indexStations(unpackStations(packStreets([{ half: 5, own: true, points: climb }, { half: 4, own: false, points: [[250, 100, 0, 0], [250, 105, 0, 0]] }])));
  assert.deepEqual([...all.ids()].sort(), ['t0_0', 't1_0']);
  const west = all.of('t0_0'), east = all.of('t1_0');
  assert.equal(west.length, 9 + 2);
  assert.equal(east.length, 9);
  assert.deepEqual(east, west.slice(0, 9));
  const { x, z, y, dx, dz, gx, gz, own, sharp, half, stop } = west[4];
  assert.deepEqual({ x, z, y, dx, dz, own, sharp, half, stop }, { x: 500, z: 250, y: 12, dx: 1, dz: 0, own: true, sharp: false, half: 5, stop: 0 });
  assert.ok(Math.abs(gx - 0.1) < 1e-12 && Math.abs(gz + 0.02) < 1e-12, `${gx}, ${gz}`);
  assert.deepEqual(west.slice(0, 9).map((s) => s.stop), [-1, 0, 0, 0, 0, 0, 0, 0, 1]);
  assert.deepEqual(west.slice(9).map((s) => [s.own, s.gx, s.gz]), [[false, 0, 0], [false, 0, 0]]);
});

test('a tile where no street is laid level keeps its ground', () => {
  const guards = indexStations(unpackStations(packStreets([{ half: 4, own: false, points: [[250, 100, 0, 0], [250, 105, 0, 0]] }])));
  assert.equal(guards.has('t0_0'), false);
  assert.equal(guards.of('t0_0'), null);
  assert.deepEqual([...indexStations(unpackStations('')).ids()], []);
});

test('a street that settles a rounding away from where it was stays as it was written, and one that moves does not', () => {
  const street = (y, fall = 0) => ({ half: 5, own: true, sharp: false, points: [[0, 0, y, fall], [5, 0, y + .2, fall]] });
  const was = [street(10)];
  assert.equal(asBefore([street(10.01)], was)[0], was[0]);
  for (const moved of [street(10.03), street(10, .01), { ...street(10), half: 6 }]) assert.equal(asBefore([moved], was)[0], moved);
});
