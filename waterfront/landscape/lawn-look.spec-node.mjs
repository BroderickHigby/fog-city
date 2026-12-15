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

// The coastal meadows (Marina Green, Crissy Field, Fort Mason): blades.js and the turf shader of
// coastal-shader.mjs, joined by ground.js. Each tuft carries the turf's growth patch (turf.mjs turfPatch).
import { patchBladeShader, patchTurfLight, createBladeField } from './blades.js';
import { patchCoastalGround } from './coastal-shader.mjs';
import { turfPatch, turfRaster, chunkTufts, TUFT_STRIDE } from './turf.mjs';

const TURF_TINT = 'mix( vec3( 0.76, 0.86, 0.91 ), vec3( 1.28, 1.12, 0.84 ), ';

test('turfPatch is the coastal turf shader\'s own growth patch, term for term', () => {
  const turf = patchCoastalGround(standardShader()).fragmentShader;
  // If coastal-shader.mjs changes its patch, turfPatch and the blade tint must follow.
  assert.match(turf, /growth = vec2\( coastNoise\( coastXZ \/ 1\.8 \), coastNoise\( coastXZ \/ 5\.3 \) \)/);
  assert.match(turf, /patchy = growth\.x \* 0\.28 \+ growth\.y \* 0\.36 \+ coastNoise\( coastXZ \/ 23\.0 \) \* 0\.36;/);
  assert.ok(turf.includes(TURF_TINT + 'smoothstep( 0.22, 0.78, patchy ) )'));
  assert.ok(patchBladeShader(standardShader()).vertexShader.includes(TURF_TINT + 'clamp( tuftD, 0.0, 1.0 ) )'));
  // coastNoise is grass-noise.ts, which lawnNoise mirrors bit for bit.
  const n = (x, z) => lawnNoise(x, z);
  for (const [x, z] of [[-3900, -1250], [-6200, -960], [12.5, -3.25]]) {
    const patchy = n(x / 1.8, z / 1.8) * 0.28 + n(x / 5.3, z / 5.3) * 0.36 + n(x / 23, z / 23) * 0.36;
    const t = Math.min(1, Math.max(0, (patchy - 0.22) / 0.56));
    assert.ok(Math.abs(turfPatch(x, z) - t * t * (3 - 2 * t)) < 1e-12);
  }
});

test('coastal tufts carry the turf patch, spread over thin and lush ground; planted beds carry none', () => {
  const site = { id: 'test', bounds: [-3960, -1300, -3880, -1220], areas: [{ kind: 'meadow', ring: [[-3960, -1300], [-3880, -1300], [-3880, -1220], [-3960, -1220]] }] };
  const raster = turfRaster(site, { width: 80, height: 80 });
  const read = (data) => Array.from({ length: data.length / TUFT_STRIDE }, (_, k) => data.subarray(k * TUFT_STRIDE, (k + 1) * TUFT_STRIDE));
  const tufts = [];
  for (let cx = -495; cx < -485; cx++) for (let cz = -162; cz < -153; cz++) tufts.push(...read(chunkTufts(raster, cx, cz, () => 3)));
  assert.ok(tufts.length > 20000, String(tufts.length));
  const patch = tufts.map((t) => t[11]);
  // Positions are float32 (a quarter millimetre here): the patch moves by far less than that.
  for (const [k, t] of tufts.entries()) assert.ok(Math.abs(t[11] - turfPatch(t[0], t[2])) < 2e-3 && t[11] >= 0 && t[11] <= 1, String(k));
  const mean = patch.reduce((a, b) => a + b, 0) / patch.length;
  assert.ok(mean > 0.3 && mean < 0.7, 'mean patch ' + mean);
  assert.ok(patch.filter((p) => p < 0.15).length > patch.length * 0.05 && patch.filter((p) => p > 0.85).length > patch.length * 0.05, 'both thin and lush ground');
  // A planted bed (ground.js addPlantedBed) has its own ground and stands on another lawn's material.
  const bed = turfRaster(site, { width: 80, height: 80 });
  bed.ground = () => 3;
  const bedTufts = read(chunkTufts(bed, -490, -158, bed.ground));
  assert.ok(bedTufts.length > 500 && bedTufts.every((t) => t[11] === -1));
});

test('coastal blades and turf share the canopy sun response; sand, paths and planted beds keep Lambert', () => {
  const blades = patchBladeShader(standardShader()), turf = patchTurfLight(patchCoastalGround(standardShader()));
  assert.ok(blades.fragmentShader.includes('reflectedLight.directDiffuse *= mix( vec3( 1.0 ), lawnSunResponse('));
  assert.match(blades.fragmentShader, /clamp\( vGrassCanopy, 0\.0, 1\.0 \)/);
  assert.match(blades.vertexShader, /vGrassCanopy = step\( 0\.0, tuftD \);/);
  assert.ok(turf.fragmentShader.includes('reflectedLight.directDiffuse *= mix( vec3( 1.0 ), lawnSunResponse('));
  assert.match(turf.fragmentShader, /clamp\( turf, 0\.0, 1\.0 \)/);
  // No per-vertex noise: the patch is baked per tuft.
  assert.ok(!/Noise\(/.test(blades.vertexShader));
  const plain = standardShader();
  const added = (a, b) => [...uniformsOf(a)].filter((u) => !uniformsOf(b).has(u)).sort();
  assert.deepEqual(added(blades.fragmentShader, plain.fragmentShader), ['fcNight', 'grassWet']);
  assert.deepEqual(added(turf.fragmentShader, plain.fragmentShader), ['beachGrain', 'blades', 'fcNight', 'grassFocus', 'grassKeep', 'grassWet', 'turfMap']);
  const field = createBladeField(new T.Scene(), { ground: () => 0 });
  assert.ok(field.uniforms.fcNight && 'value' in field.uniforms.fcNight, 'the blades and the turf read the city night');
  assert.equal(field.mesh.material.customProgramCacheKey(), 'coastal-grass-blades:v5');
  const d = field.mesh.geometry.getAttribute('tuftD');
  assert.equal(d.itemSize, 1);
  assert.equal(d.offset, 11);
  assert.equal(d.data.stride, TUFT_STRIDE);
});

test('the coastal blade and turf shaders compile as GLSL ES 3.00', { skip: !canCompile && 'glslangValidator is not installed' }, () => {
  for (const shadows of [true, false]) {
    assert.equal(compile(patchBladeShader(standardShader()), { shadows, color: false }), '', 'blades shadows=' + shadows);
    assert.equal(compile(patchTurfLight(patchCoastalGround(standardShader())), { shadows, color: false, doubleSided: false, map: true, alphaTest: true }), '', 'turf shadows=' + shadows);
  }
});
