import test from 'node:test';
import assert from 'node:assert/strict';
import { MeshStandardMaterial, Texture, TextureLoader } from 'three';
import { loadSurfaceTextures } from '../../src/render/surface-textures.ts';
import { useDeckMaps } from '../deck-surfaces/index.js';
import { installTextureGate, PLAY_FRAME_MS, waitForSurfaceMaps } from './texture-gate.js';

// Exercise the real upload queue with decoded 1K pictures, without a network or GPU.
function openCity(t) {
  for (const [obj, names] of [
    [globalThis, ['window', 'document', 'ImageBitmap', 'createImageBitmap', 'requestAnimationFrame', '__fcBlobImages', '__fcTexSmall']],
    [Texture.prototype, ['needsUpdate', '__fcTextureGate']],
  ]) for (const key of names) {
    const old = Object.getOwnPropertyDescriptor(obj, key);
    t.after(() => { if (old) Object.defineProperty(obj, key, old); else delete obj[key]; });
  }
  const frames = [];
  let clock = 0;
  t.mock.method(performance, 'now', () => clock);
  Object.assign(globalThis, {
    window: globalThis,
    document: { body: { classList: { contains: key => key === 'city-ready' } }, createElementNS() {} },
    ImageBitmap: class { width = 1024; height = 1024; close() { this.width = this.height = 0; } },
    createImageBitmap: async () => new ImageBitmap(),
    requestAnimationFrame: callback => frames.push(callback),
  });
  t.mock.method(TextureLoader.prototype, 'load', (url, loaded) => {
    const map = new Texture(new ImageBitmap());
    queueMicrotask(() => { map.needsUpdate = true; loaded(map); });
    return map;
  });
  // Spend the frame budget on one upload so each intermediate state is observable.
  const renderer = { renderBufferDirect() {}, initTexture() { clock += PLAY_FRAME_MS + 1; } };
  const stats = installTextureGate({ renderer });
  return {
    stats,
    draw: material => renderer.renderBufferDirect({}, { isScene: true }, {}, material, {}, null),
    async frame() {
      clock += 16; // Stay within the idle queue delay. Only requested scans should advance.
      for (const cb of frames.splice(0)) cb(clock);
      await new Promise(resolve => setImmediate(resolve));
    },
  };
}

function scan(material) {
  const shader = { uniforms: {}, fragmentShader: '' };
  material.onBeforeCompile(shader, {});
  return ['fcSurfaceAlbedo', 'fcSurfaceNormal', 'fcSurfaceOrm'].map(key => shader.uniforms[key]?.value);
}

test('streamed road, ground and Ferry deck keep their base appearance until each scan is drawable', async t => {
  const { stats, draw, frame } = openCity(t);
  const materials = Object.fromEntries(['road', 'roadUv', 'freewayUv', 'ground'].map(key => [key, new MeshStandardMaterial()]));
  const deck = new MeshStandardMaterial({ color: 0x989694 });
  const tint = deck.color.clone();
  await frame();
  for (const material of [...Object.values(materials), deck]) draw(material);
  const calls = [];
  const load = () => loadSurfaceTextures(materials, async () => new Uint8Array([1]), {
    waitForMaps: waitForSurfaceMaps, onAsphaltAlbedo: texture => calls.push(texture.version),
  });
  const city = load();
  useDeckMaps(deck, 'concrete');
  await frame();
  assert.equal(stats.held, 9);
  assert.deepEqual(calls, [], 'crosswalks must not sample an empty albedo');
  assert.equal(deck.map, null);
  assert.deepEqual(deck.color, tint);
  for (let i = 0; i < 20; i++) {
    for (const material of [...Object.values(materials), deck]) {
      const maps = material === deck ? [deck.map, deck.normalMap, deck.roughnessMap] : scan(material);
      assert.ok(maps.every(m => !m) || maps.every(m => m?.version > 0), 'no partial or version-zero set');
      draw(material);
    }
    if (!deck.map) assert.deepEqual(deck.color, tint);
    if (deck.map && city.state === 'ready') break;
    await frame();
  }
  assert.ok(deck.map?.version > 0 && deck.aoMap === deck.roughnessMap);
  for (const material of Object.values(materials)) assert.ok(scan(material).every(m => m?.version > 0));
  assert.equal(calls.length, 1);
  assert.ok(calls[0] > 0);
  city.dispose();
  const abandoned = load();
  await frame();
  abandoned.dispose();
  for (let i = 0; i < 10; i++) await frame();
  assert.equal((await abandoned.ready).disposed, true);
  assert.equal(calls.length, 1);
  for (const material of Object.values(materials)) assert.ok(scan(material).every(m => !m));
});

test('a picture closed while queued fails the handoff instead of enabling a blank map', async t => {
  const { frame } = openCity(t);
  await frame();
  const map = new Texture(new ImageBitmap());
  map.needsUpdate = true;
  const ready = waitForSurfaceMaps([map]);
  map.image.close();
  await frame();
  assert.equal(await ready, false);
  assert.equal(map.version, 0);
});
