import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { DataTexture, Group, TextureLoader } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { saveCrowdMemory } from '../../src/render/crowd-avatar-compact.ts';
import { castGroup } from './activities.mjs';
import { createNearBodies, outfitOf, parkPrint, sweepOutfits } from './near-bodies.js';
import { placeGroups } from './places.mjs';
import { solvePose } from './rig.mjs';

const cast = placeGroups().flatMap(castGroup).filter(m => m.kind === 'adult' && !parkPrint(m));

/** Real files, only the browser's image decoder and fetch replaced. */
function files(t) {
  const prior = globalThis.self, asked = [];
  globalThis.self = globalThis;
  t.after(() => { if (prior === undefined) delete globalThis.self; else globalThis.self = prior; });
  t.mock.method(TextureLoader.prototype, 'load', (_, done) => {
    const map = new DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    queueMicrotask(() => done(map));
    return map;
  });
  t.mock.method(GLTFLoader.prototype, 'loadAsync', function (url) {
    const file = url.split('/city-assets/')[1];
    asked.push(file);
    return this.parseAsync(Uint8Array.from(readFileSync(new URL('../../public/' + file, import.meta.url))).buffer, '');
  });
  return asked;
}
const until = async done => { for (let i = 0; i < 400 && !done(); i++) await new Promise(resolve => setImmediate(resolve)); };
const entry = m => ({ m: { ...m, look: { print: null } } });

test('two places share one copy of an outfit, which a phone lets go once nobody wears or wants it', async t => {
  const asked = files(t);
  t.after(() => saveCrowdMemory());
  saveCrowdMemory({ keepS: 20 });
  const park = createNearBodies(new Group()), fans = createNearBodies(new Group());
  const a = entry(cast[0]), other = entry(cast.find(m => outfitOf(m) !== outfitOf(cast[0]))), file = outfitOf(a.m);
  park.choose([a]); fans.choose([a]); park.choose([other]);
  assert.deepEqual(asked.sort(), [file, outfitOf(other.m)].sort(), 'one request for each outfit');
  await until(() => park.choose([a]).size && park.choose([other]).size);
  const now = performance.now();
  /** The drawn body's picture, and whether it was let go. */
  const wear = near => {
    near.begin();
    assert.ok(near.choose([a]).has(a));
    near.draw(Object.assign(a, { wx: 0, wy: 0, wz: 0, wh: 0, pose: {} }), solvePose(a.m.d, {}));
    near.end(.1);
    const { material } = near.group.children[0].getObjectByProperty('isSkinnedMesh', true);
    let gone = 0;
    material.map.addEventListener('dispose', () => gone++);
    return () => gone;
  };
  const gone = wear(park);
  assert.equal(wear(fans)(), 0);
  sweepOutfits(now + 60_000);
  assert.equal(gone(), 0, 'worn in two places');
  assert.equal(park.choose([other]).size, 0, 'the one nobody wore went');
  // The park falls asleep: its bodies go, the fans still wear the outfit.
  park.rest();
  assert.equal(park.group.children.length, 0);
  sweepOutfits(performance.now() + 60_000);
  assert.equal(gone(), 0);
  fans.rest();
  sweepOutfits(performance.now() + 19_000);
  assert.equal(gone(), 0, 'just taken off');
  sweepOutfits(performance.now() + 21_000);
  assert.equal(gone(), 1);
  // Wanted again: read again.
  assert.equal(park.choose([a]).size, 0);
  assert.equal(asked.filter(f => f === file).length, 2);
  await until(() => park.choose([a]).size);
  assert.equal(park.choose([a]).size, 1);
});

test('everywhere else an outfit stays', async t => {
  const asked = files(t);
  const near = createNearBodies(new Group()), e = entry(cast[1]);
  near.choose([e]);
  await until(() => near.choose([e]).size);
  sweepOutfits(performance.now() + 1e9);
  assert.equal(near.choose([e]).size, 1);
  assert.ok(asked.length <= 1);
});
