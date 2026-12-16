// The web game's near people, made in Node as its promenade view makes them: the skinned bodies
// (src/render/crowd-humans.ts, RIDER_FILES) its CrowdHumans draws for the fourteen people nearest
// its camera, each with the clips its PlayerBodies (src/render/player-body.ts) plays: the body's
// own idle, walk and run, the dodge clips and the activity bank (src/render/crowd-activities.ts:
// the hail's wave, waiting, looking about, chatting and the gaits), the bank's clips re-based for
// each body as `clipFor` does. Nothing of them is written by hand: the clips are the game's own
// AnimationClips, read after the game loaded and re-based them.
//
// What the app needs of them goes two ways (export-scene.mjs writes both):
//  - `nearCore(...)`: what the drive core needs to run the game's own CrowdHumans and
//    PlayerBodies on stand-in bodies (core/near-bodies.mjs): each body's clip names and lengths and
//    its speeds; no keyframes (the core decides which clips play, how fast and how heavily; it
//    poses nothing).
//  - `writeNearClips(...)`: the keyframes, for the app to pose the bones from what the core says
//    (FogCityDriveKit NearBodies.swift), in an 'FCC1' file (below).
import { readFileSync } from 'node:fs';
import * as T from 'three';
import { PlayerBodies } from '../../src/render/player-body.ts';
import { loadActivityBank } from '../../src/render/crowd-activities.ts';
import { RIDER_FILES, withoutImages } from './game-occupants.mjs';
import { oneDraw, sprintNote } from '../core/near-bodies.mjs';

const root = new URL('../../', import.meta.url);

/** The game's files as its byte loader gives them, a GLB without its pictures (three.js decodes none in Node). */
export const gameBytes = async (p) => {
  const b = readFileSync(new URL('public/' + p, root));
  return new Uint8Array(p.endsWith('.glb') ? withoutImages(b) : b);
};

/** The scene's files (export-scene.mjs exportNearBodies): the clips' keyframes, and the record the drive core takes. */
export const NEAR_CLIPS_FILE = 'near-clips.fcclip';
export const NEAR_CORE_FILE = 'near-bodies.json';

/** The track's property as the file numbers it. */
export const NEAR_PROPERTIES = Object.freeze(['position', 'quaternion', 'scale']);
/** three.js's interpolation of a track as the file numbers it: 0 a step (InterpolateDiscrete), 1 linear (InterpolateLinear). */
export const NEAR_INTERPOLATIONS = Object.freeze([T.InterpolateDiscrete, T.InterpolateLinear]);

/**
 * The game's near bodies: each of RIDER_FILES loaded by PlayerBodies.load as CrowdHumans loads it
 * (the crowd's compaction of the pictures into one atlas aside: it moves no bone and changes no
 * clip), and the activity bank, shared by all.
 */
export async function gameNearBodies() {
  const bank = await loadActivityBank(gameBytes);
  if (!bank) throw new Error('the game\'s activity bank did not load');
  const kinds = [];
  for (const file of RIDER_FILES) kinds.push(await PlayerBodies.load(gameBytes, false, file, {}));
  return { files: RIDER_FILES, kinds, bank };
}

/**
 * The game's bodies for core/near-bodies.mjs (its `game` for the tests): `make()` gives a fresh
 * PlayerBodies for each, made from the loaded body as PlayerBodies.load made it (the same scene,
 * the same clips in the same order, the dodge file's sprint), costing the view's budget one draw
 * as the crowd's compacted body does.
 */
export function gameNearMaker({ kinds, bank }) {
  return {
    bank,
    make: () => kinds.map((k) => oneDraw(new PlayerBodies({ scene: k.gltf.scene, animations: k.clips }, false,
      { scene: sprintNote(k.sprintSpeed), animations: [] }, [], false))),
  };
}

/** The bones of a body's skeleton, in its order (the skin's order: export-scene seatedBodySkin). */
function skeletonOf(scene) {
  let skeleton = null;
  scene.traverse((o) => { if (!skeleton && o.isSkinnedMesh) skeleton = o.skeleton; });
  if (!skeleton) throw new Error('a near body with no skeleton');
  return skeleton.bones;
}

/** Every clip a body can play: PlayerBodies' own list in its order, then each of the bank's re-based for it (`activity:<name>`). */
export function clipsOf(kind, bank) {
  return [...kind.clips, ...[...bank.clips.keys()].map((name) => bank.clipFor(name, kind.gltf.scene))];
}

/**
 * What the drive core needs to make the game's PlayerBodies for each body without its model:
 * the speeds PlayerBodies reads from the model's and the dodge file's notes, and the clips by name
 * and length in the order PlayerBodies looks them up; the bank's clips by name and length.
 */
export function nearCore({ files, kinds, bank }) {
  return {
    source: 'src/render/crowd-humans.ts, src/render/player-body.ts, src/render/crowd-activities.ts',
    bodies: kinds.map((k, i) => ({
      file: files[i],
      walkSpeedMps: k.walkSpeed, runSpeedMps: k.runSpeed, sprintSpeedMps: k.sprintSpeed,
      clips: k.clips.map((c) => [c.name, c.duration]),
    })),
    activity: [...bank.clips].map(([name, c]) => [name, c.duration]),
  };
}

/**
 * The near clips file:
 *
 *   'FCC1' | u32 header length | header JSON (space-padded to 4 bytes) | int32 track table | float32 keys
 *
 * Header: { format, version, source, bones: [names], tracks (rows in the table), keys (floats),
 * bodies: [{ file, skeleton: [the place in `bones` of each of the body's own bones, in its
 * skeleton's order], parents: [in that order, -1 for the top], content: {t, r, s}, chain (16,
 * column-major), rest: [[px, py, pz, qx, qy, qz, qw, sx, sy, sz] a bone, in its skeleton's order],
 * clips: [{ name, duration, tracks: [row ...] }] }] }. Two of the bodies list the same 80 bones in
 * another order, so a track names its bone by its place in `bones`. A track table row is six
 * int32: bone (in `bones`), property (NEAR_PROPERTIES), interpolation (NEAR_INTERPOLATIONS), key
 * count, the first time's place and the first value's place among the floats. A row is shared by
 * every clip and body whose track is the same to the bit.
 *
 * A body is drawn as PlayerBodies draws it: its root at the person's place turned by -yaw about
 * up, the model's scene (`content`, lifted by HumanFeet) in it, and the skeleton's top bone under
 * `chain` (the scene's own nodes above the bones: the file's root and Bip01). `rest` is each bone's
 * own transform when the body was made: three.js's mixer mixes it in where the clips weigh less
 * than one (PropertyMixer's original state).
 */
export function writeNearClips({ files, kinds, bank }) {
  const bones = skeletonOf(kinds[0].gltf.scene).map((b) => b.name);
  const named = new Map(bones.map((b, j) => [b, j]));
  const rows = [], keys = [], seen = new Map();
  let floats = 0;
  const track = (t, boneOf) => {
    const dot = t.name.lastIndexOf('.');
    const bone = boneOf.has(t.name.slice(0, dot)) ? named.get(t.name.slice(0, dot)) : undefined, property = NEAR_PROPERTIES.indexOf(t.name.slice(dot + 1));
    if (bone === undefined) throw new Error(`a near clip moves ${t.name}, no bone of the body`);
    if (property < 0) throw new Error(`a near clip's track ${t.name} is not a position, turn or scale`);
    const interpolation = NEAR_INTERPOLATIONS.indexOf(t.getInterpolation());
    if (interpolation < 0) throw new Error(`a near clip's track ${t.name} is interpolated as ${t.getInterpolation()}`);
    const size = t.getValueSize();
    if (size !== (property === 1 ? 4 : 3) || t.values.length !== t.times.length * size) throw new Error(`a near clip's track ${t.name} has ${size} values a key`);
    const times = Float32Array.from(t.times), values = Float32Array.from(t.values);
    const key = `${bone}|${property}|${interpolation}|${Buffer.from(times.buffer).toString('base64')}|${Buffer.from(values.buffer).toString('base64')}`;
    let row = seen.get(key);
    if (row === undefined) {
      row = rows.length / 6;
      rows.push(bone, property, interpolation, times.length, floats, floats + times.length);
      keys.push(times, values);
      floats += times.length + values.length;
      seen.set(key, row);
    }
    return row;
  };
  const bodies = kinds.map((k, i) => {
    const scene = k.gltf.scene;
    scene.updateMatrixWorld(true);
    const own = skeletonOf(scene);
    if (own.length !== bones.length || own.some((b) => !named.has(b.name))) throw new Error(`${files[i]}'s skeleton has other bones than the others'`);
    const boneOf = new Map(own.map((b, j) => [b.name, j]));
    const top = own[0];
    if (own.slice(1).some((b) => !b.parent?.isBone) || top.parent?.isBone) throw new Error(`${files[i]}: only the top bone may hang from a node that is not a bone`);
    // (the scene's own nodes above the top bone, in the scene's frame)
    const chain = new T.Matrix4().copy(scene.matrixWorld).invert().multiply(top.parent.matrixWorld);
    const clips = clipsOf(k, bank).map((c) => ({ name: c.name, duration: c.duration, tracks: c.tracks.map((t) => track(t, boneOf)) }));
    return {
      file: files[i],
      skeleton: own.map((b) => named.get(b.name)),
      parents: own.map((b) => own.indexOf(b.parent)),
      content: { t: scene.position.toArray(), r: scene.quaternion.toArray(), s: scene.scale.toArray() },
      chain: chain.elements.slice(),
      rest: own.map((b) => [...b.position.toArray(), ...b.quaternion.toArray(), ...b.scale.toArray()]),
      clips,
    };
  });
  const header = {
    format: 'fog-city-near-clips', version: 1,
    source: 'src/render/player-body.ts (PlayerBodies), src/render/crowd-activities.ts (ActivityBank.clipFor)',
    bones, tracks: rows.length / 6, keys: floats, bodies,
  };
  let text = JSON.stringify(header);
  text += ' '.repeat((4 - (Buffer.byteLength(text) % 4)) % 4);
  const head = Buffer.alloc(8);
  head.write('FCC1', 0, 'ascii');
  head.writeUInt32LE(Buffer.byteLength(text), 4);
  const table = Buffer.from(Int32Array.from(rows).buffer);
  const data = Buffer.concat(keys.map((a) => Buffer.from(a.buffer, a.byteOffset, a.byteLength)));
  return Buffer.concat([head, Buffer.from(text), table, data]);
}

/** The near clips file read back (the tests' and the reference's reader; the app's is NearBodies.swift). */
export function readNearClips(buffer) {
  if (buffer.toString('ascii', 0, 4) !== 'FCC1') throw new Error('not a near clips file');
  const length = buffer.readUInt32LE(4);
  const header = JSON.parse(buffer.toString('utf8', 8, 8 + length));
  const at = 8 + length;
  const table = new Int32Array(buffer.buffer.slice(buffer.byteOffset + at, buffer.byteOffset + at + header.tracks * 24));
  const keys = new Float32Array(buffer.buffer.slice(buffer.byteOffset + at + header.tracks * 24, buffer.byteOffset + at + header.tracks * 24 + header.keys * 4));
  const track = (row) => {
    const [bone, property, interpolation, count, times, values] = table.subarray(row * 6, row * 6 + 6);
    const size = property === 1 ? 4 : 3;
    return { bone, property, interpolation, times: keys.subarray(times, times + count), values: keys.subarray(values, values + count * size), size };
  };
  return { header, track };
}
