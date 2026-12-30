// node --test waterfront/look/live-reflection.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { streetReflection } from '../load-time/street-mirror.mjs';
import { EVERY, createLiveReflection, sameSky, skySignature } from './live-reflection.js';
import { createSkyUniforms } from '../art/sky.js';

/** Run the compressed street loader and PMREM with a renderer that records the two sky passes. */
async function rig(t, skyMirror = true) {
  let closed = false, released = false;
  const samples = [];
  t.mock.method(globalThis, 'fetch', async () => new Response('mock panorama'));
  const bitmap = globalThis.createImageBitmap;
  globalThis.createImageBitmap = async () => ({ width: 512, height: 256, close() { closed = true; } });
  t.after(() => { if (bitmap) globalThis.createImageBitmap = bitmap; else delete globalThis.createImageBitmap; });
  let target = 'screen';
  const renderer = { xr: { enabled: false }, shadowMap: { autoUpdate: true }, autoClear: true, toneMapping: 0, capabilities: { reversedDepthBuffer: false },
    getRenderTarget: () => target, setRenderTarget: (t) => { target = t; }, render: (object) => {
      if (object.material?.uniforms?.steps) target.addEventListener('dispose', () => { released = true; });
      const source = object.children?.[0]?.material?.uniforms?.tStreet;
      if (source) samples.push(source.value);
    }, clear() {}, getClearColor: (c) => c, getClearAlpha: () => 1, setClearColor() {},
    getActiveCubeFace: () => 0, getActiveMipmapLevel: () => 0, compile() {} };
  const env = await streetReflection(renderer, 'reflection.webp', skyMirror);
  assert.equal(closed, true);
  assert.equal(released, !skyMirror);
  t.after(() => env.dispose());
  const live = skyMirror ? createLiveReflection(renderer, env) : null;
  if (live) t.after(() => live.dispose());
  return { live, renderer, sky: createSkyUniforms(null), at: () => target, env, samples };
}

test('the static mirror releases its WebP target immediately', async (t) => {
  const { env } = await rig(t, false);
  assert.equal(env.street, undefined);
  assert.equal(env.filter, undefined);
});

test('the mirrored sky is drawn once, and again only when the sky changes', async (t) => {
  const { live, sky, at, renderer, env, samples } = await rig(t);
  assert.equal(live.update(null, 0.1), false);
  assert.equal(live.update(sky, 0.1), true);
  assert.equal(env.street.texture.isTexture, true);
  assert.deepEqual(samples, [env.street.texture, env.street.texture]);
  assert.equal(at(), 'screen');
  assert.equal(renderer.shadowMap.autoUpdate, true);
  for (let i = 0; i < 200; i++) assert.equal(live.update(sky, 0.1), false);
  sky.uZenith.value.set(0.2, 0.4, 0.9);
  live.update(sky, 0.1); live.update(sky, 0.1);
  assert.equal(live.info().count, 2);
});

test('a fading weather draws a few pictures, not one a frame, and ends on the last sky', async (t) => {
  const { live, sky } = await rig(t);
  live.update(sky, 0.1);
  const dt = 1 / 60, frames = Math.round(4 / dt);
  for (let i = 1; i <= frames; i++) { sky.uZenith.value.setScalar(i / frames); live.update(sky, dt); }
  for (let i = 0; i < 5; i++) live.update(sky, dt);
  assert.ok(live.info().count <= 3 + Math.ceil(4 / EVERY), `${live.info().count}`);
  assert.equal(live.update(sky, 10), false);
});

test('the moving clouds alone do not count as another sky', () => {
  const sky = createSkyUniforms(null), before = skySignature(sky);
  sky.uWindLow.value.set(5, 5, 5, 5); sky.uStrip.value.y = 0.4;
  assert.ok(sameSky(before, skySignature(sky)));
});

test('phones and ?skyMirror=0 keep the gray picture', () => {
  assert.match(readFileSync(new URL('../main.js', import.meta.url), 'utf8'), /const skyMirror = !low && params\.get\('skyMirror'\) !== '0';/);
});
