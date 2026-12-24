import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { DataTexture, TextureLoader } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { paletteTable } from '../../assets/blender/runtime/humanoid-vat.ts';
import { compactCrowdAvatar } from '../../src/render/crowd-avatar-compact.ts';
import { characterFor } from '../../src/render/crowd-humans.ts';
import { RIDER_FILES } from '../occupants/roster.mjs';
import { castGroup } from '../park-life/activities.mjs';
import { parkPrint } from '../park-life/near-bodies.js';
import { placeGroups } from '../park-life/places.mjs';
import { registerPrints } from './disco.mjs';
import { createWardrobe, streetPrint } from './wardrobe.mjs';

const read = file => readFileSync(new URL('../../public/' + file, import.meta.url));
const ids = Array.from({ length: 10000 }, (_, i) => i).filter(streetPrint);

test('retro looks are occasional, reproducible and have matching distance palettes', () => {
  assert.ok(ids.length > 600 && ids.length < 1300);
  const meta = JSON.parse(read('models/humanoid-vat.json'));
  const original = paletteTable(meta).rows;
  registerPrints(meta);
  const palette = paletteTable(meta);
  assert.deepEqual(palette.rows.slice(0, original.length), original);
  assert.equal(new Set(ids.map(streetPrint)).size, 4);
  for (const id of ids) {
    const print = streetPrint(id);
    for (let skin = 0; skin < palette.skins; skin++) {
      assert.ok(palette.rowOf(print.name, 'dark_brown', skin) >= original.length);
    }
    assert.equal(streetPrint(id), print);
  }
});

test('park dancers participate while runners, children and sporting roles keep their kit', () => {
  const visitors = placeGroups().flatMap(castGroup);
  assert.ok(visitors.some(m => m.role === 'dancer' && parkPrint(m)));
  for (const m of visitors) {
    if (m.kind !== 'adult' || m.sport || m.skates || m.vest || m.role === 'runner') assert.equal(parkPrint(m), null);
  }
});

test('each supported rig keeps one draw, head attachment, shoe contact and shared originals', async t => {
  // Load the real rigs, replacing only the browser image decoder.
  const priorSelf = globalThis.self;
  globalThis.self = globalThis;
  t.after(() => { if (priorSelf === undefined) delete globalThis.self; else globalThis.self = priorSelf; });
  t.mock.method(TextureLoader.prototype, 'load', (_, loaded) => {
    const map = new DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    queueMicrotask(() => loaded(map));
    return map;
  });
  const roster = new Map(ids.map(id => [RIDER_FILES[characterFor(id, RIDER_FILES.length)], id]));
  assert.equal(roster.size, 8);
  for (const [file, id] of roster) {
    const wardrobe = createWardrobe();
    const { scene } = await new GLTFLoader().parseAsync(Uint8Array.from(read(file)).buffer, '');
    const original = await compactCrowdAvatar(scene);
    const template = original.geometry.attributes.position;
    const snapshot = template.array.slice();
    const dress = () => {
      const avatar = clone(scene);
      wardrobe.dress(avatar, id);
      const bodies = [];
      avatar.traverse(o => { if (o.isSkinnedMesh) bodies.push(o); });
      assert.equal(bodies.length, 1);
      return bodies[0];
    };
    const a = dress(), b = dress();
    assert.equal(a.geometry, b.geometry);
    assert.equal(a.material, b.material);
    assert.equal(a.material.map, original.material.map);
    assert.notEqual(a.geometry, original.geometry);
    assert.deepEqual(template.array, snapshot);
    const { position, skinWeight, skinIndex, uv2 } = a.geometry.attributes;
    const head = a.skeleton.bones.findIndex(o => o.name === 'Bip01_Head');
    assert.ok(position.count > template.count);
    let flares = 0, shirt = 0;
    for (let i = 0; i < template.count; i++) {
      assert.equal(position.getY(i), template.getY(i));
      if (position.getX(i) !== template.getX(i)) {
        flares++;
        assert.ok(position.getY(i) <= .46 && uv2.getY(i) === 0);
      }
      if (uv2.getY(i) === .25) shirt++;
    }
    assert.ok(flares > 0 && shirt > 100, file);
    for (let i = template.count; i < position.count; i++) {
      assert.equal(skinWeight.getX(i), 1);
      assert.equal(skinIndex.getX(i), head);
      assert.ok(position.getY(i) > 1.45 && position.getY(i) < 2.1);
    }
    let released = 0;
    a.geometry.addEventListener('dispose', () => released++);
    a.material.addEventListener('dispose', () => released++);
    wardrobe.dispose();
    assert.equal(released, 2);
    // A body that goes takes the costume cut from it along.
    const c = dress();
    c.geometry.addEventListener('dispose', () => released++);
    original.geometry.dispose();
    assert.equal(released, 3);
    assert.equal(c.geometry.attributes.position.array.length, 0);
  }
});
