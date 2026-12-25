// LC_ALL=C node --test waterfront/gg-air/gg-air.spec-node.mjs
// gg-air: the air streaming lead, the bridge roadway dressing and the Presidio bluff canopy.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { airStreamLead } from './stream-lead.js';
import { deckProfile, deckStrip, deckTraffic, heightAt, dressGoldenGateDeck, DECK } from './deck.js';
import canopy from './presidio-canopy.json' with { type: 'json' };
import { CANOPY_OUTLINE, FORT, inPostcardView } from './make-presidio-canopy.mjs';
import { inside } from '../golden-gate-set/make-sutro-forest.mjs';
import { finishGoldenGateSet } from '../golden-gate-set/index.js';
import { createPresidioCanopy, CANOPY_NAME } from './index.js';
import { inBridgeWay } from '../presidio/bridge-way.mjs';

function camera(eye, target) {
  const c = new THREE.PerspectiveCamera(45, 1.7, 1, 20000);
  c.position.set(...eye); c.lookAt(...target); c.updateMatrixWorld(true);
  return c;
}

test('stream lead: none near the ground, toward the view and at most 1.5 km in the air', () => {
  assert.deepEqual(airStreamLead(camera([0, 6, 0], [100, 5, 0])), { x: 0, z: 0 });
  const air = airStreamLead(camera([-6450, 800, -1050], [-7450, 60, -2450]));
  const d = Math.hypot(air.x, air.z);
  assert.ok(d > 800 && d <= 1500, `lead ${d.toFixed(0)} m`);
  assert.ok(air.x < 0 && air.z < 0, 'leads north-west, where the camera looks');
});

/** A stand-in for the span GLB's deck node: an asphalt slab with a crown, along -z. */
function fakeDeck() {
  const deck = new THREE.Group(); deck.name = 'deck';
  const pos = [];
  for (let t = -800; t <= 1700; t += 15.24) for (const x of [-13.5, 13.5]) pos.push(x, 70 + 4 * Math.max(0, Math.sin(Math.PI * t / 1280)), -t);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  deck.add(new THREE.Mesh(g, new THREE.MeshStandardMaterial({ name: 'asphalt' })));
  const steel = new THREE.BufferGeometry(); steel.setAttribute('position', new THREE.Float32BufferAttribute([0, 200, 0, 20, 200, 0, 0, 200, 10], 3));
  deck.add(new THREE.Mesh(steel, new THREE.MeshStandardMaterial({ name: 'paint_bridge_orange' })));
  return deck;
}

test('deck: heights from the asphalt only, a strip over the slab, cars in six lanes on it', () => {
  const p = deckProfile(fakeDeck());
  assert.ok(p.alongZ && p.north === -1 && Math.abs(p.c0) < 1e-6);
  assert.ok(Math.abs(heightAt(p, -640) - 74) < 0.2, 'crown at mid span, not the steel at 200 m');
  const strip = deckStrip(p);
  assert.ok(strip.geometry.attributes.normal.getY(0) > 0.99, 'faces up');
  const { cars, mesh } = deckTraffic(p);
  assert.ok(cars.length > 200 && cars.length < 420, `${cars.length} cars`);
  assert.deepEqual([...new Set(cars.map((c) => c.c.toFixed(3)))].length, 6);
  assert.ok(cars.every((c) => Math.abs(c.c) < DECK.road));
  const tris = mesh.geometry.attributes.position.count / 3;
  assert.ok(tris * cars.length < 12000, 'traffic under 12k triangles');
});

test('deck: dressGoldenGateDeck adds the strip and traffic once', () => {
  const model = new THREE.Group(); model.add(fakeDeck());
  const a = dressGoldenGateDeck(model), b = dressGoldenGateDeck(model);
  assert.ok(a?.dressed && a.cars > 0 && b === null);
  assert.ok(model.getObjectByName('gg-air-deck-strip') && model.getObjectByName('gg-air-deck-traffic'));
});

test('the deferred bridge deck and traffic cast and receive shadows when they arrive', async () => {
  const model = new THREE.Group();
  model.name = 'landmark:golden-gate-bridge';
  model.add(fakeDeck());
  const bridge = finishGoldenGateSet(model);
  // The city has already traversed the original model by the time these meshes arrive.
  assert.equal(model.getObjectByName('gg-air-deck-strip'), undefined);
  await bridge.ready;
  for (const name of ['gg-air-deck-strip', 'gg-air-deck-traffic']) {
    const mesh = model.getObjectByName(name);
    assert.ok(mesh?.isMesh, name);
    assert.equal(mesh.castShadow, true, name + ' casts shadows');
    assert.equal(mesh.receiveShadow, true, name + ' receives shadows');
  }
});

test('canopy: cypress and gum on the bluff, clear of the fort and the Fort Point postcard corner', () => {
  assert.ok(canopy.conifer.length > 500 && canopy.gum.length > 100);
  for (const [x, y, z, h] of [...canopy.conifer, ...canopy.gum]) {
    assert.ok(inside(CANOPY_OUTLINE, x, z) && y > 6 && h > 8 && h < 42);
    assert.ok(Math.hypot(x - FORT[0], z - FORT[1]) > 110);
    assert.ok(!inPostcardView(x, z));
  }
  const group = createPresidioCanopy();
  assert.equal(group.name, CANOPY_NAME);
  assert.ok(group.children.length > 3);
});

test('canopy: no tree stands on the road up to the bridge, and the others stay', () => {
  const rows = Object.values(canopy).filter((r) => Array.isArray(r?.[0])).flat(), on = rows.filter(([x, , z]) => inBridgeWay(x, z));
  assert.ok(on.length > 0 && on.length < rows.length / 4, `${on.length} of ${rows.length}`);
  const stand = createPresidioCanopy().children.flatMap((cell) => (cell.items ? Object.values(cell.items).filter((r) => Array.isArray(r?.[0])).flat() : []));
  assert.equal(stand.length, rows.length - on.length);
  assert.ok(stand.every(([x, , z]) => !inBridgeWay(x, z)));
});
