// The level streets of a tile are laid while the game runs, a tile at a time (surface.mjs): quickly, and with the same numbers as the plain sums.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { openColliderPack } from '../../src/sim/pack.ts';
import { heightOnField } from '../../src/sim/world.ts';
import { packStreets, unpackStations, unpackStationsSteps } from './pack.mjs';
import { STATIONS } from './stations.mjs';
import { indexStations, indexStationsSteps, latticeOf, levelHeights, LEVEL_M } from './surface.mjs';

const N = 500 / LEVEL_M + 1, stations = indexStations(unpackStations(STATIONS));
const { tiles } = openColliderPack(new Uint8Array(readFileSync(new URL('../../public/tiles/sf/world.colliders.bin', import.meta.url))));
const grounds = tiles.filter((tile) => stations.has(tile.tileId) && tile.ground);
/** heightOnField, a node after the other. */
const plain = (ground) => Float64Array.from({ length: N * N }, (_, j) => heightOnField(ground, ground.x0 + j % N * LEVEL_M, ground.z0 + Math.floor(j / N) * LEVEL_M));

test('the surveyed ground on the lattice of the level streets is the ground that the game asks for, to the last bit', () => {
  assert.ok(grounds.length > 200, `${grounds.length} tiles`);
  for (const { tileId, ground } of grounds.filter((_, i) => i % 9 === 0)) assert.deepEqual(latticeOf(ground), plain(ground), tileId);
  // (other lattices, and a survey with holes: a height that nobody measured counts as 0)
  const hills = (cellSizeM) => { const nx = 500 / cellSizeM + 1; return { x0: -500, z0: 1000, cellSizeM, nx, nz: nx, heights: Array.from({ length: nx * nx }, (_, j) => (j % 7 === 3 ? undefined : Math.sin(j) * 30)) }; };
  for (const cell of [20, 12.5, 10, 5, 2.5, 2]) assert.deepEqual(latticeOf(hills(cell)), plain(hills(cell)), `cells of ${cell} m`);
});

test('a tile is the same whether its ground comes as a field or as a question for each node', () => {
  for (const { tileId, ground } of grounds.filter((_, i) => i % 40 === 0)) {
    const list = stations.of(tileId), place = [ground.x0 / 500, ground.z0 / 500];
    assert.deepEqual(levelHeights(list, ...place, ground), levelHeights(list, ...place, (x, z) => heightOnField(ground, x, z)), tileId);
  }
});

test('a street is level from curb to curb, and flat ground gets large triangles', () => {
  // A street straight north over a hillside that falls 1 in 5 to the east, 24 m wide.
  const nx = 51, ground = { x0: 0, z0: 0, cellSizeM: 10, nx, nz: nx, heights: Array.from({ length: nx * nx }, (_, j) => 100 - j % nx * 2) };
  const street = { half: 12, own: true, points: Array.from({ length: 60 }, (_, i) => [250, 100 + i * 5, 50, 0]) };
  const list = indexStations(unpackStations(packStreets([street]))).of('t0_0');
  const { heights, sizes, share } = levelHeights(list, 0, 0, ground), at = (x, z) => Math.round(z / LEVEL_M) * N + Math.round(x / LEVEL_M);
  for (const x of [245, 247.5, 250, 252.5, 255]) { assert.ok(Math.abs(heights[at(x, 250)] - 50) < .02, `${x}: ${heights[at(x, 250)]}`); assert.ok(share[at(x, 250)] > 250); }
  assert.ok(Math.abs(heights[at(100, 250)] - 80) < 1e-5 && share[at(100, 250)] === 0, 'the hillside beside it stays as it was');
  const half = (N - 1) / 2, size = (x, z) => sizes[Math.floor(z / 5) * half + Math.floor(x / 5)];
  assert.equal(size(100, 250), 4); assert.equal(size(250, 250), 4); assert.ok(size(267, 250) < 4, 'small ones where the bank begins');
});

test('the streets are read in short steps, because the start menu answers its visitor between two of them: the same streets, the same index', () => {
  const inSteps = (steps) => { let n = 0; for (;;) { const step = steps.next(); if (step.done) return { value: step.value, n }; n++; } };
  const whole = unpackStations(STATIONS), read = inSteps(unpackStationsSteps(STATIONS)), index = inSteps(indexStationsSteps(read.value));
  assert.deepEqual(read.value, whole);
  assert.deepEqual([...index.value.ids()], [...stations.ids()]);
  for (const id of stations.ids()) assert.deepEqual(index.value.of(id), stations.of(id), id);
  // (one of the four numbers of all stations a step, and then some thousand stations a step)
  assert.equal(read.n, 4);
  assert.ok(index.n >= whole.columns[0].length / 20000, `${index.n} pauses for ${whole.columns[0].length} stations`);
});
