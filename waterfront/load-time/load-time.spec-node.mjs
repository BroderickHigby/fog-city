// The load gate's policy (waterfront/load-time/) and the quality levels.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import { assetKey, distanceTo, inReach, makeClassifier } from './policy.mjs';
import { LEVELS, qualityLevel, qualitySource } from './quality.js';
import { PLAYER_CARS } from '../player-car.mjs';

const policy = JSON.parse(readFileSync(new URL('./policy.json', import.meta.url), 'utf8'));
const { classify, placesFor } = makeClassifier(policy, { base: 'http://127.0.0.1:4173/' });
const city = (p) => `http://127.0.0.1:4173/city-assets/${p}`;

test('cab geometry loads at startup and full detail gets the first turn once playable', () => {
  const root = 'http://127.0.0.1:4173/releases/waterfront/assets/';
  assert.equal(classify(root + 'cab-grid-6855b889.glb'), 'start');
  assert.equal(classify(root + 'grid-fleet-2152bbb3.glb'), 'start');
  const url = root + 'taxi-whl_color-bc0408b7.webp';
  assert.equal(classify(url), 'ready');
  assert.equal(distanceTo(placesFor(assetKey(url)), null), 0);
});

test('the car the player drives is never held: the start waits for it (../player-car.mjs)', () => {
  // The built game names each car's file by its id, the taxi's cab-*. One that is held stops the start for a minute.
  for (const car of PLAYER_CARS) {
    const file = car === 'taxi' ? 'cab-cross-open-web' : car;
    assert.equal(classify(`http://127.0.0.1:4173/assets/${file}-B4Jq80Up.glb`), 'start', car);
    assert.equal(classify(`http://127.0.0.1:5173/waterfront/assets/cab/${file}.glb`), 'start', car);
  }
});

test('keys: the built copy, the dev server and vite build assets', () => {
  assert.equal(assetKey(city('models/ferry-building.glb')), 'models/ferry-building.glb');
  assert.equal(assetKey('http://127.0.0.1:5173/models/ferry-building.glb'), 'models/ferry-building.glb');
  assert.equal(assetKey('http://127.0.0.1:5173/waterfront/marina-houses/hero/601-marina.glb'), 'waterfront/marina-houses/hero/601-marina.glb');
  assert.equal(assetKey('http://127.0.0.1:4173/assets/601-marina-jHq14nI5.glb'), 'asset:601-marina.glb');
});

test('the start sequence never waits on a held file: what it awaits is let through at once', () => {
  // Each of these is awaited before the menu is playable (main.js, vehicle.js, promenade/view.js,
  // city.js); holding one stops the start (found with ?noStall=1 on the built copy, 2026-11-30).
  for (const p of ['tiles/sf/world.colliders.bin', 'tiles/sf/t-1_-1.glb', 'models/waterfront-fleet/sedan.lod2.glb', 'models/waterfront-fleet/cargo-van.lod2.glb', 'models/humanoid-crowd.glb',
    'models/humanoid-vat-adult-lod0.bin', 'models/pigeon.glb']) {
    assert.equal(classify(city(p)), 'start', p);
  }
  assert.equal(classify('http://127.0.0.1:4173/assets/ferry-preview-CQ9XdEQ2.glb'), 'start');
  assert.equal(classify('http://127.0.0.1:5173/waterfront/south-waterfront/ferry-preview.glb'), 'start');
  assert.equal(classify('http://127.0.0.1:4173/assets/cab-cross-open-B4Jq80Up.glb'), 'start');
  assert.equal(classify('http://127.0.0.1:4173/assets/walking-dog-Dh24DXR8.glb'), 'start');
  assert.equal(classify('http://127.0.0.1:4173/assets/foschia-driver-Dh24DXR8.glb'), 'start');
  assert.equal(classify('http://127.0.0.1:4173/assets/reflection-nPYQad1B.webp'), 'start');
  assert.equal(classify('http://127.0.0.1:5173/waterfront/phone-race/looks/reflection.webp'), 'start');
  assert.equal(classify(city('tiles/sf/roads.json')), 'start', 'plain data is not held');
  assert.equal(classify('data:model/gltf-buffer;base64,AAAA%'), 'start');
});

test('what the near street does not need waits like a model, plain data too', () => {
  assert.equal(classify(city('models/anim/mixamo-crowd.json')), 'ready');
  // The still driver sits at the wheel until the one who moves is in: that one comes first of all that waits.
  const bodies = ['models/crowd/driver.glb', 'models/waterfront-fleet/sedan.lod0.glb', 'models/crowd/Male_Adult_10.glb'];
  for (const p of bodies) {
    assert.equal(classify(city(p)), 'ready', p);
    assert.ok(existsSync(new URL('../../public/' + p, import.meta.url)), p + ' is missing');
  }
  assert.deepEqual(bodies.map((p) => distanceTo(placesFor(p), { x: 0, y: 2, z: 0 })), [0, 250, 260]);
  for (const pattern of policy.rest) {
    const folder = pattern.slice(1, pattern.lastIndexOf('/') + 1);
    assert.ok(readdirSync(new URL('../../public/' + folder, import.meta.url)).some((name) => new RegExp(pattern).test(folder + name)), pattern + ' names no file');
  }
});

test('landmarks seen from far come right after the menu; small local models wait for the viewer', () => {
  assert.equal(classify(city('models/ferry-building.glb')), 'ready');
  assert.equal(classify(city('models/de-young.glb')), 'ready');
  const near = Object.entries(policy.places).find(([, e]) => e.r);
  assert.ok(near, 'the policy has district-loaded files');
  const [key, place] = near;
  assert.equal(classify(key.startsWith('waterfront/') ? `http://127.0.0.1:5173/${key}` : city(key)), 'near');
  const [x, z] = place.p[0];
  assert.equal(inReach(placesFor(key), { x: x + place.r - 1, y: 2, z }), true);
  assert.equal(inReach(placesFor(key), { x: x + place.r + 50, y: 2, z }), false);
  assert.equal(inReach(placesFor(key), { x: x + place.r + 50, y: 200, z }), true, 'from the air it comes sooner');
  for (const e of Object.values(policy.places)) assert.ok(e.r >= 400 && e.r <= 1500 && e.p.length > 0);
});

test('every line of the list of places has its file', () => {
  // (twelve signs were made again as .webp, their lines still said .jpg: they came after the whole city)
  const there = (key) => [key, 'public/' + key].some((file) => existsSync(new URL('../../' + file, import.meta.url)));
  assert.deepEqual(Object.keys({ ...policy.places, ...policy.seen }).filter((key) => !there(key)), [], 'run scripts/qa/waterfront/load-policy.mjs --add --write');
});

test('quality levels: the flag, then the saved choice, else High', () => {
  assert.deepEqual(LEVELS, ['low', 'medium', 'high']);
  assert.equal(qualityLevel('?quality=low'), 'low');
  assert.equal(qualityLevel('?quality=medium'), 'medium');
  assert.equal(qualityLevel('?quality=ultra'), 'high');
  assert.equal(qualityLevel('?quality=cinema'), 'high', 'cinematic is High for loading (the look adds the finish)');
  assert.equal(qualityLevel(''), 'high');
});

test('the street fleet starts on its far tier: the near and middle tier files wait for the menu', () => {
  for (const p of ['models/waterfront-fleet/sedan.lod0.glb', 'models/waterfront-fleet/sedan.glb', 'models/waterfront-fleet/cargo-van-rack.glb', 'models/waterfront-fleet/riptide-spider.lod0.glb',
    // (one file each, and no street starts on it: family-models.js starterFamily)
    'models/waterfront-fleet/surf-wagon.glb', 'models/waterfront-fleet/service-van.glb']) {
    assert.equal(classify(city(p)), 'ready', p);
  }
  assert.equal(classify(city('models/waterfront-fleet/cargo-van-rack.lod2.glb')), 'start');
});

test('after the menu: the spawn landmark comes first, the fleet next, far landmarks last', () => {
  const rules = makeClassifier(policy, { base: 'http://127.0.0.1:4173/' });
  const at = (p) => distanceTo(rules.placesFor(p), { x: -125, y: 6, z: 17 });
  assert.ok(at('models/ferry-building.glb') < at('models/waterfront-fleet/sedan.lod0.glb'));
  assert.ok(at('models/waterfront-fleet/sedan.lod0.glb') < at('models/de-young.glb'));
  assert.ok(Number.isFinite(at('models/golden-gate-span.glb')), 'every landmark of content/landmarks.json has a place');
});

test('the gate holds only heavy files it can name: page-made URLs, scripts, audio and unknown files are never district-held', () => {
  for (const url of ['blob:http://127.0.0.1:4173/0c1f-22', 'data:image/png;base64,AAAA', city('audio/engine-loop.ogg'), 'http://127.0.0.1:4173/assets/index-B4Jq80Up.js', city('tiles/sf/boundary.json')]) {
    assert.equal(classify(url), 'start', url);
  }
  // (a heavy file the policy has never seen waits for the menu, not for a district)
  assert.equal(classify(city('models/not-in-the-policy.glb')), 'ready');
  assert.equal(placesFor('models/not-in-the-policy.glb'), null);
  assert.equal(distanceTo(null, { x: 0, y: 0, z: 0 }), Infinity);
});

test('district loading follows the policy: a kit file is never held for a district, and a hashed build name finds its place only when one file has that name', () => {
  const p = { start: ['^tiles/'], places: { 'models/pier/shed.glb': { r: 500, p: [[100, 0]] }, 'models/street/bench.glb': { r: 500, p: [[100, 0]] },
    'a/sign.glb': { r: 600, p: [[0, 0]] }, 'b/sign.glb': { r: 600, p: [[900, 0]] } }, seen: { 'models/tower.glb': [[0, 0], [300, 400]] }, soon: { '^models/fleet/.*\\.lod0\\.glb$': 250 } };
  const r = makeClassifier(p, { base: 'http://h/' });
  assert.equal(r.classify('http://h/city-assets/models/pier/shed.glb'), 'near');
  assert.equal(r.classify('http://h/city-assets/models/street/bench.glb'), 'ready', 'a street kit loads by its own layer');
  assert.equal(r.classify('http://h/city-assets/tiles/sf/t-1_-1.glb'), 'start');
  assert.equal(r.classify('http://h/assets/shed-B4Jq80Up.glb'), 'near', 'the built name of a district file');
  assert.equal(r.classify('http://h/assets/sign-B4Jq80Up.glb'), 'ready', 'two files share the name: not held for either place');
  // (a landmark seen from far has places but no radius: fetched after the menu, nearest first)
  assert.equal(r.classify('http://h/city-assets/models/tower.glb'), 'ready');
  assert.equal(distanceTo(r.placesFor('models/tower.glb'), { x: 300, y: 0, z: 0 }), 300);
  assert.equal(distanceTo(r.placesFor('models/tower.glb'), { x: 300, y: 0, z: 390 }), 10);
  assert.equal(distanceTo(r.placesFor('models/fleet/sedan.lod0.glb'), { x: 9000, y: 0, z: 9000 }), 250, 'a file with no one place stands a set distance away');
  // with ?hold= only the named files are held; the rest start at once
  const only = makeClassifier(p, { base: 'http://h/', holdOnly: /pier/ });
  assert.equal(only.classify('http://h/city-assets/models/pier/shed.glb'), 'near');
  assert.equal(only.classify('http://h/city-assets/models/tower.glb'), 'start');
});

test('the saved menu choice beats the GPU class and the frame-rate watch; the address flag beats the saved choice', () => {
  const store = new Map([['fogcity.quality', 'low'], ['fogcity.quality.auto', 'medium']]);
  globalThis.window = {}; globalThis.localStorage = { getItem: (k) => store.get(k) ?? null };
  try {
    assert.equal(qualityLevel('', 'NVIDIA GeForce RTX 4070'), 'low');
    assert.equal(qualitySource(''), 'saved');
    assert.equal(qualityLevel('?quality=high', 'NVIDIA GeForce RTX 4070'), 'high');
    assert.equal(qualitySource('?quality=high'), 'flag');
    assert.equal(qualitySource('?quality=cinema'), 'flag');
    store.set('fogcity.quality', 'ultra'); // (a value from another build: ignored)
    assert.equal(qualityLevel('', 'NVIDIA GeForce RTX 4070'), 'medium', 'then the watch\'s lowered level');
    assert.equal(qualitySource('?quality=ultra'), 'auto');
    globalThis.localStorage = { getItem: () => { throw new Error('blocked'); } }; // (storage refused: the game still starts)
    assert.equal(qualityLevel('', 'NVIDIA GeForce RTX 4070'), 'high');
  } finally { delete globalThis.window; delete globalThis.localStorage; }
});

test('EV mids wait for playability except the vehicle selected by a cab link', () => {
  for (const id of ['bay-fastback', 'bay-crossover']) {
    const path = 'models/waterfront-fleet/' + id + '.glb';
    assert.equal(classify(city(path)), 'ready');
    const direct = makeClassifier(policy, { base: city('?cab=' + id) });
    assert.equal(direct.classify(city(path)), 'start');
    assert.equal(direct.classify('/' + path), 'start');
    assert.equal(direct.classify(city('models/waterfront-fleet/sedan.glb')), 'ready');
  }
});
