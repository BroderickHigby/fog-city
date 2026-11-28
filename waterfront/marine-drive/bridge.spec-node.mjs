import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { NodeIO } from '@gltf-transform/core';
import { EXTMeshoptCompression } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { Triangle, Vector3 } from 'three';

const placements = JSON.parse(readFileSync(new URL('../../content/landmarks.json', import.meta.url)));
const site = placements.landmarks.find((entry) => entry.id === 'golden-gate-bridge');
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions([EXTMeshoptCompression])
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const bridge = await io.read(new URL('../../public/' + site.model, import.meta.url).pathname);
const mesh = (name) => bridge.getRoot().listNodes().find((node) => node.getName() === name).getMesh();

test('the middle of the main-span truss admits a side view through the steel', () => {
  // Orthogonal side rays below the road, including all floor braces and both
  // planes of the truss. A solid red side apron covers this entire rectangle.
  const projected = [];
  for (const primitive of mesh('deck').listPrimitives()) {
    const indices = primitive.getIndices(), positions = primitive.getAttribute('POSITION');
    for (let i = 0; i < indices.getCount(); i += 3) {
      const corners = [0, 1, 2].map((k) => {
        const [, height, z] = positions.getElement(indices.getScalar(i + k), []);
        return new Vector3(-z, height, 0);
      });
      if (corners.every((v) => v.x < 600) || corners.every((v) => v.x > 670)) continue;
      const triangle = new Triangle(...corners);
      if (triangle.getArea() > 1e-6) projected.push(triangle);
    }
  }
  let open = 0, samples = 0;
  for (let t = 600.5; t < 670; t++) {
    for (let height = 68.75; height < 75.5; height += .5) {
      const point = new Vector3(t, height, 0);
      if (projected.every((triangle) => !triangle.containsPoint(point))) open++;
      samples++;
    }
  }
  assert.ok(open / samples > .55 && open / samples < .92,
    `visible open area ${(100 * open / samples).toFixed(1)}% of ${samples} side rays`);
});

test('both towers are continuously floodlit across their steel, with separate discrete roadway fixtures', () => {
  const materials = bridge.getRoot().listMaterials();
  assert.ok(materials.every((m) => m.getName() !== 'light_tower_outline'));
  const flood = materials.find((m) => m.getName() === 'light_tower_flood');
  assert.ok(flood?.getEmissiveTexture()?.getImage().byteLength > 0);
  const primitive = mesh('towers').listPrimitives().find((p) => p.getMaterial() === flood);
  const pos = primitive.getAttribute('POSITION'), uv = primitive.getAttribute('TEXCOORD_0');
  // The exporter flips V on the way from Blender to glTF. At equal elevations,
  // all steel faces sample the same point on the falloff curve.
  let north = false, south = false, peak = 0;
  for (let i = 0; i < pos.getCount(); i++) {
    const [, y, z] = pos.getElement(i, []);
    const [, v] = uv.getElement(i, []);
    if (z < -1200) north = true;
    if (Math.abs(z) < 12) south = true;
    peak = Math.max(peak, y);
    assert.ok(Math.abs((1-v) - Math.min(.996, y/227)) < .005);
  }
  assert.ok(north && south);
  assert.equal(peak, 227);
  const lamps = mesh('lights').listPrimitives();
  assert.equal(lamps.length, 1);
  assert.equal(lamps[0].getMaterial().getName(), 'light_bridge_lamp');
  const positions = lamps[0].getAttribute('POSITION');
  for (const side of [-1, 1]) {
    const stations = [];
    for (let i = 0; i < positions.getCount(); i++) {
      const [x, , z] = positions.getElement(i, []);
      if (Math.sign(x) === side) stations.push(-z);
    }
    stations.sort((a,b) => a-b);
    const fixtures = stations.filter((station,i) => i === 0 || station - stations[i-1] > 5);
    assert.equal(fixtures.length, 64);
    assert.ok(fixtures.slice(1).every((station,i) => station - fixtures[i] > 35));
  }
});
