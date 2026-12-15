// The mown lawns' look (src/render/lawn-look.ts, src/render/grass.ts): patches, clumps and the canopy's
// response to the sun. Pure numbers through the shaders' own mirror, the patched shader sources, and a
// compile of every variant with the reference GLSL ES 3.00 compiler where it is installed.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { GrassLayer, LAWN_GREEN, patchLawnSurfaceShader } from '../../src/render/grass.ts';
import { LAWN_PATCH, LAWN_SUN, lawnPatches, lawnPatchTint, lawnSunResponse, lawnNoise } from '../../src/render/lawn-look.ts';
import { compile, canCompile, standardShader } from './shader-compile.mjs';

const luminance = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
/** Samples on a staggered grid over 6 km x 0.4 km of ground, like a long run of lawns. */
function* ground(step = 1.37) {
  for (let x = -3000; x < 3000; x += step) for (let z = -200; z < 200; z += step * 1.117) yield [x, z];
}

test('a fifth of a lawn is damp and a tenth is dry, rarely both, with the mean brightness kept', () => {
  const base = LAWN_GREEN.toArray();
  let n = 0, damp = 0, dry = 0, both = 0, lum = 0;
  for (const [x, z] of ground()) {
    const p = lawnPatches(x, z), t = lawnPatchTint(x, z);
    n++; damp += p.damp > 0.5; dry += p.dry > 0.5; both += p.damp > 0.5 && p.dry > 0.5;
    lum += luminance(base.map((c, i) => c * t[i])) / luminance(base);
  }
  assert.ok(damp / n > 0.15 && damp / n < 0.27, 'damp share ' + damp / n);
  assert.ok(dry / n > 0.06 && dry / n < 0.14, 'dry share ' + dry / n);
  assert.ok(both / n < 0.01, 'damp and dry overlap ' + both / n);
  assert.ok(Math.abs(lum / n - 1) < 0.02, 'mean brightness factor ' + lum / n);
});

test('dry spots are straw-tinted and damp ground darker and cooler, never grey or a new hue', () => {
  const [dr, dg, db] = LAWN_PATCH.dry.tint, [wr, wg, wb] = LAWN_PATCH.damp.tint;
  assert.ok(dr > dg && dg > 1, 'dry: lighter, red rises most');
  assert.ok(wr < wg && wg < wb && wb < 1, 'damp: darker, red falls most');
  const base = LAWN_GREEN.toArray();
  let worst = Infinity;
  for (const [x, z] of ground(3.1)) {
    const t = lawnPatchTint(x, z), c = base.map((v, i) => v * t[i]);
    worst = Math.min(worst, c[1] / Math.max(c[0], c[2]));
    for (const v of t) assert.ok(v > 0.5 && v < 2.6);
  }
  assert.ok(worst > 1.05, 'the driest spot stays green-gold: ' + worst);
});

test('the patches change over metres, not per pixel: a spot fades in over half a metre or more', () => {
  let worst = 0;
  for (const [x, z] of ground(7.3)) {
    const a = lawnPatchTint(x, z), b = lawnPatchTint(x + 0.1, z + 0.07);
    for (let c = 0; c < 3; c++) worst = Math.max(worst, Math.abs(a[c] - b[c]));
  }
  assert.ok(worst < 0.2, 'largest change over 12 cm ' + worst);
  // The mirror's noise is the GLSL's: lattice values at the integer corners, smooth between.
  assert.ok(Math.abs(lawnNoise(3, 4) - lawnNoise(3.0000001, 4)) < 1e-6);
});

test('the sun: lighter down-sun, a yellow-green glow across the lawn toward a low sun, neutral at night', () => {
  const side = lawnSunResponse(0, 0.8), hot = lawnSunResponse(1, 0.8), into = lawnSunResponse(-0.95, 0.9), down = lawnSunResponse(-0.95, 0);
  assert.ok(Math.abs(side[1] - 1) < 0.06, 'side light is near Lambert: ' + side);
  assert.ok(hot[1] > 1.25 && hot[1] <= 1 + LAWN_SUN.hot + 1e-9, 'hot spot ' + hot);
  assert.ok(into[1] > into[0] && into[0] > into[2] && into[1] > 1.4, 'backlit glow is yellow-green: ' + into);
  assert.ok(down[0] === down[1] && down[1] === down[2] && down[1] < 1.03, 'looking straight down there is no glow: ' + down);
  for (const v of lawnSunResponse(-1, 1, 1)) assert.equal(v, 1);
  for (let p = -1.2; p <= 1.2; p += 0.05) for (let g = 0; g <= 1; g += 0.1) for (const v of lawnSunResponse(p, g)) assert.ok(Number.isFinite(v) && v > 0.85 && v < 1.75, p + ' ' + g + ' ' + v);
});

const layerWith = (scan) => new GrassLayer({ ground: () => 2, grassDetail: scan ? new T.Texture() : undefined });
function patched(scan, name) {
  const shader = standardShader();
  layerWith(scan).group.getObjectByName(name).material.onBeforeCompile(shader, {});
  return shader;
}
const uniformsOf = (src) => new Set([...src.matchAll(/^\s*uniform\s+\w+\s+(\w+)/gm)].map((m) => m[1]));

test('the lawn shaders add only the scan and the city night uniform, and Low reads the scan twice', () => {
  const plain = standardShader();
  for (const scan of [true, false]) {
    const s = patched(scan, 'grass-surface');
    const added = [...uniformsOf(s.fragmentShader)].filter((u) => !uniformsOf(plain.fragmentShader).has(u));
    assert.deepEqual(added.sort(), scan ? ['fcNight', 'fcTurfScan'] : ['fcNight']);
    assert.deepEqual([...uniformsOf(s.vertexShader)].filter((u) => !uniformsOf(plain.vertexShader).has(u)), []);
  }
  const f = patched(true, 'grass-surface').fragmentShader;
  const reads = f.match(/texture2D\( fcTurfScan/g).length;
  const gated = f.split('#ifdef USE_SHADOWMAP').slice(1).map((part) => part.split('#endif')[0]).join('').match(/texture2D\( fcTurfScan/g)?.length ?? 0;
  assert.equal(reads, 3);
  assert.equal(reads - gated, 2, 'Low (no sun shadows) keeps the two reads it had');
  const blades = patched(true, 'grass-blades');
  assert.ok(blades.vertexShader.includes('lawnPatchTint( position.xz'), 'blade roots take the turf tint');
  assert.ok(blades.fragmentShader.includes('lawnSunResponse('), 'and the same sun response');
});

test('the material hooks keep one program each: stable cache keys', () => {
  const layer = layerWith(true);
  const keys = ['grass-surface', 'grass-blades'].map((name) => layer.group.getObjectByName(name).material.customProgramCacheKey());
  assert.deepEqual(keys, ['fc:grass-surface:scan', 'fc:grass-blades:v2']);
});

test('the patch fails loudly if three.js moves a chunk it hooks', () => {
  const shader = standardShader();
  shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_end>', '');
  assert.throws(() => patchLawnSurfaceShader(shader, true), /lights_fragment_end/);
});

test('every lawn shader variant compiles as GLSL ES 3.00', { skip: !canCompile && 'glslangValidator is not installed' }, () => {
  for (const scan of [true, false]) for (const name of ['grass-surface', 'grass-blades']) for (const shadows of [true, false]) {
    assert.equal(compile(patched(scan, name), { shadows }), '', `${name} scan=${scan} shadows=${shadows}`);
  }
});
