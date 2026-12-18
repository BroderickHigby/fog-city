import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { VatData, variantWeights } from '../../assets/blender/runtime/humanoid-vat.ts';
import { PerspectiveCamera } from 'three';
import { portraitScale, shapeSilhouettes } from './silhouettes.mjs';

test('zoom promotes visible people without shortening the normal chase range',()=>{
  const camera=new PerspectiveCamera(56);
  assert.equal(portraitScale(),1);
  assert.ok(Math.abs(portraitScale(camera)-1)<1e-6);
  camera.fov=78;camera.updateProjectionMatrix();
  assert.equal(portraitScale(camera),1);
  camera.fov=6;camera.updateProjectionMatrix();
  assert.ok(43*portraitScale(camera)>58,'Ferry walkers fill the frame through a long lens');
});

const read = file => readFileSync(new URL('../../public/models/' + file, import.meta.url));
const meta = JSON.parse(read('humanoid-vat.json'));

test('only the local adult changes, without mutating the shared bake or reordering outfits', () => {
  const input = structuredClone(meta);
  const result = shapeSilhouettes(input);
  assert.deepEqual(input, meta);
  assert.equal(result.variants.length, input.variants.length);
  for (const [i, v] of meta.variants.entries()) {
    const next = result.variants[i];
    if (v.id === 'local') assert.deepEqual({ ...next, weights: v.weights }, v);
    else assert.equal(next, input.variants[i]);
  }
});

// Slice the trouser triangles horizontally. The two LODs have different ring heights.
function width(points, indices, y) {
  const xs = [];
  for (let i = 0; i < indices.length; i += 3) {
    if (!points[indices[i]]) continue;
    for (let j = 0; j < 3; j++) {
      const [a, ay] = points[indices[i + j]];
      const [b, by] = points[indices[i + (j + 1) % 3]];
      if ((ay > y) !== (by > y)) xs.push(a + (b - a) * (y - ay) / (by - ay));
    }
  }
  return Math.max(...xs) - Math.min(...xs);
}

const { scene } = await new GLTFLoader().parseAsync(new Uint8Array(read('humanoid-crowd.glb')).buffer, '');
for (const lod of Object.values(meta.models.adult.lods)) {
  test(lod.mesh + ' keeps a broader build with a smooth hip to thigh transition throughout the walk', () => {
    const { attributes, index } = scene.getObjectByName(lod.mesh).geometry;
    const vat = new VatData(lod, read(lod.file));
    const weights = variantWeights(shapeSilhouettes(meta), 'local');
    const walk = meta.clips.adult.find(c => c.name === 'walk');
    const trousers = meta.slots.indexOf('bottom');
    for (let frame = 0; frame < walk.frameCount; frame++) {
      const points = Array.from(attributes._vid.array, (id, i) => attributes._slot.getX(i) === trousers
        ? vat.decode(walk, frame / walk.fps, weights, id).position : null);
      const hip = width(points, index.array, .94);
      const thigh = width(points, index.array, .86);
      // The base body is at most 36.5 cm across. Keep the broader silhouette
      // but allow at most 2 cm taper per side over the next 8 cm.
      assert.ok(hip > .38 && Math.abs(hip - thigh) < .04, 'frame ' + frame + ': ' + hip + ' to ' + thigh);
    }
  });
}
