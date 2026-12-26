// The office at 560 20th Street: its photographed faces are fetched near by; from far away a plain wall of the same color does.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { buildUnionIronWorks, unionIronWorksParcel as parcel } from './union-iron-works.js';

// (the plate with the house number is painted on a canvas)
const pen = new Proxy({}, { get: () => () => {}, set: () => true });
globalThis.document = { createElement: () => ({ getContext: () => pen }) };

const eye = (x, y, z) => { const camera = new T.PerspectiveCamera(); camera.position.set(x, y, z); camera.updateMatrixWorld(); return camera; };

test('the two pictures are fetched by somebody near the office, not by a look over the city from Twin Peaks', (t) => {
  const asked = [], [x, z] = parcel.footprint[3];
  t.mock.method(T.TextureLoader.prototype, 'load', (url) => { asked.push(url); });
  const office = buildUnionIronWorks();
  const look = (camera) => office.traverse((mesh) => { if (mesh.isMesh) mesh.onBeforeRender(null, null, camera); });
  look(eye(-4663, 285, 4571)); look(eye(x, 20, z + 2500));
  assert.equal(asked.length, 0);
  look(eye(x, 20, z + 400)); look(eye(x, 20, z + 100));
  assert.equal(asked.length, 2);
  assert.equal(new Set(asked).size, 2);
});

test('until then the walls are brick, not white', () => {
  const office = buildUnionIronWorks(), walls = [];
  office.traverse((mesh) => { if (mesh.isMesh && Object.hasOwn(mesh, 'onBeforeRender')) walls.push(mesh.material); });
  assert.equal(walls.length, 2);
  for (const { color, emissive } of walls) {
    const { r, g, b } = color.clone().convertLinearToSRGB();
    assert.ok(r > g && g > b && r < .55 && b > .2, `${r.toFixed(2)} ${g.toFixed(2)} ${b.toFixed(2)}`);
    assert.ok(emissive.equals(color));
  }
});
