// LC_ALL=C node --test waterfront/california-jump/glass-sun.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { GLASS_SUN, capFragment, capGlassSun, capGlassUnder } from './glass-sun.mjs';
import { softHold } from './cam-ease.mjs';

const FRAG = '#include <common>\nvoid main() {\n#include <lights_fragment_maps>\n}';

test('glass sun cap: the shader gets the cap after the environment light, once', () => {
  const out = capFragment(FRAG, 0.6);
  assert.match(out, /#define FC_SKY_MOST 0\.6000/);
  assert.ok(out.indexOf('fcSkyCap( radiance )') > out.indexOf('#include <lights_fragment_maps>'));
  assert.match(out, /clearcoatRadiance = fcSkyCap/);
  assert.equal(capFragment(out, 0.6), out, 'idempotent');
  assert.equal(capFragment('void main() {}'), 'void main() {}', 'no chunks: unchanged');
});

test('glass sun cap: materials by name, patched once, own program key', () => {
  const glass = { name: 'street-life:real-glass', userData: {} }, paint = { name: 'street-life:real-paint', userData: {} };
  const root = { traverse(f) { for (const o of [{ material: glass }, { material: [paint, glass] }, {}]) f(o); } };
  assert.equal(capGlassUnder(root), 1);
  assert.equal(capGlassUnder(root), 0);
  assert.equal(paint.onBeforeCompile, undefined);
  assert.equal(glass.userData.fcSkyCap, GLASS_SUN.most);
  assert.match(glass.customProgramCacheKey(), /fcSkyCap/);
  const sh = { fragmentShader: FRAG };
  glass.onBeforeCompile(sh);
  assert.match(sh.fragmentShader, /fcSkyCap/);
  assert.equal(capGlassSun(glass), false);
});

test('taxi-land rest: softHold follows, then eases to the hold, never past it', () => {
  assert.equal(softHold(60, 74, 4), 60);
  assert.equal(softHold(70, 74, 4), 70);
  let last = -Infinity;
  for (let x = 70; x < 120; x += 0.5) { const y = softHold(x, 74, 4); assert.ok(y >= last && y < 74); last = y; }
  assert.ok(Math.abs((softHold(70.01, 74, 4) - 70) / 0.01 - 1) < 0.01, 'same slope at the knee');
});
