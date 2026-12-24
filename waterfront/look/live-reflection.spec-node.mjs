// node --test waterfront/look/live-reflection.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as T from 'three';
import { EVERY, createLiveReflection, sameSky, skySignature } from './live-reflection.js';
import { createSkyUniforms } from '../art/sky.js';

/** A renderer that only counts: the pictures drawn, and the target it is left with. */
function rig() {
  let target = 'screen', drawn = 0;
  const renderer = { xr: { enabled: false }, shadowMap: { autoUpdate: true }, autoClear: true, toneMapping: 0, capabilities: { reversedDepthBuffer: false },
    getRenderTarget: () => target, setRenderTarget: (t) => { target = t; }, render: () => { drawn++; }, clear() {}, getClearColor: (c) => c, getClearAlpha: () => 1, setClearColor() {},
    getActiveCubeFace: () => 0, getActiveMipmapLevel: () => 0, compile() {} };
  const street = new T.DataTexture(new Uint16Array(512 * 256 * 4), 512, 256, T.RGBAFormat, T.HalfFloatType);
  street.mapping = T.EquirectangularReflectionMapping;
  const filter = new T.PMREMGenerator(renderer), env = Object.assign(filter.fromEquirectangular(street), { street, filter });
  drawn = 0;
  return { live: createLiveReflection(renderer, env), renderer, sky: createSkyUniforms(null), at: () => target, drawn: () => drawn, env };
}

test('the mirrored sky is drawn once, and again only when the sky changes', () => {
  const { live, sky, at, renderer } = rig();
  assert.equal(live.update(null, 0.1), false);
  assert.equal(live.update(sky, 0.1), true);
  assert.equal(at(), 'screen');
  assert.equal(renderer.shadowMap.autoUpdate, true);
  for (let i = 0; i < 200; i++) assert.equal(live.update(sky, 0.1), false);
  sky.uZenith.value.set(0.2, 0.4, 0.9);
  live.update(sky, 0.1); live.update(sky, 0.1);
  assert.equal(live.info().count, 2);
});

test('a fading weather draws a few pictures, not one a frame, and ends on the last sky', () => {
  const { live, sky } = rig();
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
