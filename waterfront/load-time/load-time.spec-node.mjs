// The load gate's policy (waterfront/load-time/) and the quality levels.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { assetKey, distanceTo, inReach, makeClassifier } from './policy.mjs';
import { LEVELS, qualityLevel } from './quality.js';

const policy = JSON.parse(readFileSync(new URL('./policy.json', import.meta.url), 'utf8'));
const { classify, placesFor } = makeClassifier(policy, { base: 'http://127.0.0.1:4173/' });
const city = (p) => `http://127.0.0.1:4173/city-assets/${p}`;

test('keys: the built copy, the dev server and vite build assets', () => {
  assert.equal(assetKey(city('models/ferry-building.glb')), 'models/ferry-building.glb');
  assert.equal(assetKey('http://127.0.0.1:5173/models/ferry-building.glb'), 'models/ferry-building.glb');
  assert.equal(assetKey('http://127.0.0.1:5173/waterfront/marina-houses/hero/601-marina.glb'), 'waterfront/marina-houses/hero/601-marina.glb');
  assert.equal(assetKey('http://127.0.0.1:4173/assets/601-marina-jHq14nI5.glb'), 'asset:601-marina.glb');
});

test('the start sequence never waits on a held file: what it awaits is let through at once', () => {
  // Each of these is awaited before the menu is playable (main.js, vehicle.js, promenade/view.js,
  // city.js); holding one stops the start (found with ?noStall=1 on the built copy, 2026-11-30).
  for (const p of ['tiles/sf/world.colliders.bin', 'tiles/sf/t-1_-1.glb', 'models/waterfront-fleet/sedan.lod2.glb', 'models/waterfront-fleet/service-van.glb', 'models/humanoid-crowd.glb',
    'models/humanoid-vat-adult-lod0.bin', 'models/pigeon.glb', 'models/crowd/Male_Adult_10.glb', 'models/street/signal-kit.glb']) {
    assert.equal(classify(city(p)), 'start', p);
  }
  assert.equal(classify('http://127.0.0.1:4173/assets/cab-cross-open-B4Jq80Up.glb'), 'start');
  assert.equal(classify('http://127.0.0.1:4173/assets/walking-dog-Dh24DXR8.glb'), 'start');
  assert.equal(classify('http://127.0.0.1:4173/assets/urban_street_01_1k-CcmYSV_w.hdr'), 'start');
  assert.equal(classify(city('tiles/sf/roads.json')), 'start', 'JSON is never held');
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

test('quality levels: the flag, then the saved choice, else High', () => {
  assert.deepEqual(LEVELS, ['low', 'medium', 'high']);
  assert.equal(qualityLevel('?quality=low'), 'low');
  assert.equal(qualityLevel('?quality=medium'), 'medium');
  assert.equal(qualityLevel('?quality=ultra'), 'high');
  assert.equal(qualityLevel('?quality=cinema'), 'high', 'cinematic is High for loading (the look adds the finish)');
  assert.equal(qualityLevel(''), 'high');
});

test('the street fleet starts on its far tier: the near and middle tier files wait for the menu', () => {
  for (const p of ['models/waterfront-fleet/sedan.lod0.glb', 'models/waterfront-fleet/sedan.glb', 'models/waterfront-fleet/cargo-van-rack.glb', 'models/waterfront-fleet/riptide-spider.lod0.glb']) {
    assert.equal(classify(city(p)), 'ready', p);
  }
  for (const p of ['models/waterfront-fleet/cargo-van-rack.lod2.glb', 'models/waterfront-fleet/surf-wagon.glb']) assert.equal(classify(city(p)), 'start', p);
});

test('after the menu: the spawn landmark comes first, the fleet next, far landmarks last', () => {
  const rules = makeClassifier(policy, { base: 'http://127.0.0.1:4173/' });
  const at = (p) => distanceTo(rules.placesFor(p), { x: -125, y: 6, z: 17 });
  assert.ok(at('models/ferry-building.glb') < at('models/waterfront-fleet/sedan.lod0.glb'));
  assert.ok(at('models/waterfront-fleet/sedan.lod0.glb') < at('models/de-young.glb'));
  assert.ok(Number.isFinite(at('models/golden-gate-span.glb')), 'every landmark of content/landmarks.json has a place');
});
