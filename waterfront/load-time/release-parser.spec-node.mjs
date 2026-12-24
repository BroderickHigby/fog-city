// A loaded model's parser is emptied; the model itself stays whole (release-parser.mjs).
import assert from 'node:assert/strict';
import test from 'node:test';
import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { releaseParser } from './release-parser.mjs';

/** A binary glTF with one triangle. */
function triangleFile() {
  const points = new Uint8Array(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]).buffer);
  const json = JSON.stringify({
    asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0, name: 'tri' }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, material: 0 }] }], materials: [{ name: 'paint' }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [1, 1, 0] }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 36 }], buffers: [{ byteLength: 36 }],
  });
  const text = new TextEncoder().encode(json.padEnd(Math.ceil(json.length / 4) * 4, ' '));
  const file = new Uint8Array(12 + 8 + text.length + 8 + points.length), view = new DataView(file.buffer);
  view.setUint32(0, 0x46546c67, true); view.setUint32(4, 2, true); view.setUint32(8, file.length, true);
  view.setUint32(12, text.length, true); view.setUint32(16, 0x4e4f534a, true); file.set(text, 20);
  view.setUint32(20 + text.length, points.length, true); view.setUint32(24 + text.length, 0x004e4942, true); file.set(points, 28 + text.length);
  return file.buffer;
}

test('the file and every cache of three\'s parser go; the scene stays as it was', async () => {
  const gltf = await new GLTFLoader().parseAsync(triangleFile(), '');
  const { parser } = gltf, mesh = gltf.scene.getObjectByName('tri');
  assert.equal(parser.extensions.KHR_binary_glTF.body.byteLength, 36);
  assert.ok(parser.associations.size > 0);
  const kept = Object.keys(parser).filter((key) => /cache/i.test(key));
  assert.deepEqual(kept.sort(), ['cache', 'cameraCache', 'lightCache', 'meshCache', 'nodeCache', 'primitiveCache', 'sourceCache', 'textureCache'], 'three has no cache this file does not know of');
  releaseParser(gltf);
  assert.equal(gltf.parser, null);
  assert.equal(parser.extensions.KHR_binary_glTF.body, null);
  assert.equal(parser.associations.size, 0);
  for (const key of kept) if (key !== 'cache') assert.ok(Object.values(parser[key]).every((value) => typeof value === 'object' && Object.keys(value).length === 0), key);
  assert.equal(parser.cache.get('node:0'), undefined);
  assert.ok(mesh.isMesh);
  assert.deepEqual([...mesh.geometry.attributes.position.array], [0, 0, 0, 1, 0, 0, 0, 1, 0]);
  assert.equal(mesh.material.name, 'paint');
  assert.ok(new T.Box3().setFromObject(gltf.scene).max.equals(new T.Vector3(1, 1, 0)));
});

test('nothing to empty: nothing happens', () => {
  releaseParser(undefined);
  releaseParser({ scene: {} });
  const once = { parser: { extensions: {} } };
  releaseParser(once);
  releaseParser(once);
  assert.equal(once.parser, null);
});
