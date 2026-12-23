// The Bay's boats and the catamaran at the Ferry Building's float. The drive core runs the game's
// own lanes (bay-water/lanes.mjs) and the pose lines of its views (bay-water/boats.js update,
// ferries/index.js update) on the page's clock; this file holds every boat it poses to the game's
// own views, built in Node as they stand (three.js, never drawn): the same model matrix, call for
// call, for the cab wherever it drives. And the scene's shapes to the game's own models.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import vm from 'node:vm';
import * as T from 'three';
import { createDriveCore, BOAT_ROW, BOATS_EYE_M, DOCKED_LANE, BOATS_VIEW } from '../core/drive-core.mjs';
import { SLICE_FILE } from '../tools/export-slice.mjs';
import { BUNDLE_FILE } from '../tools/build-core.mjs';
import { exportBoats } from '../tools/export-scene.mjs';
import { gameBoats } from '../tools/game-boats.mjs';
import { readFCMesh } from '../tools/fcmesh.mjs';
import { createBoats } from '../../waterfront/bay-water/boats.js';
import { createFerries } from '../../waterfront/ferries/index.js';
import { LANES } from '../../waterfront/bay-water/lanes.mjs';
import { DT } from '../../src/sim/contract.ts';

const sliceText = readFileSync(SLICE_FILE('embarcadero'), 'utf8');
const W = BOAT_ROW.length;
const rowsOf = (packed) => {
  const out = [];
  for (let i = 0; i < packed.length; i += W) out.push(Object.fromEntries(BOAT_ROW.map((k, j) => [k, packed[i + j]])));
  return out;
};
// (each lane's boat is the i-th instance of its kind's mesh, in LANES order)
const slot = LANES.map((lane, i) => LANES.slice(0, i).filter((l) => l.kind === lane.kind).length);

/** The game's views, made as main.js and the bay's water make them. */
function gameViews() {
  const view = createBoats(), scene = new T.Scene(), ferries = createFerries(scene);
  const [downtown, cove] = scene.children;
  return { view, scene, ferries, downtown, cove };
}

/** A row's model matrix, as three composes the view's position, Euler ('YXZ') and scale. */
function composed(r) {
  const q = new T.Quaternion().setFromEuler(new T.Euler(r.ex, r.ey, r.ez, 'YXZ'));
  return new T.Matrix4().compose(new T.Vector3(r.x, r.y, r.z), q, new T.Vector3(r.scale, r.scale, r.scale)).elements;
}

test('every boat is where the game\'s views have it, call for call, through a drive and a new one', () => {
  const core = createDriveCore(sliceText);
  const game = gameViews();
  const m = new T.Matrix4(), sails = new T.Matrix4();
  let call = 0, checked = 0, docked = 0, tacks = new Set(), grown = 0, turning = 0;
  const check = (car) => {
    const t = call * DT, eye = { x: car.x, y: car.y + BOATS_EYE_M, z: car.z };
    // (main.js: the bay's water poses its boats with the camera's place; the float's catamaran with the scenery's viewer and `seconds`)
    const states = game.view.update(t, 0, eye);
    game.ferries.update(car, t);
    game.scene.updateMatrixWorld(true);
    const rows = rowsOf(core.boatsPacked());
    const lanes = rows.filter((r) => r.lane !== DOCKED_LANE);
    assert.deepEqual(lanes.map((r) => r.lane), LANES.map((_, i) => i), 'every lane\'s boat, always (boats.js draws them all)');
    for (const r of lanes) {
      const lane = LANES[r.lane];
      game.view.meshes[lane.kind].getMatrixAt(slot[r.lane], m);
      // (the instance matrices are float32)
      assert.deepEqual([...m.elements], [...new Float32Array(composed(r))], `call ${call}: ${lane.id}`);
      if (lane.kind === 'sail') {
        tacks.add(r.tack);
        game.view.meshes.sailsPort.getMatrixAt(slot[r.lane], sails);
        assert.equal(sails.elements[0] !== 0, r.tack > 0, `call ${call}: ${lane.id}'s sails to port`);
        game.view.meshes.sailsStarboard.getMatrixAt(slot[r.lane], sails);
        assert.equal(sails.elements[0] !== 0, r.tack < 0, `call ${call}: ${lane.id}'s sails to starboard`);
      } else assert.equal(r.tack, 0);
      if (r.scale > 1) grown++;
      // (the speed the bay's water draws the wake by: bay-water/index.js wakesFrom `B[n].set(s.length, s.speed, s.beam, s.wake)`)
      const state = states[r.lane];
      assert.equal(state.id, lane.id);
      assert.equal(r.speed, state.speed, `call ${call}: ${lane.id}'s speed`);
      if (r.speed < lane.speed) turning++;
    }
    const float = rows.find((r) => r.lane === DOCKED_LANE);
    assert.equal(Boolean(float), game.downtown.visible, `call ${call}: the float's catamaran in sight`);
    if (float) {
      docked++;
      const want = game.downtown.matrixWorld.elements, got = composed(float);
      got.forEach((v, k) => assert.ok(Math.abs(v - want[k]) < 1e-12, `call ${call}: the catamaran at its float (${k}: ${v} vs ${want[k]})`));
      // (lying still: bay-water/index.js leaves out a catamaran slower than 0.4 m/s, so it draws no wake)
      assert.equal(float.speed, 0);
    }
    // (the second catamaran, off Mission Bay, the drive never sees)
    assert.equal(game.cove.visible, false, `call ${call}: the Giants Promenade catamaran out of sight`);
    checked++;
  };
  check(core.car);
  // a minute's guided drive from the start, then a new drive (the page's clock goes on), then the
  // assisted drive to the finish at Marina Boulevard, looked at every 7th call
  for (let i = 0; i < 3600; i++) {
    const car = { ...core.car };
    core.stepAssist({ cruise: 13 });
    call++;
    if (i % 7 === 0) check(car);
  }
  core.reset();
  check(core.car);
  let last;
  for (let i = 0; i < 60 * 600; i++) {
    const car = { ...core.car };
    last = core.stepAssist({ cruise: 13 });
    call++;
    if (i % 7 === 0) check(car);
    if (last.finished && Math.abs(last.speed) < 0.05) break;
  }
  assert.equal(last.finished, 1, 'the assisted drive reached the line');
  assert.ok(checked > 1000, `${checked} calls checked`);
  assert.ok(docked > 100 && docked < checked, `the float's catamaran in sight on ${docked} of them, not from the Marina`);
  assert.deepEqual([...tacks].sort(), [-1, 1], 'sloops on both tacks');
  assert.ok(grown > 0, 'far sloops and launches grown as the view grows them');
  assert.ok(turning > 0, 'a boat turning at its lane\'s end, slower');
});

test('a boat\'s row: the lane, its kind, and the clock that a new drive does not set back', () => {
  const core = createDriveCore(sliceText);
  const first = rowsOf(core.boatsPacked());
  assert.equal(first.length, LANES.length + 1, 'the lanes\' boats and the float\'s catamaran, from the start (156 m off)');
  const kinds = { ferry: 0, ship: 1, sail: 2, motor: 3 };
  first.slice(0, LANES.length).forEach((r, i) => assert.deepEqual([r.lane, r.kind], [i, kinds[LANES[i].kind]]));
  assert.deepEqual(first.at(-1), { kind: 0, lane: DOCKED_LANE, x: 182, y: 0.1, z: 29, ex: 0, ey: -0.92, ez: 0, scale: 1, tack: 0, speed: 0 }, 'at t = 0');
  assert.equal(BOATS_VIEW.dockedM, 1750);
  for (let i = 0; i < 120; i++) core.step({ throttle: 0, steer: 0 });
  const later = rowsOf(core.boatsPacked());
  core.reset();
  const again = rowsOf(core.boatsPacked());
  assert.deepEqual(again, later, 'a new drive finds the boats where they were');
  core.step({ throttle: 0, steer: 0 });
  assert.notDeepEqual(rowsOf(core.boatsPacked()), later, 'and they sail on');
  assert.deepEqual(rowsOf(createDriveCore(sliceText).boatsPacked()), first, 'a new core starts the page\'s clock again');
});

test('the scene\'s boats are the game\'s own shapes in their views\' finishes', () => {
  const scene = JSON.parse(readFileSync(new URL('../FogCityVision/Resources/Scene/embarcadero/scene.json', import.meta.url), 'utf8'));
  const made = exportBoats();
  assert.deepEqual(scene.boats, made.view);
  assert.equal(scene.files[made.view.file], createHash('sha256').update(made.file).digest('hex'));
  const file = readFCMesh(made.file), game = gameBoats();
  for (const { name, geometry, finish } of game.meshes) {
    const node = file.header.nodes.find((n) => n.name === name);
    assert.ok(node, name);
    const part = file.part(node.parts[0]);
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    const pos = g.attributes.position;
    assert.equal(part.indices.length, pos.count, `${name}: every corner of every triangle`);
    for (let i = 0; i < pos.count; i += 3) {
      const v = part.indices[i];
      for (let k = 0; k < 3; k++) assert.ok(Math.abs(part.positions[v * 3 + k] - pos.getComponent(i, k)) < 1e-6, `${name} corner ${i}`);
    }
    const material = file.header.materials[node.parts[0].material];
    assert.deepEqual([material.roughness, material.metallic, material.doubleSided], [finish.roughness, finish.metalness, finish.doubleSided], name);
    assert.equal(made.view.meshes[name].triangles, pos.count / 3);
  }
  assert.deepEqual(made.view.kinds, { 0: 'ferry', 1: 'ship', 2: 'sail', 3: 'motor' });
  assert.equal(made.view.docked, DOCKED_LANE);
  assert.ok(made.view.colours > 20 && made.view.colours <= 64, `${made.view.colours} colours`);
});

test('the bundle poses the boats in a bare JavaScript context exactly as the core module', () => {
  const context = vm.createContext(Object.create(null));
  vm.runInContext(readFileSync(BUNDLE_FILE, 'utf8'), context, { filename: 'DriveCore.js' });
  context.sliceText = sliceText;
  const bridge = vm.runInContext('FogCityDriveCore.createBridge(sliceText)', context);
  const module = createDriveCore(sliceText);
  for (let t = 0; t < 1200; t++) {
    bridge.tick(3, t < 300 ? 0.5 : 0, 0, 0, 0, 0);
    module.step({ throttle: t < 300 ? 0.5 : 0, steer: 0 });
    if (t % 10 === 0) assert.deepEqual(Array.from(bridge.boatPoses()), module.boatsPacked(), `call ${t}`);
  }
});
