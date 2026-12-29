// node --test waterfront/bay-water/bay-water.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as T from 'three';
import { LANES, SIZE, boatState, laneCycle, laneSamples } from './lanes.mjs';
import { SHORE_FIELD, shoreSegments, signedShoreDistance, bakeShoreDistance, encodeDistance, decodeDistance } from './shore.mjs';
import { createBoats } from './boats.js';
import { BAY_BOATS, BAY_PARS, BAY_WAVES, BAY_BODY, BAY_FOAM } from './shader.js';
import { createWater } from '../art/water.js';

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
  for (const chunk of [BAY_PARS, BAY_WAVES, BAY_BODY, BAY_FOAM]) assert.ok(fs.includes(chunk.trim().slice(0, 60)));
  assert.equal(water.uniforms.uBayMix.value, 1);
  assert.equal(water.uniforms.uBoatA.value.length, BAY_BOATS);
  assert.equal(typeof water.mesh.onBeforeRender, 'function');
});

test('the Bay stays plain water until its shore picture is on the GPU', () => {
  // An empty picture reads as "0 m from land" everywhere, which drew the whole Bay as white surf.
  const src = readFileSync(new URL('./index.js', import.meta.url), 'utf8');
  assert.match(src, /uBayMix: \{ value: on && shore\.userData\.ready \? 1 : 0 \}/);
  assert.match(src, /t\.onUpdate = \(\) => \{ t\.userData\.ready = true; \}/);
});
