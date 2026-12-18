// Far drawing and fly-mode streaming for the waterfront city: node --test waterfront/city/far-render.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { farBudgetFor, SOFTWARE_FAR_BUDGET, streetView, STREET_SKYLINE } from './far-budget.js';
import { splitLandmarks, takeNearbyLandmarks } from './landmarks.js';
import { createGltfLoader } from '../../src/render/gltf-loader.ts';

test('a GPU draws the whole far skyline; software and unnamed renderers keep the small budget', () => {
  for (const gpu of ['ANGLE (Vendor, ANGLE Metal Renderer: Test GPU, Unspecified Version)', 'ANGLE (Vendor, Test GPU Direct3D11 vs_5_0 ps_5_0, D3D11)', 'WebKit WebGL'])
    assert.equal(farBudgetFor(gpu), undefined, gpu);
  for (const cpu of ['ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)', 'llvmpipe (LLVM 17.0.6, 256 bits)', '', undefined, null])
    assert.deepEqual(farBudgetFor(cpu), SOFTWARE_FAR_BUDGET, String(cpu));
  assert.equal(SOFTWARE_FAR_BUDGET.maxCells, 16);
});

test('normal drives stream local landmarks and retain the bridge skyline', () => {
  assert.equal(streetView(new URLSearchParams('?quality=high')), true);
  for (const query of ['fly=1','enter=flight','quality=cinema','trailer=1','readyAll=1','qa=ride','sight=de-young']) {
    assert.equal(streetView(new URLSearchParams(query)), false, query);
  }
  assert.ok(STREET_SKYLINE.radius < STREET_SKYLINE.retainRadius);
  const doc = JSON.parse(readFileSync(new URL('../../content/landmarks.json', import.meta.url), 'utf8'));
  const { rest } = splitLandmarks(doc, { x: 0, z: 0 });
  const expected = rest.length;
  const first = takeNearbyLandmarks(rest, 0, 0);
  assert.ok(first.some(l => l.entry.id === 'golden-gate-bridge'));
  const museum = rest.find(l => l.entry.id === 'de-young');
  assert.ok(museum, 'park museums are deferred at the Ferry Building');
  assert.equal(takeNearbyLandmarks(rest, 0, 0).length, 0);
  const park = takeNearbyLandmarks(rest, museum.x, museum.z);
  assert.ok(park.includes(museum));
  assert.equal(new Set([...first, ...park, ...rest]).size, expected);
});

test('every landmark in content/landmarks.json is placed, nearest the spawn first', () => {
  const doc = JSON.parse(readFileSync(new URL('../../content/landmarks.json', import.meta.url), 'utf8'));
  const { spawn, rest } = splitLandmarks(doc, { x: 0, z: 0 });
  const ids = [...spawn, ...rest].map((l) => l.entry.id);
  assert.equal(ids.length, doc.landmarks.length);
  // Off the Ferry-to-Crissy corridor: the old filter dropped these three.
  for (const id of ['city-hall', 'sutro-baths', 'mission-dolores']) assert(ids.includes(id), id);
  const d = [...spawn, ...rest].map((l) => l.d);
  assert.deepEqual(d, [...d].sort((a, b) => a - b));
  assert(spawn.every((l) => l.d <= 700) && rest.every((l) => l.d > 700));
});

test('the shared glTF loader still builds in Node, where meshopt decodes inline (no Worker)', () => {
  const loader = createGltfLoader();
  assert.ok(loader);
  assert.equal(typeof Worker, 'undefined');
});

test('fly mode reports its real ground speed along the heading and a long look-ahead, so the city streams ahead', async () => {
  globalThis.window ??= { addEventListener() {} };
  globalThis.document ??= { addEventListener() {} };
  const THREE = await import('three');
  const { createFreeFlight, FLIGHT_LEAD_MAX_M } = await import('../free-flight.js');
  const world = { tiles: [{ tileId: 't-10_-10', ground: { x0: -5000, z0: -5000 } }, { tileId: 't9_9', ground: { x0: 4500, z0: 4500 } }],
    tileGround: new Map(), groundIndex: new Map(), cells: new Map(), walkableGround: () => 0 };
  const canvas = { addEventListener() {}, setPointerCapture() {}, clientWidth: 1000, parentElement: { focus() {} } };
  const panel = { hidden: false, querySelector: () => ({ add() {}, value: '' }), querySelectorAll: () => [] };
  const flight = createFreeFlight({ camera: new THREE.PerspectiveCamera(), canvas, panel, world, districts: [], roads: { edges: [] } });
  flight.moveTo(0, 0, Math.PI / 2);
  assert.equal(flight.pose.leadMax, FLIGHT_LEAD_MAX_M);
  assert(FLIGHT_LEAD_MAX_M > 70, 'flight looks further ahead than a car');
  flight.key('w', true); flight.key('shift', true);
  flight.update(0.1);
  assert.ok(Math.abs(flight.pose.speed - 220) < 1e-6, `fast forward speed ${flight.pose.speed}`);
  assert.ok(flight.pose.x > 21.9 && Math.abs(flight.pose.z) < 1e-6, 'heading east moves +x');
  flight.key('shift', false); flight.key('w', false); flight.key('s', true);
  flight.update(0.1);
  assert.ok(Math.abs(flight.pose.speed + 45) < 1e-6, `backing speed ${flight.pose.speed}`);
  flight.key('s', false); flight.key('d', true);
  flight.update(0.1);
  assert.ok(Math.abs(flight.pose.speed) < 1e-6, 'a sideways move has no forward speed');
  flight.key('d', false);
  flight.update(0);
  assert.equal(flight.pose.speed, 0);
});
