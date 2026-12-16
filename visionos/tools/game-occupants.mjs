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
function idFor(file) {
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
function gameOccupants(cabin, driver = undefined) {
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

/**
 * Every body the game can seat (RIDER_FILES), seated in the curbside seat of the cab whose seat
 * contract is `cabin` (the GLB's cab.extras.cabin) as the game shows them on their first seated
 * frame: { seat: the seat's id, bodies: [{ file, id (one the game gives it), skins: [drawnSkin] }] }.
 */
export async function seatedRiders(cabin) {
  const occupants = gameOccupants(cabin);
  const seat = passengerSeatFor(cabin);
  const body = new T.Group();
  body.add(occupants.group);
  const bodies = [];
  try {
    await occupants.ready;
    for (const file of RIDER_FILES) {
      const id = idFor(file);
      if (!(await occupants.prepare(id))) throw Error(`the game could not seat ${file}`);
      // (main.js's frame with the rider aboard: occupants.update(dt, { steer, riderId, riderSeated: true }); its first is dt 0)
      occupants.update(0, { steer: 0, riderId: id, riderSeated: true });
      const rider = occupants.group.children.find((o) => o.name === 'occupant:' + seat.id && o.visible);
      if (!rider) throw Error(`no seated ${file} in the cab`);
      body.updateMatrixWorld(true);
      const skins = [];
      rider.traverse((o) => { if (o.isSkinnedMesh) skins.push(drawnSkin(o)); });
      bodies.push({ file, id, skins });
    }
  } finally {
    occupants.dispose();
  }
  return { seat: seat.id, bodies };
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
