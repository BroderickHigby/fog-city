import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import { createSharedMaterials } from '../../src/render/materials.ts';
import { patchWindowAtlasShader } from '../../src/render/window-atlas.ts';
import { patchBuildingAir } from '../city-air/shaders.js';
import {
  DEPTH_ANCHORS, DEPTH_GLSL, DEPTH_KEY, GLASS_F0, MAX_SLOPE, RECESS_M, RECESS_SPREAD,
  fresnel, installFacadeDepth, patchFacadeDepth, recessDepth, revealHit,
} from './facade-depth.js';

const LIGHTS = THREE.ShaderChunk.lights_fragment_begin;

function compiled(material) {
  const lib = THREE.ShaderLib.standard;
  const shader = { uniforms: THREE.UniformsUtils.clone(lib.uniforms), vertexShader: lib.vertexShader, fragmentShader: lib.fragmentShader, defines: {} };
  material.onBeforeCompile(shader, {});
  return shader;
}
const baseFragment = () => compiled(createSharedMaterials().building).fragmentShader;
const count = (s, x) => s.split(x).length - 1;

test('glass sits deepest in stone and brick, near the face in sash and curtain walls', () => {
  const at = (family) => recessDepth(family, 0);
  assert.ok(at(0) > at(2) && at(2) > at(1) && at(1) > at(3) && at(3) > at(4));
  assert.ok(at(4) < 0.05, 'curtain-wall glass is nearly flush');
  assert.equal(recessDepth(2, 0.5, { shop: true }), recessDepth(4, 0.5, { shop: true }), 'a shopfront is a shopfront');
  assert.equal(recessDepth(1, 0.3, { character: false }), recessDepth(-1, 0.3), 'unclassified walls share one depth');
  for (let s = 0; s <= 1; s += 0.01) {
    const d = recessDepth(0, s) / RECESS_M.stone;
    assert.ok(d >= 1 - RECESS_SPREAD - 1e-9 && d <= 1 + RECESS_SPREAD + 1e-9, `seed ${s}: ${d}`);
  }
  assert.ok(Number.isFinite(recessDepth(NaN, NaN)));
});

test('head-on, the whole opening is glass; from the side, the near jamb hides a strip as wide as depth x slope', () => {
  const box = [0, 0, 1.2, 1.8], d = 0.2;
  for (const p of [[0.01, 0.9], [0.6, 0.01], [1.19, 1.79]]) assert.equal(revealHit(p, box, d, { along: 0, up: 0, out: 1 }).face, 'glass');
  // Eye 45 degrees to the +u side: the ray runs toward -u and meets the left jamb within 0.2 m of it.
  const side = { along: Math.SQRT1_2, up: 0, out: Math.SQRT1_2 };
  assert.equal(revealHit([0.15, 0.9], box, d, side).face, 'left');
  assert.ok(Math.abs(revealHit([0.15, 0.9], box, d, side).depth - 0.15) < 1e-9);
  assert.equal(revealHit([0.25, 0.9], box, d, side).face, 'glass');
  assert.equal(revealHit([1.15, 0.9], box, d, { ...side, along: -side.along }).face, 'right');
  // From the street below, the head soffit shows at the top; from above, the sill at the bottom.
  const below = { along: 0, up: -0.6, out: 0.8 }, above = { along: 0, up: 0.6, out: 0.8 };
  assert.equal(revealHit([0.6, 1.75], box, d, below).face, 'head');
  assert.equal(revealHit([0.6, 0.05], box, d, below).face, 'glass');
  assert.equal(revealHit([0.6, 0.05], box, d, above).face, 'sill');
  // In a corner the reveal the ray meets first wins.
  assert.equal(revealHit([0.02, 1.7], box, d, { along: 0.6, up: -0.6, out: 0.5 }).face, 'left');
  assert.equal(revealHit([0.1, 1.78], box, d, { along: 0.6, up: -0.6, out: 0.5 }).face, 'head');
  // Grazing views are capped, so some glass stays in view down a street.
  const grazing = { along: 0.999, up: 0, out: 0.04 };
  assert.equal(revealHit([0.2 * MAX_SLOPE + 0.01, 0.9], box, d, grazing).face, 'glass');
});

test('Fresnel: float glass reflects 4 % head-on and everything at grazing, coated glass more', () => {
  assert.ok(Math.abs(fresnel(GLASS_F0.clear, 1) - 0.04) < 1e-12);
  assert.equal(fresnel(GLASS_F0.clear, 0), 1);
  let last = 0;
  for (let c = 1; c >= 0; c -= 0.05) { const r = fresnel(0.04, c); assert.ok(r >= last); last = r; }
  assert.ok(fresnel(GLASS_F0.coated, 0.7) > fresnel(GLASS_F0.clear, 0.7));
  assert.ok(Number.isFinite(fresnel(0.04, -1)) && Number.isFinite(fresnel(0.04, 2)));
});

test('the patch lands on the real building shader, every edit once', () => {
  const src = baseFragment();
  const out = patchFacadeDepth(src, LIGHTS);
  assert.ok(out, 'all anchors present in materials.ts');
  assert.equal(count(out, 'float fcDepthSun = 1.0;'), 1);
  assert.equal(count(out, 'directLight.color *= fcDepthSun;'), 1, 'the recess shade dims the sun only');
  assert.equal(count(out, '#include <lights_fragment_begin>'), 0);
  assert.equal(count(out, 'pane -= fcSv * fcRd'), 1);
  assert.equal(count(out, 'fcDayReflection = sky * stockTint'), 0, 'the old veil is replaced');
  assert.equal(count(out, 'glass *= 1.0 - min( 0.82, veil * 2.35 );'), 0);
  assert.ok(out.indexOf('vec2 fcSv') < out.indexOf('pane -= fcSv'), 'the recess is known before the sash bars');
  assert.ok(out.indexOf('fcDepthFace *= w') < out.indexOf(DEPTH_ANCHORS.glassMix));
  assert.ok(out.indexOf('normal = normalize( mix( normal') < out.indexOf('#include <emissivemap_fragment>'));
  // No new uniforms, textures, loops, discards or derivatives: same program inputs, flat cost.
  assert.equal(count(out, 'uniform '), count(src, 'uniform ') + count(LIGHTS, 'uniform '));
  const added = out.length - src.length;
  assert.ok(added > 0 && added < 16000, `added ${added} characters`);
  for (const [name, glsl] of Object.entries(DEPTH_GLSL)) {
    assert.ok(out.includes(glsl.trim()), `${name} is in the shader`);
    for (const bad of ['discard', 'for (', 'for(', 'while', 'texture', 'dFdx', 'dFdy', 'fwidth', 'uniform ', 'inversesqrt']) assert.ok(!glsl.includes(bad), `${name}: ${bad}`);
  }
});

test('any missing anchor leaves the shader alone', () => {
  const src = baseFragment();
  for (const [key, anchor] of Object.entries(DEPTH_ANCHORS)) {
    if (key === 'lights' || key === 'sun') continue;
    assert.equal(patchFacadeDepth(src.replace(anchor, '// gone'), LIGHTS), null, key);
  }
  assert.equal(patchFacadeDepth(src, LIGHTS.replace(DEPTH_ANCHORS.sun, '')), null);
  assert.equal(patchFacadeDepth(null, LIGHTS), null);
  // Lights already inlined by another patch: the sun line in the text is used instead.
  const inlined = src.replace(DEPTH_ANCHORS.lights, LIGHTS);
  assert.equal(count(patchFacadeDepth(inlined, LIGHTS), 'directLight.color *= fcDepthSun;'), 1);
  assert.equal(patchFacadeDepth(src.replace(DEPTH_ANCHORS.lights, '// lit elsewhere'), LIGHTS), null);
});

test('the window atlas and city-air still find their lines, in either order', () => {
  const src = baseFragment();
  const mineFirst = patchFacadeDepth(src, LIGHTS);
  const atlasAfter = patchWindowAtlasShader(mineFirst, 6, 256);
  assert.ok(atlasAfter, 'atlas after facade-depth');
  assert.ok(patchBuildingAir(atlasAfter), 'air after both');
  const othersFirst = patchBuildingAir(patchWindowAtlasShader(src, 6, 256));
  const mineLast = patchFacadeDepth(othersFirst, LIGHTS);
  assert.ok(mineLast, 'facade-depth after atlas and air');
  assert.ok(mineLast.indexOf('fcAtlasCell( id, fcFamily, fcSeed )') < mineLast.indexOf('vec2 fcSv'), 'the room is chosen before the glass is lit');
});

test('install wraps both building materials once and keeps one program each', () => {
  const shared = createSharedMaterials();
  const before = compiled(shared.building);
  const keyBefore = shared.building.customProgramCacheKey();
  assert.deepEqual(installFacadeDepth(shared), ['fc:building', 'fc:building-flat']);
  assert.deepEqual(installFacadeDepth(shared), [], 'a second install does nothing');
  assert.equal(shared.building.customProgramCacheKey(), `${keyBefore}|${DEPTH_KEY}`);
  assert.equal(shared.buildingFlat.customProgramCacheKey(), shared.building.customProgramCacheKey());
  const after = compiled(shared.building);
  assert.deepEqual(Object.keys(after.uniforms).sort(), Object.keys(before.uniforms).sort(), 'no new uniforms');
  assert.ok(after.fragmentShader.includes('fcDepthSun') && compiled(shared.buildingFlat).fragmentShader.includes('fcDepthSun'));
  assert.equal(after.vertexShader, before.vertexShader);
  assert.deepEqual(installFacadeDepth({}), []);
});

test('Low keeps its shader: the city installs the depth only off Low, before the atlas can wrap it', () => {
  const city = fs.readFileSync(new URL('../city.js', import.meta.url), 'utf8');
  const call = city.indexOf('if (!low) installFacadeDepth(shared);');
  assert.ok(call > 0);
  assert.ok(call > city.indexOf("const low = typeof location !== 'undefined'"));
  assert.ok(call < city.indexOf('const loader = createTileLoader();'));
});
