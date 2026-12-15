import test from 'node:test';
import assert from 'node:assert/strict';
import { ShaderLib } from 'three';
import { loadSurfaceTextures } from '../../src/render/surface-textures.ts';
import { installCityAir } from '../city-air/shaders.js';
import { installRoadPatch } from '../wet-pavement/shader.js';
import { ASPHALT_WEAR, laneAverages, patchAsphaltWear } from './asphalt-wear.mjs';
import { createCityMaterials } from './surface.js';

function compile(material) {
  const shader = { ...ShaderLib.standard, uniforms: {} };
  material.onBeforeCompile(shader, null);
  return shader.fragmentShader;
}

/** The asphalt branch of the wear: from its test to the line that hands the roughness on. */
function branch(src) {
  const from = src.indexOf('if ( top < 0.08');
  return src.slice(from, src.indexOf('fcAsphaltRough = rough;', from));
}

test('world repairs affect asphalt only, with wheel paths only on measured ribbons', t => {
  const city = createCityMaterials();
  t.after(city.dispose);
  const { road, roadUv, freewayUv, ground } = city.shared;
  assert.doesNotMatch(compile(ground), /fcWear|fcRibbonM|fcAsphaltRough/);
  for (const material of [road, roadUv, freewayUv]) {
    const src = compile(material);
    assert.match(material.customProgramCacheKey(), /wf:asphalt-wear-v3/);
    assert.equal(src.match(/float fcWear =/g)?.length, 1);
    assert.match(src, /fcP = vFcWorld\.xz;[\s\S]+cell = floor\( fcP /);
    assert.match(src, /top = max\( vColor\.r[\s\S]+top < 0\.08 && range < 0\.015/);
    const effect = src.slice(src.indexOf('float fcWear'), src.indexOf('#include <roughnessmap_fragment>'));
    assert.match(effect, /fcPixelM[\s\S]+diffuseColor\.rgb \*=/);
    // Pure arithmetic on the grain shader's values: no maps, no new uniforms, no clock.
    assert.doesNotMatch(effect, /texture|normal|fcRelief|roughnessFactor|time|uniform/i);
    if (material === road) assert.doesNotMatch(src, /vFcRoadUv|fcRibbonM|polish|fcAcrossM/);
    else assert.match(src, /fcRibbonM = widthM;[\s\S]+fcAcrossM = fwidth\( vFcRoadUv\.x \) \* fcRibbonM;[\s\S]+vFcRoadUv\.x \* lanes[\s\S]+polish/);
    // Derivatives only in uniform control flow: none inside the asphalt branch.
    assert.doesNotMatch(branch(src), /dFdx|dFdy|fwidth/);
    // The roughness share is applied once, just before the normals.
    assert.equal(src.match(/roughnessFactor \* fcAsphaltRough/g)?.length, 1);
    assert.match(src, /roughnessFactor \* fcAsphaltRough[^\n]+\n#include <normal_fragment_begin>/);
  }
  assert.equal(city.roadPaintRemoved(), true);
});

test('the same wear survives scan upload, aerial markings, wet reflections and teardown', async t => {
  const city = createCityMaterials();
  t.after(city.dispose);
  const road = city.shared.roadUv, base = compile(road);
  const key = road.customProgramCacheKey();
  const prior = globalThis.createImageBitmap;
  t.after(() => { if (prior) globalThis.createImageBitmap = prior; else delete globalThis.createImageBitmap; });
  globalThis.createImageBitmap = async () => ({ width: 1024, height: 1024 });
  installCityAir(city.shared);
  const scans = loadSurfaceTextures(city.shared, async () => new Uint8Array([1]));
  assert.ok((await scans.ready).loaded.includes('asphalt'));
  const rain = installRoadPatch(road, {});
  const src = compile(road);
  assert.equal(rain.failed(), null);
  assert.ok(road.customProgramCacheKey().startsWith(key));
  const positions = ['float fcWear', 'float yellow =', 'fcSurfaceRelative =', 'clamp( fcSurfaceData.g',
    'roughnessFactor * fcAsphaltRough', 'fcWpPool = fcWpM.y', 'float fcWetAmt']
    .map(token => src.indexOf(token));
  assert.ok(positions.every((p, i) => p > (positions[i - 1] ?? -1)),
    'road wear precedes paint, scan and rain; its roughness scales the scan roughness before rain');
  assert.equal(rain.restore(), true);
  scans.dispose();
  assert.ok(compile(road).includes(base.slice(base.indexOf('float fcWear'), base.indexOf('#include <roughnessmap_fragment>'))));
});

test('one program per road material: the cache key is a fixed string and the edit is idempotent in content', () => {
  const a = createCityMaterials(), b = createCityMaterials();
  try {
    for (const k of ['road', 'roadUv', 'freewayUv']) {
      assert.equal(a.shared[k].customProgramCacheKey(), b.shared[k].customProgramCacheKey());
      assert.equal(compile(a.shared[k]), compile(b.shared[k]));
    }
  } finally { a.dispose(); b.dispose(); }
  // A shader without the anchors is returned unchanged (no half-applied wear).
  const bare = 'void main() {\n#include <color_fragment>\n}';
  assert.equal(patchAsphaltWear(bare), bare);
});

// JS mirror of the shader's wheel-path and oil-strip profiles (GLSL smoothstep), soft = half the
// footprint across the road.
const smoothstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const W = ASPHALT_WEAR;
const polishAt = (lateral, soft) => 1 - smoothstep(W.wheelCore - soft, W.wheelEdge + soft, Math.abs(Math.abs(lateral) - W.wheelOffset));
const oilAt = (lateral, soft) => 1 - smoothstep(W.oilCore - soft, W.oilEdge + soft, Math.abs(lateral));
function laneMean(profile, laneM, soft) {
  const n = 4000;
  let sum = 0;
  for (let i = 0; i < n; i++) sum += profile(((i + 0.5) / n - 0.5) * laneM, soft);
  return sum / n;
}

// What the shader draws for a footprint `across` metres wide: the widened profile, settled to the lane average.
function shaderLaneMean(profile, average, laneM, across) {
  const settle = smoothstep(W.settle[0], W.settle[1], across);
  return laneMean(profile, laneM, 0.5 * across) * (1 - settle) + average * settle;
}

test('wheel paths and the oil strip keep their lane average while they blur, so the far settle adds no step', () => {
  for (const laneM of [3.4, 4.9, 5.5]) {
    const target = laneAverages(laneM);
    assert.ok(Math.abs(laneMean(polishAt, laneM, 0) - target.polish) < 1e-3, `sharp polish lane ${laneM}`);
    assert.ok(Math.abs(laneMean(oilAt, laneM, 0) - target.oil) < 1e-3, `sharp oil lane ${laneM}`);
    // Within 0.012 of coverage (under 0.4 % roughness) at every footprint across the road.
    for (const across of [0.05, 0.2, 0.4, 0.6, 0.8, 1.0, 1.2, 2]) {
      assert.ok(Math.abs(shaderLaneMean(polishAt, target.polish, laneM, across) - target.polish) < 0.012, `polish lane ${laneM} across ${across}`);
      assert.ok(Math.abs(shaderLaneMean(oilAt, target.oil, laneM, across) - target.oil) < 0.012, `oil lane ${laneM} across ${across}`);
    }
  }
  // The Embarcadero's 14.7 m ribbon: three 4.9 m lanes, a quarter of each polished on average.
  const e = laneAverages(14.7 / 3);
  assert.ok(e.polish > 0.2 && e.polish < 0.26 && e.oil > 0.09 && e.oil < 0.12);
  // The shader carries the same lane spans as the table.
  const src = patchAsphaltWear(`#include <color_fragment>\n  {\n    ${'widthM = clamp( widthM, 4.0, 60.0 );'}\n  }\n#include <roughnessmap_fragment>\n#include <normal_fragment_begin>`);
  assert.match(src, /min\( 1\.14 \/ laneM, 1\.0 \)/);
  assert.match(src, /min\( 0\.52 \/ laneM, 1\.0 \)/);
});

test('roughness: polished paths, oil and sealer are smoother, the floor holds, and it never rises above 1', () => {
  // Mirror of the shader's final line.
  const apply = (r, share) => Math.min(Math.max(r * share, Math.min(r, W.roughFloor)), 1);
  const scan = 0.78; // the asphalt scan's mean roughness (asphalt_orm.webp green)
  const wheel = apply(scan, 1 - W.wheelGloss);
  assert.ok(wheel > 0.6 && wheel < 0.68, `polished wheel path ${wheel}`);
  assert.ok(apply(scan, 1 - W.sealGloss) >= W.roughFloor);
  assert.equal(apply(0.2, 0.5), 0.2, 'an already glossy surface is never made rougher by the floor');
  assert.equal(apply(0.98, 1.2), 1);
  // Mean albedo of the macro tone stays near 1 with a quarter of the road fresh: no global recolour.
  const fresh = 0.25, mean = (1 - fresh) * W.aged + fresh * (W.fresh[0] + W.fresh[1] + W.fresh[2]) / 3;
  assert.ok(Math.abs(mean - 1) < 0.02, `macro mean ${mean}`);
});

// three r186 DFGApprox (common BRDF of the env map): the share of the sky a dielectric (F0 0.04) reflects.
const dfg = (rough, nv) => {
  const r = [rough * -1 + 1, rough * -0.0275 + 0.0425, rough * -0.572 + 1.04, rough * 0.022 - 0.04];
  const a004 = Math.min(r[0] * r[0], 2 ** (-9.28 * nv)) * r[0] + r[1];
  return 0.04 * (-1.04 * a004 + r[2]) + (1.04 * a004 + r[3]);
};

test('jefferson: the polished paths reflect a low sky at most 2.5x the plain scan (v2: 4x), the road keeps its dark albedo', () => {
  const apply = (r, share) => Math.min(Math.max(r * share, Math.min(r, W.roughFloor)), 1);
  const scan = 0.78, nv = 0.22; // a road pixel ~25 m ahead of a 5 m camera
  const plain = dfg(scan, nv), path = dfg(apply(scan, 1 - W.wheelGloss), nv);
  assert.ok(path / plain < 2.5, `wheel path ${(path / plain).toFixed(2)} x the scan's sky reflection (v2: ~4x)`);
  // The worst case the wear allows (a fresh, oily, polished, young pixel) stays at the floor or above.
  const worst = apply(scan, (1 - W.wheelGloss) * (1 - W.oilGloss) * (1 - W.freshGloss) * (1 - W.ageRough / 2));
  assert.ok(worst >= W.roughFloor && W.roughFloor >= 0.55, `worst ${worst}`);
  // Sky reflection at grazing never outweighs asphalt's own diffuse sky light (albedo ~0.07).
  assert.ok(dfg(worst, nv) < 0.11, `worst-case sky reflection ${dfg(worst, nv).toFixed(3)}`);
});

test('jefferson: crack sealer keeps its true area when its band widens, so a far patch shows no bright outline', () => {
  const src = patchAsphaltWear(`#include <color_fragment>\n#include <roughnessmap_fragment>\n#include <normal_fragment_begin>`);
  assert.match(src, /seal \*= \( 0\.05 \/ \( 0\.05 \+ aa \) \)/);
  // Band coverage (shader mirror): the sealer integrated across the band, against its true width.
  const coverage = (pixelM) => {
    const aa = 0.012 + 0.65 * pixelM, lo = 0.018, hi = W.sealWidth + aa, k = W.sealWidth / (W.sealWidth + aa);
    const sm = (x) => { const t = Math.min(1, Math.max(0, (x - lo) / (hi - lo))); return t * t * (3 - 2 * t); };
    let area = 0; for (let i = 0; i < 400; i++) { const x = (i + 0.5) / 400 * hi; area += (1 - sm(x)) * k * (hi / 400); }
    return area / (lo + (W.sealWidth - lo) / 2);
  };
  for (const px of [0.01, 0.04, 0.08]) assert.ok(coverage(px) < 1.25, `footprint ${px} m: ${coverage(px).toFixed(2)} x the sealer's area`);
  assert.ok(W.sealGloss <= 0.2 && W.patchGloss <= 0.05, 'sealer and patch stay close to the asphalt they sit in');
});
