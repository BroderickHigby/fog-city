// node --test waterfront/harbor/hull-light.spec-node.mjs
// The moored hulls' surfaces and the sunlight the water throws onto them: the physics (Fresnel,
// band height, caustic energy), the shader code that mirrors it, the per-vertex surfaces of the
// code-built boats, and the boat material's program variants (no new program, nothing on Low).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as T from 'three';
import { prepareWorld } from '../world.mjs';
import { createBoatGeometries, createDockGeometry, SURFACES, surfaceFor } from './models.js';
import { PERIOD } from './motion.mjs';
import {
  BOUNCE, RIPPLE_CYCLES, RIPPLE_FADE, RIPPLE_MEAN, waterFresnel, bounceReach, waterBounce, ripplePhases, causticLines,
  hullLightFragmentPars, HULL_LIGHT_BOUNCE, HULL_LIGHT_ROUGHNESS, HULL_LIGHT_METALNESS,
  HULL_LIGHT_VERTEX_PARS, HULL_LIGHT_VERTEX_SURFACE, HULL_LIGHT_VERTEX_WORLD,
} from './hull-light.mjs';
import { createHarbor } from './index.js';

const sinDeg = (d) => Math.sin((d * Math.PI) / 180);
// The weathers' sun elevations (art/presets.js; clear is set from the clock, 16:30 in late May).
const DUSK = sinDeg(2.4), MORNING = sinDeg(17), CLEAR = sinDeg(44);

test('water reflects little of a high sun and most of a setting one (Fresnel, n = 1.33)', () => {
  assert.ok(Math.abs(waterFresnel(1) - 0.02) < 1e-9);
  assert.ok(waterFresnel(CLEAR) < 0.03, `clear ${waterFresnel(CLEAR)}`);
  assert.ok(waterFresnel(MORNING) > 0.15 && waterFresnel(MORNING) < 0.25, `morning ${waterFresnel(MORNING)}`);
  assert.ok(waterFresnel(DUSK) > 0.75, `dusk ${waterFresnel(DUSK)}`);
  let last = Infinity;
  for (let e = 0; e <= 90; e += 1) { const f = waterFresnel(sinDeg(e)); assert.ok(f <= last + 1e-12); last = f; }
});

test('the bounce is strong at dusk, faint by day, gone with the sun down, and lowest at dusk', () => {
  assert.ok(waterBounce(DUSK, 0) > 20 * waterBounce(CLEAR, 0), `${waterBounce(DUSK, 0)} vs ${waterBounce(CLEAR, 0)}`);
  assert.ok(waterBounce(DUSK, 0) <= BOUNCE.strength + 1e-9);
  assert.equal(waterBounce(-0.05, 0), 0);
  assert.ok(waterBounce(DUSK, 1.5) < 0.2 * waterBounce(DUSK, 0), 'at dusk the lit band hugs the waterline');
  assert.ok(bounceReach(MORNING) > 5 * bounceReach(DUSK), 'a morning sun lights the hull higher');
  assert.ok(bounceReach(0) >= BOUNCE.minReach && Number.isFinite(bounceReach(1)));
  // Below the water (a rolling hull's antifouling) counts as the waterline: no growth, no NaN.
  assert.equal(waterBounce(DUSK, -0.3), waterBounce(DUSK, 0));
});

test('the caustic lines keep the light\'s mean, stay bounded and wrap with the clock', () => {
  let seed = 7;
  const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  let sum = 0, min = Infinity, max = 0;
  const N = 120000;
  for (let i = 0; i < N; i++) {
    const v = causticLines(rnd() * 16 - 8, rnd() * 2, rnd() * 16 - 8, ripplePhases(rnd() * PERIOD));
    sum += v; min = Math.min(min, v); max = Math.max(max, v);
  }
  const mean = sum / N;
  assert.ok(Math.abs(mean - 1) < 0.04, `mean ${mean}`);
  assert.ok(min >= 0 && max <= 2 / RIPPLE_MEAN + 1e-9 && max > 4, `min ${min} max ${max}`);
  const a = ripplePhases(PERIOD - 1e-7), b = ripplePhases(-1e-7);
  for (let k = 0; k < 4; k++) assert.ok(Math.abs(a[k] - b[k]) < 1e-4, `phase ${k}`);
  for (const p of ripplePhases(1e6 + 0.3)) assert.ok(p >= 0 && p < 2 * Math.PI);
  for (const k of RIPPLE_CYCLES) assert.ok(Number.isInteger(k));
  const v = { x: 0, y: 0, z: 0, w: 0 };
  assert.equal(ripplePhases(12.5, v), v);
  assert.deepEqual([v.x, v.y, v.z, v.w], ripplePhases(12.5));
  assert.ok(RIPPLE_FADE[0] < RIPPLE_FADE[1] && RIPPLE_FADE[1] <= 60, 'lines fade before they could alias');
});

test('the shader\'s caustic is the same function as causticLines', () => {
  // The numeric literals of both bodies, in order (1 and the 1 / RIPPLE_MEAN factor aside).
  const numbers = (s) => (s.match(/(?<![\w.])\d+(?:\.\d+)?(?!\w)/g) ?? []).map(Number).filter((n) => n !== 1);
  const js = causticLines.toString(), glsl = hullLightFragmentPars(true).split('float harborCaustic')[1];
  const body = (src) => src.slice(src.indexOf('{') + 1, src.lastIndexOf('}'));
  const jsNums = numbers(body(js)), glNums = numbers(body(glsl));
  assert.equal(glNums.at(-1).toFixed(6), (1 / RIPPLE_MEAN).toFixed(6));
  assert.deepEqual(glNums.slice(0, -1), jsNums);
  assert.ok(jsNums.length >= 16, `${jsNums.length} coefficients`);
});

test('the added shader code is safe for WebGL2 on WebKit (no derivatives, loops, discards or new samplers)', () => {
  const all = [HULL_LIGHT_VERTEX_PARS, HULL_LIGHT_VERTEX_SURFACE, HULL_LIGHT_VERTEX_WORLD, hullLightFragmentPars(true),
    HULL_LIGHT_ROUGHNESS, HULL_LIGHT_METALNESS, HULL_LIGHT_BOUNCE].join('\n');
  for (const bad of [/dFd[xy]|fwidth/, /\bfor\s*\(|\bwhile\b/, /\bdiscard\b/, /sampler/, /#extension/]) assert.doesNotMatch(all, bad);
  // Every division and log/pow/sqrt is guarded.
  assert.match(HULL_LIGHT_BOUNCE, /sqrt\( max\(/);
  assert.match(HULL_LIGHT_BOUNCE, /pow\( 1\.0 - saturate\(/);
  assert.match(HULL_LIGHT_BOUNCE, /\/ max\( hbCos, 0\.05 \)/);
  assert.match(HULL_LIGHT_BOUNCE, /\/ max\( dot\( hbSun, vec3\( 1\.0 \) \), 1e-4 \)/);
  assert.match(HULL_LIGHT_BOUNCE, /exp\( - max\( vHarborWater\.y, 0\.0 \) \/ hbReach \)/);
  // The caustic phases are wrapped on the CPU: the fragment never sees the raw clock.
  assert.doesNotMatch(hullLightFragmentPars(true) + HULL_LIGHT_BOUNCE, /uHarborTime/);
  assert.doesNotMatch(hullLightFragmentPars(false), /uHarborRipple|uHarborBounce/);
});

test('each boat surface carries its own roughness and metalness', () => {
  const g = createBoatGeometries(), glass = new T.Color(0x294454), f32 = (a) => a.map(Math.fround);
  for (const kind of ['sail', 'motor']) for (const lod of ['near', 'far']) {
    const geo = g[kind][lod], s = geo.attributes.aSurface, part = geo.attributes.aPart, color = geo.attributes.color;
    assert.ok(s && s.itemSize === 2 && s.count === geo.attributes.position.count, `${kind} ${lod} aSurface`);
    const seen = new Set();
    for (let i = 0; i < s.count; i++) {
      const r = s.getX(i), m = s.getY(i);
      assert.ok(r >= 0 && r <= 1 && m >= 0 && m <= 1, `${kind} ${lod} vertex ${i}`);
      seen.add(`${r},${m}`);
      const p = part.getX(i);
      if (p === 1) assert.deepEqual([r, m], f32(SURFACES.gelcoat), 'hull paint is gloss gelcoat');
      if (p === 2 || p === 4) assert.deepEqual([r, m], f32(SURFACES.canvas), 'canvas is matte');
      // The window band's colour is glass.
      if (Math.abs(color.getX(i) - glass.r) < 1e-6 && Math.abs(color.getZ(i) - glass.b) < 1e-6) assert.deepEqual([r, m], f32(SURFACES.glass));
    }
    assert.ok(seen.size >= (lod === 'near' ? 8 : 4), `${kind} ${lod}: ${seen.size} surfaces`);
  }
  // Glass is smoother than gelcoat, which is smoother than canvas; masts and rails are metal.
  assert.ok(SURFACES.glass[0] < SURFACES.gelcoat[0] && SURFACES.gelcoat[0] < SURFACES.deck[0] && SURFACES.deck[0] < SURFACES.canvas[0]);
  assert.ok(SURFACES.stainless[1] >= 0.8 && SURFACES.aluminium[1] >= 0.5 && SURFACES.gelcoat[1] === 0 && SURFACES.glass[1] === 0);
  assert.deepEqual(surfaceFor([0.5, 0.5, 0.5], 0), SURFACES.fallback);
  // The docks (one large static mesh per harbor) carry no surface attribute.
  const deck = { corners: [[0, 0], [10, 0], [10, 2], [0, 2]], top: 0.42, kind: 'walkway' };
  assert.equal(createDockGeometry([deck], [], []).attributes.aSurface, undefined);
});

const read = (f) => fs.readFileSync(new URL('../../public/tiles/sf/' + f, import.meta.url));
const roads = JSON.parse(read('roads.json'));
const { world } = prepareWorld(read('world.colliders.bin'), roads, JSON.parse(read('boundary.json')));

function compiled(material) {
  const lib = material.isMeshDepthMaterial ? T.ShaderLib.depth : T.ShaderLib.standard;
  const shader = { uniforms: {}, vertexShader: lib.vertexShader, fragmentShader: lib.fragmentShader };
  material.onBeforeCompile(shader, null);
  return shader;
}

test('the boat material keeps one program per level and adds nothing on Low', () => {
  const out = {};
  for (const quality of ['high', 'low']) {
    const scene = new T.Scene();
    const harbor = createHarbor(scene, { world, roads, quality });
    const meshes = harbor.group.children.filter((m) => /^harbor-(sail|motor)-(near|far)$/.test(m.name));
    assert.equal(meshes.length, 4);
    assert.equal(new Set(meshes.map((m) => m.material)).size, 1, 'one boat material');
    assert.equal(new Set(meshes.map((m) => m.customDepthMaterial)).size, 1, 'one depth material');
    for (const m of meshes) assert.ok(m.geometry.attributes.aSurface, `${m.name} has surfaces`);
    const material = meshes[0].material, depth = meshes[0].customDepthMaterial;
    const shader = compiled(material), depthShader = compiled(depth);
    out[quality] = { key: material.customProgramCacheKey(), shader, depthKey: depth.customProgramCacheKey(), depthShader };
    // Every hook found its chunk (a three upgrade that renames one fails here, not silently on screen).
    for (const marker of ['attribute vec2 aSurface', 'vHarborSurface = aSurface', 'vHarborWater = vec3(']) assert.equal(shader.vertexShader.split(marker).length, 2, marker);
    for (const marker of ['varying vec2 vHarborSurface', 'roughnessFactor = max(vHarborSurface.x', 'metalnessFactor = vHarborSurface.y']) assert.equal(shader.fragmentShader.split(marker).length, 2, marker);
    assert.doesNotMatch(depthShader.vertexShader, /aSurface|vHarborWater/, 'the shadow pass is unchanged');
    assert.equal(depthShader.fragmentShader, T.ShaderLib.depth.fragmentShader);
    // The clock advances the caustic phases (wrapped) with the swell.
    harbor.update({ x: -4480, z: -1120 }, 33.3);
    const ripple = shader.uniforms.uHarborRipple?.value;
    if (quality === 'high') assert.deepEqual([ripple.x, ripple.y, ripple.z, ripple.w], ripplePhases(33.3));
    harbor.dispose();
  }
  assert.equal(out.high.key, 'harbor-boat', 'Medium and High keep the program key');
  assert.equal(out.high.depthKey, 'harbor-boat-depth');
  assert.equal(out.low.key, 'harbor-boat-low');
  assert.equal(out.high.shader.fragmentShader.split('hbFresnel').length > 1, true, 'High lights hulls from the water');
  assert.ok(out.high.shader.fragmentShader.indexOf('#include <lights_fragment_begin>') < out.high.shader.fragmentShader.indexOf('hbFresnel'), 'after the sun and its shadow');
  assert.ok(out.high.shader.fragmentShader.indexOf('hbFresnel') < out.high.shader.fragmentShader.indexOf('#include <lights_fragment_end>'));
  assert.doesNotMatch(out.low.shader.fragmentShader, /hbFresnel|uHarborRipple|harborCaustic/, 'Low adds no bounce');
  assert.deepEqual(Object.keys(out.low.shader.uniforms).filter((u) => /Harbor/.test(u)).sort(), ['uHarborTime', 'uHarborWaterY', 'uHarborWave']);
  assert.deepEqual(Object.keys(out.high.shader.uniforms).filter((u) => /Harbor/.test(u)).sort(), ['uHarborBounce', 'uHarborRipple', 'uHarborTime', 'uHarborWaterY', 'uHarborWave']);
});
