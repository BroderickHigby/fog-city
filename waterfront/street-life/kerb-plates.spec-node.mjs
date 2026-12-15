import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { planKerb } from './plan.mjs';
import { createRealCars, REAL_CAR_MODELS } from './real-cars.js';

test('Great Highway keeps its parking slots and finishes across tile edges and occupied bays', () => {
  const edge = { id: 'c8509000', a: 'a', b: 'b', kind: 'collector', lanes: 2, widthM: 11.4,
    points: [[-10209.94, 3704.12], [-10188.75, 3910.08]] };
  const ctx = { roads: { edges: [edge] }, degree: new Map([['a', 3], ['b', 3]]), ground: () => 7 };
  const cars = planKerb([-10300, 3700, -10100, 3920], ctx).cars;
  const row = cars.filter(c => c.id.includes('R:') && c.z >= 3733 && c.z < 3780);
  assert.deepEqual(row.map(c => [c.id, c.type, +c.z.toFixed(2)]), [
    ['c8509000R:3', 'sedan', 3735.30], ['c8509000R:4', 'sedan', 3741.41],
    ['c8509000R:5', 'hatch', 3747.43], ['c8509000R:7', 'sedan', 3759.12],
    ['c8509000R:9', 'sedan', 3770.60], ['c8509000R:10', 'wagon', 3777.56],
  ]);
  assert.equal(new Set(row.map(c => String(c.color))).size, row.length);
  const occupied = (x, z) => Math.abs(z - row[2].z) < 1;
  const partial = planKerb([-10300, 3740, -10100, 3920], { ...ctx, occupied }).cars;
  assert.deepEqual(partial, cars.filter(c => c.z >= 3740 && !occupied(c.x, c.z)));
});

test('all kerb models keep both plates upright and paired through instancing, reordering and shoves', async t => {
  for (const name of ['self', 'createImageBitmap', 'document']) {
    const old = Object.getOwnPropertyDescriptor(globalThis, name);
    t.after(() => { if (old) Object.defineProperty(globalThis, name, old); else delete globalThis[name]; });
  }
  globalThis.self ??= globalThis;
  globalThis.createImageBitmap ??= async () => ({ width: 1, height: 1, close() {} });
  const ctx = { fillRect() {}, strokeRect() {}, fillText() {} };
  globalThis.document = { createElement: () => ({ getContext: () => ctx }) };
  for (const [type, id] of Object.entries(REAL_CAR_MODELS)) {
    for (const tier of id === 'surf-wagon' ? [''] : ['', '.lod0']) {
      const bytes = readFileSync(new URL('../../public/models/waterfront-fleet/' + id + tier + '.glb', import.meta.url));
      const root = (await new GLTFLoader().parseAsync(new Uint8Array(bytes).buffer, '')).scene.getObjectByName(id);
      const layer = createRealCars(new T.Scene(), { load: () => root });
      const cars = [3, 4, 7].map(i => ({ type, id: 'c8509000R:' + i, x: 0, y: 7, z: i * 7, half: 2, angle: 0, color: [1, 1, 1] }));
      layer.show(cars);
      await Promise.resolve();
      assert.equal(layer.show(cars).size, 3);
      const parts = layer.group.getObjectByName('street-life:real-car:' + id + ':parts');
      const { position, fcPlateCorner: corners, fcPlateId: ids } = parts.geometry.attributes;
      assert.ok(corners, id + tier);
      const faces = [[], []];
      for (let i = 0; i < corners.count; i++) {
        const tag = corners.getX(i);
        if (!tag) continue;
        const front = position.getZ(i) > 0;
        assert.equal(tag % 2 === 0, (position.getX(i) > 0) === front);
        faces[Number(front)].push([tag, position.getY(i)]);
      }
      for (const face of faces) {
        assert.equal(face.length, 6);
        assert.equal(new Set(face.map(([tag]) => tag)).size, 4);
        const bottom = face.filter(([tag]) => tag > 2).map(([, y]) => y);
        assert.ok(face.filter(([tag]) => tag <= 2).every(([, y]) => y > Math.max(...bottom)));
      }
      const labels = () => cars.map((_, i) => [ids.getX(i), ids.getY(i)].join(':'));
      const initial = labels();
      assert.equal(new Set(initial).size, 3);
      layer.show(cars.reverse());
      cars[0].x += 1;
      layer.place(cars[0]);
      assert.deepEqual(labels(), initial.reverse());
      const shader = { ...T.ShaderLib.standard, uniforms: {} };
      parts.material.onBeforeCompile(shader);
      assert.match(shader.vertexShader, /fcPlateUV\(fcPlateId.x/);
      assert.match(shader.fragmentShader, /texture2D\(fcPlateSheet/);
      let released = false;
      shader.uniforms.fcPlateSheet.value.addEventListener('dispose', () => { released = true; });
      layer.dispose();
      assert.ok(released);
    }
  }
});
