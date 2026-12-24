// node --test waterfront/look/far-shadow.spec-node.mjs
// The city's shade past the shadow map: the sweep finds the same shade as walking toward the sun, the step keeps
// the sun's slope, and nothing is shaded twice.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CELL, PASSES, FAR_SHADOW_GLSL, sunStep, sweepLine } from './far-shadow.js';
import { lookSettings } from './settings.js';

test('a step is one texel on its longer side and climbs with the sun', () => {
  for (const [x, y, z] of [[1, 1, 0], [-0.72, 0.69, 0.068], [0.5, 0.2, -0.5], [0, 0.4, 1]]) {
    const s = sunStep({ x, y, z });
    assert.ok(Math.abs(Math.max(Math.abs(s.x), Math.abs(s.z)) - 1) < 1e-9);
    const metres = Math.hypot(s.x, s.z) * CELL;
    assert.ok(Math.abs(s.climb / metres - y / Math.hypot(x, z)) < 1e-9);
  }
  assert.equal(sunStep({ x: 1, y: 0.01, z: 0 }), null); // the sun is down
  assert.equal(sunStep({ x: 0, y: 1, z: 0 }), null);    // straight up: no shadow to cast
});

test('the doubling passes find the same shade as a walk toward the sun', () => {
  let seed = 7;
  const next = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const roofs = Array.from({ length: 300 }, () => (next() < 0.7 ? 0 : next() * 150));
  roofs.push(...Array(600).fill(0));
  const climb = 3.1, got = sweepLine(roofs, climb);
  for (let i = 0; i < 300; i++) {
    let want = -Infinity;
    for (let k = 1; k <= 2 ** (PASSES - 1); k++) want = Math.max(want, roofs[Math.min(roofs.length - 1, i + k)] - climb * k);
    assert.ok(Math.abs(got[i] - want) < 1e-6, `at ${i}: ${got[i]} for ${want}`);
  }
});

test('a tower shades the street behind it as far as the sun is low', () => {
  const roofs = Array(200).fill(0); roofs[150] = 100;
  const shade = sweepLine(roofs, 5);
  assert.ok(shade[131] > 0 && shade[129] <= 0); // 100 m high, 5 m a step: 20 steps
});

test('only sunny weathers cast it, and never at Low', () => {
  const s = lookSettings('high');
  for (const w of ['clear', 'morning', 'dusk']) assert.ok(s.weather[w].cast > 0, w);
  for (const w of ['blue-hour', 'night', 'fog']) assert.ok(!s.weather[w].cast, w);
  assert.equal(lookSettings('low').post, false);
});

test('nothing is shaded twice: the shadow map keeps its box, the far city leaves its shade to the finish', () => {
  assert.match(FAR_SHADOW_GLSL, /uCastNear/);
  const far = readFileSync(new URL('../far-city/shader.js', import.meta.url), 'utf8');
  assert.match(far, /fcFarCast > 0\.5 \) fcFarSunVis/);
});

test('a far wall keeps its direction through the steps of a 24-bit depth', () => {
  // The finish's own sums (post.js slope()): pixels one apart against pixels three apart, on a wall 340 m away.
  const near = 0.1, far = 30000, px = 0.0008, D = 340, tilt = 0.9;
  const zAt = (x) => -D / (1 + tilt * x);                       // a plane, seen through pixel x
  const stored = (z) => { const d = (far + (near * far) / z) / (far - near), n = 2 ** 24; return (near * far) / ((far - near) * (Math.round(d * n) / n) - far); };
  const point = (x) => { const z = stored(zAt(x)); return [x * -z, z]; };
  const angle = (a, b) => Math.atan2(a[1] - b[1], a[0] - b[0]);
  const spread = (reach) => { const all = Array.from({ length: 200 }, (_, i) => { const x = -0.1 + i * px; return angle(point(x + reach * px), point(x - (reach === 0.5 ? 0.5 : reach) * px)); }); return Math.max(...all) - Math.min(...all); };
  assert.ok(spread(3) < spread(0.5) / 3, `${spread(3)} against ${spread(0.5)}`);
});
