import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { openColliderPack } from '../../src/sim/pack.ts';
import { levelTile } from '../road-level/index.mjs';
import { BEAT_MS, LEVEL_BEATS, LISTS_A_BEAT, createHeightRest } from './rest-heights.mjs';

test('the whole city was asked for once: after half a minute only the ground in use is a list', () => {
  const { tiles } = openColliderPack(new Uint8Array(readFileSync(new URL('../../public/tiles/sf/world.colliders.bin', import.meta.url))));
  const near = tiles.find(t => t.tileId === 't-3_-2').ground, level = levelTile(tiles.find(t => t.tileId === 't-14_9')).ground;
  const timers = [];
  let ready = false;
  const { beat, info } = createHeightRest({ ready: () => ready, every: (f, ms) => timers.push([f, ms]) });
  assert.deepEqual(timers, [[beat, BEAT_MS]]);
  let sum = 0;
  for (const t of tiles) sum += t.ground.heights[0];
  sum += level.heights[0];
  beat();
  assert.equal(info().beats, 0); // (the city is still being put together)
  ready = true;
  const inUse = near.heights;
  for (let i = 0; i * BEAT_MS < 30000; i++) { assert.equal(near.heights, inUse); beat(); }
  assert.equal(info().let, tiles.length - 1);
  assert.ok(info().levels >= 1, 'the level tile is let go');
  assert.ok(tiles.length / LISTS_A_BEAT < 12 && LEVEL_BEATS * BEAT_MS >= 10000);
  assert.equal(level.level.heights, null);
  let again = level.heights[0];
  for (const t of tiles) again += t.ground.heights[0];
  assert.ok(Math.abs(again - sum) < 1e-6);
});

test('the ground round the player stays, and the next level street is laid before the car is on it, one tile a beat', () => {
  const pack = openColliderPack(new Uint8Array(readFileSync(new URL('../../public/tiles/sf/world.colliders.bin', import.meta.url))));
  const tiles = pack.tiles.map(t => levelTile(t)), levels = tiles.filter(t => t.ground.level === null), at = { x: 0, z: 0 };
  assert.ok(levels.length > 150);
  const { beat } = createHeightRest({ tiles, at: () => at, every() {} }), awake = () => levels.filter(t => t.ground.level?.heights);
  const middle = levels[90].ground;
  Object.assign(at, { x: middle.x0 + 250, z: middle.z0 + 250 });
  beat();
  assert.deepEqual(awake(), [levels[90]], 'the one below the car first, and one a beat');
  const { heights } = middle;
  for (let i = 0; i < 40; i++) beat();
  const round = awake();
  assert.equal(middle.heights, heights, 'it never went');
  assert.ok(round.length > 2 && round.length <= 16, round.length + ' round the car');
  assert.ok(round.every(({ ground: g }) => Math.abs(g.x0 - middle.x0) <= 1000 && Math.abs(g.z0 - middle.z0) <= 1000));
  Object.assign(at, { x: 90000, z: 0 });
  for (let i = 0; i < 20; i++) beat();
  assert.equal(awake().length, 0, 'and when the player is far away they go');
});

test('?heightRest=0 keeps every list', () => {
  let n = 0;
  createHeightRest({ off: true, every: () => n++ });
  assert.equal(n, 0);
});
