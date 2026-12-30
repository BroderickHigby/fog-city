// The fare getting into and out of the cab as the web game draws it (waterfront/boarding), for the
// drive core (core/boarding.mjs): every body the game seats (RIDER_FILES), loaded and seated by the
// game's own occupants (waterfront/occupants, as tools/game-occupants.mjs runs them in Node), as
// the boarding takes it (occupants.claimRider): its tree of nodes down to the bones, its standing
// idle and its seated pose (the occupants' snapshotPose of each), and its skins cut to the vertices
// the boarding's rig measures (boarding/pose.mjs createRiderRig: the lowest point of the left shoe
// standing, and the head's outline in 13 directions). The rig the game builds from the cut body is
// the rig it builds from the whole body: checked here, number for number, for every body.
import * as T from 'three';
import { RIDER_FILES } from '../../waterfront/occupants/index.js';
import { createRiderRig, rocketboxBones, boneList, readPose, applyPose } from '../../waterfront/boarding/pose.mjs';
import { createBoarding } from '../../waterfront/boarding/index.js';
import { gameOccupants, idFor } from './game-occupants.mjs';
import { cabCabin, cabJSON, cabDoorNode, cabDoorMeasures, cabDoorMove, CAB_MODEL } from './cab-model.mjs';
import { standInBody, BOARDING_VERTEX } from '../core/boarding.mjs';

/** The scene file the core's record is written to. */
export const BOARDING_FILE = 'boarding.json';
export const BOARDING_SOURCE = 'waterfront/boarding (index.js, choreography.mjs, door-move.mjs, door-times.mjs, pose.mjs, script.mjs), waterfront/occupants';

const _v = new T.Vector3();
const posOf = (o, v) => v.setFromMatrixPosition(o.matrixWorld);

/** pose.mjs leads(): each vertex's bone of the largest weight (the first of equals). */
function leadsOf(mesh) {
  const si = mesh.geometry.getAttribute('skinIndex'), sw = mesh.geometry.getAttribute('skinWeight'), out = new Uint16Array(si.count);
  for (let i = 0; i < si.count; i++) { let lead = 0, w = -1; for (let k = 0; k < 4; k++) { const wk = sw.getComponent(i, k); if (wk > w) { w = wk; lead = si.getComponent(i, k); } } out[i] = lead; }
  return out;
}

/**
 * The vertices createRiderRig measures, by skin: with the body in its standing idle at the origin
 * facing -Z (as createRiderRig puts it), the left shoe's lowest and the head's furthest out in each
 * of its 13 directions above the neck.
 */
function measured(root, poses) {
  const b = rocketboxBones(root), list = boneList(root, poses.stand);
  const parent = root.parent; parent?.remove(root);
  const keep = readPose(list, root.position, root.quaternion);
  applyPose(list, poses.stand); root.position.set(0, 0, 0); root.quaternion.identity(); root.updateMatrixWorld(true);
  const skins = [];
  root.traverse((o) => { if (o.isSkinnedMesh) skins.push(o); });
  const dirs = [];
  for (const el of [Math.PI / 2, 1.0, 0.45]) for (let k = 0, n = el === Math.PI / 2 ? 1 : 6; k < n; k++) {
    const az = (k / n) * Math.PI * 2;
    dirs.push(new T.Vector3(Math.cos(el) * Math.cos(az), Math.sin(el), Math.cos(el) * Math.sin(az)));
  }
  const neckY = posOf(b.Neck, new T.Vector3()).y;
  let sole = { y: Infinity, at: null };
  const best = dirs.map(() => ({ d: -Infinity, at: null }));
  skins.forEach((o, m) => {
    const lead = leadsOf(o), bones = o.skeleton.bones, n = o.geometry.getAttribute('position').count;
    for (let i = 0; i < n; i++) {
      o.getVertexPosition(i, _v); _v.applyMatrix4(o.matrixWorld);
      const bone = bones[lead[i]].name;
      if (/L_Foot|L_Toe/.test(bone) && _v.y < sole.y) sole = { y: _v.y, at: [m, i] };
      if (bone !== 'Bip01_Head' || _v.y < neckY) continue;
      dirs.forEach((d, k) => { const x = _v.dot(d); if (x > best[k].d) best[k] = { d: x, at: [m, i] }; });
    }
  });
  applyPose(list, keep); root.position.copy(keep.rootPos); root.quaternion.copy(keep.rootQuat);
  parent?.add(root); root.updateMatrixWorld(true);
  const kept = skins.map(() => new Set());
  for (const x of [sole, ...best]) if (x.at) kept[x.at[0]].add(x.at[1]);
  return { skins, kept: kept.map((set) => [...set].sort((a, c) => a - c)) };
}

/** A pose snapshot as plain numbers. */
const snapshotOf = (s) => ({ names: [...s.names], pos: Array.from(s.pos), quat: Array.from(s.quat), scale: Array.from(s.scale), root: [...s.rootPos.toArray(), ...s.rootQuat.toArray()] });

/** The record of one claimed body ({root, poses}): its nodes, cut skins, poses and the skin's joints. */
export function bodyRecord(file, claim) {
  const root = claim.root;
  const wanted = new Set();
  root.traverse((o) => { if (o.isBone || o.isSkinnedMesh) for (let p = o; p && p !== root.parent; p = p.parent) wanted.add(p); });
  const list = [];
  root.traverse((o) => { if (wanted.has(o)) list.push(o); });
  const index = new Map(list.map((o, i) => [o, i]));
  const nodes = list.map((o) => [o.isBone ? 1 : o.isSkinnedMesh ? 2 : 0, o.name, o === root ? -1 : index.get(o.parent),
    ...o.position.toArray(), ...o.quaternion.toArray(), ...o.scale.toArray()]);
  const { skins, kept } = measured(root, claim.poses);
  const cut = skins.map((o, m) => {
    const g = o.geometry, pos = g.getAttribute('position'), si = g.getAttribute('skinIndex'), sw = g.getAttribute('skinWeight');
    const vertices = [], used = new Set();
    for (const i of kept[m]) {
      vertices.push(pos.getX(i), pos.getY(i), pos.getZ(i));
      for (let k = 0; k < 4; k++) vertices.push(si.getComponent(i, k));
      for (let k = 0; k < 4; k++) { const w = sw.getComponent(i, k); vertices.push(w); if (w !== 0) used.add(si.getComponent(i, k)); }
    }
    if (o.morphTargetInfluences?.some((w) => w !== 0)) throw Error(`${file}: ${o.name} is morphed`);
    if (o.bindMode !== 'attached') throw Error(`${file}: ${o.name} is bound ${o.bindMode}`);
    return {
      node: index.get(o), bones: o.skeleton.bones.map((b) => { if (!index.has(b)) throw Error(`${file}: bone ${b.name} is not under the body`); return index.get(b); }),
      bind: Array.from(o.bindMatrix.elements), unbind: Array.from(o.bindMatrixInverse.elements),
      inverses: [...used].sort((a, c) => a - c).map((k) => [k, ...o.skeleton.boneInverses[k].elements]),
      vertices,
    };
  });
  if (cut.some((c) => c.vertices.length % BOARDING_VERTEX)) throw Error('a cut skin of the wrong width');
  return {
    file, nodes, skins: cut,
    stand: snapshotOf(claim.poses.stand), seated: snapshotOf(claim.poses.seated),
    // (the rider's skin, rider-<body>.skin: the first skin's skeleton, as game-occupants.mjs seatedRig has it)
    joints: skins[0].skeleton.bones.map((b) => b.name),
  };
}

const sameNumbers = (a, b) => a.length === b.length && a.every((x, i) => Object.is(x, b[i]) || x === b[i]);
/** createRiderRig's measures as plain numbers. */
function rigNumbers(rig) {
  const s = rig.standParams, p = rig.seatParams;
  return [s.sole, s.hipH, s.ankleH, s.toeLength, s.toePitch, s.hipXZ.x, s.hipXZ.y, ...s.feet.L.toArray(), ...s.feet.R.toArray(),
    ...p.hip.toArray(), ...p.feet.L.toArray(), ...p.feet.R.toArray(), rig.headPoints.length, ...rig.headPoints.flatMap((v) => v.toArray())];
}

/**
 * Every body the game seats, as the boarding takes it, with the game's occupants for the cab whose
 * seat contract is `cabin`: `visit(file, id, claim, occupants)` for each, while it is claimed.
 */
export async function eachRiderBody(visit, cabin = cabCabin()) {
  const occupants = gameOccupants(cabin);
  const body = new T.Group();
  body.add(occupants.group);
  await occupants.ready;
  try {
    for (const file of RIDER_FILES) {
      const id = idFor(file);
      if (!(await occupants.prepare(id))) throw Error(`the game could not load ${file}`);
      const claim = occupants.claimRider(id);
      if (!claim) throw Error(`the game would not hand over ${file}`);
      try { await visit(file, id, claim, occupants, body); } finally { occupants.releaseRider(); }
    }
  } finally {
    occupants.dispose();
  }
}

/**
 * The cab's door the boarding's hand follows as drawn (vehicle.js: `model.getObjectByName(cabin.frontRight
 * ? 'door_FR' : 'door_RR')`, swung by `door.rotation.y = door.userData.openAngle * doorFraction`): its
 * node and the model's own open angle (its extras, three's userData).
 */
export function cabBoardingDoor(cabin = cabCabin(), model = CAB_MODEL) {
  const node = cabDoorNode(cabin), extras = cabJSON(model).nodes.find((n) => n.name === node)?.extras;
  if (!Number.isFinite(extras?.openAngle)) throw Error(`${model}: no ${node} with an open angle`);
  return { node, openAngle: extras.openAngle };
}

/**
 * The core's record: every body the game seats (RIDER_FILES' order), each checked against the
 * game's own rig, the door their hands follow (cabBoardingDoor), and what the game's doorMove makes
 * the move through an open car's own door of (cab-model.mjs cabDoorMeasures; null for a car with a
 * roof): vehicle.js hands that move to its boarding (`createBoarding({ occupants, door, move: doorMove })`)
 * and main.js to the crowd, whose rider then gets in by 'door-in' and out by 'door-out'.
 */
export async function gameBoarding(cabin = cabCabin(), model = CAB_MODEL) {
  const bodies = [];
  await eachRiderBody((file, id, claim) => {
    const record = bodyRecord(file, claim);
    // (the rig the game measures on the cut body is the one it measures on the whole body)
    const whole = rigNumbers(createRiderRig(claim.root, claim.poses));
    const standIn = standInBody(record);
    const parent = new T.Group();
    parent.add(standIn.root);
    const cut = rigNumbers(createRiderRig(standIn.root, standIn.poses));
    if (!sameNumbers(whole, cut)) throw Error(`${file}: the cut body's rig is not the game's (${whole.slice(0, 5)} against ${cut.slice(0, 5)})`);
    bodies.push(record);
  }, cabin);
  return { format: 'fog-city-boarding', version: 2, source: BOARDING_SOURCE, door: cabBoardingDoor(cabin, model), doorMove: cabDoorMeasures(model, cabin), bodies };
}

/**
 * The game's own boarding on the game's own bodies, as main.js runs it: { boarding (createBoarding
 * with the occupants, the cab's door and its door move, as vehicle.js makes it), move, occupants, chassis and body (vehicle.js's), door (swing
 * it with swing(fraction), as vehicle.js update does), dispose }. For the tests.
 */
export async function gameBoardingRun(cabin = cabCabin(), model = CAB_MODEL) {
  const occupants = gameOccupants(cabin);
  const chassis = new T.Object3D(), body = new T.Object3D(), door = new T.Object3D();
  const { node, openAngle } = cabBoardingDoor(cabin, model);
  door.name = node; door.userData.openAngle = openAngle;
  chassis.add(body); body.add(occupants.group, door);
  await occupants.ready;
  // (vehicle.js: `const doorMove = readDoorMove(model, cabin);` `createBoarding({ occupants, door, move: doorMove })`)
  const move = await cabDoorMove(model, cabin);
  const boarding = createBoarding({ occupants, door, move });
  // (vehicle.js update: `if (door) door.rotation.y = door.userData.openAngle * doorFraction;`)
  const swing = (fraction) => { door.rotation.y = door.userData.openAngle * fraction; };
  return { boarding, move, occupants, chassis, body, door, swing, dispose: () => { boarding.dispose(); occupants.dispose(); } };
}
