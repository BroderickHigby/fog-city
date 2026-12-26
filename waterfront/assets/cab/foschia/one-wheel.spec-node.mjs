import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Document, NodeIO } from '@gltf-transform/core';
import { EXTMeshoptCompression } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import { WHEELS, numbers, oneWheel } from './one-wheel.mjs';

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
const open = (glb) => { const end = 20 + glb.readUInt32LE(12); return { doc: JSON.parse(glb.toString('utf8', 20, end)), bin: glb.subarray(end + 8) }; };
const node = ({ doc }, name) => doc.nodes.find((it) => it.name === name), parts = (file, name) => file.doc.meshes[node(file, name).mesh].primitives;
const named = (file, name, material) => parts(file, name).find((it) => file.doc.materials[it.material].name === material);

test("the player's car holds one wheel for all four", async () => {
  const glb = await readFile(new URL('../foschia-spider.glb', import.meta.url)), file = open(glb), [fl, fr, rl, rr] = WHEELS.map((name) => node(file, name));
  assert.equal(fl.mesh, rl.mesh); assert.equal(fr.mesh, rr.mesh); assert.notEqual(fl.mesh, fr.mesh);
  assert.equal(fl.scale, undefined); assert.deepEqual(fr.scale, [-1, 1, 1]);
  assert.deepEqual(rr.scale, rl.scale.map((v, k) => (k ? v : -v))); assert.ok(rl.scale[0] > 1.2 && rl.scale[1] === rl.scale[2] && rl.scale[1] > 1.05);
  // (a wheel turns about its axle: with another scale in height than in length it would wobble)
  for (const left of parts(file, 'wheel_FL')) {
    const right = named(file, 'wheel_FR', file.doc.materials[left.material].name);
    for (const name of ['POSITION', 'NORMAL']) assert.equal(right.attributes[name], left.attributes[name]);
    assert.equal(right.indices, left.indices);
  }
  const words = (name) => numbers(file, named(file, name, 'tyre').attributes.TEXCOORD_0), left = words('wheel_FL'), right = words('wheel_FR');
  assert.ok(left.every(([u, v], i) => right[i][0] === 1 - u && right[i][1] === v), 'the words on the right tires are not mirrored');
  assert.ok(glb.length < 1.5e6, `${glb.length} bytes`);
  const again = await oneWheel(glb);
  assert.equal(again.glb, glb); assert.match(again.why, /already/);
});

/** A packed car of four small wheels: `change(name, x, y, z)` moves a corner of one of them. */
async function small(change = (name, ...p) => p) {
  const doc = new Document(), buffer = doc.createBuffer(), cab = doc.createNode('cab'), scene = doc.createScene().addChild(cab), kinds = ['tyre', 'rim', 'brake_disc'].map((name) => doc.createMaterial(name));
  const list = (type, array) => doc.createAccessor().setType(type).setArray(array).setBuffer(buffer);
  for (const name of WHEELS) {
    const side = name.at(-1) === 'R' ? -1 : 1, rear = name.includes('_R'), mesh = doc.createMesh(name);
    kinds.forEach((material, k) => {
      const position = [], normal = [], uv = [], index = [], r = [.33, .26, .17][k];
      for (let i = 0; i < 24; i++) {
        const a = i / 24 * Math.PI * 2, b = (i + 1) / 24 * Math.PI * 2, corners = [[.02 * k, 0, 0], [.1 - .03 * k, Math.sin(a) * r, Math.cos(a) * r], [-.1, Math.sin(b) * r, Math.cos(b) * r]];
        for (const [x, y, z] of corners) {
          position.push(...change(name, x * side * (rear ? 1.25 : 1), y * (rear ? 1.0625 : 1), z * (rear ? 1.0625 : 1)).map((v) => Math.round(v * 8192) / 8192));
          normal.push(side * 32767, 0, 0); uv.push(side > 0 ? i / 32 : 1 - i / 32, y); index.push(index.length);
        }
        if (side < 0) index.push(...index.splice(-2).reverse());
      }
      mesh.addPrimitive(doc.createPrimitive().setMaterial(material).setIndices(list('SCALAR', new Uint16Array(index))).setAttribute('POSITION', list('VEC3', new Float32Array(position)))
        .setAttribute('NORMAL', list('VEC3', new Int16Array(normal)).setNormalized(true)).setAttribute('TEXCOORD_0', list('VEC2', new Float32Array(uv))));
    });
    cab.addChild(doc.createNode(name).setMesh(mesh).setExtras({ radius: rear ? .35 : .33 }));
  }
  doc.getRoot().setDefaultScene(scene); doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
  const io = new NodeIO().registerExtensions([EXTMeshoptCompression]).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
  return { glb: Buffer.from(await io.writeBinary(doc)), io };
}
/** Every corner of a wheel in the car's own space, in any order. */
const corners = (doc, name) => {
  const it = doc.getRoot().listNodes().find((n) => n.getName() === name), scale = it.getScale(), e = [], out = [];
  for (const p of it.getMesh().listPrimitives()) for (const i of p.getIndices().getArray()) out.push(p.getAttribute('POSITION').getElement(i, e).map((v, k) => Math.round(v * scale[k] * 2000)).join());
  return out.sort();
};

test('four wheels that are alike become one, and stand where they stood', async () => {
  const { glb, io } = await small(), { glb: out, wheels, why } = await oneWheel(glb);
  assert.equal(why, '');
  for (const [i, scale] of [[1, 1, 1], [-1, 1, 1], [1.25, 1.0625, 1.0625], [-1.25, 1.0625, 1.0625]].entries()) assert.ok(scale.every((v, k) => Math.abs(v - wheels[i].scale[k]) < .001), `${wheels[i].name}: ${wheels[i].scale}`);
  assert.ok(out.length < glb.length);
  const before = await io.readBinary(glb), after = await io.readBinary(out);
  assert.equal(after.getRoot().listMeshes().length, 2);
  for (const name of WHEELS) {
    const a = corners(before, name), b = corners(after, name), near = (p, q) => p.split(',').every((v, k) => Math.abs(v - q.split(',')[k]) <= 1);
    assert.equal(a.length, b.length, name); assert.ok(a.every((p) => b.some((q) => near(p, q))), name);
    assert.deepEqual(after.getRoot().listNodes().find((n) => n.getName() === name).getExtras(), before.getRoot().listNodes().find((n) => n.getName() === name).getExtras());
  }
});

test('a wheel that is not like the others stays, and so does the file', async () => {
  const { glb } = await small((name, x, y, z) => (name === 'wheel_RR' && y > .3 ? [x, y, z + .004] : [x, y, z])), { glb: out, why } = await oneWheel(glb);
  assert.equal(out, glb); assert.match(why, /^wheel_RR is another wheel/);
});
