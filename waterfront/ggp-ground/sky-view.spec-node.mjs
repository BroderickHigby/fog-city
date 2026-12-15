// The sky light under the park's crowns (sky-view.mjs): the numbers, the GLSL and where the two park
// ground materials put it. ground-material.js and walk-material.js import Vite assets, so their source is read as text.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as T from 'three';
import { decodePng } from '../../scripts/qa/waterfront/postcards/png.mjs';
import { MASK_W, MASK_H, SHADE_BASE, SHADE_SPAN, KEEP_BELOW } from './mask-codec.mjs';
import { CANOPY_SKY, SKY_VIEW_PARS, SKY_VIEW_LIGHT, skyView } from './sky-view.mjs';

const source = (file) => readFileSync(new URL(file, import.meta.url), 'utf8');

test('open ground sees the whole sky; a crown hides some of it, a trunk and a dense grove most; none of it far away', () => {
  assert.equal(skyView(0), 1);
  assert.equal(skyView(0.62, 0), 1, 'the aerial far away already shows the crowns');
  const single = skyView(0.62), dense = skyView(1);
  assert.ok(single > 0.55 && single < 0.7, `under one crown ${single}`);
  assert.ok(dense >= 0.35 && dense < 0.5, `dense grove ${dense}`);
  for (let c = 0; c < 1; c += 0.05) assert.ok(skyView(c + 0.05) < skyView(c));
  assert.ok(CANOPY_SKY > 0 && CANOPY_SKY <= 0.65);
});

test('over the real park mask: the open lawns keep their light, the grove floors lose part of the sky', () => {
  const mask = decodePng(readFileSync(new URL('./mask.png', import.meta.url)));
  let open = 0, openSum = 0, under = 0, underSum = 0;
  for (let i = 0; i < MASK_W * MASK_H; i += 7) {
    const b = mask.data[i * 4 + 2];
    if (b < KEEP_BELOW) continue;
    const crown = Math.max(0, Math.min(1, (b - SHADE_BASE) / SHADE_SPAN)), v = skyView(crown);
    if (crown < 0.05) { open++; openSum += v; } else if (crown > 0.5) { under++; underSum += v; }
  }
  assert.ok(open > 1000 && under > 1000);
  assert.ok(openSum / open > 0.98, 'open lawn ' + openSum / open);
  const u = underSum / under;
  assert.ok(u > 0.4 && u < 0.7, 'grove floors ' + u);
});

test('the GLSL scales only the indirect light, before three\'s own ambient occlusion, with no uniform or texture', () => {
  assert.match(SKY_VIEW_PARS, /^float ggSkyView = 1\.0;$/);
  assert.match(SKY_VIEW_LIGHT, /reflectedLight\.indirectDiffuse \*= ggSkyView;/);
  assert.match(SKY_VIEW_LIGHT, /reflectedLight\.indirectSpecular \*= ggSkyView;/);
  assert.doesNotMatch(SKY_VIEW_LIGHT, /direct(Diffuse|Specular)\b(?<!indirectDiffuse|indirectSpecular)|uniform|texture/);
  assert.ok(SKY_VIEW_LIGHT.trimEnd().endsWith('#include <aomap_fragment>'), 'three\'s own AO chunk stays, after it');
  // the anchor exists in three's physical shader, after the lights are summed
  const fs = T.ShaderLib.physical.fragmentShader;
  assert.equal(fs.split('#include <aomap_fragment>').length, 2);
  assert.ok(fs.indexOf('#include <lights_fragment_end>') < fs.indexOf('#include <aomap_fragment>'));
});

test('the park ground and the park walk set the sky view from the crown mask; the Panhandle walk keeps its program', () => {
  const ground = source('./ground-material.js'), walk = source('./walk-material.js');
  assert.match(ground, /ggSkyView = 1\.0 - \$\{CANOPY_SKY\.toFixed\(2\)\} \* m\.z \* near;/);
  assert.match(ground, /\.replace\('#include <aomap_fragment>', SKY_VIEW_LIGHT\)/);
  assert.match(ground, /'ggp-ground-v4'/);
  assert.match(walk, /\$\{free \? '' : `ggSkyView = 1\.0 - \$\{CANOPY_SKY\.toFixed\(2\)\} \* m\.z;`\}/);
  assert.match(walk, /free \? '#include <aomap_fragment>' : SKY_VIEW_LIGHT/);
  assert.match(walk, /free \? 'ggp-walk-v1-free' : 'ggp-walk-v2'/);
});
