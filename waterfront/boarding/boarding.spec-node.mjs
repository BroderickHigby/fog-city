// node --test waterfront/boarding/boarding.spec-node.mjs
// The curbside boarding against the real assets: cab.glb's door_RR (hinge, swing, handle, lever and
// armrest meshes) and the eight rider characters' GLBs, posed by the shipped occupants module and
// this module in vehicle.js's tree. It checks that the hand is on the real handle before the door
// moves, that the rider ends on the occupants' exact seated pose and starts the alighting from it,
// that nothing pops from frame to frame, that no limb goes through the cab or the swinging door,
// and that the walker's pose carries over at both handoffs. GLB images are dropped (no DOM).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { BOARD, ALIGHT, VAULT, VAULT_OUT, DOOR, GRIPS, doorFor, boardDoor, alightDoor, boardPhase, alightPhase, doorPoint, crossed } from './script.mjs';
import { KEYS, BOARD_KEYS, ALIGHT_KEYS } from './choreography.mjs';
import { createBoarding } from './index.js';
import { createPassengerHandoff } from './handoff.mjs';
import { createChase } from '../chase.js';
import { buildWorld } from '../../src/sim/world.ts';
import { eachVertex, palmPoint } from './pose.mjs';
import { createOccupants, riderFileFor, RIDER_FILES } from '../occupants/index.js';

const root = new URL('../../', import.meta.url);
function withoutImages(buf) {
  const len = buf.readUInt32LE(12), json = JSON.parse(buf.subarray(20, 20 + len).toString());
  delete json.images; delete json.textures; delete json.samplers;
  for (const m of json.materials ?? []) { delete m.pbrMetallicRoughness?.baseColorTexture; delete m.pbrMetallicRoughness?.metallicRoughnessTexture; delete m.normalTexture; delete m.occlusionTexture; delete m.emissiveTexture; }
  let text = JSON.stringify(json); while (text.length % 4) text += ' ';
  const rest = buf.subarray(20 + len), out = Buffer.alloc(20 + text.length + rest.length);
  buf.copy(out, 0, 0, 12); out.writeUInt32LE(text.length, 12); out.writeUInt32LE(0x4E4F534A, 16); out.write(text, 20); rest.copy(out, 20 + text.length);
  out.writeUInt32LE(out.length, 8); return out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength);
}
const load = (file) => new GLTFLoader().parseAsync(withoutImages(fs.readFileSync(new URL(file, root))), '');

// ---- vehicle.js's tree: chassis > body > (cab.glb, occupants.group), the cab's floor on y = 0
const cab = (await load('waterfront/assets/cab/cab.glb')).scene;
const scene = new T.Scene(), chassis = new T.Group(), body = new T.Group();
scene.add(chassis); chassis.add(body); body.add(cab);
chassis.position.set(0, 0.205, 0); body.position.y = -0.205; scene.updateMatrixWorld(true);
const door = cab.getObjectByName('door_RR');
/** The curb top the rider stands on (m over the cab's tyre plane), as at a 15 cm waterfront curb. */
const CURB = 0.15;
const FPS = 30;

// ---- the cab's triangles, the body's fixed and the door's posed per frame, in a 5 cm grid
function trianglesOf(match) {
  const tris = [];
  cab.updateMatrixWorld(true);
  cab.traverse((o) => {
    if (!o.isMesh || !match(o)) return;
    const p = o.geometry.attributes.position, idx = o.geometry.index, n = idx ? idx.count : p.count;
    for (let t = 0; t < n; t += 3) {
      const v = [0, 1, 2].map((k) => new T.Vector3().fromBufferAttribute(p, idx ? idx.getX(t + k) : t + k).applyMatrix4(o.matrixWorld));
      tris.push({ v, kind: o.material.name });
    }
  });
  return tris;
}
const isDoor = (o) => /^door/.test(o.name) || /^door/.test(o.parent?.name ?? '');
const isBody = (o) => /^body/.test(o.name) || /^body/.test(o.parent?.name ?? '');
function grid(tris) {
  const CELL = 0.05, g = new Map();
  tris.forEach((tri, id) => {
    tri.id = id;
    const lo = tri.v[0].clone().min(tri.v[1]).min(tri.v[2]), hi = tri.v[0].clone().max(tri.v[1]).max(tri.v[2]);
    for (let i = Math.floor(lo.x / CELL); i <= Math.floor(hi.x / CELL); i++) for (let j = Math.floor(lo.y / CELL); j <= Math.floor(hi.y / CELL); j++)
      for (let k = Math.floor(lo.z / CELL); k <= Math.floor(hi.z / CELL); k++) { const key = i + ',' + j + ',' + k; (g.get(key) ?? g.set(key, []).get(key)).push(tri); }
  });
  return { g, CELL, tris, seen: new Int32Array(tris.length), stamp: 0 };
}
const bodyGrid = grid(trianglesOf(isBody));
const e1 = new T.Vector3(), e2 = new T.Vector3(), pv = new T.Vector3(), tv = new T.Vector3(), qv = new T.Vector3(), dir = new T.Vector3(), pt = new T.Vector3();
/** Surfaces the segment a-b crosses, with how far past the surface b is (m). */
function crossings(G, a, b) {
  G.stamp++; dir.subVectors(b, a); const len = dir.length(), steps = Math.max(1, Math.ceil(len / (G.CELL / 3))), hits = [];
  for (let s = 0; s <= steps; s++) {
    pt.copy(a).addScaledVector(dir, s / steps);
    const ci = Math.floor(pt.x / G.CELL), cj = Math.floor(pt.y / G.CELL), ck = Math.floor(pt.z / G.CELL);
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) for (let dk = -1; dk <= 1; dk++) {
      const c = G.g.get((ci + di) + ',' + (cj + dj) + ',' + (ck + dk)); if (!c) continue;
      for (const tri of c) {
        if (G.seen[tri.id] === G.stamp) continue; G.seen[tri.id] = G.stamp;
        const [v0, v1, v2] = tri.v; e1.subVectors(v1, v0); e2.subVectors(v2, v0); pv.crossVectors(dir, e2); const det = e1.dot(pv); if (Math.abs(det) < 1e-12) continue;
        const inv = 1 / det; tv.subVectors(a, v0); const u = tv.dot(pv) * inv; if (u < 0 || u > 1) continue; qv.crossVectors(tv, e1); const w = dir.dot(qv) * inv; if (w < 0 || u + w > 1) continue;
        const t = e2.dot(qv) * inv; if (t > 1e-4 && t < 1 - 1e-4) hits.push({ kind: tri.kind, depth: (1 - t) * len });
      }
    }
  }
  return hits;
}
/** The skeleton's limb and spine segments (Rocketbox bone names without Bip01_). */
const CHAIN = [['Pelvis', 'Spine'], ['Spine', 'Spine1'], ['Spine1', 'Spine2'], ['Spine2', 'Neck'], ['Neck', 'Head'],
  ...['L', 'R'].flatMap((s) => [['Spine', s + '_Thigh'], [s + '_Thigh', s + '_Calf'], [s + '_Calf', s + '_Foot'], [s + '_Foot', s + '_Toe0'],
    ['Neck', s + '_Clavicle'], [s + '_Clavicle', s + '_UpperArm'], [s + '_UpperArm', s + '_Forearm'], [s + '_Forearm', s + '_Hand']])];

// ---- the occupants and the boarding, as vehicle.js makes them
const rigLoader = {
  bytes: async (p) => new Uint8Array(withoutImages(fs.readFileSync(new URL('public/' + p, root)))),
  compact: async (s) => { let k = null; s.traverse((o) => { if (!k && o.isSkinnedMesh) k = o; }); return k; },
};
const occupants = createOccupants(rigLoader);
body.add(occupants.group);
const boarding = createBoarding({ occupants, door });
const idFor = {};
for (let id = 1000000; Object.keys(idFor).length < RIDER_FILES.length; id++) { const f = riderFileFor(id); if (!(f in idFor)) idFor[f] = id; }
const riderRoot = () => occupants.group.children.find((o) => o.name === 'occupant:rearRight');
const visibleRiders = () => occupants.group.children.filter((o) => o.name === 'occupant:rearRight' && o.visible).length;
const inv = new T.Matrix4();
function joints(r) {
  inv.copy(occupants.group.matrixWorld).invert();
  const J = {};
  r.updateMatrixWorld(true);
  r.traverse((o) => { if (o.isBone) J[o.name.replace('Bip01_', '')] = o.getWorldPosition(new T.Vector3()).applyMatrix4(inv); });
  return J;
}
function vertices(r) { const out = []; eachVertex(r, (v) => out.push(v.x, v.y, v.z)); return Float64Array.from(out); }
const maxDelta = (a, b) => { let m = 0; for (let i = 0; i < a.length; i += 3) m = Math.max(m, Math.hypot(a[i] - b[i], a[i + 1] - b[i + 1], a[i + 2] - b[i + 2])); return m; };
/** One frame as main.js will run it: the door as the script says, then the boarding, then the occupants. */
function frame(id, mode, t, seated = false, handoff = null) {
  const f = doorFor(mode, t) ?? 0;
  door.rotation.y = door.userData.openAngle * f; scene.updateMatrixWorld(true);
  boarding.update(1 / FPS, { id, mode, t, groundY: CURB, handoff });
  occupants.update(1 / FPS, { riderId: id, riderSeated: seated });
  return f;
}

// ---------------------------------------------------------------- the script against cab.glb
test('the door, its handle, lever and armrest are the ones cab.glb exports', () => {
  const x = door.userData;
  assert.deepEqual(door.position.toArray().map((v) => +v.toFixed(4)), [...DOOR.hinge], 'hinge on the door node');
  assert.equal(x.openAngle, DOOR.openAngle, 'open angle');
  assert.deepEqual(x.hingeAxis, [0, 1, 0]);
  // each grip within a few centimetres of its own mesh, in the door frame (the door shut)
  // distance from the palm point to the part's bounds (the parts are small rounded boxes)
  const near = (mat, p, box) => {
    const bounds = new T.Box3(), v = new T.Vector3();
    door.traverse((o) => { if (!o.isMesh || o.material.name !== mat) return; const a = o.geometry.attributes.position;
      for (let i = 0; i < a.count; i++) { v.fromBufferAttribute(a, i); if (box(v)) bounds.expandByPoint(v); } });
    assert(!bounds.isEmpty(), mat + ' part found');
    return bounds.distanceToPoint(new T.Vector3(...p));
  };
  assert(near('brightwork', GRIPS.handle.p, (v) => Math.abs(v.y - 0.515) < 0.03 && Math.abs(v.z - 0.5) < 0.09 && v.x > -0.05) < 0.03, 'palm at the exterior pull bar');
  assert(near('brightwork', GRIPS.lever.p, (v) => Math.abs(v.y - 0.47) < 0.03 && v.x < -0.1) < 0.045, 'palm at the inside release lever');
  assert(near('upholstery', GRIPS.armrest.p, (v) => Math.abs(v.y - 0.37) < 0.04 && v.x < -0.1) < 0.03, 'palm at the armrest');
  // the closed handle in the cab frame is on the body side, under the belt
  const h = doorPoint(GRIPS.handle.p, 0);
  assert(h[0] > 0.93 && h[0] < 0.97 && Math.abs(h[1] - 0.785) < 0.01 && Math.abs(h[2] - 0.84) < 0.01, 'handle at ' + h);
});

test('the door is shut until the hand pulls, swings smoothly, and ends shut', () => {
  for (const [track, events, duration] of [[boardDoor, BOARD.events, BOARD.duration], [alightDoor, ALIGHT.events, ALIGHT.duration]]) {
    let last = track(0), peak = 0;
    for (let t = 0; t <= duration + 1e-9; t += 1 / 120) {
      const f = track(t);
      if (t <= events.latch) assert.equal(f, 0, 'shut at ' + t);
      assert(Math.abs(f - last) < 0.04, 'no jump at ' + t);
      assert(f >= 0 && f <= 1);
      peak = Math.max(peak, f); last = f;
    }
    assert.equal(peak, 1, 'fully open at some point');
    assert.equal(track(events.shut), 0, 'shut at the shut event');
    assert.equal(track(duration), 0, 'shut at the end');
  }
  assert(BOARD.events.contact < BOARD.events.latch, 'the palm reaches the handle before the latch');
  assert(crossed(1.1, 1.2, BOARD.events.latch) && !crossed(1.2, 1.3, BOARD.events.latch));
  assert.equal(boardPhase(0), 'settle'); assert.equal(boardPhase(BOARD.duration), 'seated');
  assert.equal(alightPhase(0), 'reach-lever'); assert.equal(alightPhase(ALIGHT.duration), 'walking');
});

test('the keys run in order and end on the script\'s durations', () => {
  for (const [keys, raw, duration] of [[KEYS.board, BOARD_KEYS, BOARD.duration], [KEYS.alight, ALIGHT_KEYS, ALIGHT.duration]]) {
    assert.equal(keys.length, raw.length);
    assert.equal(keys.at(-1).t, duration, 'the last key is at the end');
    for (let i = 1; i < keys.length; i++) assert(keys[i].t > keys[i - 1].t);
    assert(keys.every((k) => k.hips && k.feet.L && k.feet.R && k.hands.L && k.hands.R), 'every channel filled');
  }
  assert.equal(KEYS.board.at(-1).exact, 1, 'boarding ends on the exact seated pose');
  assert.equal(KEYS.alight[0].exact, 1, 'alighting starts on it');
});

// ---------------------------------------------------------------- the eight riders
const results = [];
for (const file of RIDER_FILES) {
  test('boarding and alighting with ' + file.split('/').pop(), async () => {
    const id = idFor[file];
    occupants.update(0, { riderId: id });
    assert.equal(await occupants.prepare(id), true);
    assert.equal(boarding.ready(id), true);
    const out = { file, worst: [], maxStepMm: 0, palmMm: 0, handBeforeDoor: true };
    const handoff = createPassengerHandoff();
    // the walker at the stance: its idle pose (the occupants' standing snapshot) as the last drawn pose
    const stand = occupants.claimRider(id).poses.stand;
    occupants.releaseRider();
    const walker = riderRoot().clone(true);
    walker.traverse((o) => { if (!o.isBone) return; const i = stand.names.indexOf(o.name); if (i >= 0) { o.position.fromArray(stand.pos, i * 3); o.quaternion.fromArray(stand.quat, i * 4); } });
    // (the cab sits at the world origin facing -Z, so the cab frame is the world frame on the ground)
    new T.Group().add(walker);
    walker.position.set(BOARD.stance[0], CURB, BOARD.stance[2]); walker.rotation.set(0, -BOARD.heading, 0);
    handoff.walker(id, walker, 0);

    for (const mode of ['board', 'alight']) {
      const D = mode === 'board' ? BOARD.duration : ALIGHT.duration;
      const doorGridAt = (f) => { door.rotation.y = door.userData.openAngle * f; cab.updateMatrixWorld(true); return grid(trianglesOf(isDoor)); };
      let prevV = null, prevJ = null, prevJoints = null;
      for (let i = 0; i <= Math.round(D * FPS); i++) {
        const t = Math.min(D, i / FPS);
        const f = frame(id, mode, t, false, handoff);
        assert.equal(visibleRiders(), 1, 'one rider body, never two (' + mode + ' ' + t + ')');
        const r = riderRoot(), J = joints(r), info = boarding.info();
        if (mode === 'board' && i === 0) {
          // the first frame is the walker's last pose: same joints in the cab frame
          walker.updateMatrixWorld(true);
          const wJ = {}; walker.traverse((o) => { if (o.isBone) wJ[o.name.replace('Bip01_', '')] = o.getWorldPosition(new T.Vector3()).applyMatrix4(inv); });
          for (const n of ['Pelvis', 'Head', 'L_Hand', 'R_Foot']) assert(J[n].distanceTo(wJ[n]) < 1e-3, 'walker pose carried over: ' + n);
        }
        // the hand reaches the handle before the door moves, and stays on it while pulling
        if (mode === 'board') {
          if (f > 0 && !(t >= BOARD.events.contact && info.palmGapM?.R != null && info.palmGapM.R < 0.01)) {
            if (t <= BOARD.events.latch + 0.4) out.handBeforeDoor = false;
          }
          if (t >= BOARD.events.contact && t <= BOARD.events.latch + 0.35) out.palmMm = Math.max(out.palmMm, (info.palmGapM?.R ?? 1) * 1000);
        }
        // no limb through the cab or the door (the cushion, seat back and armrest may take a press)
        const doorGrid = doorGridAt(f);
        for (const [a, b] of CHAIN) for (const G of [bodyGrid, doorGrid]) for (const h of crossings(G, J[a], J[b])) {
          if (h.kind === 'upholstery' && h.depth < 0.12) continue;
          out.worst.push({ mode, t: +t.toFixed(2), bone: b, kind: (G === doorGrid ? 'door:' : '') + h.kind, mm: Math.round(h.depth * 1000) });
        }
        if (prevJ) for (const n of ['Pelvis', 'Head', 'L_Foot', 'R_Foot', 'L_Calf', 'R_Calf']) for (const G of [bodyGrid, doorGrid]) for (const h of crossings(G, prevJ[n], J[n])) {
          if (h.kind === 'upholstery' && h.depth < 0.12) continue;
          out.worst.push({ mode, t: +t.toFixed(2), bone: n + ' path', kind: (G === doorGrid ? 'door:' : '') + h.kind, mm: Math.round(h.depth * 1000) });
        }
        prevJ = J;
        // nothing pops: no vertex moves more than this in one 1/30 s step
        const V = vertices(r);
        if (prevV) {
          const d = maxDelta(V, prevV) * 1000;
          if (d > out.maxStepMm) {
            let jw = ['', 0]; for (const k in J) { const m = J[k].distanceTo(prevJoints[k]); if (m > jw[1]) jw = [k, m]; }
            out.maxStepMm = d; out.maxStepAt = mode + ' ' + t.toFixed(2) + ' ' + jw[0];
          }
        }
        prevJoints = J;
        prevV = V;
      }
      if (mode === 'board') {
        // the handover to the seated occupant does not move a vertex
        const before = vertices(riderRoot());
        frame(id, null, 0, true);
        assert.equal(visibleRiders(), 1);
        assert(maxDelta(vertices(riderRoot()), before) < 1e-3, 'seated handover moved a vertex');
        assert.equal(occupants.info().rider.claimed, false);
      } else {
        // the last pose stands at the exit, facing away, and is left for the walker
        const J = joints(riderRoot());
        const feet = J.L_Foot.clone().add(J.R_Foot).multiplyScalar(0.5);
        assert(Math.hypot(feet.x - ALIGHT.exit[0], feet.z - ALIGHT.exit[2]) < 0.08, 'at the exit: ' + feet.toArray());
        assert(Math.abs(feet.y - CURB - 0.1) < 0.05, 'standing on the curb');
        assert.equal(handoff.info().seed?.id, id, 'the walker gets the last pose');
        frame(id, null, 0, false);
        assert.equal(visibleRiders(), 0, 'hidden once the walker shows');
      }
    }
    // the alighting starts on the seated pose
    frame(id, null, 0, true);
    const seatedV = vertices(riderRoot());
    frame(id, 'alight', 0);
    assert(maxDelta(vertices(riderRoot()), seatedV) < 1e-3, 'alighting starts from the seated pose');
    frame(id, null, 0, false);
    results.push(out);
    const deep = out.worst.filter((w) => w.mm > 30);
    assert(out.handBeforeDoor, 'the door moved before the palm reached the handle');
    assert(out.palmMm < 10, 'palm on the handle while pulling: ' + out.palmMm.toFixed(1) + ' mm');
    assert(out.maxStepMm < 160, 'a vertex jumped ' + out.maxStepMm.toFixed(0) + ' mm in one step at ' + out.maxStepAt);
    assert.deepEqual(deep, [], 'limbs through the cab or the door');
  });
}

test('the same time gives the same pose (no hidden state)', async () => {
  const id = idFor[RIDER_FILES[2]];
  occupants.update(0, { riderId: id }); await occupants.prepare(id);
  frame(id, 'board', 3.3); const a = vertices(riderRoot());
  frame(id, 'board', 5.1); frame(id, 'board', 3.3); const b = vertices(riderRoot());
  assert(maxDelta(a, b) < 1e-9, 'deterministic');
  frame(id, null, 0, false);
});

test('away from the origin, turned and sprung: the palm on the drawn handle, the feet on the curb', async () => {
  const id = idFor[RIDER_FILES[5]];
  occupants.update(0, { riderId: id }); await occupants.prepare(id);
  // as vehicle.js places it: chassis at (x, y + 0.205, z) turned to the heading, the body on its springs
  chassis.position.set(412.5, 3.2 + 0.205, -268.25); chassis.rotation.set(0, -2.1, 0, 'YXZ');
  body.position.y = -0.205 + 0.012; body.rotation.set(0.006, 0, -0.004);
  scene.updateMatrixWorld(true);
  const ground = 3.2 + CURB;
  try {
    for (const t of [0.4, 1.0, 1.3, 1.5]) {
      door.rotation.y = door.userData.openAngle * boardDoor(t); scene.updateMatrixWorld(true);
      boarding.update(1 / 30, { id, mode: 'board', t, groundY: ground });
      occupants.update(1 / 30, { riderId: id });
      const info = boarding.info();
      if (t >= 1.0) assert(info.palmGapM.R < 0.01, 'palm on the handle at ' + t + ': ' + info.palmGapM.R);
      // the soles on the curb in the world: the lowest shoe vertex at the ground's height
      let low = Infinity; const v = new T.Vector3();
      riderRoot().updateMatrixWorld(true);
      riderRoot().traverse((o) => { if (!o.isSkinnedMesh) return; for (let i = 0; i < o.geometry.attributes.position.count; i++) { o.getVertexPosition(i, v); v.applyMatrix4(o.matrixWorld); if (v.y < low) low = v.y; } });
      assert(Math.abs(low - ground) < 0.025, 'soles on the curb at ' + t + ': ' + (low - ground).toFixed(3));
    }
  } finally {
    chassis.position.set(0, 0.205, 0); chassis.rotation.set(0, 0, 0); body.position.y = -0.205; body.rotation.set(0, 0, 0);
    scene.updateMatrixWorld(true); frame(id, null, 0, false);
  }
});

test('the curb camera frames the shoe and head throughout entry and exit', () => {
  const hint = boarding.cameraHint({ state:'approaching', entryMode:'vault' });
  assert.deepEqual(boarding.cameraHint({ state:'alighting', exitMode:'vault-out' }), hint);
  for (const aspect of [21/9, 16/9, 9/16]) {
    const camera = new T.PerspectiveCamera(56, aspect, .1, 300);
    const follow = createChase(camera, buildWorld([]));
    const car = {x:0, y:0, z:0, heading:0, speed:0};
    for (let i = 0; i < 90; i++) follow(car, 1/60, i === 0, 0, hint);
    camera.updateMatrixWorld();
    for (const point of [[1.45, .03, 1.1], [.85, 2.35, .75], [.43, .44, .74]]) {
      const screen = new T.Vector3(...point).project(camera);
      assert(Math.abs(screen.x) < .92 && Math.abs(screen.y) < .92, 'entry action leaves the frame at aspect ' + aspect);
    }
  }
});

// Measure the ledge on the open-cab asset itself. An ankle crossing the body
// side can clear this edge while a long shoe still catches its inner margin.
async function convertibleRailBounds() {
  const convertible = (await load('waterfront/assets/cab/cab-open.glb')).scene;
  convertible.updateMatrixWorld(true);
  const palmY = doorPoint(GRIPS.belt.p, 0)[1], bounds = new T.Box3(), vertex = new T.Vector3();
  convertible.getObjectByName('door_FR').traverse(part => {
    if (!part.isMesh) return;
    const positions = part.geometry.attributes.position;
    for (let i = 0; i < positions.count; i++) {
      vertex.fromBufferAttribute(positions, i).applyMatrix4(part.matrixWorld);
      if (Math.abs(vertex.y - palmY) < .025) bounds.expandByPoint(vertex);
    }
  });
  assert(!bounds.isEmpty());
  return bounds;
}

test('every open-cab rider pushes from a planted toe, clears the ledge shoe-first and absorbs the seat landing', async () => {
  const rail = await convertibleRailBounds();
  for (const file of RIDER_FILES) {
    const id = idFor[file];
    occupants.update(0, { riderId: id }); await occupants.prepare(id);
    const firstCrossing = {}, pelvis = [];
    let loadedToe, loadedAnkle, supportLift;
    for (let tick = 0; tick <= VAULT.duration * 60; tick++) {
      const t = tick / 60;
      frame(id, 'vault', t);
      const current = joints(riderRoot());
      pelvis.push(current.L_Thigh.clone().lerp(current.R_Thigh, .5));
      if (tick === 29) { loadedToe = current.R_Toe0; loadedAnkle = current.R_Foot; }
      if (tick >= 29 && tick <= 38) {
        assert((boarding.info().palmGapM.R ?? 1) < .012, file + ' lost palm support during the push');
        assert(loadedToe.distanceTo(current.R_Toe0) < .023, file + ' slipped off the supporting toe');
      }
      if (tick === 38) supportLift = current.R_Foot.y - loadedAnkle.y;
      if (t > .55 && t < 1.55) {
        eachVertex(riderRoot(), (v, bone) => {
          if (!/_(Thigh|Calf|Foot|Toe0)/.test(bone) || v.x < rail.min.x || v.x > rail.max.x || v.z < rail.min.z || v.z > rail.max.z) return;
          assert(v.y >= rail.max.y + .025, file + ' ' + bone + ' clipped the closed rail at ' + t);
          if (!/_(Foot|Toe0)/.test(bone)) return;
          const foot = bone.includes('_L_') ? 'left' : 'right';
          firstCrossing[foot] ??= t;
        });
      }
    }
    assert(supportLift > .035, file + ' kept its outer heel flat during takeoff');
    assert(firstCrossing.right - firstCrossing.left > .14, file + ' moved both shoes over the rail together');
    const loaded = pelvis[29].y, pushed = pelvis[38].y, settled = pelvis.at(-1).y;
    assert(loaded < pelvis[0].y - .16 && pushed > loaded + .08, file + ' needs a countermovement before launch');
    const compressed = Math.min(...pelvis.slice(98, 117).map(p => p.y));
    assert(compressed < settled - .025 && compressed > settled - .065, file + ' needs a small seat compression');
    assert(pelvis.every((p,i) => !i || p.distanceTo(pelvis[i-1]) < .065), file + ' jumped between simulation ticks');
    frame(id, null, 0, false);
  }
});

test('open-cab riders clear the closed beltline and hand off into the curbside bucket', async () => {
  const open=(await load('waterfront/assets/cab/cab-open.glb')).scene;
  const curbDoor=open.getObjectByName('door_FR');
  const seats=createOccupants({...rigLoader,cabin:open.getObjectByName('cab').userData.cabin});
  open.add(seats.group);open.updateMatrixWorld(true);
  const entry=createBoarding({occupants:seats,door:curbDoor});
  const passenger=()=>seats.group.getObjectByName('occupant:frontRight');
  function roadsterFrame(id,mode,t,seated=false){
    const f=doorFor(mode,t)??0;
    curbDoor.rotation.y=curbDoor.userData.openAngle*f;
    entry.update(1/FPS,{id,mode,t,groundY:CURB});
    seats.update(1/FPS,{riderId:id,riderSeated:seated});
    return f;
  }
  for (const file of RIDER_FILES) {
    const id = idFor[file];
    seats.update(0, { riderId: id });
    await seats.prepare(id);
    let previous;
    const crossed = new Set();
    for (let tick = 0; tick <= Math.round(VAULT.duration * FPS); tick++) {
      assert.equal(roadsterFrame(id, 'vault', tick / FPS), 0);
      const current = joints(passenger());
      for (const name of ['L_Foot', 'R_Foot']) {
        const foot = current[name];
        if (previous && previous[name].x >= .94 && foot.x < .94) {
          assert(foot.y > .94, file + ' ankle crossed below the door rail at ' + foot.y);
          crossed.add(name);
        }
      }
      previous = current;
    }
    assert.equal(crossed.size, 2, file + ' must get both feet inside');
    const finalPose = vertices(passenger());
    roadsterFrame(id, null, 0, true);
    assert(maxDelta(finalPose, vertices(passenger())) < .001, file + ' changed pose on handoff');
    const outside = new Set();
    for (let tick = 0; tick <= Math.ceil(VAULT_OUT.duration * FPS); tick++) {
      assert.equal(roadsterFrame(id, 'vault-out', tick / FPS), 0);
      const current = joints(passenger());
      for (const name of ['L_Foot', 'R_Foot']) {
        if (previous[name].x < .94 && current[name].x >= .94) {
          assert(current[name].y > 1.0, file + ' cleared the belt at ' + current[name].y);
          outside.add(name);
        }
      }
      previous = current;
    }
    assert.equal(outside.size, 2, file + ' must land both feet outside');
    roadsterFrame(id, null, 0, false);
  }
  seats.dispose();
});

// (not a test: write the measured numbers when asked, and free the models)
test.after(() => {
  if (process.env.BOARDING_REPORT) fs.writeFileSync(process.env.BOARDING_REPORT, JSON.stringify(results, null, 1));
  occupants.dispose();
});

void palmPoint;
