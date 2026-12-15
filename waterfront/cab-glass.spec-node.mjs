import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import * as T from 'three';
import { GLASS_CACHE_KEY, finishGlass, finishLensCover } from './cab-glass.js';

const patched = (material) => {
  const lib = T.ShaderLib.standard;
  const shader = { uniforms: T.UniformsUtils.clone(lib.uniforms), vertexShader: lib.vertexShader, fragmentShader: lib.fragmentShader };
  const before = Object.keys(shader.uniforms).length;
  material.onBeforeCompile(shader, null);
  return { shader, newUniforms: Object.keys(shader.uniforms).length - before };
};

test('the tail-lamp cover reflects as the glass does, in the glass program', () => {
  // the GLB's cover: clear-red polycarbonate, blended at 0.44
  const cover = new T.MeshStandardMaterial({ name: 'rear_lens_cover', color: new T.Color(0.17, 0.006, 0.009),
    opacity: 0.44, transparent: true, roughness: 0.05, metalness: 0.05 });
  const glass = new T.MeshStandardMaterial({ name: 'glass', opacity: 0.19, transparent: true, roughness: 0.06, metalness: 0.1 });
  finishLensCover(cover);
  finishGlass(glass, true);
  // one program for both (same key, same untextured transparent standard material)
  assert.equal(cover.customProgramCacheKey(), GLASS_CACHE_KEY);
  assert.equal(glass.customProgramCacheKey(), GLASS_CACHE_KEY);
  assert.equal(cover.onBeforeCompile, glass.onBeforeCompile);
  for (const key of ['transparent', 'side', 'vertexColors', 'flatShading', 'alphaTest', 'map', 'normalMap', 'roughnessMap'])
    assert.equal(cover[key], glass[key], key);
  // its own colour and alpha stay; a dielectric
  assert.equal(cover.opacity, 0.44);
  assert.deepEqual(cover.color.toArray(), [0.17, 0.006, 0.009]);
  assert.equal(cover.metalness, 0);
  assert.equal(cover.depthWrite, false);
  assert.equal(glass.opacity, 0.19);
  const { shader, newUniforms } = patched(cover);
  assert.equal(newUniforms, 0);
  assert.match(shader.fragmentShader, /outgoingLight \+= totalSpecular \* \(0\.55 \/ max\(diffuseColor\.a, 0\.1\) - 0\.55\);\s+#include <opaque_fragment>/);
});

test('the blended reflection comes back toward full strength, and never past it', () => {
  // what reaches the screen of the cover's own reflection (spec) after blending at alpha a
  const blended = (a, edge = 0) => {
    const alpha = a + (1 - a) * edge ** 5;
    return alpha * (1 + (0.55 / Math.max(alpha, 0.1) - 0.55));
  };
  assert.ok(blended(0.44) > 0.7 && blended(0.44) < 1, `${blended(0.44)}`);
  for (const a of [0.19, 0.43, 0.44]) for (const edge of [0, 0.5, 0.9, 1]) assert.ok(blended(a, edge) <= 1 + 1e-12);
  assert.equal(blended(0.44, 1), 1, 'opaque mirror at grazing');
});

test('in the open cab GLB the cover and the glass build the same program', () => {
  // three's program parameters for these come from the material (blend, maps, sides, extensions)
  // and the primitive's attributes; both must match or the cover would compile a program of its own.
  const buf = fs.readFileSync(new URL('./assets/cab/cab-cross-open-web.glb', import.meta.url));
  const gltf = JSON.parse(buf.subarray(20, 20 + buf.readUInt32LE(12)).toString('utf8'));
  const index = (name) => gltf.materials.findIndex((m) => m.name === name);
  const [cover, glass] = ['rear_lens_cover', 'glass'].map((name) => gltf.materials[index(name)]);
  assert.ok(cover && glass);
  for (const m of [cover, glass]) {
    assert.equal(m.alphaMode, 'BLEND');
    assert.equal(m.extensions, undefined);
    for (const key of ['normalTexture', 'occlusionTexture', 'emissiveTexture']) assert.equal(m[key], undefined, key);
    assert.deepEqual(Object.keys(m.pbrMetallicRoughness).filter((k) => k.endsWith('Texture')), []);
  }
  assert.equal(Boolean(cover.doubleSided), Boolean(glass.doubleSided));
  const attributes = (name) => new Set(gltf.meshes.flatMap((mesh) => mesh.primitives)
    .filter((p) => p.material === index(name)).map((p) => Object.keys(p.attributes).sort().join() + '|' + (p.mode ?? 4) + '|' + Boolean(p.targets)));
  assert.deepEqual([...attributes('rear_lens_cover')], [...attributes('glass')]);
  assert.equal(attributes('glass').size, 1);
});

test('vehicle.js finishes the cover with the glass', () => {
  const src = fs.readFileSync(new URL('./vehicle.js', import.meta.url), 'utf8');
  assert.match(src, /if \(material\.name === 'rear_lens_cover'\) finishLensCover\(material\)/);
});
