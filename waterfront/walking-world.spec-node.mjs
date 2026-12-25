// The walking grid: the sites in order, one set of cell maps at the end (walking-world.mjs).
import assert from 'node:assert/strict';
import test from 'node:test';
import { buildWorld } from '../src/sim/world.ts';
import { replaceFootBuilding } from './foot-building.mjs';
import { walkingWorld } from './walking-world.mjs';

const box = (id, x, z) => ({ id, footprint: [[x, z], [x + 8, z], [x + 8, z + 8], [x, z + 8]], baseY: 0, topY: 10 });
const city = () => ({
  ...buildWorld([{ tileId: 'here', ground: null, buildings: [box('a', 2, 2), box('b', 40, 2), box('c', 80, 2)] }]),
  heights: { floor: 3 },
});
const find = (world, id) => [...world.cells.values()].flat().find((b) => b.id === id);
/** A site that splits one building in two and lays a floor beside it, as the piers do. */
const opens = (id, floorX) => (world) => {
  const source = find(world, id);
  if (!source) return world;
  const next = replaceFootBuilding(world, source, [{ ...source, id: id + '-left' }, { ...source, id: id + '-right' }]);
  return { ...next, walkableGround: (x, z) => (Math.abs(x - floorX) < 1 ? world.heights.floor + floorX : world.walkableGround?.(x, z)) };
};
const ids = (world) => [...new Set([...world.cells.values()].flat().map((b) => b.id))].sort();

test('every site is applied, in order, and the city itself is not touched', () => {
  const world = city(), before = new Map(world.cells);
  const walk = walkingWorld(world, [opens('a', 10), opens('b', 50), opens('c', 90)]);
  assert.deepEqual(ids(walk), ['a-left', 'a-right', 'b-left', 'b-right', 'c-left', 'c-right']);
  assert.deepEqual(ids(world), ['a', 'b', 'c']);
  assert.deepEqual(world.cells, before);
  assert.deepEqual([10, 50, 90, 200].map((x) => walk.walkableGround(x, 0)), [13, 53, 93, undefined]);
});

test('no step keeps its own cell maps: they all share the last one\'s', () => {
  const world = city(), steps = [];
  const seen = (site) => (grid) => { const next = site(grid); steps.push(next); return next; };
  const walk = walkingWorld(world, [seen(opens('a', 10)), seen((grid) => grid), seen(opens('b', 50)), seen(opens('c', 90))]);
  assert.equal(steps.at(-1), walk);
  for (const step of steps) { assert.equal(step.cells, walk.cells); assert.equal(step.cellBoxes, walk.cellBoxes); }
  assert.notEqual(world.cells, walk.cells);
});

test('the cells are copied once for the whole row, by the first site that changes them', () => {
  const world = city(), given = [];
  const seen = (site) => (grid) => { given.push(grid.cells); return site(grid); };
  walkingWorld(world, [seen((grid) => grid), seen(opens('a', 10)), seen(opens('b', 50)), seen(opens('c', 90))]);
  assert.deepEqual(given.map((cells) => cells === world.cells), [true, true, false, false]);
  assert.equal(given[2], given[3]);
  // (a site that is used alone leaves the world that it is given as it is)
  const alone = opens('a', 10)(world);
  assert.notEqual(alone.cells, world.cells);
  assert.deepEqual(ids(world), ['a', 'b', 'c']);
});

test('a second pass moves into the grid the game already holds', () => {
  const walk = walkingWorld(city(), [opens('a', 10)]), { cells, cellBoxes } = walk;
  const full = city(), steps = [];
  const again = walkingWorld(full, [opens('a', 10), opens('c', 90)].map((site) => (grid) => { const next = site(grid); steps.push(next); return next; }), walk);
  assert.equal(again, walk);
  assert.equal(walk.cells, cells);
  assert.equal(walk.cellBoxes, cellBoxes);
  assert.deepEqual(ids(walk), ['a-left', 'a-right', 'b', 'c-left', 'c-right']);
  assert.deepEqual([10, 90].map((x) => walk.walkableGround(x, 0)), [13, 93]);
  for (const step of steps) assert.equal(step.cells, cells);
  assert.deepEqual(ids(full), ['a', 'b', 'c']);
});

test('no site applies: the walk is the city', () => {
  const world = city();
  assert.equal(walkingWorld(world, [opens('nowhere', 0)]), world);
});
