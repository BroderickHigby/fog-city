// node --test waterfront/landscape/shrub-kit.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { assetKey, distanceTo } from '../load-time/policy.mjs';
import { toldPlace } from '../load-time/used-at.mjs';
import { heavyShrubs, picturesOf, readGlb, SHRUBS } from '../../scripts/assets/shrub-leaf.mjs';
import { createShrubKit, SHRUB_KINDS } from './shrub-kit.js';
import { createPlantKit } from '../marina-boulevard/plant-kit.js';

const files = readdirSync(SHRUBS).filter((f) => f.endsWith('.glb')), glb = (f) => readGlb(readFileSync(SHRUBS + f));

test('a picture of leaves stands in one file only: a visitor loads it once', () => {
  assert.deepEqual(heavyShrubs(), []);
  const seen = new Map();
  for (const f of files) for (const { name, bytes } of picturesOf(glb(f))) {
    const key = bytes.toString('latin1');
    assert.ok(!seen.has(key), `${name} stands in ${f} and in ${seen.get(key)}`);
    seen.set(key, f);
  }
  assert.deepEqual(picturesOf(glb('shrub-leaf.glb')).map((p) => p.name).sort(), ['shrub-atlas', 'shrub-atlas-normal']);
  // (every shrub is whole without it: its points, their colors and the name of the shared material)
  for (const kind of SHRUB_KINDS) for (const lod of ['', '_lod1', '_lod2']) {
    const { json, bin } = glb(kind + lod + '.glb'), [part] = json.meshes[0].primitives;
    assert.deepEqual(Object.keys(part.attributes).sort(), ['COLOR_0', 'NORMAL', 'POSITION', 'TEXCOORD_0']);
    assert.ok(json.images || json.materials[0].name === 'shrub_leaf', kind + lod);
    for (const view of json.bufferViews) assert.ok((view.byteOffset ?? 0) + view.byteLength <= bin.length);
  }
});

/** The files a kit asks for, each with the metres from `viewer` to where it is drawn, as they were known when it was asked for. */
function asked(t, kit, viewer) {
  const out = new Map();
  const note = (url) => {
    const key = assetKey(url), place = toldPlace(key);
    out.set(key.split('/').pop(), place && Math.min(...place.uses.map((use) => (distanceTo(use, viewer) <= use.reach ? distanceTo(use, viewer) : Infinity))));
  };
  const material = (name) => Object.assign(new T.MeshStandardMaterial(), { name });
  const answer = (url) => { const scene = new T.Group(); scene.add(new T.Mesh(new T.BoxGeometry(), material(/_lod2/.test(url) && !/hedge/.test(url) ? 'shrub_impostor' : 'shrub_leaf'))); return { scene }; };
  t.mock.method(GLTFLoader.prototype, 'loadAsync', async (url) => { note(url); return answer(url); });
  t.mock.method(GLTFLoader.prototype, 'load', (url, done) => { note(url); done(answer(url)); });
  kit.update(viewer.x, viewer.z);
  return out;
}

test('the gate knows where each shrub file is drawn before it is asked for it', async (t) => {
  const kit = createShrubKit({ near: 19, mid: 60, far: 240 });
  kit.add('shrub-flax', 12, 0, 0);
  kit.add('shrub-evergreen', 0, 0, 50);
  kit.add('shrub-agave', 0, 0, 900);
  const at = asked(t, kit, { x: 0, y: 2, z: 0 });
  assert.equal(at.get('shrub-flax.glb'), 12);
  assert.equal(at.get('shrub-evergreen.glb'), Infinity, 'too far for the full model');
  assert.equal(at.get('shrub-evergreen_lod1.glb'), 50);
  assert.equal(at.get('shrub-agave_lod2.glb'), Infinity);
  assert.equal(at.get('shrub-leaf.glb'), 12, 'the leaves of the nearest one');
  assert.equal(at.has('shrub-flowering.glb'), false, 'none stands anywhere');
  await new Promise((r) => setImmediate(r));
  kit.update(0, 0);
  const shown = Object.fromEntries(kit.root.children.filter((m) => m.count).map((m) => [m.name, m.material.name]));
  assert.deepEqual(shown, { 'shrub-flax lod0': 'shrub_leaf', 'shrub-evergreen lod1': 'shrub_leaf' });
  assert.equal(new Set(kit.root.children.filter((m) => m.material.name === 'shrub_leaf').map((m) => m.material)).size, 1, 'one material for all leaf cards');
  kit.dispose();
});

test('the gate knows where the garden trees stand', (t) => {
  const kit = createPlantKit(['broadleaf-young'], { near: 17, mid: 60, far: 320 });
  kit.add('broadleaf-young', 30, 0, 40);
  const at = asked(t, kit, { x: 0, y: 2, z: 0 });
  assert.equal(at.get('broadleaf-young_lod1.glb'), 50);
  assert.equal(at.get('broadleaf-young.glb'), Infinity);
  assert.equal(at.get('broadleaf-young_lod2.glb'), 50);
  kit.dispose();
});
