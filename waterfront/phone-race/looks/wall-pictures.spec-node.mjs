import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ShaderLib } from 'three';
import { createSharedMaterials } from '../../../src/render/materials.ts';
import { loadFacadeTextures } from '../../../src/render/facade-textures.ts';
import { loadWindowAtlas } from '../../../src/render/window-atlas.ts';
import { loadStreet } from '../street.js';
import { useDayWalls } from '../day-walls.js';
import { lightWalls } from './walls.js';

// Run both real loaders. Only the browser's image decoding and canvas stand in here.
const files = new URL('../../../public/', import.meta.url);
const manifest = JSON.parse(readFileSync(new URL('textures/facades/facade-kit.json', files)));
const { vertexShader, fragmentShader } = ShaderLib.standard;
async function walls(missing, apply = lightWalls) {
  const shared = createSharedMaterials(), material = shared.buildingFlat;
  const bytes = async (path) => {
    if (missing.some((name) => path.endsWith(name))) throw new Error('missing ' + path);
    return readFileSync(new URL(path, files));
  };
  await Promise.all([loadFacadeTextures(shared, bytes, { tier: 'low' }).ready, loadWindowAtlas(shared, bytes, { tier: 'low' }).ready]);
  apply(shared);
  const shader = { uniforms: {}, vertexShader, fragmentShader };
  material.onBeforeCompile(shader, null);
  return { ...shader, key: material.customProgramCacheKey() };
}

test('the phone keeps the pictures it has, and gets full detail on the next healthy load', async (t) => {
  const { createImageBitmap, OffscreenCanvas } = globalThis;
  globalThis.createImageBitmap = async (_, options) => {
    const width = options.resizeWidth ?? 1024;
    return { width, height: options.imageOrientation ? width : width * manifest.layers.length, close() {} };
  };
  globalThis.OffscreenCanvas = class {
    getContext() { return { drawImage() {}, getImageData: (_x, _y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }) }; }
  };
  t.after(() => { Object.assign(globalThis, { createImageBitmap, OffscreenCanvas }); });
  const normal = await walls([]), keys = new Set([normal.key]);
  const kit = manifest.low.detail, atlas = 'window-atlas-day-1k.webp';
  for (const missing of [[kit], [atlas], [kit, atlas]]) {
    const { vertexShader: v, fragmentShader: f, key } = await walls(missing);
    keys.add(key);
    assert.equal(v.includes('fcKitLayerFor('), !missing.includes(kit));
    assert.equal(f.includes('textureGrad( fcKitAlbedo'), !missing.includes(kit));
    assert.equal(f.includes('textureGrad( fcWindowDay'), !missing.includes(atlas));
    assert.match(v, /wGrid = vec4\( bay/, 'the same towers');
    assert.match(f, /glass, fcShopRoom\(/, 'shops keep their displays');
    if (missing.includes(kit)) assert.doesNotMatch(v + f, /fcKit/);
    if (missing.includes(atlas)) assert.doesNotMatch(f, /fcAtlas|fcWindow|FC_ATLAS/);
  }
  assert.equal(keys.size, 4, 'each combination has its own program');
  const recovered = await walls([]);
  assert.equal(recovered.vertexShader, normal.vertexShader);
  assert.equal(recovered.fragmentShader, normal.fragmentShader);
  assert.match(recovered.fragmentShader, /textureGrad\( fcKitDetail/);
  assert.match(recovered.fragmentShader, /textureGrad\( fcWindowDay/);
  const day = await walls([atlas], useDayWalls);
  assert.ok(day.uniforms.fcRoomDay, 'the city walls still use the original rooms without the newer atlas');
});

test('a missing required street file still rejects startup', async () => {
  const get = async (url) => {
    if (url.endsWith('street-shapes.bin')) throw new Error('404 ' + url);
    return new TextEncoder().encode('{}');
  };
  await assert.rejects(loadStreet({ base: '/street/', get }), /404 .*street-shapes.bin/);
});
