import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createStartingBlock } from './starting-block.js';

const tile = (ix, iz) => ({
  id: `t${ix}_${iz}`, ix, iz, glb: `t${ix}_${iz}.glb`, collider: `t${ix}_${iz}.collider.json`,
});
const tiles = [tile(-1, 1), tile(-2, 1), tile(-2, 2), tile(0, 0), tile(1, 2)];

test('spawn fetches exactly one mesh and its available terrain neighbours, which the city consumes once', async () => {
  const doc = { tiles, tileSizeM: 500 };
  const files = [];
  const read = path => {
    const value = { path };
    files.push(value);
    return Promise.resolve(value);
  };
  const block = createStartingBlock({ readManifest: async () => doc, readCollider: read, readModel: read });
  block.warm({ x: -0.5, z: 501 });
  block.warm({ x: 720, z: 1200 });
  await block.manifest;
  const expected = [tiles[0].glb, ...tiles.slice(0, 4).map(t => t.collider)];
  assert.deepEqual(files.map(f => f.path), expected);
  assert.equal(await block.model(expected[0]), files[0]);
  for (let i = 1; i < expected.length; i++) assert.equal(await block.collider(expected[i]), files[i]);
  assert.equal(files.length, expected.length);
  assert.notEqual(await block.model(expected[0]), files[0]); // a future visit uses the streamer's normal reload
  assert.equal(files.length, expected.length + 1);
});

test('an early failed fetch can retry on demand and an open-water start issues no mesh request', async () => {
  let attempts = 0;
  const failure = Error('transient fetch failure');
  const block = createStartingBlock({
    readManifest: async () => ({ tiles }), readCollider: async path => path,
    readModel: async path => {
      if (++attempts === 1) throw failure;
      return path;
    },
  });
  block.warm({ x: -1, z: 501 });
  await block.manifest;
  await Promise.resolve();
  assert.equal(await block.model(tiles[0].glb), tiles[0].glb);
  assert.equal(attempts, 2);
  const unused = createStartingBlock({
    readManifest: async () => ({ tiles }), readCollider: assert.fail, readModel: assert.fail,
  });
  unused.warm({ x: 5e3, z: 5e3 });
  await unused.manifest;
});
