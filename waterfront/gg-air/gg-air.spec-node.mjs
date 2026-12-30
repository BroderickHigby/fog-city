// LC_ALL=C node --test waterfront/gg-air/gg-air.spec-node.mjs
// gg-air: the air streaming lead, the bridge roadway dressing and the Presidio bluff canopy.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { airStreamLead, hillLead } from './stream-lead.js';
import { createHillView, HILL_VIEW, onePlace } from './hill-view.mjs';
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

test('stream lead: none for somebody on a hill, however high the hill (issue 492)', () => {
  // The top of Twin Peaks is 254 m above the sea. A car's camera there is 4 m above the ground: nobody flies.
  const hill = () => 254, look = [-3663, 100, 4071];
  assert.deepEqual(airStreamLead(camera([-4663, 258, 4571], look), hill), { x: 0, z: 0 });
  assert.deepEqual(airStreamLead(camera([-4663, 284, 4571], look), hill), { x: 0, z: 0 }, 'nor in a jump, or over a steep slope');
  // In the air over the same hill the streets ahead stream as they do over the bay.
  const high = camera([-4663, 700, 4571], look), lead = airStreamLead(high, hill);
  assert.deepEqual(lead, airStreamLead(high));
  assert.ok(Math.hypot(lead.x, lead.z) > 600, `${Math.hypot(lead.x, lead.z).toFixed(0)} m`);
  // Between the two it grows with the height above the ground, with no jump.
  let was = 0;
  for (let y = 284; y <= 384; y += 2) {
    const at = airStreamLead(camera([-4663, y, 4571], look), hill), d = Math.hypot(at.x, at.z);
    assert.ok(d >= was && d - was < 60, `${y} m: ${was.toFixed(0)} to ${d.toFixed(0)} m`);
    was = d;
  }
});

test('stream lead: the ground is asked for only when a camera is high above the sea', () => {
  let asked = 0;
  const ground = () => { asked++; return 0; };
  airStreamLead(camera([0, 6, 0], [100, 5, 0]), ground);
  assert.equal(asked, 0);
  airStreamLead(camera([-6450, 800, -1050], [-7450, 60, -2450]), ground);
  assert.equal(asked, 1);
});

test('hill lead: what the hill takes from the lead of the air is what somebody up there looks at (issue 492)', () => {
  const hill = () => 254, look = [-3663, 100, 4071], sum = (a, b) => Math.hypot(a.x + b.x, a.z + b.z);
  // On the ground of Twin Peaks: the city below, some 600 m ahead toward the north-east.
  const there = hillLead(camera([-4663, 258, 4571], look), hill);
  assert.ok(there.x > 300 && there.z < -100 && Math.hypot(there.x, there.z) > 500, JSON.stringify(there));
  // Low streets have no such view, and in the air the focus itself is ahead.
  assert.deepEqual(hillLead(camera([0, 30, 0], [500, 0, 0]), () => 26), { x: 0, z: 0 });
  assert.deepEqual(hillLead(camera([-4663, 700, 4571], look), hill), { x: 0, z: 0 });
  // In between the two share it, and nothing of the view is lost on the way up.
  for (const y of [258, 300, 330, 374, 500]) {
    const at = camera([-4663, y, 4571], look), whole = airStreamLead(at);
    assert.ok(Math.abs(sum(airStreamLead(at, hill), hillLead(at, hill)) - Math.hypot(whole.x, whole.z)) < 1e-6, `${y} m`);
  }
});

test('hill view: a second place to stream, that follows the view only when it is steady (issue 492)', () => {
  const at = { x: -4663, z: 4571 }, dt = 1 / 60, east = { x: 600, z: 0 }, west = { x: -600, z: 0 }, view = createHillView();
  const hold = (lead, seconds, from = at) => { let p = null; for (let t = 0; t < seconds; t += dt) p = view.update(from, lead, dt); return p; };
  assert.equal(hold({ x: 40, z: 0 }, 5), null, 'a low hill: the streets round the player are the view');
  assert.equal(hold(east, HILL_VIEW.steadyS / 2), null);
  const first = hold(east, HILL_VIEW.steadyS);
  assert.deepEqual(first, { x: at.x + 600, z: at.z, radius: HILL_VIEW.radiusM });
  // A quick look round, or a turn of the car: nothing is fetched for it.
  for (let i = 0; i < 90; i++) view.update(at, { x: 600 * Math.cos(i / 15), z: 600 * Math.sin(i / 15) }, dt);
  assert.deepEqual(hold(east, dt), first);
  // The view stays the other way: then its tiles come.
  assert.deepEqual(hold(west, 2 * HILL_VIEW.steadyS), { x: at.x - 600, z: at.z, radius: HILL_VIEW.radiusM });
  // Driving on, it moves in steps, not in every frame.
  const places = new Set();
  for (let i = 0; i < 1200; i++) { const p = view.update({ x: at.x - i * 0.5, z: at.z }, west, dt); places.add(p.x); }
  assert.ok(places.size >= 3 && places.size <= 5, `${places.size} places in 600 m`);
  // Down in the city there is none.
  assert.equal(view.update({ x: 0, z: 0 }, { x: 0, z: 0 }, dt), null);
});

test('hill view: behind the picture of a jump it is there at once, and the old one is gone', () => {
  const view = createHillView(), dt = 1 / 60, lead = { x: 0, z: -600 };
  const here = view.update({ x: -4663, z: 4571 }, lead, dt, true);
  assert.deepEqual(here, { x: -4663, z: 3971, radius: HILL_VIEW.radiusM });
  // Put on another hill: what was seen from the first one is not kept, whatever the camera does there.
  assert.equal(view.update({ x: -7000, z: 2500 }, lead, dt), null);
  assert.deepEqual(view.update({ x: -7000, z: 2500 }, lead, dt, true), { x: -7000, z: 1900, radius: HILL_VIEW.radiusM });
});

test('hill view: a phone has one place, moved ahead only so far that the streets round the player stay in it', () => {
  const far = onePlace({ x: 400, z: -600 });
  assert.ok(Math.abs(Math.hypot(far.x, far.z) - HILL_VIEW.phoneM) < 1e-9 && far.x > 0 && far.z < 0);
  assert.deepEqual(onePlace({ x: 30, z: -40 }), { x: 30, z: -40 });
  assert.deepEqual(onePlace({ x: 0, z: 0 }), { x: 0, z: 0 });
  // 450 m round the player are what a jump waits for (READY_RADIUS_M), 700 m is the circle.
  assert.ok(HILL_VIEW.phoneM <= 700 - 450);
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
