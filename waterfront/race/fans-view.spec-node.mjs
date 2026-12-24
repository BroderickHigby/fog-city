import assert from 'node:assert/strict';
import test from 'node:test';
import { CanvasTexture, PerspectiveCamera, Scene } from 'three';
import { fanCity } from './fans-city.mjs';
import { createFans } from './fans-view.js';

const { course, segments, roads, world } = await fanCity();

test('the signs are painted for a race and go after the finish', t => {
  const context = new Proxy({}, { get: (_, key) => (key === 'canvas' ? null : () => {}), set: () => true });
  const prior = { document: globalThis.document, matchMedia: globalThis.matchMedia };
  t.after(() => Object.assign(globalThis, prior));
  globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => context }) };
  globalThis.matchMedia = () => ({ matches: true });
  const scene = new Scene(), camera = new PerspectiveCamera(60, 2, .1, 500);
  const fans = createFans(scene, camera, course, world, roads.junctions ?? [], { segments, floor: () => 0, low: true });
  const start = course.route.at(course.start);
  camera.position.set(start.x, 3, start.z);
  const signs = () => {
    const list = [];
    scene.traverse(o => { if (o.name.startsWith('race fan ') && o.material.map instanceof CanvasTexture) list.push(o); });
    return list;
  };
  const drive = () => {
    // (look all round: which fans hold a sign near the grid is the plan's business)
    for (let turn = 0; turn < 8; turn++) {
      camera.rotation.set(0, turn * Math.PI / 4, 0);
      fans.frame(.1, { x: start.x, z: start.z, speed: 0 }, true, null);
    }
  };
  drive();
  const first = signs(), pictures = new Set(first.map(card => card.material.map));
  assert.ok(first.length > 0);
  let gone = 0;
  for (const map of pictures) map.addEventListener('dispose', () => gone++);
  for (const card of first) card.material.addEventListener('dispose', () => assert.fail('the last sign would take its shader along'));
  fans.frame(.1, null, false, null);
  fans.frame(.1, null, false, null);
  assert.equal(gone, pictures.size, 'each once');
  assert.equal(signs().length, 0);
  drive();
  assert.equal(signs().length, first.length);
  assert.ok(signs().every(card => !pictures.has(card.material.map)));
});
