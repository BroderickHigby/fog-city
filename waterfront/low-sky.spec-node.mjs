// node --test waterfront/low-sky.spec-node.mjs
// The light sky of phones and the Low quality: clouds and a sun without any picture of their own.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { createLowSky } from './low-sky.js';
import { WEATHER_IDS } from './art/presets.js';

const scene = new T.Scene(), sky = createLowSky(scene, {});
const u = scene.children.find((o) => o.geometry?.type === 'SphereGeometry').material.uniforms;

test('the sky holds no texture', () => {
  assert.ok(Object.values(u).every((v) => !v.value?.isTexture));
});

test('clouds in every weather but the fog; a sun by day only', () => {
  for (const id of WEATHER_IDS) {
    sky.setWeather(id);
    assert.equal(u.cloudHold.value > 0, id !== 'fog', id);
    assert.equal(u.sunDisc.value, ['morning', 'clear', 'golden', 'dusk'].includes(id) ? 1 : 0, id);
  }
});
