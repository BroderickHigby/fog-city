// The fare getting into and out of the cab as the web game draws it (waterfront/boarding): the
// rider walks to the curbside rear door, takes the handle and swings it open, steps into the
// opening, sits, brings one leg in and then the other and pulls the door shut, and at the drop
// steps out through it the same way back, one continuous motion on the body the game seats (the
// occupants' rider body). The taxi is open, so its rider takes the door: vehicle.js hands
// createBoarding the move through the car's own door (boarding/index.js readDoorMove, the game's
// door-move.mjs doorMove of the door's measures and its seat's hip), and main.js hands the crowd
// the same move, whose rider then gets in by 'door-in' and out by 'door-out'. The record carries
// those measures (tools/cab-model.mjs cabDoorMeasures) and this runs the game's doorMove on them. The game's own createBoarding runs here, as main.js runs it each frame
// (`cab.boarding.update(dt, {id, mode, t, groundY, handoff})`), its keyed poses, two-bone IK and
// reach and headroom assists the game's own code (boarding/choreography.mjs, pose.mjs).
//
// It runs on stand-in bodies: each the game's body as the occupants load and seat it (its tree of
// nodes down to the bones, the standing idle and the seated pose: tools/game-boarding.mjs), with
// its skins cut to the few vertices createRiderRig measures (the lowest point of the left shoe,
// the head's outline in 13 directions). The rig the game builds from those is the rig it builds
// from the whole body (the exporter and boarding.spec-node.mjs check it to the bit), and every
// frame after that reads only bones.
//
// The hand follows the cab's door as drawn (boarding/index.js doorNow: the door node's turn over the
// script's open angle), the door swung as vehicle.js swings it (`door.rotation.y =
// door.userData.openAngle * doorFraction`, the model's own angle, a hair over the script's) to the
// fraction main.js's passenger door (passenger-door.mjs) gave it at the tick's start.
//
// The cab's sprung body is placed as vehicle.js places it (vehicle-ground.mjs placeVehicle, with
// renderPacked's lift), from the car and springs as the tick leaves them: the game places it from
// its drawn body, which at the kerb, the cab held still, is where the springs are.
//
// Getting in starts from the walker's last drawn pose and blends out of it over BLEND_IN_S
// (boarding/handoff.mjs: promenade/view.js records the fare's walker each frame it draws them,
// and the boarding takes the last one, by the game's own code). The walker's bones are posed by
// the app (the near bodies), so the app hands that pose over (walker) on each tick the rider comes
// to the cab. Not carried: the other way, the walker blending out of the boarding's last pose over
// 0.35 s as they step off (on the reference shift the two are about a centimetre apart).
import * as T from 'three';
import { createBoarding } from '../../waterfront/boarding/index.js';
import { doorMove } from '../../waterfront/boarding/door-move.mjs';
import { placeVehicle } from '../../waterfront/vehicle-ground.mjs';
import { crossingBlend } from '../../waterfront/soma-streets/crossing.mjs';
import { RIDER_FILES } from '../../waterfront/occupants/roster.mjs';

/**
 * A boarding in boardingPacked(): the body (its place in the record's bodies, RIDER_FILES' order),
 * the motion (BOARDING_MODES, from 1), its time (s), how many joints follow; then each of the
 * body's skin joints (the rider's skin's order): position x, y, z, turn x, y, z, w, scale x, y, z
 * in its parent's frame, the top joint in the cab's sprung body's frame.
 */
export const BOARDING_ROW = Object.freeze(['body', 'mode', 't', 'joints']);
export const BOARDING_JOINT = 10;
/**
 * The motions (main.js: the rider's entryMode while 'boarding', exitMode while 'exiting'; boarding/index.js:
 * `mode: 'door-in' | 'door-out' (door-move.mjs), 'board' | 'alight' (the sedan)`).
 */
export const BOARDING_MODES = Object.freeze(['board', 'alight', 'door-in', 'door-out']);
/** vehicle.js's draw lift over the tyres' plane, less the crossing's drop (drive-core renderPacked). */
const drawLift = (c) => 0.205 - 0.172 * crossingBlend(c.x, c.z);

/**
 * The walker's pose as the app hands it over (walker): where its root stands in the world (16
 * numbers, column-major: PlayerBodies' root, at the walker's feet and turned by -yaw, the body
 * lifted within it), then each joint of its body's skin (the record's `joints` for that body) in its
 * parent's frame as the mixer left it: position x, y, z, turn x, y, z, w, scale x, y, z.
 */
export const BOARDING_WALKER = Object.freeze({ root: 16, joint: 10 });

/** A node of the record: [kind (0 node, 1 bone, 2 skin), name, parent, position x, y, z, turn x, y, z, w, scale x, y, z]. */
export const BOARDING_NODE = Object.freeze(['kind', 'name', 'parent', 'px', 'py', 'pz', 'qx', 'qy', 'qz', 'qw', 'sx', 'sy', 'sz']);
/** A vertex of a cut skin: position x, y, z, four joints (places in the skin's bones), four weights. */
export const BOARDING_VERTEX = 11;

/** A snapshot of the record as pose.mjs snapshotPose makes it. */
function snapshot(s) {
  return Object.freeze({
    names: Object.freeze(s.names.slice()), pos: Float32Array.from(s.pos), quat: Float32Array.from(s.quat), scale: Float32Array.from(s.scale),
    rootPos: new T.Vector3().fromArray(s.root, 0), rootQuat: new T.Quaternion().fromArray(s.root, 3),
  });
}

/**
 * A body of the record as a three.js tree: its root (as the occupants hold it, under no parent),
 * its poses ({stand, seated}) and the bones in its skin's joint order. Its skins hold only the
 * record's vertices, skinned by the game's own bones, inverse binds and bind matrices.
 */
export function standInBody(body) {
  const nodes = body.nodes.map((n) => {
    const o = n[0] === 1 ? new T.Bone() : n[0] === 2 ? new T.SkinnedMesh(new T.BufferGeometry()) : new T.Object3D();
    o.name = n[1];
    o.position.set(n[3], n[4], n[5]);
    o.quaternion.set(n[6], n[7], n[8], n[9]);
    o.scale.set(n[10], n[11], n[12]);
    return o;
  });
  body.nodes.forEach((n, i) => { if (n[2] >= 0) nodes[n[2]].add(nodes[i]); });
  for (const skin of body.skins) {
    const mesh = nodes[skin.node];
    if (!mesh.isSkinnedMesh) throw Error(`${body.file}: node ${skin.node} is not a skin`);
    const n = skin.vertices.length / BOARDING_VERTEX, position = new Float32Array(n * 3), index = new Uint16Array(n * 4), weight = new Float32Array(n * 4);
    for (let v = 0; v < n; v++) {
      const at = v * BOARDING_VERTEX;
      for (let k = 0; k < 3; k++) position[v * 3 + k] = skin.vertices[at + k];
      for (let k = 0; k < 4; k++) { index[v * 4 + k] = skin.vertices[at + 3 + k]; weight[v * 4 + k] = skin.vertices[at + 7 + k]; }
    }
    mesh.geometry.setAttribute('position', new T.BufferAttribute(position, 3));
    mesh.geometry.setAttribute('skinIndex', new T.Uint16BufferAttribute(index, 4));
    mesh.geometry.setAttribute('skinWeight', new T.BufferAttribute(weight, 4));
    const bones = skin.bones.map((i) => nodes[i]);
    const inverses = bones.map(() => new T.Matrix4());
    for (const [k, ...e] of skin.inverses) inverses[k].fromArray(e);
    mesh.bind(new T.Skeleton(bones, inverses), new T.Matrix4().fromArray(skin.bind));
    mesh.bindMatrixInverse.fromArray(skin.unbind);
  }
  const root = nodes[0];
  const poses = { stand: snapshot(body.stand), seated: snapshot(body.seated) };
  const byName = new Map();
  root.traverse((o) => { if (o.isBone) byName.set(o.name, o); });
  const joints = body.joints.map((name) => {
    const bone = byName.get(name);
    if (!bone) throw Error(`${body.file} has no bone ${name}`);
    return bone;
  });
  // (the top joint: the one whose parent is no joint of the skin)
  const tops = joints.map((bone) => !joints.includes(bone.parent));
  return { root, poses, joints, tops, file: body.file };
}

/**
 * The boarding for a record (tools/game-boarding.mjs, the text of the scene's boarding file):
 * step(passenger, car, suspension, doorFraction) after each tick, as main.js calls
 * cab.boarding.update each frame (`passenger`: promenade passenger(), with `y`; `doorFraction`: the
 * fare's door as passenger-door.mjs left it); packed() what it posed; info() the game's own
 * account of it. `fileFor`: the rider's body for a passenger id (occupants riderFileFor).
 */
export function createSliceBoarding(record, { fileFor }) {
  const data = typeof record === 'string' ? JSON.parse(record) : record;
  if (data?.format !== 'fog-city-boarding' || !Array.isArray(data.bodies)) throw Error('not a boarding record');
  const files = data.bodies.map((b) => b.file);
  for (const [i, file] of RIDER_FILES.entries()) if (files[i] !== file) throw Error(`the boarding record's body ${i} is ${files[i]}, the game's ${file}`);
  const made = new Map();
  const bodyOf = (file) => {
    let body = made.get(file);
    if (!body) { body = standInBody(data.bodies[files.indexOf(file)]); body.root.visible = false; made.set(file, body); }
    return body;
  };
  // (vehicle.js: the chassis placed in the world, its sprung `body` inside it, the occupants' group in that)
  const chassis = new T.Object3D(), sprung = new T.Object3D(), group = new T.Group();
  group.name = 'cab:occupants';
  chassis.add(sprung); sprung.add(group);
  // (the occupants module as the boarding uses it: claimRider, riderReady, releaseRider, group)
  let claimed = null;
  const occupants = {
    group,
    riderReady: (id) => id != null,
    claimRider(id) {
      if (id == null) return null;
      const file = fileFor(id);
      if (claimed && claimed.file !== file) this.releaseRider();
      if (!claimed) { claimed = bodyOf(file); group.add(claimed.root); claimed.root.visible = true; }
      return { root: claimed.root, mesh: null, poses: claimed.poses, file: claimed.file };
    },
    releaseRider() {
      if (!claimed) return;
      claimed.root.visible = false; group.remove(claimed.root); claimed = null;
    },
  };
  // (the door node as the boarding reads it: its turn, and the model's open angle vehicle.js swings it by)
  if (!Number.isFinite(data.door?.openAngle)) throw Error('the boarding record has no door');
  const door = { name: data.door.node, rotation: { y: 0 }, userData: { openAngle: data.door.openAngle } };
  // (vehicle.js: `const doorMove = readDoorMove(model, cabin);` and `createBoarding({ occupants, door, move: doorMove })`;
  // readDoorMove: null for a car with a roof, else `doorMove(readDoors(model, ...).R, seat?.hip)`)
  const measured = data.doorMove ?? null;
  const move = measured ? doorMove(measured.door ?? undefined, measured.hip ?? undefined) : null;
  const boarding = createBoarding({ occupants, door, move });
  let shown = null;
  // (boarding/handoff.mjs createPassengerHandoff as the boarding reads it: lastWalker(id) the walker's
  // last drawn pose, kept as walker() keeps it, in float32 lists; seedWalker, for the walker
  // stepping off, not carried. promenade/view.js always passes the game's own.)
  let last = null, handed = -1;
  const handoff = {
    lastWalker: (id) => (last && last.id === id ? last : null),
    seedWalker() {},
  };

  /**
   * The walker `id` as the app drew it last (BOARDING_WALKER, its body `body` in RIDER_FILES'
   * order): the pose getting in starts from. False for numbers that are not one.
   */
  function walker(id, body, values) {
    const names = Number.isInteger(body) ? data.bodies[body]?.joints : null;
    if (!Number.isFinite(id) || !names || values?.length !== BOARDING_WALKER.root + names.length * BOARDING_WALKER.joint) return false;
    for (let i = 0; i < values.length; i++) if (!Number.isFinite(values[i])) return false;
    const n = names.length, pose = { names: names.slice(), pos: new Float32Array(n * 3), quat: new Float32Array(n * 4), scale: new Float32Array(n * 3) };
    for (let j = 0; j < n; j++) {
      const a = BOARDING_WALKER.root + j * BOARDING_WALKER.joint;
      for (let k = 0; k < 3; k++) { pose.pos[j * 3 + k] = values[a + k]; pose.scale[j * 3 + k] = values[a + 7 + k]; }
      for (let k = 0; k < 4; k++) pose.quat[j * 4 + k] = values[a + 3 + k];
    }
    last = { id, matrixWorld: new T.Matrix4().fromArray(values, 0), pose };
    return true;
  }
  const _m = new T.Matrix4(), _p = new T.Vector3(), _q = new T.Quaternion(), _s = new T.Vector3();

  function step(passenger, car, suspension, doorFraction = 0) {
    // (vehicle.js update, before the boarding's: `if (door) door.rotation.y = door.userData.openAngle * doorFraction;`)
    door.rotation.y = door.userData.openAngle * doorFraction;
    // (main.js: `mode: rider?.state==='boarding' ? rider.entryMode : rider?.state==='exiting' ? rider.exitMode : null`)
    const mode = passenger?.state === 'boarding' ? passenger.entryMode : passenger?.state === 'exiting' ? passenger.exitMode : null;
    if ((mode === 'door-in' || mode === 'door-out') && !move) throw Error("the fare's rider takes the open cab's door, but the boarding record has no door move: export the scene again (tools/game-boarding.mjs)");
    if (mode && car) placeVehicle(chassis, sprung, car, suspension, null, drawLift(car));
    const was = claimed !== null;
    boarding.update(0, { id: passenger?.id, mode, t: passenger?.t ?? 0, groundY: passenger?.y, handoff });
    shown = mode && claimed ? { body: files.indexOf(claimed.file), mode: BOARDING_MODES.indexOf(mode) + 1, t: Math.max(0, passenger.t ?? 0) } : null;
    // (a boarding begun took the walker's pose, if it had one: it is not taken again.
    // boarding/index.js: `if (mode === 'board' || mode === 'door-in') { const last = handoff?.lastWalker(id);`)
    if (shown && !was) {
      handed = (mode === 'board' || mode === 'door-in') && handoff.lastWalker(passenger.id) ? passenger.id : -1;
      last = null;
    }
    if (!shown) handed = -1;
  }

  /** The boarding's pose after the last step (BOARDING_ROW), or none. */
  function packed() {
    if (!shown || !claimed) return [];
    const { joints, tops, root } = claimed;
    root.updateMatrixWorld(true);
    const out = [shown.body, shown.mode, shown.t, joints.length];
    const inverse = _m.copy(group.matrixWorld).invert(), local = new T.Matrix4();
    for (const [j, bone] of joints.entries()) {
      if (!tops[j]) {
        out.push(bone.position.x, bone.position.y, bone.position.z, bone.quaternion.x, bone.quaternion.y, bone.quaternion.z, bone.quaternion.w, bone.scale.x, bone.scale.y, bone.scale.z);
      } else {
        local.multiplyMatrices(inverse, bone.matrixWorld).decompose(_p, _q, _s);
        out.push(_p.x, _p.y, _p.z, _q.x, _q.y, _q.z, _q.w, _s.x, _s.y, _s.z);
      }
    }
    return out;
  }

  return {
    step, packed, walker,
    /** The passenger whose walker pose the boarding in progress started from, or -1. */
    handed: () => handed,
    /** Forget the walker's pose (a new drive). */
    forget() { last = null; handed = -1; },
    /** The game's account of the boarding (boarding/index.js info()). */
    info: () => boarding.info(),
    /** For tests: the body being posed ({root, joints, file}) or null. */
    claimed: () => claimed,
    /** The move through the cab's own door the boarding was made with (door-move.mjs), or null. */
    move,
    bodies: files.length,
  };
}
