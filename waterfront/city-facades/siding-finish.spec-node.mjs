// LC_ALL=C node --test waterfront/city-facades/siding-finish.spec-node.mjs
// Lap siding's paint on Medium and up (city-facades/siding-finish.js). The colour it fixes is modelled in
// look/sky-fill.spec-node.mjs (the jefferson siding tests); this holds the shader edit.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { createSharedMaterials } from '../../src/render/materials.ts';
import { patchWindowAtlasShader } from '../../src/render/window-atlas.ts';
import { patchBuildingAir } from '../city-air/shaders.js';
import { installFacadeDepth, DEPTH_KEY } from './facade-depth.js';
import { SIDING_ANCHOR, SIDING_GLSL, SIDING_LAYER, SIDING_MATTE, kitRoughness, patchSidingFinish } from './siding-finish.js';
import { patchSkyFillChunk } from '../look/sky-fill.js';
import { canCompile, compile } from '../landscape/shader-compile.mjs';

const count = (s, x) => s.split(x).length - 1;
function compiled(material) {
  const lib = THREE.ShaderLib.standard;
  const shader = { uniforms: THREE.UniformsUtils.clone(lib.uniforms), vertexShader: lib.vertexShader, fragmentShader: lib.fragmentShader, defines: {} };
  material.onBeforeCompile(shader, {});
  return shader;
}

test('the kit: layer 4 is the lap siding, the one matte wall with a satin roughness; the paint takes the building\'s', () => {
  const kit = JSON.parse(readFileSync(new URL('../../public/textures/facades/facade-kit.json', import.meta.url), 'utf8'));
  assert.equal(kit.layers[SIDING_LAYER].name, 'siding-lap');
  const facadeTextures = readFileSync(new URL('../../src/render/facade-textures.ts', import.meta.url), 'utf8');
  assert.match(facadeTextures, /if \( family < 3\.5 \) return seed > 0\.55 \? 4 : 3;/, 'homes and shops past seed 0.55 are siding');
  const materials = readFileSync(new URL('../../src/render/materials.ts', import.meta.url), 'utf8');
  assert.match(materials, /new THREE\.MeshStandardMaterial\(\{ vertexColors: true, roughness: 0\.82, metalness: 0\.0, name: "fc:building" \}\)/);
  // the boards' mean (0.556, measured from facade-kit-detail.webp's blue channel) ends at the building material's 0.82
  assert.ok(Math.abs(kitRoughness(0.556, SIDING_LAYER) - 0.82) < 0.01);
  for (let r = 0; r <= 1; r += 0.05) {
    const m = kitRoughness(r, SIDING_LAYER);
    assert.ok(m >= r && m <= 1, `${r} -> ${m}`);
    assert.ok(Math.abs((m - kitRoughness(0.5, SIDING_LAYER)) - (1 - SIDING_MATTE) * (r - 0.5)) < 1e-12, 'the boards keep 40 % of their variation');
    for (const layer of [0, 1, 2, 3, 5]) assert.equal(kitRoughness(r, layer), r, `layer ${layer} as it was`);
    assert.equal(kitRoughness(r, SIDING_LAYER, false), r, 'without the sky light (Low): as it was');
  }
  assert.ok(SIDING_MATTE > 0 && SIDING_MATTE < 1);
});

test('the patch: one line after the kit\'s roughness, siding only, only where look/sky-fill.js marks the map as the sky', () => {
  const src = compiled(createSharedMaterials().building).fragmentShader;
  assert.equal(count(src, SIDING_ANCHOR), 1, 'materials.ts reads the kit roughness once');
  const out = patchSidingFinish(src);
  assert.ok(out);
  assert.equal(out.replace(SIDING_GLSL, ''), src, 'nothing else changes');
  assert.ok(out.indexOf(SIDING_ANCHOR) < out.indexOf(SIDING_GLSL) && out.indexOf(SIDING_GLSL) < out.indexOf('roughnessFactor = mix( roughnessFactor, fcKitRough, fcKitWall );'));
  assert.ok(out.indexOf('int fcKitIx = fcKitLayerFor( fcFamily, fcSeed );') < out.indexOf(SIDING_GLSL), 'the layer is known');
  assert.equal(patchSidingFinish(out), null, 'once');
  assert.equal(patchSidingFinish(src.replace(SIDING_ANCHOR, '// gone')), null);
  assert.equal(patchSidingFinish(null), null);
  assert.match(SIDING_GLSL, /^\s*#ifdef WF_SKY_FILL\n[^\n]*\n\s*fcKitRough = mix\( fcKitRough, 1\.0, 0\.60 \* float\( fcKitIx == 4 \) \);\n#endif$/);
  // WebKit-safe: no loops, derivatives, discard, division or transcendental
  assert.ok(!/\bdiscard\b|dFdx|dFdy|fwidth|\bfor\s*\(|\bwhile\b|\bpow\(|\bsqrt\(|normalize\(|\//.test(SIDING_GLSL.replace(/\/\/[^\n]*/g, '')));
  // the gate: three's chunk as look/sky-fill.js patches it defines WF_SKY_FILL only with the cube-UV map; Low's does not
  assert.ok(!THREE.ShaderChunk.lights_pars_begin.includes('WF_SKY_FILL'));
  const pars = patchSkyFillChunk(THREE.ShaderChunk.lights_pars_begin);
  assert.ok(pars.includes('#define WF_SKY_FILL'));
  const inc = [...THREE.ShaderLib.standard.fragmentShader.matchAll(/#include <(\w+)>/g)].map((m) => m[1]);
  assert.ok(inc.indexOf('lights_pars_begin') < inc.indexOf('color_fragment'), 'the define is in before the kit reads its layer');
});

test('install: facade-depth\'s wrap carries it; same key, uniforms and programs; the atlas and air still patch after it', () => {
  const shared = createSharedMaterials();
  const before = compiled(shared.building);
  const key = shared.building.customProgramCacheKey();
  installFacadeDepth(shared);
  assert.equal(shared.building.customProgramCacheKey(), `${key}|${DEPTH_KEY}`, 'no new key segment');
  for (const m of [shared.building, shared.buildingFlat]) {
    const after = compiled(m);
    assert.equal(count(after.fragmentShader, SIDING_GLSL), 1, m.name);
    assert.deepEqual(Object.keys(after.uniforms).sort(), Object.keys(before.uniforms).sort(), 'no new uniforms');
    assert.ok(patchBuildingAir(patchWindowAtlasShader(after.fragmentShader, 6, 256)), 'atlas and air after it');
  }
});

// The kit's own declarations (src/render/facade-textures.ts PARS, added by its loader with the textures).
function kitPars() {
  const src = readFileSync(new URL('../../src/render/facade-textures.ts', import.meta.url), 'utf8');
  const at = src.indexOf('const PARS = /* glsl */ `') + 'const PARS = /* glsl */ `'.length;
  return src.slice(at, src.indexOf('`;', at)).replace('${FACADE_KIT_LAYER_COUNT}', '6');
}

test('the building shader compiles as GLSL ES 3.00 with the kit and the siding paint, on Medium (define) and Low (none)', { skip: !canCompile && 'glslangValidator is not installed' }, () => {
  const keep = THREE.ShaderChunk.lights_pars_begin;
  const shared = createSharedMaterials();
  installFacadeDepth(shared);
  const shader = compiled(shared.building);
  assert.ok(shader.fragmentShader.includes(SIDING_GLSL));
  shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\n${kitPars()}`);
  const defines = { STANDARD: '', USE_ENVMAP: '', ENVMAP_TYPE_CUBE_UV: '', ENVMAP_MODE_REFLECTION: '', ENVMAP_BLENDING_NONE: '',
    CUBEUV_TEXEL_WIDTH: 0.0026, CUBEUV_TEXEL_HEIGHT: 0.002, CUBEUV_MAX_MIP: '7.0' };
  try {
    assert.equal(compile(shader, { defines }), '', 'Low: three\'s chunk');
    THREE.ShaderChunk.lights_pars_begin = patchSkyFillChunk(keep);
    assert.equal(compile(shader, { defines }), '', 'Medium: the sky fill defines WF_SKY_FILL');
    // and the line is live there: a broken siding line fails only with the define
    const broken = { ...shader, fragmentShader: shader.fragmentShader.replace('float( fcKitIx == 4 )', 'fcKitIx == 4') };
    assert.notEqual(compile(broken, { defines }), '', 'the siding line is compiled on Medium');
    THREE.ShaderChunk.lights_pars_begin = keep;
    assert.equal(compile(broken, { defines }), '', 'and skipped on Low');
  } finally { THREE.ShaderChunk.lights_pars_begin = keep; }
});
