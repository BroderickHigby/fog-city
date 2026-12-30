// The promenade's animals in the visionOS drive against their source, the web game's view
// (waterfront/promenade/view.js render: the dogs at their walkers' right hands, trotting by the
// ground covered, and the pigeons of the Ferry Building's plaza pecking, stepping off from anyone
// near and drifting home):
//  - a twin of the view made of view.js's own lines (the dogs' strides and the flocks as it makes
//    them, and its per-frame blocks for both, run with stand-ins for its two instanced meshes),
//    beside the core through an assisted drive among the traffic and the people, every tick: each
//    dog and pigeon where the twin's matrices put it, facing its way, the dog's trot weighting the
//    keys the twin's does, a pigeon pecking when the twin's pecks; the people the pigeons step off
//    from listed all round the cab (the view lists those its camera sees, the headset turns);
//  - each kind is all there or none, as the view shows each of its two meshes;
//  - a new drive stands the dogs and the flocks as the view first had them;
//  - the scene's animals.fcm is the game's shapes as the view's flatten makes them, and its keys
//    mixed by the view's weights are the shapes the game's shader draws;
//  - through the bridge, the bundle's numbers are the module's.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { Object3D, Euler, Vector3, Quaternion } from 'three';
import { createDriveCore, ANIMAL_ROW, ANIMALS, DOG_VIEW, PIGEON_VIEW } from '../core/drive-core.mjs';
import { dogWeights } from '../core/animals.mjs';
import { readFCMesh } from '../tools/fcmesh.mjs';
import { gameAnimals } from '../tools/game-animals.mjs';
import { exportAnimals } from '../tools/export-scene.mjs';
import { createHash } from 'node:crypto';
import { sliceText } from './traffic-city.mjs';
import { BUNDLE_FILE } from '../tools/build-core.mjs';

const recordText = readFileSync(new URL('../FogCityVision/Resources/embarcadero.people.json', import.meta.url), 'utf8');
const viewText = readFileSync(new URL('../../waterfront/promenade/view.js', import.meta.url), 'utf8');
const W = ANIMAL_ROW.length, col = (k) => ANIMAL_ROW.indexOf(k);
const cruise = { cruise: 13.41, gas: 0, brake: 0, lane: 0 };

/** view.js's text from the line that starts with `from` to the one before `to`. */
function lines(from, to) {
  const a = viewText.indexOf(from), b = a < 0 ? -1 : viewText.indexOf(to, a + from.length);
  assert.ok(a >= 0 && b > a, `view.js still has ${from.slice(0, 60)}`);
  return viewText.slice(a, b);
}
const VIEW = Object.freeze({
  helpers: lines('function hash(n){', '\n', 0) + '\n' + lines('const unit=(n,salt)=>', '\n'),
  strides: lines('const strides=dogWalkers.map(', '\n'),
  flock: lines('const flock=[];\n  for(const f of state.pigeons)', '  let pigeons=null;'),
  // (today's view draws only the dogs within FAR_M of the eye either way, one after another, each in its coat)
  frame: lines('    if(dogs){\n      let n=0;\n      dogWalkers.forEach(', '    shadows.end();'),
  reach: /export const LOD0_M=(\d+),FAR_M=(\d+);/.exec(viewText),
});

/**
 * The view's dogs and pigeons over a crowd, of its own lines: made as createPromenadeView makes
 * them, and drawn a frame at a time (`frame(car, dt, list)`) into stand-ins for its two instanced
 * meshes, which keep each instance's matrix and morph weights and each mesh's visibility.
 */
function viewTwin(state) {
  const mesh = () => ({ matrices: [], morphs: [], coats: [], count: 0, visible: false, instanceMatrix: {}, morphTexture: null, instanceColor: null,
    setMatrixAt(i, m) { this.matrices[i] = m.clone(); }, setMorphAt(i, o) { this.morphs[i] = [...o.morphTargetInfluences]; }, setColorAt(i, c) { this.coats[i] = c; } });
  const dogs = mesh(), pigeons = mesh();
  const make = new Function('state', `${VIEW.helpers}\nconst dogWalkers=state.people.filter(w=>w.dog);\n${VIEW.strides}\n${VIEW.flock}\nreturn { dogWalkers, strides, flock, unit };`);
  const { dogWalkers, strides, flock, unit } = make(state);
  const draw = new Function('dogs', 'dogWalkers', 'strides', 'surface', 'cx', 'cz', 'shadows', 'o3', 'dogPose', 'dogStride', 'time', 'pigeons', 'list', 'flock', 'car', 'dt', 'unit', 'morph', 'LOD0_M', 'FAR_M', 'tints', VIEW.frame);
  // (the coats: the view's tints, here each the coat's number)
  const tints = Array.from({ length: DOG_VIEW.coats }, (_, k) => k);
  const o3 = new Object3D(), dogPose = { morphTargetInfluences: new Array(8).fill(0) }, morph = { morphTargetInfluences: [0] };
  const shadows = { add() {} };
  let time = 0;
  return {
    dogs, pigeons, dogWalkers, strides, flock,
    frame(car, dt, list) {
      time += dt;
      draw(dogs, dogWalkers, strides, state.surface, car.x, car.z, shadows, o3, dogPose, DOG_VIEW.strideM, time, pigeons, list, flock, car, dt, unit, morph, Number(VIEW.reach[1]), Number(VIEW.reach[2]), tints);
    },
  };
}

/** The people the view would list round the cab (render's `consider`), all round: the crowd's not on a fare, its guests who show, the fare's rider while they show; nearest first. */
function listed(core, car) {
  const crowd = core.crowd, list = [], pas = crowd.passenger, far = Number(VIEW.reach[2]);
  const consider = (w) => { const d = Math.hypot(w.x - car.x, w.z - car.z); if (d <= far) list.push({ w, d }); };
  for (const w of crowd.people) if (!w.onFare && Math.abs(w.x - car.x) < far && Math.abs(w.z - car.z) < far) consider(w);
  const guests = (core.crossings?.people ?? []).concat(core.transitPeople, core.residents);
  for (const w of guests) if (w.visible !== false) consider(w);
  if (pas?.visible) consider(pas);
  list.sort((a, b) => (a.w === pas ? -1 : b.w === pas ? 1 : 0) || a.d - b.d || a.w.id - b.w.id);
  return list;
}

/** Where a matrix of the twin's puts an instance, and the way it faces (a compass heading: the view turns by -heading). */
function placed(m) {
  const p = new Vector3(), q = new Quaternion(), s = new Vector3();
  m.decompose(p, q, s);
  return { x: p.x, y: p.y, z: p.z, heading: -new Euler().setFromQuaternion(q, 'YXZ').y };
}
const sameTurn = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b))) < 1e-9;

function makeCore() {
  const core = createDriveCore(sliceText, { traffic: true });
  core.populate(recordText);
  return core;
}

test('through an assisted drive, every tick, the dogs and the pigeons are where the game\'s view draws them, trotting and pecking as it poses them', () => {
  const core = makeCore();
  const twin = viewTwin(core.crowd);
  // (today's busier crowd, PR 373: 107 of its people walk a dog)
  assert.equal(twin.dogWalkers.length, 107);
  assert.equal(twin.flock.length, 18);
  let dogRows = 0, pigeonRows = 0, pecks = 0, hops = 0, trotting = 0, mostDogs = 0, ticks = 0, shown = { dog: 0, pigeon: 0 };
  for (let t = 0; t < 60 * 150; t++) {
    const f = core.stepAssist(cruise);
    core.takeEvents();
    const car = { x: f.x, z: f.z };
    twin.frame(car, 1 / 60, listed(core, car));
    ticks++;
    const rows = core.animalsPacked();
    assert.equal(rows.length % W, 0);
    const dogs = [], pigeons = [];
    for (let at = 0; at < rows.length; at += W) (rows[at] === ANIMALS.dog ? dogs : pigeons).push(rows.slice(at, at + W));
    // (the dogs the view draws, in its order; the pigeons all or none, as the view shows their mesh)
    const far = Number(VIEW.reach[2]), drawn = twin.dogWalkers.filter((w) => Math.abs(w.x - car.x) <= far && Math.abs(w.z - car.z) <= far);
    assert.equal(twin.dogs.visible ? twin.dogs.count : 0, drawn.length, `tick ${t}: the view drew the dogs within its reach`);
    assert.equal(dogs.length, drawn.length, `tick ${t}: the dogs shown`);
    assert.equal(pigeons.length, twin.pigeons.visible ? twin.flock.length : 0, `tick ${t}: the pigeons shown`);
    if (dogs.length) shown.dog++;
    if (pigeons.length) shown.pigeon++;
    dogs.forEach((row, i) => {
      const at = placed(twin.dogs.matrices[i]), walker = drawn[i];
      assert.equal(row[col('key')], core.crowd.people.indexOf(walker), `tick ${t}: dog ${i}'s walker`);
      for (const k of ['x', 'y', 'z']) assert.ok(Math.abs(row[col(k)] - at[k]) < 1e-9, `tick ${t}: dog ${i} ${k} ${row[col(k)]} ${at[k]}`);
      assert.ok(sameTurn(row[col('heading')], at.heading), `tick ${t}: dog ${i} heading`);
      const weights = dogWeights(row[col('pose')], row[col('weight')]);
      assert.deepEqual(weights.map((v) => +v.toFixed(12)), twin.dogs.morphs[i].map((v) => +v.toFixed(12)), `tick ${t}: dog ${i}'s trot`);
      assert.equal(row[col('coat')], walker.id % DOG_VIEW.coats);
      assert.equal(row[col('coat')], twin.dogs.coats[i], `tick ${t}: dog ${i}'s coat as the view tints it`);
      if (row[col('weight')] > 0.5) trotting++;
      dogRows++;
    });
    mostDogs = Math.max(mostDogs, dogs.filter((row) => Math.hypot(row[col('x')] - f.x, row[col('z')] - f.z) < DOG_VIEW.farM).length);
    pigeons.forEach((row, i) => {
      const at = placed(twin.pigeons.matrices[i]);
      assert.equal(row[col('key')], i);
      for (const k of ['x', 'y', 'z']) assert.ok(Math.abs(row[col(k)] - at[k]) < 1e-9, `tick ${t}: pigeon ${i} ${k}`);
      assert.ok(sameTurn(row[col('heading')], at.heading), `tick ${t}: pigeon ${i} heading`);
      assert.equal(row[col('pose')], twin.pigeons.morphs[i][0], `tick ${t}: pigeon ${i} pecks`);
      if (row[col('pose')] === 1) pecks++;
      if (twin.flock[i].hop > 0) hops++;
      pigeonRows++;
    });
  }
  console.log(`  ${ticks} ticks: dogs shown on ${shown.dog} (${dogRows} rows, trotting in ${trotting}, at most ${mostDogs} within ${DOG_VIEW.farM} m), pigeons on ${shown.pigeon} (${pigeonRows} rows, pecking in ${pecks}, hopping in ${hops})`);
  assert.ok(shown.pigeon > 1000, 'the plaza\'s pigeons are in sight from the start');
  assert.ok(shown.dog > 1000, 'the dog walkers come into sight along the way');
  assert.ok(pecks > 100 && hops > 10, 'the pigeons peck and step off');
  assert.ok(trotting > 100, 'dogs trot beside walkers who walk');
});

test('a new drive stands the dogs and the flocks as the view first had them; nothing is drawn before the first tick', () => {
  const core = makeCore();
  assert.deepEqual(core.animalsPacked(), [], 'the view draws nothing before its first frame');
  core.stepAssist(cruise);
  core.takeEvents();
  const first = core.animalsPacked();
  const kinds = [];
  for (let at = 0; at < first.length; at += W) kinds.push(first[at]);
  assert.equal(kinds.filter((k) => k === ANIMALS.pigeon).length, 18, 'the plaza\'s pigeons, from the first tick');
  // (and the dogs already within the view's reach either way: today's view draws those from its first frame)
  assert.ok(kinds.filter((k) => k === ANIMALS.dog).length > 0 && kinds.every((k) => k === ANIMALS.pigeon || k === ANIMALS.dog), 'the dogs near the start too');
  for (let t = 0; t < 600; t++) { core.stepAssist(cruise); core.takeEvents(); }
  assert.notDeepEqual(core.animalsPacked(), first);
  core.reset();
  assert.deepEqual(core.animalsPacked(), []);
  core.stepAssist(cruise);
  core.takeEvents();
  assert.deepEqual(core.animalsPacked(), first);
  // (without people, no animals)
  const bare = createDriveCore(sliceText, { traffic: true });
  bare.stepAssist(cruise);
  assert.deepEqual(bare.animalsPacked(), []);
});

test('the trot\'s weights are the view\'s: the two keys either side of the phase, by how near, at the dog\'s weight', () => {
  assert.deepEqual(dogWeights(0, 1), [1, 0, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual(dogWeights(0.0625, 1), [0.5, 0.5, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual(dogWeights(0.9375, 0.5), [0.25, 0, 0, 0, 0, 0, 0, 0.25]);
  assert.deepEqual(dogWeights(0.5, 0), [0, 0, 0, 0, 0, 0, 0, 0]);
  assert.equal(DOG_VIEW.keys, 8);
  assert.equal(PIGEON_VIEW.farM, Number(VIEW.reach[2]));
});

test('the scene\'s animals are the game\'s shapes as the view merges them, and its keys mixed by the view\'s weights are what the shader draws', async () => {
  const scene = JSON.parse(readFileSync(new URL('../FogCityVision/Resources/Scene/embarcadero/scene.json', import.meta.url), 'utf8'));
  // (the scene's files are made where the app is built, not committed: the exporter's own, which scene.json records)
  const exported = await exportAnimals(), view = exported.view;
  assert.deepEqual(scene.animals, view, 'scene.json has the animals as the exporter makes them');
  assert.equal(scene.files[view.file], createHash('sha256').update(exported.file).digest('hex'), 'and their file');
  const file = readFCMesh(exported.file);
  const game = await gameAnimals();
  const nodes = new Map(file.header.nodes.map((n) => [n.name, { parts: n.parts.map((p) => file.part(p)) }]));
  const node = (name) => nodes.get(name);
  for (const [kind, shape] of [['dog', view.dog], ['pigeon', view.pigeon]]) {
    const g = game[kind].geometry, pos = g.attributes.position, keys = g.morphAttributes.position ?? [];
    assert.equal(shape.keys.length, keys.length);
    assert.equal(shape.triangles, pos.count / 3);
    const stand = node(shape.stand);
    assert.deepEqual(stand.parts.map((p) => p.positions.length / 3), shape.vertices);
    // (every corner of the game's merged shape is a corner of the file's, in its part, in order; at
    // each of a few weightings, the game's shader's position is the file's mix of its keys)
    const tint = g.attributes.tint;
    const weightings = kind === 'dog' ? [[0.3, 0.7], [0.9375, 1], [0.5, 0.4]] : [[1, 1]];
    // (the file's indices list the game's corners in its order, part by part)
    const seen = stand.parts.map(() => 0);
    for (let i = 0; i < pos.count; i++) {
      const part = kind === 'dog' ? (tint.getX(i) > 0.5 ? 0 : 1) : 0;
      const v = stand.parts[part].indices[seen[part]++];
      if (i % 11) continue;
      const base = [0, 1, 2].map((k) => stand.parts[part].positions[v * 3 + k]);
      assert.ok(Math.abs(base[0] - pos.getX(i)) < 1e-6 && Math.abs(base[1] - pos.getY(i)) < 1e-6 && Math.abs(base[2] - pos.getZ(i)) < 1e-6, `${kind} corner ${i}`);
      for (const [phase, weight] of weightings) {
        const w = kind === 'dog' ? dogWeights(phase, weight) : [weight];
        // (three's morphed position: the standing one plus each key's offset at its weight)
        const want = [pos.getX(i), pos.getY(i), pos.getZ(i)].map((p, k) => p + keys.reduce((sum, key, j) => sum + w[j] * key.array[i * 3 + k], 0));
        const got = base.map((b, k) => b + shape.keys.reduce((sum, name, j) => sum + w[j] * (node(name).parts[part].positions[v * 3 + k] - b), 0));
        for (let k = 0; k < 3; k++) assert.ok(Math.abs(got[k] - want[k]) < 1e-5, `${kind} corner ${i} at ${phase}, ${weight}`);
      }
    }
    assert.deepEqual(seen, stand.parts.map((p) => p.indices.length));
    assert.equal(stand.parts.length, kind === 'dog' ? 2 : 1);
  }
  assert.deepEqual(view.dog.coatTints, game.dog.coatTints.map((hex) => `#${hex}`));
  assert.equal(view.dog.roughness, 0.85);
  assert.equal(view.pigeon.roughness, 0.7);
  assert.equal(view.dog.strideM, DOG_VIEW.strideM);
});

test('through the bridge, the bundle poses the animals with the module\'s numbers', () => {
  const context = vm.createContext(Object.create(null));
  vm.runInContext(readFileSync(BUNDLE_FILE, 'utf8'), context, { filename: 'DriveCore.js' });
  Object.assign(context, { sliceText, recordText });
  const bridge = vm.runInContext('FogCityDriveCore.createBridge(sliceText, { traffic: true })', context);
  bridge.populate(context.recordText);
  const mine = makeCore();
  const modes = vm.runInContext('FogCityDriveCore.MODES', context);
  assert.deepEqual(Array.from(bridge.animalPoses()), mine.animalsPacked());
  for (let t = 0; t < 3600; t++) {
    bridge.tick(modes.assist, cruise.cruise, 0, 0, 0, 0);
    bridge.events();
    mine.stepAssist(cruise);
    mine.takeEvents();
    if (t % 10 === 0) assert.deepEqual(Array.from(bridge.animalPoses()), mine.animalsPacked(), `tick ${t}`);
  }
});
