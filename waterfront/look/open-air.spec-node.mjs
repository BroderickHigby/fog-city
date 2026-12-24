// node --test waterfront/look/open-air.spec-node.mjs
// The open sky and the haze: tall streets lose fill and squares keep it, haze grows with distance and thins with
// height, and both can be turned off.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BOUNCE, EYE_GLSL, FADE, OPEN_AIR_GLSL, OPEN_SKY_GLSL, STEPS, hazeShare, openShare, roofMask, setRoofs, veilColors } from './open-air.js';
import { lookSettings } from './settings.js';

const read = (file) => readFileSync(new URL(file, import.meta.url), 'utf8');

test('an open square keeps all its fill, and higher buildings leave less', () => {
  for (const wall of [false, true]) {
    assert.equal(openShare(0, wall), 1);
    let last = 1;
    for (let s = 0.1; s <= 1.001; s += 0.1) { const now = openShare(Math.min(1, s), wall); assert.ok(now < last && now >= 0); last = now; }
    assert.ok(openShare(1, wall) < 1e-9);
  }
});

test('the light the walls throw back is warmer than the sky they hide, and never none', () => {
  const [r, g, b] = BOUNCE;
  assert.ok(r > g && g > b && b > 0.3 && r < 1);
});

test('haze grows with distance, thins with height and stays between clear and full', () => {
  const h = (d, eye = 2, rise = 0) => hazeShare(0.0006, d, eye, rise, 130);
  assert.equal(h(0), 0);
  assert.ok(h(100) < h(400) && h(400) < h(2500) && h(2500) < 1);
  assert.ok(h(800, 2, 200) < h(800));      // looking up at a tower
  assert.ok(h(800, 200) < h(800));         // from a hilltop
  assert.ok(Math.abs(hazeShare(0.0006, 500, 0, 0, 130) - (1 - Math.exp(-0.3))) < 1e-9);
  assert.ok(Math.abs(h(800, 2, 2.599) - h(800, 2, 2.601)) < 1e-4); // the short form near level meets the long one
});

test('only day weathers have them, near streets keep their contrast, and Low has no finish at all', () => {
  const s = lookSettings('high');
  for (const w of ['clear', 'morning', 'golden', 'dusk']) {
    const { openSky, veil } = s.weather[w];
    assert.ok(openSky > 0 && openSky <= 1, w);
    assert.ok(hazeShare(veil.density, 50, 2, 0, veil.height) < 0.05, w);
  }
  for (const w of ['blue-hour', 'night', 'fog']) assert.ok(!s.weather[w].openSky && !s.weather[w].veil, w);
  assert.equal(lookSettings('low').post, false);
});

test('the looks reach across a street and end before the far city shades its own streets', () => {
  STEPS.reduce((a, b) => (assert.ok(b > a), b));
  assert.ok(STEPS.at(-1) * 1.25 < FADE[0] && FADE[0] < FADE[1]);
  assert.equal(OPEN_SKY_GLSL.match(/textureLod\(tRoofs/g).length, STEPS.length);
});

test('there is no roof picture until the far city has sent it', () => {
  setRoofs({ version: 0 }); assert.equal(roofMask(), null);
  const mask = { version: 1 }; setRoofs(mask); assert.equal(roofMask(), mask);
  setRoofs(null); assert.equal(roofMask(), null);
});

test('the haze takes the sky\'s own colours, and none without a sky', () => {
  assert.equal(veilColors(null), null);
  const c = veilColors({ uHaze: { value: { toArray: () => [0.3, 0.5, 0.8] } }, uHazeSun: { value: { toArray: () => [1.2, 0.8, 0.4] } }, uSkyShape: { value: { x: 2 } } });
  assert.ok(c.away.z > c.away.x && c.sun.x > c.sun.z && c.warm > 0);
});

test('the finish applies them in order, leaves the sky out of the eye, and the address turns them off', () => {
  const post = read('./post.js'), at = (s) => { const i = post.lastIndexOf(s); assert.ok(i > 0, s); return i; };
  assert.ok(at('openShade(') < at('veil(') && at('veil(') < at('openEye('));
  assert.match(post, /if \(d < 0\.99999\) lin = openEye\(lin\)/);
  assert.match(EYE_GLSL, /varying float vEye/);
  assert.match(OPEN_AIR_GLSL, /varying float vEye/);
  const look = read('./index.js');
  assert.match(look, /'openSky'/); assert.match(look, /'veil'/);
});

test('the haze stops growing at its furthest metre, and its warm share never takes the power of a negative number', () => {
  assert.match(OPEN_AIR_GLSL, /way\.y \* reach \/ max\(dist, 0\.01\)/);
  assert.match(OPEN_AIR_GLSL, /uVeil\.x \* reach \*/);
  assert.match(OPEN_AIR_GLSL, /float side = max\(/);
});
