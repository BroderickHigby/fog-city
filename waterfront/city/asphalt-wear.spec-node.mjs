import test from 'node:test';
import assert from 'node:assert/strict';
import { ShaderLib } from 'three';
import { loadSurfaceTextures } from '../../src/render/surface-textures.ts';
import { installCityAir } from '../city-air/shaders.js';
import { installRoadPatch } from '../wet-pavement/shader.js';
import { createCityMaterials, WEATHER_LOOKS } from './surface.js';
import { AGED, STREET_GRAY } from './asphalt-wear.mjs';

function compile(material) {
  const shader = { ...ShaderLib.standard, uniforms: {} };
  material.onBeforeCompile(shader, null);
  return shader.fragmentShader;
}

test('world repairs affect asphalt only, with wheel paths only on measured ribbons', t => {
  const city = createCityMaterials();
  t.after(city.dispose);
  const { road, roadUv, freewayUv, ground } = city.shared;
  assert.doesNotMatch(compile(ground), /fcWear|fcRibbonM/);
  for (const material of [road, roadUv, freewayUv]) {
    const src = compile(material);
    assert.match(material.customProgramCacheKey(), /wf:asphalt-wear/);
    assert.equal(src.match(/float fcWear =/g)?.length, 1);
    // Saw cuts are square to the street where the road has a ribbon, and in world meters where it has none (issue 593).
    if (material === road) assert.match(src, /fcP = vFcWorld\.xz;[\s\S]+cell = floor\( fcP /);
    else { assert.doesNotMatch(src, /cell = floor\( fcP /); assert.match(src, /patchAt = along/); }
    assert.match(src, /top = max\( vColor\.r[\s\S]+top < 0\.08 && range < 0\.015/);
    const effect = src.slice(src.indexOf('float fcWear'), src.indexOf('#include <roughnessmap_fragment>'));
    assert.match(effect, /fcPixelM[\s\S]+diffuseColor\.rgb \*=/);
    assert.doesNotMatch(effect, /texture|normal|fcRelief|roughnessFactor|time/i);
    if (material === road) assert.doesNotMatch(src, /vFcRoadUv|fcRibbonM|polish/);
    else assert.match(src, /fcRibbonM = widthM;[\s\S]+vFcRoadUv\.x \* lanes[\s\S]+polish/);
  }
  assert.equal(city.roadPaintRemoved(), true);
});

test('a road measures its width from the camera, not from far-away world coordinates, so that its lines keep a clean edge', t => {
  const city = createCityMaterials();
  t.after(city.dispose);
  const src = compile(city.shared.roadUv);
  assert.match(src, /vec3 dpx = dFdx\( vViewPosition \);/);
  assert.match(src, /fcPixelM = max\( length\( dFdx\( vViewPosition \) \)/);
});

test('streets differ in gray from one neighborhood to the next, within what the photos show', () => {
  // sunlit asphalt in photos of ten districts: 113 to 171 of 255 on screen, about 1 to 2.5 in light
  assert.ok(STREET_GRAY[0] >= 0.9 && STREET_GRAY[1] <= 2 && STREET_GRAY[1] / STREET_GRAY[0] > 1.3);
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
  const positions = ['float fcWear', 'float yellow =', 'fcSurfaceRelative =', 'fcWpPool = fcWpM.y', 'float fcWetAmt']
    .map(token => src.indexOf(token));
  assert.ok(positions.every((p, i) => p > (positions[i - 1] ?? -1)), 'road wear precedes paint, scan and rain');
  assert.equal(rain.restore(), true);
  scans.dispose();
  assert.ok(compile(road).includes(base.slice(base.indexOf('float fcWear'), base.indexOf('#include <roughnessmap_fragment>'))));
});

test('street repairs can be turned off, and their shine lands before the rain reads it', t => {
  const full = createCityMaterials(), plain = createCityMaterials({ streetWear: false });
  t.after(() => { full.dispose(); plain.dispose(); });
  const on = full.shared.roadUv, off = plain.shared.roadUv;
  assert.match(compile(on), /fcWearGloss \+?=|fcWearGloss =/);
  assert.ok(compile(on).length > compile(off).length);
  assert.notEqual(on.customProgramCacheKey(), off.customProgramCacheKey());
  const rain = installRoadPatch(on, {});
  const src = compile(on);
  assert.ok(src.lastIndexOf('fcWearGloss') < src.indexOf('float fcWetAmt'));
  assert.equal(rain.restore(), true);
});

test('old roads are lighter than new blacktop at every level, can be turned off, and leave paint alone', t => {
  const low = createCityMaterials({ streetWear: false }), plain = createCityMaterials({ agedRoads: false });
  t.after(() => { low.dispose(); plain.dispose(); });
  for (const name of ['road', 'roadUv', 'freewayUv']) {
    const src = compile(low.shared[name]);
    assert.equal(src.match(/vec3 fcAged =/g)?.length, 1);
    assert.ok(src.indexOf('float fcWear') < src.indexOf('vec3 fcAged'), 'wear first, then age');
    assert.match(low.shared[name].customProgramCacheKey(), /:aged/);
    assert.doesNotMatch(compile(plain.shared[name]), /fcAged/);
    assert.notEqual(low.shared[name].customProgramCacheKey(), plain.shared[name].customProgramCacheKey());
  }
  assert.doesNotMatch(compile(low.shared.ground), /fcAged/);
  // The curve itself: fresh blacktop (5 to 7 percent) comes out at 8 to 11, in the same order, less far apart.
  const aged = l => AGED.to * (l / AGED.from) ** AGED.contrast;
  assert.ok(aged(0.05) > 0.08 && aged(0.07) < 0.115 && aged(0.05) < aged(0.07));
  assert.ok(aged(0.075) / aged(0.0375) < 1.6);
});

test('a soaked old road goes dark and flat, fog and dry weather leave it alone, and the grain is softened', t => {
  const full = createCityMaterials(), low = createCityMaterials({ streetWear: false });
  t.after(() => { full.dispose(); low.dispose(); });
  const step = x => { const v = Math.min(1, Math.max(0, (x - AGED.soak[0]) / (AGED.soak[1] - AGED.soak[0]))); return v * v * (3 - 2 * v); };
  assert.equal(step(WEATHER_LOOKS.clear.wet), 0);
  assert.equal(step(WEATHER_LOOKS.fog.wet), 0);
  assert.equal(step(WEATHER_LOOKS.dusk.wet), 1);
  assert.ok(AGED.wetContrast > AGED.contrast, 'cracks and patches stay visible in the dark');
  assert.ok(AGED.soaked < 1 && AGED.grain < AGED.contrast);
  for (const city of [full, low]) {
    const src = compile(city.shared.roadUv);
    assert.equal(src.match(/float fcToneL =/g)?.length, 1);
    assert.ok(src.indexOf('float fcToneL') < src.indexOf('vec3 fcAged'), 'the tone is read before the grain');
    assert.match(src, /mix\( normal, nonPerturbedNormal, mix\( 0\.5, 1\.0, fcAgeSoak \) \* fcAgeAmt \)/);
  }
  const gloss = src => /roughnessFactor \*= 1\.0 - 0\.4 \* fcAgeSoak;/.test(src);
  assert.ok(gloss(compile(full.shared.roadUv)));
  assert.ok(!gloss(compile(low.shared.roadUv)), 'no extra shine at Low');
  const held = src => /0\.85 \* fcWetAmt \);\s+roughnessFactor = max\( roughnessFactor, 0\.56 \* fcAgeSoak \);/.test(src);
  assert.ok(held(compile(low.shared.roadUv)) && !held(compile(full.shared.roadUv)), 'the sun spot is held back at Low only');
});
