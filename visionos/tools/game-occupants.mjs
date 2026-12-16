// The fare's rider seated in the open cab as the web game seats them (waterfront/occupants): the
// game's own createOccupants, given the cab's seat contract and each body the game can seat, loads
// and seats it in Node with the game's own code (seat-pose.mjs seatCharacter through occupants'
// loadSeated, then the first seated frame's update), and this reads off where each vertex of the
// seated body is in the cab's frame (three.js's own skinning, SkinnedMesh.applyBoneTransform). No
// DOM in Node, so the GLBs' images are left out of what three.js parses (as the game's own
// occupants test does) and the promenade's texture compaction is replaced by the body's own
// skins; export-scene.mjs takes the materials and images from the GLB itself.
import { readFileSync } from 'node:fs';
import * as T from 'three';
import { createOccupants, RIDER_FILES, riderFileFor } from '../../waterfront/occupants/index.js';
import { passengerSeatFor } from '../../waterfront/occupants/seat-pose.mjs';
import { HAIR_ALPHA_CUT } from '../../src/render/player-body.ts';
import { createGltfLoader } from '../../src/render/gltf-loader.ts';
import { seatRocketbox, standRocketbox, bakeSkinned } from '../../waterfront/streetcar/cabin/pose.mjs';
import { jointPlaces } from './fcskin.mjs';

const root = new URL('../../', import.meta.url);
export { RIDER_FILES, riderFileFor, HAIR_ALPHA_CUT };

/** A GLB's bytes without its images, textures and samplers (three.js parses no pictures in Node), as waterfront/occupants/occupants.spec-node.mjs does. */
export function withoutImages(buf) {
  const len = buf.readUInt32LE(12), json = JSON.parse(buf.subarray(20, 20 + len).toString());
  delete json.images; delete json.textures; delete json.samplers;
  for (const m of json.materials ?? []) {
    delete m.pbrMetallicRoughness?.baseColorTexture; delete m.pbrMetallicRoughness?.metallicRoughnessTexture;
    delete m.normalTexture; delete m.occlusionTexture; delete m.emissiveTexture;
  }
  let text = JSON.stringify(json);
  while (text.length % 4) text += ' ';
  const rest = buf.subarray(20 + len), out = Buffer.alloc(20 + text.length + rest.length);
  buf.copy(out, 0, 0, 12); out.writeUInt32LE(text.length, 12); out.writeUInt32LE(0x4e4f534a, 16); out.write(text, 20); rest.copy(out, 20 + text.length);
  out.writeUInt32LE(out.length, 8);
  return out;
}

/** An id the game gives `file` (riderFileFor), the first from 0. */
export function idFor(file) {
  for (let id = 0; id < 1e6; id++) if (riderFileFor(id) === file) return id;
  throw Error(`no rider id wears ${file}`);
}

const _p = new T.Vector3(), _q = new T.Vector3(), _n = new T.Vector3(), _m = new T.Matrix3();

/** A skinned mesh as it is drawn now: positions and normals in its world (the cab's frame), its uvs and triangles. */
function drawnSkin(mesh) {
  const g = mesh.geometry, pos = g.getAttribute('position'), nrm = g.getAttribute('normal'), uv = g.getAttribute('uv');
  const n = pos.count, positions = new Float64Array(n * 3), normals = new Float64Array(n * 3);
  _m.getNormalMatrix(mesh.matrixWorld);
  for (let i = 0; i < n; i++) {
    mesh.getVertexPosition(i, _p);
    // (skinning is affine in the vertex for its own weights: the normal turns as p + n less p does)
    _q.fromBufferAttribute(pos, i).add(_n.fromBufferAttribute(nrm, i));
    mesh.applyBoneTransform(i, _q).sub(_p);
    _p.applyMatrix4(mesh.matrixWorld);
    _q.applyMatrix3(_m).normalize();
    positions.set([_p.x, _p.y, _p.z], i * 3);
    normals.set([_q.x, _q.y, _q.z], i * 3);
  }
  const index = g.index ? Array.from(g.index.array) : Array.from({ length: n }, (_, i) => i);
  return { name: mesh.name, material: mesh.material.name, positions, normals, uvs: uv ? Float64Array.from(uv.array) : null, indices: index };
}

/** The game's occupants for a cab, their bodies read from public/ without their images, their skins left as they are; `driver`: the body at the wheel (occupants' default, the taxi driver's, when not given). */
export function gameOccupants(cabin, driver = undefined) {
  return createOccupants({
    cabin, ...(driver ? { driver } : {}),
    bytes: async (p) => new Uint8Array(withoutImages(readFileSync(new URL('public/' + p, root)))),
    compact: async (scene) => { let skin = null; scene.traverse((o) => { if (!skin && o.isSkinnedMesh) skin = o; }); return skin; },
  });
}

/** The eye bones of the game's driver body (driver.glb, a Biped rig). */
export const DRIVER_EYE_BONES = ['Bip01_REye', 'Bip01_LEye'];

/**
 * Where the game's own driver has their eyes in the cab whose seat contract is `cabin`: the
 * driver body the game seats at the wheel (occupants' driver, seated by seat-pose.mjs as the drive
 * starts, the wheel straight), its two eye bones and the point between them, in the cab's frame.
 * A headset's wearer sits where that driver sits.
 */
export async function seatedDriverEyes(cabin) {
  const occupants = gameOccupants(cabin);
  const body = new T.Group();
  body.add(occupants.group);
  try {
    await occupants.ready;
    // (main.js's first frame of the drive: occupants.update(dt, { steer }) with no rider)
    occupants.update(0, { steer: 0 });
    body.updateMatrixWorld(true);
    const [right, left] = DRIVER_EYE_BONES.map((name) => {
      const bone = occupants.group.getObjectByName(name);
      if (!bone) throw Error(`the game's seated driver has no ${name}`);
      return bone.getWorldPosition(new T.Vector3()).toArray();
    });
    return { right, left, eye: right.map((v, i) => (v + left[i]) / 2) };
  } finally {
    occupants.dispose();
  }
}

/** seat-pose.mjs pose(): the seated rider's look about, the turn of the head about the cab's up (rad) from the seconds since they sat (`rig.time`). */
export const RIDER_LOOK_LINES = ['const t=rig.time;', 'const look=.28*Math.sin(t*.21)+.14*Math.sin(t*.57+1.3)-.18;', 'yawBone(b.Head,look);'];

/**
 * The seated rider's look, read from the game's own line (seat-pose.mjs pose: `const look=...`):
 * { terms: [[size, rate, phase]], offset }, the look at t seconds being offset plus the sum of
 * size * sin(t * rate + phase). Throws if the line is not a sum of such sines, or if the terms
 * read from it are not the line's own values.
 */
export function riderLook() {
  const source = readFileSync(new URL('waterfront/occupants/seat-pose.mjs', root), 'utf8');
  const at = source.indexOf(RIDER_LOOK_LINES[0]);
  const line = at < 0 ? null : source.slice(at).split('\n')[1]?.trim();
  if (!line?.startsWith('const look=') || !source.slice(at).split('\n')[2]?.trim().startsWith(RIDER_LOOK_LINES[2])) throw Error('seat-pose.mjs no longer looks the rider about as riderLook reads it');
  const expression = line.slice('const look='.length, -1);
  const term = /([+-]?[\d.]+)\*Math\.sin\(t\*([\d.]+)(?:\+([\d.]+))?\)/g;
  const terms = [...expression.matchAll(term)].map((m) => [Number(m[1]), Number(m[2]), Number(m[3] ?? 0)]);
  const rest = expression.replace(term, '');
  if (!terms.length || !/^[+-][\d.]+$/.test(rest)) throw Error(`the rider's look is no longer a sum of sines: ${expression}`);
  const look = { source: 'waterfront/occupants/seat-pose.mjs pose', terms, offset: Number(rest) };
  const game = new Function('t', `return ${expression};`);
  for (let t = 0; t < 900; t += 0.37) {
    if (Math.abs(lookAt(look, t) - game(t)) > 1e-12) throw Error(`riderLook reads ${expression} wrong at ${t} s`);
  }
  return look;
}

/** The look (rad) `riderLook()` gives at `t` seconds. */
export function lookAt(look, t) {
  return look.terms.reduce((sum, [size, rate, phase]) => sum + size * Math.sin(t * rate + phase), look.offset);
}

const _w = new T.Matrix4(), _v = new T.Vector3(), _r = new T.Quaternion(), _s = new T.Vector3();

/**
 * The skeleton and the bind-space skins of a seated body (`seated`: its group in the cab's frame,
 * drawn this frame), as three.js skins them: one skeleton for its skins (in the bones' order, each
 * after its parent), each joint's rest in its parent's frame (the top joint's in the cab's), the
 * skins' inverse binds, and each skin's vertices before skinning with their four joints and
 * weights. And the head's look (`look`: riderLook()): the joint seat-pose.mjs yawBone turns, the
 * axis it turns about in the joint's parent's frame (the cab's up), and its turn with no look, for
 * a body drawn at `seconds` since it sat. Throws if the skins share no one skeleton or if the
 * joints do not give the bones' places.
 */
export function seatedRig(seated, look, seconds) {
  const meshes = [];
  seated.traverse((o) => { if (o.isSkinnedMesh) meshes.push(o); });
  const bones = meshes[0].skeleton.bones, inverses = meshes[0].skeleton.boneInverses;
  for (const m of meshes) {
    if (m.skeleton.bones.length !== bones.length || m.skeleton.bones.some((b, i) => b !== bones[i]) || m.skeleton.boneInverses.some((x, i) => !x.equals(inverses[i]))) throw Error(`${m.name}: the body's skins share no one skeleton`);
    if (m.bindMode !== 'attached' || !m.bindMatrix.equals(new T.Matrix4())) throw Error(`${m.name}: bound away from the mesh's own frame`);
  }
  const top = (b) => !bones.includes(b.parent);
  const joints = bones.map((b, i) => {
    const parent = top(b) ? -1 : bones.indexOf(b.parent);
    if (parent >= i) throw Error(`${b.name} comes before its parent`);
    let t, r, s;
    if (parent < 0) { b.matrixWorld.decompose(_v, _r, _s); t = _v.toArray(); r = _r.toArray(); s = _s.toArray(); }
    else { t = b.position.toArray(); r = b.quaternion.toArray(); s = b.scale.toArray(); }
    return { name: b.name, parent, inverseBind: Array.from(inverses[i].elements), rest: { t, r, s } };
  });
  // (the joints give each bone's place as three.js has it)
  const places = jointPlaces(joints);
  for (const [i, b] of bones.entries()) {
    const gap = Math.max(...places[i].map((v, k) => Math.abs(v - b.matrixWorld.elements[k])));
    if (gap > 1e-7) throw Error(`joint ${b.name} is ${gap} off its bone`);
  }
  const head = bones.findIndex((b) => b.name === 'Bip01_Head');
  if (head < 0) throw Error('no head to turn');
  // (yawBone: the head's world turn premultiplied by the yaw about +y, back into its parent's frame)
  const up = new T.Vector3(0, 1, 0).applyQuaternion(bones[head].parent.getWorldQuaternion(new T.Quaternion()).invert()).normalize();
  const rest = new T.Quaternion().setFromAxisAngle(up, -lookAt(look, seconds)).multiply(bones[head].quaternion);
  const parts = meshes.map((m) => {
    const g = m.geometry, pos = g.getAttribute('position'), nrm = g.getAttribute('normal'), si = g.getAttribute('skinIndex'), sw = g.getAttribute('skinWeight');
    const n = pos.count, jointsOf = new Array(n * 4), weights = new Array(n * 4);
    for (let v = 0; v < n; v++) for (let k = 0; k < 4; k++) { jointsOf[v * 4 + k] = si.getComponent(v, k); weights[v * 4 + k] = sw.getComponent(v, k); }
    return { name: m.name, positions: Array.from(pos.array), normals: Array.from(nrm.array), joints: jointsOf, weights };
  });
  return { joints, parts, look: { joint: head, name: bones[head].name, axis: up.toArray(), rest: rest.toArray() } };
}

/**
 * The game's occupants of the cab whose seat contract is `cabin`, seating the riders the game can
 * seat as main.js's frames do (occupants.update with the rider aboard): seatId, the seat's id;
 * seat(file) seats the body on its first frame (dt 0), step(dt) runs a frame, skins() is the body as drawn now (drawnSkin),
 * head() its head bone; dispose() when done.
 */
export async function riderFrames(cabin) {
  const occupants = gameOccupants(cabin);
  const seat = passengerSeatFor(cabin);
  const body = new T.Group();
  body.add(occupants.group);
  await occupants.ready;
  let id = null;
  const seated = () => {
    body.updateMatrixWorld(true);
    const rider = occupants.group.children.find((o) => o.name === 'occupant:' + seat.id && o.visible);
    if (!rider) throw Error('no seated rider in the cab');
    return rider;
  };
  return {
    seatId: seat.id,
    async seat(file) {
      id = idFor(file);
      if (!(await occupants.prepare(id))) throw Error(`the game could not seat ${file}`);
      // (main.js's frame with the rider aboard: occupants.update(dt, { steer, riderId, riderSeated: true }); its first is dt 0)
      occupants.update(0, { steer: 0, riderId: id, riderSeated: true });
      return { id, rider: seated() };
    },
    step(dt) { occupants.update(dt, { steer: 0, riderId: id, riderSeated: true }); return seated(); },
    skins() { const skins = []; seated().traverse((o) => { if (o.isSkinnedMesh) skins.push(drawnSkin(o)); }); return skins; },
    head() { return seated().getObjectByName('Bip01_Head'); },
    dispose() { occupants.dispose(); },
  };
}

/**
 * Every body the game can seat (RIDER_FILES), seated in the curbside seat of the cab whose seat
 * contract is `cabin` (the GLB's cab.extras.cabin) as the game shows them on their first seated
 * frame: { seat: the seat's id, look: riderLook(), bodies: [{ file, id (one the game gives it),
 * skins: [drawnSkin], rig: seatedRig }] }.
 */
export async function seatedRiders(cabin) {
  const look = riderLook();
  const frames = await riderFrames(cabin);
  const bodies = [];
  try {
    for (const file of RIDER_FILES) {
      const { id, rider } = await frames.seat(file);
      bodies.push({ file, id, skins: frames.skins(), rig: seatedRig(rider, look, 0) });
    }
  } finally {
    frames.dispose();
  }
  return { seat: passengerSeatFor(cabin).id, look, bodies };
}

/**
 * A body seated at the wheel of a car whose seat contract is `cabin` (a model's cab.extras.cabin, or
 * race/field-game.js FIELD_CABINS for a fleet car: the taxi's seat moved by its driverOffset), as the
 * game's occupants seat it with the wheel straight (seat-pose.mjs through occupants' loadSeated, then
 * a frame with the driver seated): `driver` a crowd file (driver-takeover's civilianFile for a race's
 * rival), or the game's own taxi driver when not given. { file, skins: [drawnSkin] } in the car
 * body's frame.
 */
export async function seatedDriver(cabin, driver = undefined) {
  const occupants = gameOccupants(cabin, driver);
  const body = new T.Group();
  body.add(occupants.group);
  try {
    if (!(await occupants.ready)) throw Error(`the game could not seat ${driver ?? 'its driver'}`);
    occupants.update(0, { steer: 0 });
    body.updateMatrixWorld(true);
    const skins = [];
    occupants.group.traverse((o) => { if (o.isSkinnedMesh && o.visible) skins.push(drawnSkin(o)); });
    if (!skins.length) throw Error(`no seated ${driver ?? 'driver'}`);
    return { file: occupants.info?.()?.driver?.file ?? driver, skins };
  } finally {
    occupants.dispose();
  }
}

/** A skinned mesh baked by the cabin's own bakeSkinned (pose.mjs) as drawnSkin gives one. */
function bakedSkin(mesh) {
  const g = bakeSkinned(mesh), uv = g.getAttribute('uv');
  const n = g.getAttribute('position').count;
  return {
    name: mesh.name, material: mesh.material.name,
    positions: Float64Array.from(g.getAttribute('position').array), normals: Float64Array.from(g.getAttribute('normal').array),
    uvs: uv ? Float64Array.from(uv.array) : null,
    indices: g.index ? Array.from(g.index.array) : Array.from({ length: n }, (_, i) => i),
  };
}

/**
 * Every body the game can seat (RIDER_FILES, which the F line's cabin draws its riders from too:
 * cabin/index.js `RIDER_FILES[characterFor(id, RIDER_FILES.length)]`), posed as the cabin poses it
 * (index.js ensure: the GLB at its idle clip's first frame; standRocketbox and a bake, then
 * seatRocketbox and a bake; pose.mjs). The cabin bakes the avatar the promenade compacts, its
 * skins merged into one with their pictures in an atlas; here each skin is baked on its own, the
 * same skeleton moving the same vertices, and keeps its own material and pictures:
 * [{ file, standing: { skins, measures }, seated: { skins, measures } }], the standing body about
 * the point between its feet with its soles at 0, the seated one in the seat's frame (layout.mjs
 * SEAT: the floor at 0, facing -z, the cushion's front edge at z 0).
 */
export async function cabinRiders() {
  const bodies = [];
  for (const file of RIDER_FILES) {
    const data = withoutImages(readFileSync(new URL('public/' + file, root)));
    const gltf = await createGltfLoader().parseAsync(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength), '');
    const scene = gltf.scene, skins = [];
    scene.traverse((o) => { if (o.isSkinnedMesh) skins.push(o); });
    if (!skins.length) throw Error(`${file} has no skin`);
    // (index.js: `const clip=gltf.animations.find(a=>a.name==='idle'); if(clip){...mixer.update(0);...}`)
    const clip = gltf.animations.find((a) => a.name === 'idle');
    if (clip) { const mixer = new T.AnimationMixer(scene); mixer.clipAction(clip).play(); mixer.update(0); mixer.stopAllAction(); mixer.uncacheRoot(scene); }
    const standing = { measures: standRocketbox(scene) };
    standing.skins = skins.map(bakedSkin);
    const seated = { measures: seatRocketbox(scene).measures };
    seated.skins = skins.map(bakedSkin);
    bodies.push({ file, standing, seated });
  }
  return bodies;
}
