import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { createSmallPictures, packPictures, readPictures } from './small-pictures.mjs';
import { createNearFirst } from './near-first.mjs';
import { makeClassifier } from './policy.mjs';
import { imageSizeFromBytes } from '../air-perf/texture-gate.js';
import { SAME_COPY, SINGLE_PICTURES, SMALL_PICTURES, pictureKey, singlePictures, smallPictures } from '../../scripts/assets/small-pictures.mjs';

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

test('a picture that only a few starts wear has a copy of its own, which only a slow line brings', async () => {
  let slow = true, wholes = 0;
  const asked = [], singles = { 'deck.webp': 'small-deck.webp', 'sheds.webp': 'small-sheds.webp', 'clubs.webp': 'small-clubs.webp' };
  const small = createSmallPictures({ keys: ['road.webp'], load: async () => pack(), singles, slow: () => slow, loadSingle: async (url, key) => {
    asked.push(url);
    assert.equal(url, `small-${key}`, 'the key tells where the picture is used: the loading photo waits only for what the camera sees');
    if (url === 'small-sheds.webp') throw new Error('offline');
    return new Blob([bytes(4)]);
  } });
  assert.deepEqual([small.has('deck.webp'), small.has('sheds.webp'), small.has('roof.webp')], [true, true, false]);
  assert.deepEqual(asked, [], 'a question loads nothing');
  // the answer holds while the picture is on its way: else the loading picture would no longer wait for it, or wait for a picture that nobody hurries
  slow = false;
  assert.deepEqual([small.has('deck.webp'), small.has('clubs.webp')], [true, false]);
  slow = true;
  assert.equal(small.has('clubs.webp'), false);
  const whole = async () => { wholes++; return new Blob([bytes(7, 7)]); };
  const [a, b] = await Promise.all([small.get('deck.webp', whole), small.get('deck.webp', whole)]);
  assert.deepEqual([a === b, asked, wholes, await read(a)], [true, ['small-deck.webp'], 0, [4]]);
  assert.deepEqual(await read(await a.full()), [7, 7]);
  assert.equal(await a.full(), await b.full());
  assert.deepEqual([wholes, small.has('deck.webp')], [1, false], 'who comes later gets the whole picture at once');
  // one copy that does not come: that picture comes whole, the others keep their copies
  await assert.rejects(small.get('sheds.webp', whole), /offline/);
  assert.deepEqual([small.has('sheds.webp'), small.has('road.webp')], [false, true]);
});

test('slow is a line below 40 megabits a second, and one that nobody knows yet counts as quick', () => {
  const policy = JSON.parse(readFileSync(new URL('./policy.json', import.meta.url), 'utf8')), rules = makeClassifier(policy);
  let rate = 0;
  const street = createNearFirst({ policy, rules, viewer: () => null, rate: () => rate });
  assert.deepEqual([0, 1.5e6, 4.9e6, 5e6, Infinity].map((bytesASecond) => { rate = bytesASecond; return street.slow; }), [false, true, true, false, false]);
  // the gate lets a copy through at once, and holds the picture itself
  assert.deepEqual(['small-clubs-dock-1a2b3c4d.webp', 'clubs-dock-Bc0ycXlN.webp'].map((name) => rules.classify('http://127.0.0.1/assets/' + name) === 'start'), [true, false]);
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
  assert.match(gate, /loadSingle: \(url, key\) => street\.track\(fetch\(url, [^]*?\}\), true, key\),/);
});

// (North Beach with 12 megabits a second, pressed at once: its photo went 1.5 seconds later than in the version before. 2026-12-30, issue 421, test 32)
test('the large pictures of the waterfront have a copy each, and no other file has the name of one', () => {
  const waterfront = new URL('../', import.meta.url), copies = new Set([...Object.keys(SMALL_PICTURES), ...Object.keys(SINGLE_PICTURES)].map(pictureKey));
  assert.equal(copies.size, Object.keys(SMALL_PICTURES).length + Object.keys(SINGLE_PICTURES).length, 'none twice');
  let seen = 0;
  for (const file of ['deck-surfaces/index.js', 'hyde-pier/clubs.js', 'hyde-pier/visitor.js', 'hyde-pier/pier.js', 'hyde-pier/turnaround.js', 'hyde-pier/vegetation.js', 'pier45/sheds.js']) {
    for (const [, name] of readFileSync(new URL(file, waterfront), 'utf8').matchAll(/new URL\('(\.\/[\w-]+\.webp)',\s*import\.meta\.url\)/g)) {
      const picture = new URL(name, new URL(file, waterfront));
      if (statSync(picture).size < 90e3) continue;
      seen++;
      assert.ok(copies.has(pictureKey(picture.pathname)), `${file}: ${name} has no small copy (scripts/assets/small-pictures.mjs)`);
    }
  }
  assert.ok(seen >= 15, 'the pictures were not found: ' + seen);
  // (in the release a file is known by its name alone: policy.mjs assetKey)
  const names = readdirSync(waterfront, { recursive: true }).filter((name) => /\.(webp|png)$/.test(name)).map((name) => 'asset:' + name.split(/[\\/]/).pop());
  for (const key of copies) if (key.startsWith('asset:')) assert.equal(names.filter((name) => name === key).length, 1, key + ': two files with this name');
  assert.deepEqual(names.filter((name) => /^asset:small-/.test(name)), [], 'these names belong to the copies');
});

test('every copy fits its picture as it is now, and all of them together are small', async () => {
  const all = new Map((await smallPictures()).map(([key, copy]) => [key, copy])); // (throws, and names the script to run, when a copy is out of date)
  assert.ok(packPictures([...all]).length < 700_000);
  const singles = new Map(await singlePictures());
  for (const [source, how] of Object.entries({ ...SMALL_PICTURES, ...SINGLE_PICTURES })) if (how) {
    const key = pictureKey(source), size = imageSizeFromBytes(all.get(key) ?? singles.get(key));
    assert.equal(Math.max(...size), how[0], source);
  }
  for (const [key, copy] of singles) assert.ok(copy.length < 60_000, `${key}: ${copy.length} bytes`);
});
