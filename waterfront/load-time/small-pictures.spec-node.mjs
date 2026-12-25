import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSmallPictures, packPictures, readPictures } from './small-pictures.mjs';
import { imageSizeFromBytes } from '../air-perf/texture-gate.js';
import { SMALL_PICTURES, pictureKey, smallPictures } from '../../scripts/assets/small-pictures.mjs';

const bytes = (...list) => new Uint8Array(list), read = async (blob) => [...new Uint8Array(await blob.arrayBuffer())];
const pack = () => packPictures([['road.webp', bytes(1, 2, 3)], ['mask.png', bytes(9), true], ['road-1k.webp', bytes(1, 2, 3)]]).buffer;

test('one file holds all copies, and each comes out as it went in', async () => {
  const back = readPictures(pack());
  assert.deepEqual([...back.keys()], ['road.webp', 'mask.png', 'road-1k.webp']);
  assert.deepEqual(await Promise.all([...back.values()].map(({ blob }) => read(blob))), [[1, 2, 3], [9], [1, 2, 3]]);
  assert.deepEqual([...back.values()].map(({ blob, whole }) => [blob.type, whole]), [['image/webp', false], ['image/png', true], ['image/webp', false]]);
  const same = bytes(5, 5, 5, 5);
  assert.ok(packPictures([['a', same], ['b', same]]).length < packPictures([['a', same], ['b', same.slice()]]).length, 'one picture under two names is stored once');
});

test('the file is asked for once, with the first picture, and a whole picture once for all who wear its copy', async () => {
  let loads = 0, wholes = 0;
  const small = createSmallPictures({ keys: ['road.webp', 'mask.png'], load: async () => { loads++; return pack(); } });
  assert.deepEqual([small.has('road.webp'), small.has('roof.webp'), loads], [true, false, 0]);
  const whole = async () => { wholes++; return new Blob([bytes(7, 7)]); };
  const [a, b] = await Promise.all([small.get('road.webp', whole), small.get('road.webp', whole)]);
  assert.deepEqual([a === b, loads, wholes], [true, 1, 0]);
  assert.deepEqual(await read(await a.full()), [7, 7]);
  assert.equal(await a.full(), await b.full());
  assert.equal(wholes, 1);
  assert.equal(small.has('road.webp'), false, 'who comes later gets the whole picture at once');
  assert.equal((await small.get('mask.png', whole)).full, undefined, 'this one is whole already');
  assert.equal(small.has('mask.png'), true);
});

test('without the file the whole pictures are used, as before', async () => {
  const small = createSmallPictures({ keys: ['road.webp'], load: async () => { throw new Error('offline'); } });
  await assert.rejects(small.get('road.webp', async () => new Blob()), /offline/);
  assert.equal(small.has('road.webp'), false);
  assert.equal(createSmallPictures({ keys: ['road.webp'], load: pack, on: () => false }).has('road.webp'), false);
  assert.equal(createSmallPictures({ load: pack }).has('road.webp'), false, 'a build without the file');
});

test('every copy fits its picture as it is now, and all of them together are small', async () => {
  const all = new Map((await smallPictures()).map(([key, copy]) => [key, copy])); // (throws, and names the script to run, when a copy is out of date)
  assert.ok(packPictures([...all]).length < 700_000);
  for (const [source, how] of Object.entries(SMALL_PICTURES)) if (how) {
    const size = imageSizeFromBytes(all.get(pictureKey(source)));
    assert.equal(Math.max(...size), how[0], source);
  }
});
