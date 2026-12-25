import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { boardRole, dressCar, hasBoards, plateBoxes, plateColor, plateOf, PLATES, REGISTRATIONS, streetId, topOf } from './plates.js';
import { streetModel } from '../street-vehicles.mjs';

globalThis.self ??= globalThis;
globalThis.createImageBitmap ??= async () => ({ width: 1, height: 1, close() {} });
const models = new URL('../../public/models/waterfront-fleet/', import.meta.url);
const load = async (file) => {
  const bytes = fs.readFileSync(new URL(file, models));
  return (await new GLTFLoader().parseAsync(new Uint8Array(bytes).buffer, '')).scene;
};
const meshes = (root) => { const out = []; root.traverse((o) => { if (o.isMesh) out.push(o); }); return out; };

test('32 different plates, spread evenly over the cars, and each car keeps its own', () => {
  assert.equal(new Set(REGISTRATIONS).size, PLATES);
  for (const text of REGISTRATIONS) assert.match(text, /^[1-9][A-Z]{2} [1-9]\d\d$/);
  const seen = new Array(PLATES).fill(0);
  for (let i = 0; i < 3200; i++) seen[plateOf('t-8_4:kerb:' + i)]++;
  assert.ok(Math.min(...seen) > 50 && Math.max(...seen) < 170, seen.join());
  assert.equal(streetId({ id: 'taken:traffic-3', fromTraffic: 'traffic-3' }), 'traffic-3');
  assert.equal(streetId({ id: 'parked-9' }), 'parked-9');
});

test('the instance color carries every plate number exactly, in 32 bits', () => {
  const store = new Float32Array(3);
  for (let n = 0; n < PLATES; n++) {
    plateColor(n).toArray(store);
    assert.equal(Math.floor((1 - store[0]) * 1024 + .5), n);
  }
});

test('both plates are found on every street model', async () => {
  for (const id of ['sedan', 'compact-hatch', 'utility-suv', 'short-pickup', 'cargo-van', 'surf-wagon', 'service-van']) {
    const boxes = meshes(await load(id + '.glb')).map(plateBoxes).filter(Boolean);
    assert.ok(boxes.length >= 1, id);
    for (const [u0, v0, u1, v1] of boxes[0]) assert.ok(u0 >= 0 && v0 >= 0 && u1 <= 1 && v1 <= 1 && u1 > u0 && v1 > v0, id);
  }
});

test('one surf wagon in ten has boards; the others show an empty roof at the height a walker stands on', async () => {
  let n = 0;
  for (let i = 0; i < 5000; i++) n += hasBoards('car' + i);
  assert.ok(Math.abs(n / 5000 - .1) < .02, String(n / 5000));
  const ids = Array.from({ length: 200 }, (_, i) => 'w' + i), withBoards = ids.find(hasBoards), bare = ids.find((id) => !hasBoards(id));
  const root = await load('surf-wagon.glb'), roof = meshes(root).filter(boardRole), wagon = streetModel('surf-wagon');
  assert.ok(roof.some((o) => boardRole(o) === 'board') && roof.some((o) => boardRole(o) === 'rack'));
  const set = dressCar(root, bare);
  const top = () => {
    const box = new T.Box3();
    root.updateMatrixWorld(true);
    for (const o of meshes(root)) if (o.visible) box.expandByObject(o);
    return box.max.y;
  };
  assert.ok(Math.abs(top() - topOf(wagon, bare)) < .03, top() + ' bare');
  set(withBoards);
  assert.ok(Math.abs(top() - topOf(wagon, withBoards)) < .03, top() + ' with boards');
});
