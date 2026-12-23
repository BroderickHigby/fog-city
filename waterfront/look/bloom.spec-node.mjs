// node --test waterfront/look/bloom.spec-node.mjs
// The glow and the sun haze: their numbers per weather, and that a weather without glow costs nothing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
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

test('a lit building cannot turn into a white blob', () => {
  // The levels add up: near a floodlit front all of them are bright, so each is held back and so is the sum.
  const src = readFileSync(new URL('./bloom.js', import.meta.url), 'utf8'), post = readFileSync(new URL('./post.js', import.meta.url), 'utf8');
  const level = Number(src.match(/held\(vec3 c\) \{ return c \/ \(1\.0 \+ ([\d.]+) \*/)[1]);
  const sum = Number(post.match(/glow \/ \(1\.0 \+ ([\d.]+) \*/)[1]);
  const s = lookSettings('high');
  for (const id of WEATHER_IDS) {
    const { bloom } = weatherLook(s, id);
    if (!bloom) continue;
    const all = 5 * (1 / (1 + level)) * bloom.intensity, added = all / (1 + sum * all);
    assert.ok(added < 0.2, `${id}: ${added.toFixed(2)} of full white`);
  }
});
