import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { MeshStandardMaterial, ShaderChunk, ShaderLib } from 'three';
import { createCityMaterials } from '../city/surface.js';
import { wearPaint } from '../city-surfaces/road-paint.js';
import { decalMaterial } from '../street-repairs/wear.mjs';
import { ANCHORS as WET_ANCHORS } from '../wet-pavement/shader.js';
import { BEAM, BEAM_ANCHOR, BEAM_GLSL, BEAM_KEY, BEAM_PARS, HEAD_BEAM, beamResponse, isHeadBeam, patchBeam } from './beam-response.mjs';

// A head lamp 0.7 m over the road (vehicle.js: beam y 0.56 to 0.71 on the sprung body).
const LAMP_M = 0.7;
const rad = (deg) => deg * Math.PI / 180;
/** Cosine between a road facet's normal and the way to the lamp: d metres ahead, the facet tilted `tilt` rad toward the lamp. */
const facing = (d, tilt = 0) => Math.sin(Math.atan2(LAMP_M, d) + tilt);
const lambert = (x) => Math.max(x, 0);
/** How much the light differs between two neighbouring triangles that tilt `deg` either way, as a share of the light. */
const step = (law, d, deg) => (law(facing(d, rad(deg))) - law(facing(d, -rad(deg)))) / law(facing(d));

test('a head beam is soft across the road triangles, near and far', () => {
  // Measured at the Ferry Building start (2026-12-15): road facets tilt 1.0 degree at the median, 1.8 at the 90th percentile.
  for (const d of [3, 4, 6, 10, 15, 20, 30, 45, 60, 85]) {
    const soft = step(beamResponse, d, 1.8), hard = step(lambert, d, 1.8);
    assert.ok(soft < 0.13, `${d} m: neighbouring triangles differ by ${(soft * 100).toFixed(1)} %`);
    assert.ok(soft < hard / 2, `${d} m: at most half the cosine law's step`);
    if (d >= 10) assert.ok(soft < 0.07, `${d} m: ${(soft * 100).toFixed(1)} %`);
  }
  // What the cosine law did, for the record: at 20 m a triangle tilted 1.8 degrees away from the lamp was nearly black.
  assert.ok(step(lambert, 20, 1.8) > 1.5);
  assert.ok(lambert(facing(20, -rad(2.1))) === 0 && beamResponse(facing(20, -rad(2.1))) > 0.9 * beamResponse(facing(20)));
});

test('the road at the bumper keeps its brightness and the beam reaches down the road evenly', () => {
  const near = beamResponse(facing(3));
  assert.ok(Math.abs(near / lambert(facing(3)) - 1) < 0.15, 'within 15 % of the cosine law 3 m ahead');
  // The spot light's own distance falloff still dims the far road: only the angle term is level.
  for (const d of [10, 20, 40, 80]) {
    const share = beamResponse(facing(d)) / near;
    assert.ok(share > 0.7 && share <= 1, `${d} m: ${share.toFixed(2)} of the near answer`);
  }
  // Steep light follows the cosine law's shape.
  const ratio = beamResponse(1) / beamResponse(0.5);
  assert.ok(ratio > 1.7 && ratio < 2);
  assert.ok(beamResponse(1) <= 0.65);
});

test('only head beams take the beam answer: brake-light spill, trailer fill and stand-ins keep three\'s shading', async () => {
  // Each light as its own file makes it: new SpotLight(color, intensity, distance, angle, penumbra, decay).
  const made = async (file, pattern) => {
    const source = await readFile(new URL(file, import.meta.url), 'utf8');
    const found = source.match(pattern);
    assert.ok(found, `${file}: the light is made as this test reads it`);
    return { distance: Number(found[1]), decay: Number(found[2]) };
  };
  const head = await made('../vehicle.js', /const beam = new T\.SpotLight\(led \? 0xf0f6ff : 0xffe6c4, 0, ([\d.]+), 0\.42, 0\.7, ([\d.]+)\);/);
  const spill = await made('../taxi-lighting/index.js', /rearSpill = new T\.SpotLight\(0xff1422, 0, ([\d.]+), 1\.06, \.93, ([\d.]+)\);/);
  const fill = await made('../trailer/index.js', /shot\.fill = new T\.SpotLight\(0xffe2c6, F\.intensity, F\.distance \?\? ([\d.]+), F\.angle \?\? \.5, F\.penumbra \?\? 1, ([\d.]+)\);/);
  const standIn = await made('../air-perf/light-balance.js', /const light = new T\.SpotLight\(0x000000, 0, ([\d.]+), 0\.3, 0, ([\d.]+)\);/);
  assert.deepEqual([head, spill, fill, standIn], [{ distance: 90, decay: 0.9 }, { distance: 3.4, decay: 2 }, { distance: 16, decay: 2 }, { distance: 1, decay: 2 }]);
  assert.equal(isHeadBeam(head), true);
  for (const other of [spill, fill, standIn]) assert.equal(isHeadBeam(other), false);
  // Either mark alone keeps a light out: a long light that falls off fast, a short one that does not.
  assert.equal(isHeadBeam({ distance: 90, decay: 2 }), false);
  assert.equal(isHeadBeam({ distance: 16, decay: 0.9 }), false);
  // A trailer shot's own fill distance stays short of a head beam's.
  const presets = await readFile(new URL('../trailer/presets.mjs', import.meta.url), 'utf8');
  const fills = [...presets.matchAll(/fill:\s*\{[^}]*distance:\s*([\d.]+)/g)].map(([, distance]) => Number(distance));
  assert.ok(fills.length > 0 && fills.every(distance => distance <= HEAD_BEAM.minDistance), `trailer fills ${fills} m`);
  // The shader makes the same test, on the light's own uniforms, and three still carries them.
  assert.match(BEAM_PARS, /getSpotLightInfo\( spotLight, geometryPosition, light \);\s*fcBeamLamp = spotLight\.distance > 30\.0 && spotLight\.decay < 1\.5;/);
  assert.doesNotMatch(BEAM_PARS, /fcBeamLamp = true/);
  assert.match(ShaderChunk.lights_pars_begin, /struct SpotLight \{[^}]*float distance;[^}]*float decay;/);
  assert.equal(BEAM_KEY, '|beam-headlamps-v2');
});

test('slopes: a climb ahead is lit, a crest fades out without a cut', () => {
  // A road that climbs ahead faces the lamp more: brighter, but never a hot wall.
  for (const grade of [0.05, 0.1, 0.2, 0.31]) {
    const up = beamResponse(facing(20, Math.atan(grade))), flat = beamResponse(facing(20));
    assert.ok(up > flat && up < 2.2 * flat, `${grade * 100} % climb: ${(up / flat).toFixed(2)} x the flat road`);
  }
  // Past a crest the road falls away from the lamp. Lit to 1.7 degrees away (the triangles' own
  // scatter), dark from 9.2 degrees, and a smooth fade between.
  assert.ok(beamResponse(Math.sin(-rad(1.7))) > 0.99 * beamResponse(0));
  assert.equal(beamResponse(Math.sin(-rad(9.3))), 0);
  assert.equal(beamResponse(-1), 0);
  let last = 0, steepest = 0;
  for (let x = -0.2; x <= 1.0001; x += 0.002) {
    const now = beamResponse(x);
    assert.ok(now >= last - 1e-12, `never darker toward the lamp (x = ${x.toFixed(3)})`);
    steepest = Math.max(steepest, now - last);
    last = now;
  }
  assert.ok(steepest < 0.005, 'no jump anywhere: the answer moves under 0.005 for 0.002 of cosine');
});

test('the shader carries the same numbers and leaves the sun alone', () => {
  const n = (v) => String(v).replace('.', '\\.');
  assert.match(BEAM_GLSL, new RegExp(`return ${n(BEAM.gain)} \\* sqrt\\( up \\* up \\+ ${n(BEAM.floor * BEAM.floor)} \\) \\* smoothstep\\( ${n(BEAM.dark)}, ${n(BEAM.lit)}, x \\);`));
  // Every light but a head beam keeps three's own shading.
  assert.match(BEAM_PARS, /if \( ! fcBeamLamp \) \{\s*RE_Direct_Physical\( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight \);\s*return;/);
  // A lamp's light scales with the light's own colour and intensity: beams off by day (intensity 0) add nothing.
  assert.match(BEAM_PARS, /directDiffuse \+= fcBeamResponse\( dot\( geometryNormal, directLight\.direction \) \) \* directLight\.color \* BRDF_Lambert/);
  // The names the patch leans on are in this three.
  assert.ok(ShaderChunk.lights_pars_begin.includes('void getSpotLightInfo( const in SpotLight spotLight, const in vec3 geometryPosition, out IncidentLight light )'));
  assert.ok(ShaderChunk.lights_fragment_begin.includes('getSpotLightInfo( spotLight, geometryPosition, directLight );'));
  assert.ok(ShaderChunk.lights_physical_pars_fragment.includes('#define RE_Direct\t\t\t\tRE_Direct_Physical'));
  assert.ok(ShaderChunk.lights_physical_pars_fragment.includes('material.diffuseContribution'));
  assert.ok(ShaderLib.standard.fragmentShader.includes(BEAM_ANCHOR));
  assert.equal(patchBeam('void main() {}'), null);
});

test('asphalt, wear patches and lane paint all take the soft beam, once each', async () => {
  const city = createCityMaterials();
  const { shared } = city;
  const compile = (material) => {
    const shader = { ...ShaderLib.standard, uniforms: {} };
    material.onBeforeCompile(shader);
    return shader.fragmentShader;
  };
  const paint = wearPaint(new MeshStandardMaterial({ name: 'fc:road-paint' }));
  const decal = decalMaterial();
  try {
    for (const material of [shared.road, shared.roadUv, shared.freewayUv, paint, decal]) {
      const fragment = compile(material);
      assert.equal(fragment.split('void fcBeamDirect').length, 2, material.name);
      assert.equal(fragment.split('#define RE_Direct fcBeamDirect').length, 2, material.name);
      assert.ok(fragment.indexOf('#define RE_Direct fcBeamDirect') < fragment.indexOf('#include <lights_fragment_begin>'), material.name);
      assert.ok(material.customProgramCacheKey().includes(BEAM_KEY), material.name);
      // The wet road's patch still finds its anchors.
      for (const anchor of Object.values(WET_ANCHORS)) assert.ok(fragment.includes(anchor), `${material.name}: ${anchor}`);
    }
    // The pavement and the buildings keep three's shading.
    assert.doesNotMatch(compile(shared.ground), /fcBeam/);
  } finally {
    city.dispose();
    paint.dispose();
    decal.dispose();
  }
  // The beams are off in clear daylight (vehicle.js sets their intensity).
  const vehicle = await readFile(new URL('../vehicle.js', import.meta.url), 'utf8');
  assert.match(vehicle, /const beamIntensity = weather === 'night' \? 44 : id === 'clear' \? 0 : id === 'fog' \? 18 : 24;/);
});
