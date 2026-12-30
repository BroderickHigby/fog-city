import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { createSmallPictures, packPictures, readPictures } from './small-pictures.mjs';
import { imageSizeFromBytes } from '../air-perf/texture-gate.js';
import { SAME_COPY, SMALL_PICTURES, pictureKey, smallPictures } from '../../scripts/assets/small-pictures.mjs';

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

// (on a phone the street trees stood bare, the lawns were pale and every house was plain paint when the photo went: their pictures came last of all
// files. 2026-12-29 and 30)
test('every device wears the copies at once: of walls and windows, leaves and bark, and all that the ground is drawn with', () => {
  const copies = new Set([...Object.keys(SMALL_PICTURES), ...Object.keys(SAME_COPY)].map(pictureKey));
  const text = (file) => readFileSync(new URL(file, import.meta.url), 'utf8');
  // every kind of leaf and bark along the streets
  const worn = [...text('../street-canopy/tree-crowns.js').match(/const WORN = Object\.freeze\(\{([^}]*)\}/)[1].matchAll(/'([\w-]+)'/g)].flatMap(([, name]) => [name, name + '-normal']);
  assert.ok(worn.length >= 14);
  for (const name of worn) assert.ok(copies.has(`textures/vegetation/${name}.webp`), name);
  // the walls and the windows of all houses, at Low (a phone) and above
  const kit = JSON.parse(text('../../public/textures/facades/facade-kit.json')), windows = text('../../src/render/window-atlas.ts');
  const house = [kit.low.albedo, kit.low.detail, kit.rooms.day, kit.rooms.night, ...[...windows.matchAll(/const WINDOW_ATLAS_FILES(?:_LOW)? = \[([^\]]*)\]/g)].flatMap(([, names]) => [...names.matchAll(/"([^"]+)"/g)].map(([, name]) => name))];
  assert.equal(house.length, 9);
  for (const name of house) assert.ok(copies.has('textures/facades/' + name), name);
  // all that the ground of every street tile is drawn with, also where nobody sees the difference, the bricks of Market Street's sidewalks, and the sand
  const ground = ['../roadside.js', '../city/cover-scans.js', '../landscape/fort-point-cover.js', '../fishermans-wharf/shore.js', '../golden-gate-set/ground.js', '../landscape/sand-detail.js']
    .flatMap((file) => [...text(file).matchAll(/new URL\('[^']*?([\w-]+\.(?:webp|png))',\s*import\.meta\.url\)/g)].map(([, name]) => 'asset:' + name));
  assert.ok(ground.length >= 7, ground.join());
  for (const key of ground) assert.ok(copies.has(key), key);
  // (the photo waits for the file that has them)
  const gate = text('./index.js');
  assert.match(gate, /on: \(\) => ON && Boolean\(globalThis\.__fcFullLater\),/, 'a phone too');
  assert.match(gate, /load: \(\) => street\.track\(/);
});

test('every copy fits its picture as it is now, and all of them together are small', async () => {
  const all = new Map((await smallPictures()).map(([key, copy]) => [key, copy])); // (throws, and names the script to run, when a copy is out of date)
  assert.ok(packPictures([...all]).length < 700_000);
  for (const [source, how] of Object.entries(SMALL_PICTURES)) if (how) {
    const size = imageSizeFromBytes(all.get(pictureKey(source)));
    assert.equal(Math.max(...size), how[0], source);
  }
});
