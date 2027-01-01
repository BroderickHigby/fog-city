// The web game's near people, made in Node as its promenade view makes them: the skinned bodies
// (src/render/crowd-humans.ts, RIDER_FILES) its CrowdHumans draws for the fourteen people nearest
// its camera, each with the clips its PlayerBodies (src/render/player-body.ts) plays: the body's
// own idle, walk and run, the dodge clips and the activity bank (src/render/crowd-activities.ts:
// the hail's wave, waiting, looking about, chatting and the gaits), the bank's clips re-based for
// each body as `clipFor` does. And the joggers' bodies among them: the view's second CrowdHumans
// (promenade/runners/index.js createRunnerBodies) over the ten runner models (RUNNERS), each with
// its own idle, walk and run and the dodge clips, no activity bank. Nothing of them is written by
// hand: the clips are the game's own AnimationClips, read after the game loaded and re-based them.
//
// What the app needs of them goes two ways (export-scene.mjs writes both):
//  - `nearCore(...)`: what the drive core needs to run the game's own CrowdHumans and
//    PlayerBodies on stand-in bodies (core/near-bodies.mjs): each body's clip names and lengths and
//    its speeds; no keyframes (the core decides which clips play, how fast and how heavily; it
//    poses nothing).
//  - `writeNearClips(...)`: the keyframes, for the app to pose the bones from what the core says
//    (FogCityDriveKit NearBodies.swift), in an 'FCC1' file (below).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { relative } from 'node:path';
import * as T from 'three';
import { PlayerBodies } from '../../src/render/player-body.ts';
import { loadActivityBank } from '../../src/render/crowd-activities.ts';
import { RUNNERS } from '../../waterfront/promenade/runners/index.js';
import { RIDER_FILES, withoutImages } from './game-occupants.mjs';
import { oneDraw, sprintNote } from '../core/near-bodies.mjs';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { bakeJack } from '../../waterfront/marina-trail/jumping-jack.mjs';
import { RUN_CLUB } from '../core/run-club.mjs';
import { CROWD_FILES } from '../../src/render/crowd-humans.ts';
import { createGreenActor } from '../../waterfront/marina-trail/green-poses.js';
import { GREEN } from '../core/green-visitors.mjs';

const root = new URL('../../', import.meta.url);

/** The game's files as its byte loader gives them, a GLB without its pictures (three.js decodes none in Node). */
export const gameBytes = async (p) => {
  const b = readFileSync(new URL('public/' + p, root));
  return new Uint8Array(p.endsWith('.glb') ? withoutImages(b) : b);
};
/**
 * The runner bodies' loader as createRunnerBodies has it (`KNOWN.has(p)?fetch(p)...:bytes(p)`): a
 * runner model from its own address (RUNNERS' `url`, here a file), the rest (the dodge file) by the
 * game's byte loader; a GLB without its pictures.
 */
export const runnerBytes = async (p) => p.startsWith('file:') ? new Uint8Array(withoutImages(readFileSync(fileURLToPath(p)))) : gameBytes(p);

/** The runner models the view draws its joggers in (runners/index.js RUNNERS, in its order), as the repository holds them. */
export const RUNNER_FILES = Object.freeze(RUNNERS.map((r) => relative(fileURLToPath(root), fileURLToPath(r.url)).split('\\').join('/')));

/**
 * The crowd's bodies the riders leave out (occupants/roster.mjs RIDER_FILES drops Male_Adult_10), which
 * the Marina Green visitors wear with the rest (green-visitors.js: every one of CROWD_FILES). In the near
 * clips file after the runners'.
 */
export const VISITOR_FILES = Object.freeze(CROWD_FILES.filter((file) => !RIDER_FILES.includes(file)));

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
 * clip), and the activity bank, shared by all; and the runners' (`runners`: each of RUNNERS loaded
 * as createRunnerBodies' CrowdHumans loads it, from its own address).
 */
export async function gameNearBodies() {
  const bank = await loadActivityBank(gameBytes);
  if (!bank) throw new Error('the game\'s activity bank did not load');
  const kinds = [];
  for (const file of RIDER_FILES) kinds.push(await PlayerBodies.load(gameBytes, false, file, {}));
  const runners = [];
  for (const r of RUNNERS) runners.push(await PlayerBodies.load(runnerBytes, false, r.url, {}));
  // (and the Marina run club's jumping jacks each runner body plays, after its own clips)
  const runClub = runners.map((k, i) => runClubClips(RUNNERS[i].id, k));
  // (and the crowd's bodies the riders leave out, for the green's visitors: their own clips only)
  const visitors = [];
  for (const file of VISITOR_FILES) visitors.push(await PlayerBodies.load(gameBytes, false, file, {}));
  return { files: RIDER_FILES, kinds, bank, runners: { files: RUNNER_FILES, ids: RUNNERS.map((r) => r.id), kinds: runners, runClub }, visitors: { files: VISITOR_FILES, kinds: visitors } };
}

/**
 * The jumping jacks the Marina run club bakes on a runner body (marina-trail/run-club.js warmup:
 * `const body=clone(gltf.scene); return {body, clip:bakeJack(body,gltf.animations,{standing:leader})};`),
 * where its people wear it (core/run-club.mjs RUN_CLUB.positions): `jack` for a runner of the rings,
 * `standing` for the leader on the bench. Each: the clip as the near clips file keeps it, every posed
 * bone held as the warmed-up body holds it (three.js leaves a bone no track moves as the body it was
 * cloned from has it: the idle clip's first pose, the moved arms and legs at the clip's), the bones
 * the jack turns turned; and its root track (`.position`, the hop and the feet kept on the ground) as
 * the lift of the body at each of its keys, which fall every 1/32 s.
 */
export function runClubClips(id, kind) {
  const wants = { jack: RUN_CLUB.positions.some((p) => !p.leading && p.outfit === id), standing: RUN_CLUB.positions.some((p) => p.leading && p.outfit === id) };
  const out = {};
  for (const [which, want] of Object.entries(wants)) {
    if (!want) continue;
    const body = clone(kind.gltf.scene);
    const baked = bakeJack(body, kind.gltf.animations, { standing: which === 'standing' });
    const root = baked.tracks.find((t) => t.name === '.position');
    if (!root || baked.duration !== 1) throw new Error(`runner ${id}: the run club's jumping jack has no root track or is not a second long`);
    const n = root.times.length - 1;
    if (Array.from(root.times).some((t, k) => Math.abs(t - k / n) > 1e-6)) throw new Error(`runner ${id}: the jumping jack's keys are not evenly spaced`);
    const turns = baked.tracks.filter((t) => t !== root), turned = new Set(turns.map((t) => t.name.slice(0, t.name.lastIndexOf('.'))));
    const held = [];
    for (const b of posedBones(body)) {
      held.push(new T.VectorKeyframeTrack(`${b.name}.position`, [0], b.position.toArray()));
      if (!turned.has(b.name)) held.push(new T.QuaternionKeyframeTrack(`${b.name}.quaternion`, [0], b.quaternion.toArray()));
      held.push(new T.VectorKeyframeTrack(`${b.name}.scale`, [0], b.scale.toArray()));
    }
    // (the root's place: x and z where the body stands in its scene, y lifted from where the body was made)
    const lift = Array.from({ length: n + 1 }, (_, k) => root.values[k * 3 + 1] - body.position.y);
    out[which] = { clip: new T.AnimationClip(RUN_CLUB.clips[which], baked.duration, [...turns, ...held]), lift };
  }
  return out;
}

/**
 * The game's bodies for core/near-bodies.mjs (its `game` for the tests): `make()` gives a fresh
 * PlayerBodies for each, made from the loaded body as PlayerBodies.load made it (the same scene,
 * the same clips in the same order, the dodge file's sprint), costing the view's budget one draw
 * as the crowd's compacted body does.
 */
export function gameNearMaker({ kinds, bank, runners }) {
  // (today's PlayerBodies takes the crowd's shared prototype, crowd-prototypes.mjs: the parsed body and
  // its release, never freed here)
  const made = (k) => oneDraw(new PlayerBodies({ gltf: { scene: k.gltf.scene, animations: k.clips }, release: () => false }, false,
    { scene: sprintNote(k.sprintSpeed), animations: [] }, [], false));
  return { bank, make: () => kinds.map(made), makeRunners: () => runners.kinds.map(made) };
}

/**
 * The bones of a body's skeleton the app poses, in its order (the skin's order: export-scene
 * seatedBodySkin, runnerRig): all of them but those at its end that hang from no bone, have none
 * below them and no vertex weighed on them (runner tank-shorts' `neutral_bone`, under the model's
 * Bip01 beside the pelvis: three.js keeps it and it moves nothing drawn; a RealityKit skeleton has
 * one root). A clip that moved one would throw in writeNearClips.
 */
export function posedBones(scene) {
  const meshes = [];
  scene.traverse((o) => { if (o.isSkinnedMesh) meshes.push(o); });
  if (!meshes.length) throw new Error('a near body with no skeleton');
  const bones = meshes[0].skeleton.bones, weighed = new Set();
  for (const m of meshes) {
    const si = m.geometry.getAttribute('skinIndex'), sw = m.geometry.getAttribute('skinWeight');
    for (let v = 0; v < si.count; v++) for (let k = 0; k < 4; k++) if (sw.getComponent(v, k) > 0) weighed.add(si.getComponent(v, k));
  }
  let end = bones.length;
  while (end > 1 && !bones[end - 1].parent?.isBone && !bones[end - 1].children.some((c) => c.isBone) && !weighed.has(end - 1)) end--;
  return bones.slice(0, end);
}
const skeletonOf = posedBones;

/**
 * A runner body's skin as the game draws it (export-scene.mjs runnerBodyFiles): the loaded model's
 * skinned meshes in its order, each part's vertices before skinning (positions, normals, uvs as
 * FCMesh has them, bottom-left), triangles, four joints and weights a vertex, and its material's
 * name; the joints in the skeleton's order, each with its parent, inverse bind and rest (the top
 * bone's place in the model's scene, the others in their parents' frames). Throws if the meshes
 * share no one skeleton or are bound away from their own frames.
 */
export function runnerRig(kind) {
  const scene = kind.gltf.scene, meshes = [];
  scene.updateMatrixWorld(true);
  scene.traverse((o) => { if (o.isSkinnedMesh) meshes.push(o); });
  const all = meshes[0].skeleton.bones, inverses = meshes[0].skeleton.boneInverses, bones = posedBones(scene);
  for (const m of meshes) {
    if (m.skeleton.bones.length !== all.length || m.skeleton.bones.some((b, i) => b !== all[i]) || m.skeleton.boneInverses.some((x, i) => !x.equals(inverses[i]))) throw new Error(`${m.name}: the runner's skins share no one skeleton`);
    if (m.bindMode !== 'attached' || !m.bindMatrix.equals(new T.Matrix4()) || !m.matrixWorld.equals(new T.Matrix4())) throw new Error(`${m.name}: bound away from the model's own frame`);
  }
  const t = new T.Vector3(), r = new T.Quaternion(), sc = new T.Vector3(), inScene = new T.Matrix4().copy(scene.matrixWorld).invert();
  const joints = bones.map((b, i) => {
    const parent = bones.includes(b.parent) ? bones.indexOf(b.parent) : -1;
    if (parent >= i) throw new Error(`${b.name} comes before its parent`);
    if (parent < 0) new T.Matrix4().multiplyMatrices(inScene, b.matrixWorld).decompose(t, r, sc);
    const rest = parent < 0 ? { t: t.toArray(), r: r.toArray(), s: sc.toArray() } : { t: b.position.toArray(), r: b.quaternion.toArray(), s: b.scale.toArray() };
    return { name: b.name, parent, inverseBind: Array.from(inverses[i].elements), rest };
  });
  const parts = meshes.map((m) => {
    const g = m.geometry, pos = g.getAttribute('position'), nrm = g.getAttribute('normal'), uv = g.getAttribute('uv'), si = g.getAttribute('skinIndex'), sw = g.getAttribute('skinWeight');
    const n = pos.count, jointsOf = new Array(n * 4), weights = new Array(n * 4);
    for (let v = 0; v < n; v++) for (let k = 0; k < 4; k++) {
      jointsOf[v * 4 + k] = si.getComponent(v, k); weights[v * 4 + k] = sw.getComponent(v, k);
      // (a joint left out weighs on nothing: a slot of no weight is pointed at the first)
      if (jointsOf[v * 4 + k] >= bones.length) { if (weights[v * 4 + k] > 0) throw new Error(`${m.name}: a vertex weighs on a bone left out`); jointsOf[v * 4 + k] = 0; }
    }
    return {
      name: m.name, material: m.material.name,
      positions: Array.from(pos.array), normals: Array.from(nrm.array),
      // (glTF's uv origin is top-left, FCMesh's bottom-left; three.js keeps glTF's)
      uvs: uv ? Array.from(uv.array, (v, i) => (i % 2 ? 1 - v : v)) : null,
      indices: g.index ? Array.from(g.index.array) : Array.from({ length: n }, (_, i) => i),
      joints: jointsOf, weights,
    };
  });
  return { joints, parts };
}

/**
 * Every clip a body can play: PlayerBodies' own list in its order, then each of the bank's re-based
 * for it (`activity:<name>`); a runner's own only (createRunnerBodies asks for no activities).
 */
export function clipsOf(kind, bank) {
  return bank ? [...kind.clips, ...[...bank.clips.keys()].map((name) => bank.clipFor(name, kind.gltf.scene))] : [...kind.clips];
}
/** The bodies of the near clips file, in its order: RIDER_FILES' with the bank, then the runners' without, then the visitors' without ([file, kind, bank]). */
export function nearBodiesInOrder({ files, kinds, bank, runners, visitors }) {
  return [...kinds.map((k, i) => [files[i], k, bank]), ...runners.kinds.map((k, i) => [runners.files[i], k, null, runners.runClub?.[i] ?? {}]),
    ...(visitors?.kinds ?? []).map((k, i) => [visitors.files[i], k, null])];
}

/**
 * What the drive core needs to make the game's PlayerBodies for each body without its model:
 * the speeds PlayerBodies reads from the model's and the dodge file's notes, and the clips by name
 * and length in the order PlayerBodies looks them up; the bank's clips by name and length.
 */
export function nearCore({ files, kinds, bank, runners, visitors }) {
  const of = (k, file) => ({ file, walkSpeedMps: k.walkSpeed, runSpeedMps: k.runSpeed, sprintSpeedMps: k.sprintSpeed, clips: k.clips.map((c) => [c.name, c.duration]) });
  return {
    source: 'src/render/crowd-humans.ts, src/render/player-body.ts, src/render/crowd-activities.ts, waterfront/promenade/runners/index.js',
    bodies: kinds.map((k, i) => of(k, files[i])),
    activity: [...bank.clips].map(([name, c]) => [name, c.duration]),
    // (the joggers' bodies: in the near clips file after the riders', so a jogger's body there is RIDER_FILES.length + its place here)
    runners: runners.kinds.map((k, i) => ({ id: runners.ids[i], ...of(k, runners.files[i]), ...runClubOf(k, runners.runClub?.[i]) })),
    // (the green's other crowd bodies: after the runners', so one's body there is RIDER_FILES.length + RUNNERS.length + its place here)
    visitors: (visitors?.kinds ?? []).map((k, i) => of(k, visitors.files[i])),
    green: greenOutfits({ files, kinds, runners, visitors }),
  };
}

const keep = (v) => Math.round(v * 1e7) / 1e7;
/**
 * What the drive core needs of each body the Marina Green visitors wear (marina-trail/green-visitors.js:
 * a pair in two of CROWD_FILES, one alone in one of RUNNERS), read off the game's own green-poses.js
 * createGreenActor on the body as loaded: its place among the near clips file's bodies (`body`), its idle
 * and walk clips' places among the body's clips and lengths (`clips`), what it can do (`supports`, its
 * supports(name)), whether it has the lips a kiss meets at (`mouth`), its head's height as made
 * (`headHeight`); for a pair's body how far its lips reach ahead for a kiss (kissReach) at each difference
 * in the two heads' heights GREEN.kiss steps through (`kiss`, m, null where the body has no lips to
 * measure); for a runner's the idle clip's toes, left shoulder, head and left foot (GREEN.idlePoints) in
 * the body's own frame at each sixtieth of a second over the clip and once more at its end, as the actor's
 * own mixer steps it a sixtieth at a time from the start (`idle.samples`), and the left arm's length as made
 * (`idle.arm`: the push-up's planted palm).
 */
export function greenOutfits({ files, kinds, runners, visitors }) {
  const crowd = [...files.map((f, i) => [f, kinds[i], i]), ...(visitors?.files ?? []).map((f, i) => [f, visitors.kinds[i], files.length + runners.kinds.length + i])];
  const bone = (actor, name) => actor.root.getObjectByName('Bip01_' + name);
  const at = (actor, name) => { const b = bone(actor, name); return b ? b.getWorldPosition(new T.Vector3()) : null; };
  function outfit(kind, body, { kiss = false, pushup = false }) {
    const clip = (name) => { const i = kind.clips.findIndex((c) => c.name === name); if (i < 0 || kind.gltf.animations.findIndex((c) => c.name === name) !== i) throw new Error(`body ${body}: its ${name} clip is not where the green's actor finds it`); return [i, kind.clips[i].duration]; };
    const actor = createGreenActor({ scene: kind.gltf.scene, animations: kind.gltf.animations });
    actor.root.updateMatrixWorld(true);
    const out = { body, clips: { idle: clip('idle'), walk: clip('walk') }, supports: Object.fromEntries(GREEN.activities.map((a) => [a, actor.supports(a)])),
      mouth: !!(bone(actor, 'MUpperLip') && bone(actor, 'MBottomLip')), headHeight: actor.headHeight };
    if (pushup) {
      const arm = at(actor, 'L_UpperArm').distanceTo(at(actor, 'L_Forearm')) + at(actor, 'L_Hand').distanceTo(at(actor, 'L_Forearm'));
      const toe = (side) => (bone(actor, side + '_Toe0') ? side + '_Toe0' : side + '_Foot');
      const names = [toe('L'), toe('R'), 'L_UpperArm', 'Head', 'L_Foot'];
      const samples = [], n = Math.round(out.clips.idle[1] * GREEN.idleRate);
      for (let k = 0; k <= n; k++) {
        if (k > 0) actor.update({ activity: 'idle', dt: 1 / GREEN.idleRate });
        actor.root.updateMatrixWorld(true);
        for (const name of names) samples.push(...at(actor, name).toArray().map(keep));
      }
      out.idle = { arm: keep(arm), samples };
    }
    if (kiss) {
      const reach = actor.kissReach(0, 0);
      out.kiss = reach == null ? null : Array.from({ length: GREEN.kiss.count }, (_, i) => {
        const r = actor.kissReach(GREEN.kiss.from + i * GREEN.kiss.step, 0);
        return r == null ? null : keep(r);
      });
    }
    actor.dispose();
    return out;
  }
  const social = CROWD_FILES.map((file) => {
    const found = crowd.find(([f]) => f === file);
    if (!found) throw new Error(`the green's visitors wear ${file}, a body the near clips file has not`);
    return { id: file.split('/').at(-1).replace('.glb', ''), ...outfit(found[1], found[2], { kiss: true }) };
  });
  const sport = RUNNERS.map((r, i) => ({ id: r.id, ...outfit(runners.kinds[i], files.length + i, { pushup: true }) }));
  return { source: 'waterfront/marina-trail/green-visitors.js, green-poses.js, green-social.mjs', social, sport };
}
/** A runner body's run club jumping jacks for the core: each one's place among the body's clips in the near clips file, and its root's lift a key. */
function runClubOf(k, club) {
  if (!club || !Object.keys(club).length) return {};
  return { runClub: Object.fromEntries(Object.entries(club).map(([which, c], j) => [which, { clip: k.clips.length + j, name: c.clip.name, lift: c.lift }])) };
}

/**
 * The near clips file:
 *
 *   'FCC1' | u32 header length | header JSON (space-padded to 4 bytes) | int32 track table | float32 keys
 *
 * Header: { format, version, source, bones: [names], tracks (rows in the table), keys (floats),
 * bodies: [{ file, skeleton: [the place in `bones` of each of the body's own bones, in its
 * skeleton's order], parents: [in that order, -1 for the top], content: {t, r, s}, chain (16,
 * column-major), root (the node `Bip01` the top bone hangs from, its own {t, r, s}: the last of the
 * chain's nodes, absent for a body without one), rest: [[px, py, pz, qx, qy, qz, qw, sx, sy, sz] a bone, in its skeleton's order],
 * clips: [{ name, duration, tracks: [row ...] }] }]: RIDER_FILES' bodies, then the runners'
 * (RUNNER_FILES, their own clips only) }. Two of the bodies list the same 80 bones in another order
 * and one runner has one more (`neutral_bone`, moved by no clip), so `bones` is every body's, in
 * the order they first list them, and a track names its bone by its place in `bones`. A track table row is six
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
export function writeNearClips(near) {
  const order = nearBodiesInOrder(near);
  // (every body's bones by name, in the order the bodies first list them: one runner has a bone the others have not)
  const bones = [];
  for (const [, k] of order) for (const b of skeletonOf(k.gltf.scene)) if (!bones.includes(b.name)) bones.push(b.name);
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
  const bodies = order.map(([file, k, bank, club = {}]) => {
    const scene = k.gltf.scene;
    scene.updateMatrixWorld(true);
    const own = skeletonOf(scene);
    if (new Set(own.map((b) => b.name)).size !== own.length) throw new Error(`${file}'s skeleton names a bone twice`);
    const boneOf = new Map(own.map((b, j) => [b.name, j]));
    const top = own[0];
    if (own.slice(1).some((b) => !b.parent?.isBone) || top.parent?.isBone) throw new Error(`${file}: only the top bone may hang from a node that is not a bone`);
    // (the scene's own nodes above the top bone, in the scene's frame)
    const chain = new T.Matrix4().copy(scene.matrixWorld).invert().multiply(top.parent.matrixWorld);
    const clips = [...clipsOf(k, bank), ...Object.values(club).map((c) => c.clip)].map((c) => ({ name: c.name, duration: c.duration, tracks: c.tracks.map((t) => track(t, boneOf)) }));
    // (the node park-life/near-bodies.js moves to stand a figure's pelvis on its hips, `bones.root = byName.get('Bip01')`: the top bone's parent)
    const node = scene.getObjectByName('Bip01');
    if (node && node !== top.parent) throw new Error(`${file}: its Bip01 is not the node its top bone hangs from`);
    return {
      file,
      skeleton: own.map((b) => named.get(b.name)),
      parents: own.map((b) => own.indexOf(b.parent)),
      content: { t: scene.position.toArray(), r: scene.quaternion.toArray(), s: scene.scale.toArray() },
      chain: chain.elements.slice(),
      ...(node ? { root: { t: node.position.toArray(), r: node.quaternion.toArray(), s: node.scale.toArray() } } : {}),
      rest: own.map((b) => [...b.position.toArray(), ...b.quaternion.toArray(), ...b.scale.toArray()]),
      clips,
    };
  });
  const header = {
    format: 'fog-city-near-clips', version: 1,
    source: 'src/render/player-body.ts (PlayerBodies), src/render/crowd-activities.ts (ActivityBank.clipFor), waterfront/promenade/runners/index.js (RUNNERS)',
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
