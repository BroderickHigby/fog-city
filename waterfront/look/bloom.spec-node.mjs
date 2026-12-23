// node --test waterfront/look/bloom.spec-node.mjs
// The glow and the sun haze: their numbers per weather, and that a weather without glow costs nothing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createBloom } from './bloom.js';
import { lookSettings, weatherLook } from './settings.js';
import { WEATHER_IDS } from '../art/presets.js';

test('no glow means no passes', () => {
  let draws = 0;
  const bloom = createBloom({ render: () => { draws++; }, setRenderTarget() {}, getRenderTarget: () => null });
  assert.equal(bloom.render(null, { threshold: 0.9, knee: 0.1, intensity: 0 }), null);
  assert.equal(draws, 0);
  bloom.dispose?.();
});

test('glow and haze are sane in every weather, and lamps glow most at night', () => {
  const s = lookSettings('high'), glow = {};
  for (const id of WEATHER_IDS) {
    const { bloom, sunAir, mist } = weatherLook(s, id);
    if (bloom) {
      // The picture is already 0..1 when the glow is taken: a threshold of 1 or more would find nothing.
      assert.ok(bloom.threshold > 0.5 && bloom.threshold < 1 && bloom.knee > 0 && bloom.intensity >= 0, id);
      glow[id] = bloom.intensity;
    }
    if (sunAir) assert.ok(sunAir.strength >= 0 && sunAir.strength < 1 && sunAir.tight > 0, id);
    if (mist) assert.ok(mist.height > 0, id);
  }
  assert.ok(glow.night > glow.clear * 4);
});
