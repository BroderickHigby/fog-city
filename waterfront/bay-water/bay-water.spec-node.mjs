// node --test waterfront/bay-water/bay-water.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as T from 'three';
import { LANES, SIZE, boatState, laneCycle, laneSamples } from './lanes.mjs';
import { SHORE_FIELD, shoreSegments, signedShoreDistance, bakeShoreDistance, encodeDistance, decodeDistance } from './shore.mjs';
import { createBoats } from './boats.js';
import { BAY_BOATS, BAY_PARS, BAY_WAVES, BAY_FILTER, BAY_BODY, BAY_FOAM, WAVE_FILTER } from './shader.js';
import { createWater } from '../art/water.js';
import { waterSlopeTexture } from '../art/noise.js';
import { patchWaterShader } from '../look/air.js';

const boundary = JSON.parse(readFileSync(new URL('../../public/tiles/sf/boundary.json', import.meta.url), 'utf8'));
const segments = shoreSegments(boundary);

test('6 to 24 boats on fixed lanes, every lane on open water', () => {
  assert.ok(LANES.length >= 6 && LANES.length <= 24); // gg-air: the fleet between the Gate and Alcatraz
  for (const k of ['ferry', 'ship', 'sail']) assert.ok(LANES.some((l) => l.kind === k), k);
  for (const lane of LANES) {
    const clear = SIZE[lane.kind].beam / 2 + 30;
    for (const [x, z] of laneSamples(lane, 20)) {
      const d = signedShoreDistance(segments, x, z);
      if (Math.abs(d) > 1500) continue; // far outside the built tiles: no shore data
      assert.ok(d < -clear, `${lane.id} at ${x.toFixed(0)}, ${z.toFixed(0)} is ${(-d).toFixed(0)} m from the shore`);
    }
  }
});

test('boats move slowly and smoothly, and turn round at the lane ends', () => {
  for (const lane of LANES) {
    const cycle = laneCycle(lane);
    let prev = boatState(lane, 0);
    for (let t = 1; t < cycle; t += 1) {
      const s = boatState(lane, t);
      const step = Math.hypot(s.x - prev.x, s.z - prev.z);
      assert.ok(step <= lane.speed * 1.6 + 0.01, `${lane.id} jumps ${step.toFixed(1)} m at ${t} s`);
      const turn = Math.abs(Math.atan2(Math.sin(s.heading - prev.heading), Math.cos(s.heading - prev.heading)));
      assert.ok(turn < 0.12, `${lane.id} swings ${turn.toFixed(2)} rad at ${t} s`);
      prev = s;
    }
    assert.ok(lane.speed <= 8, `${lane.id} is slow`);
  }
});

test('boats: under 20k triangles, one instanced draw per kind, wakes fit the shader', () => {
  const boats = createBoats();
  assert.ok(boats.triangles < 20000, `${boats.triangles} triangles`);
  const draws = boats.group.children.filter((o) => o.isMesh || o.isPoints).length;
  assert.ok(draws <= 7, `${draws} draws`);
  const states = boats.update(42, 1);
  assert.equal(states.length, LANES.length);
  assert.ok(states.length + 2 <= BAY_BOATS, 'room for the ferries module\'s catamarans');
  for (const s of states) assert.ok(Number.isFinite(s.x) && Number.isFinite(s.z) && Number.isFinite(s.heading));
  const lights = boats.group.getObjectByName('bay-boat-lights');
  assert.ok(lights.visible, 'navigation lights at night');
  boats.update(42, 0);
  assert.ok(!lights.visible, 'no lights by day');
});

test('shore field: distances decode to within a texel near the line', () => {
  assert.ok(Math.abs(decodeDistance(encodeDistance(4)) - 4) < 0.5);
  assert.ok(Math.abs(decodeDistance(encodeDistance(300)) - 300) < 4);
  const small = { ...SHORE_FIELD, x0: -4800, z0: -1700, size: 600, texels: 64 };
  const d = bakeShoreDistance(boundary, small), cell = small.size / small.texels;
  for (const [i, j] of [[5, 5], [30, 20], [60, 60], [12, 50]]) {
    const x = small.x0 + (i + 0.5) * cell, z = small.z0 + (j + 0.5) * cell;
    const exact = Math.abs(signedShoreDistance(segments, x, z));
    assert.ok(Math.abs(d[j * small.texels + i] - exact) < 1.5, `${d[j * small.texels + i]} vs ${exact}`);
  }
});

test('water: one mesh, one material, the bay code is in the shader, the lagoon has it off', () => {
  const water = createWater({ uSunDir: { value: new T.Vector3(0, 1, 0) } }, new T.DataTexture(new Uint8Array(4), 1, 1));
  const fs = water.mesh.material.fragmentShader;
  for (const chunk of [BAY_PARS, BAY_WAVES, BAY_FILTER, BAY_BODY, BAY_FOAM]) assert.ok(fs.includes(chunk.trim().slice(0, 60)));
  assert.equal(water.uniforms.uBayMix.value, 1);
  assert.equal(water.uniforms.uBoatA.value.length, BAY_BOATS);
  assert.equal(typeof water.mesh.onBeforeRender, 'function');
});

// Filtered waves (BAY_FILTER): the slope a pixel cannot resolve becomes roughness and a lean of the
// visible facets toward the viewer. The JS below mirrors the GLSL's numbers for the checks.
const lostShare = (foot, tile) => Math.min(1, Math.max(0, Math.log2(foot * WAVE_FILTER.lostGain / tile) / WAVE_FILTER.lostOctaves));

test('filtered waves: the lost-variance fit matches the slope texture\'s own mips', () => {
  const tex = waterSlopeTexture(1, 256), d = tex.image.data, N = 256;
  const level = (k) => { // per-component slope variance after k box halvings (what generateMipmap does)
    const s = 1 << k, m = N / s; let v = 0;
    for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) for (let c = 0; c < 4; c++) {
      let a = 0;
      for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) a += d[((j * s + y) * N + i * s + x) * 4 + c] / 255 * 2 - 1;
      v += (a / (s * s)) ** 2;
    }
    return v / (m * m * 4);
  };
  const v0 = level(0);
  assert.ok(Math.abs(v0 - WAVE_FILTER.texVar) < 0.15 * v0, `texture slope variance ${v0.toFixed(4)}`);
  for (let k = 1; k <= 6; k++) {
    const measured = 1 - level(k) / v0, model = lostShare((1 << k) / N, 1); // footprint of one mip-k texel, tile units
    assert.ok(Math.abs(measured - model) < 0.1, `mip ${k}: ${measured.toFixed(2)} lost, fit ${model.toFixed(2)}`);
  }
});

test('filtered waves: in the one draw, uniform control flow, no taps or uniforms, Palace lagoon untouched', () => {
  const water = createWater({ uSunDir: { value: new T.Vector3(0, 1, 0) } }, new T.DataTexture(new Uint8Array(4), 1, 1));
  const fs = water.mesh.material.fragmentShader;
  const at = fs.indexOf(BAY_FILTER.trim().slice(0, 40));
  assert.ok(at > fs.indexOf('N = normalize(mix(N,') && at < fs.indexOf('vec3 R = reflect(-V, bayNr);'), 'after the normal, before the reflection');
  assert.ok(at > fs.indexOf('bayWake *= uBayMix;'), 'after the wake loop: no branch encloses the derivatives');
  const code = BAY_FILTER.replace(/\/\/.*$/gm, '');
  assert.ok(!/\b(if|for|while|continue|discard|texture2D|texture|uniform)\b/.test(code), 'no branch, tap or uniform');
  for (const t of WAVE_FILTER.tiles) assert.ok(BAY_FILTER.includes(t.toFixed(4)), `tile ${t} m`);
  // uBayMix 0 (the lagoon): no lost variance, no lean, the sun's alpha^2 floor is its own near roughness.
  assert.match(BAY_FILTER, /bayLost = max\([^;]*\) \* uBayMix;/);
  assert.match(BAY_FILTER, /float s2u = [^;]*\* uBayMix;/);
  assert.match(fs, /float a2 = max\(pow\(rough, 4\.0\), bayA2\);/);
  assert.match(fs, /float NdV = clamp\(dot\(bayNr, V\), 0\.0, 1\.0\);/);
  assert.ok(/NdH = clamp\(dot\(N, H\)/.test(fs), 'the sun\'s glint keeps the unleaned normal');
  assert.ok(patchWaterShader(fs), 'look/air.js anchors still match');
});

test('filtered waves: far water leans toward a low viewer, bounded, never NaN', () => {
  // clear: waves 1.15, roughness 0.06 near; a camera 5.6 m up, 50 degree view, 660 px.
  const model = (d, h, viewY = null) => {
    const far = 1 - Math.exp(-d / 1100), r = Math.hypot(d, h), pix = 2 * Math.tan(25 * Math.PI / 180) / 660;
    const minor = r * pix, major = minor * r / h, foot = Math.max(Math.sqrt(minor * major), major / WAVE_FILTER.aniso);
    const keep = WAVE_FILTER.tiles.map((t, i) => (1 - lostShare(foot, t)) * (i === 3 ? (1 - far) ** 2 : 1));
    const sum = WAVE_FILTER.weight2.reduce((a, b) => a + b), kept = WAVE_FILTER.weight2.reduce((a, w, i) => a + w * keep[i], 0);
    const k = 0.16 * 1.15, lost = Math.max(k * k * WAVE_FILTER.texVar * (sum - kept * (1 - 0.55 * far) ** 2), 0);
    const s2u = 0.5 * Math.max((0.06 + 0.11 * far) ** 4, 0.06 ** 4 + 2 * lost);
    const vy = viewY ?? h / r, hl = Math.sqrt(Math.max(0, 1 - vy * vy));
    return { lost, lean: s2u / (Math.max(vy, 0) / Math.max(hl, 1e-3) + 0.8 * Math.sqrt(s2u) + 1e-4), s2u };
  };
  const F = (ndv) => 0.02 + 0.98 * (1 - ndv) ** 5;
  let prev = 0;
  for (const d of [10, 30, 100, 300, 1000, 3000, 10000]) {
    const { lost, lean, s2u } = model(d, 5.6);
    assert.ok(lost >= prev - 1e-9, `unresolved slope grows with distance (${d} m)`);
    prev = lost;
    assert.ok(lean <= 1.25 * Math.sqrt(s2u) + 1e-9 && lean < 0.2, `lean ${lean} at ${d} m`);
  }
  const near = model(10, 5.6), at1km = model(1000, 5.6);
  assert.ok(near.lean < 0.001, 'water at the camera\'s feet keeps its resolved waves');
  const e = Math.atan2(5.6, 1000), fOld = F(Math.sin(e)), fNew = F(Math.sin(e + Math.atan(at1km.lean)));
  assert.ok(fOld > 0.95 && fNew < 0.88 && fNew > 0.7, `1 km out: mirror share ${fOld.toFixed(2)} -> ${fNew.toFixed(2)}`);
  for (const vy of [0, -0.3, 1]) assert.ok(Number.isFinite(model(500, 5.6, vy).lean), `view y ${vy}`);
});
