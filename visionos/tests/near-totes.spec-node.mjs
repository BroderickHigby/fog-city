// The canvas totes the web game hangs from shoppers' hands (waterfront/promenade/market-bags.js
// createMarketBags, which view.js calls for each near body whose person carries one, after the
// head's glance: `if(w.tote)bags.add(w,humans.rootOf(rigId));`): the middle of the straps at the
// fingers of the hand on the person's side, the bag turned with the body and canted out from the
// swinging thigh, a little bigger or smaller and one of five colours by the id; none on a jogger
// and none in a tumble (view.js `continue`s before it). Who carries one is the crowd's own
// (crowd.mjs: every third plaza walker, every thirteenth on the wharf and by the Ferry Building;
// ferry-shoppers.mjs, lagoon-walk.js, the shop's visitor, a fare's rider who was one). The drive
// core says who carries a tote among the near bodies (core/near-bodies.mjs totesPacked); the app
// hangs it from the hand it poses (FogCityDriveKit NearTotes.swift; tools/near-pose.mjs nearTote
// is the same in JavaScript) and draws the game's own sewn bag (export-scene.mjs: totes.fcm).
// Here: the bag is the game's own on the game's own bodies along a drive; the stand-ins name the
// same carriers as the game's bodies; the bundle tells it as the module does, and a carrier the
// cab knocks over has no bag while they tumble and their bag again once they are up.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import vm from 'node:vm';
import { Group, Color, Object3D } from 'three';
import { createDriveCore } from '../core/drive-core.mjs';
import { NEAR_ROW, NEAR_PLAY } from '../core/near-bodies.mjs';
import { gameNearBodies, gameNearMaker, nearCore, readNearClips, NEAR_CLIPS_FILE } from '../tools/game-near-bodies.mjs';
import { nearPoser, shoesOf, nearPose, nearTote, TOTE_COLOURS } from '../tools/near-pose.mjs';
import { readSkin } from '../tools/fcskin.mjs';
import { SLICE_FILE } from '../tools/export-slice.mjs';
import { PEOPLE_FILE } from '../tools/export-people.mjs';
import { BUNDLE_FILE } from '../tools/build-core.mjs';
import { createMarketBags } from '../../waterfront/promenade/market-bags.js';
import { knockOver } from '../../waterfront/promenade/tumble.mjs';

const dir = new URL('../FogCityVision/Resources/Scene/embarcadero/', import.meta.url);
const scene = JSON.parse(readFileSync(new URL('scene.json', dir), 'utf8'));
const onDisk = existsSync(new URL(NEAR_CLIPS_FILE, dir)) && scene.nearBodies && scene.nearBodies.bodies.every((b) => existsSync(new URL(b.skin, dir)));
const skip = onDisk ? false : 'the scene is not exported (node visionos/tools/export-scene.mjs)';
const sliceText = readFileSync(SLICE_FILE('embarcadero'), 'utf8'), peopleText = readFileSync(PEOPLE_FILE('embarcadero'), 'utf8');
const cruise = { cruise: 13.41, gas: 0, brake: 0, lane: 0, boost: 0 };
const near = await gameNearBodies();
const record = nearCore(near);

/** A body's rows from a packed list (NEAR_ROW, then NEAR_PLAY each). */
function rowsOf(packed) {
  const out = [];
  for (let i = 0; i < packed.length;) {
    const n = packed[i + NEAR_ROW.length - 1], row = Array.from(packed.slice(i, i + NEAR_ROW.length + n * NEAR_PLAY.length));
    out.push(row);
    i += row.length;
  }
  return out;
}
/**
 * Whom view.js hands market-bags.js among the near bodies drawn, in its order: one whose person
 * carries a tote, not a jogger (a runner body, `humans.rootOf` has none), not in a tumble (view.js
 * `continue`s before the bag); the run club's runners are none of the crowd's.
 */
const bagged = (core, rows) => rows.map((row) => core.crowd.people.find((p) => p.id === row[0]))
  .filter((w) => w && w.tote && !w.jog && !w.fall?.points).map((w) => w.id);

test('market-bags.js hangs its totes as the spec does: its five colours, and each bag\'s size by the id', () => {
  // (the game's own bags on a bare root with both hands' grips: what each id gets, read off its instances)
  const group = new Group(), bags = createMarketBags(group, 10), mesh = group.children[0], root = new Object3D();
  for (const side of ['L', 'R']) { const grip = new Object3D(); grip.name = `Bip01_${side}_Finger21`; grip.position.set(side === 'L' ? 0.2 : -0.2, 0.8, 0); root.add(grip); }
  bags.begin();
  for (let id = 0; id < 10; id++) bags.add({ id }, root);
  bags.end();
  assert.equal(mesh.count, 10);
  const colour = new Color();
  for (let id = 0; id < 10; id++) {
    mesh.getColorAt(id, colour);
    const want = new Color().set(TOTE_COLOURS[id % TOTE_COLOURS.length]);
    assert.ok(Math.abs(colour.r - want.r) + Math.abs(colour.g - want.g) + Math.abs(colour.b - want.b) < 1e-7, `id ${id}: its colour`);
    const e = mesh.instanceMatrix.array.subarray(id * 16, id * 16 + 16);
    assert.ok(Math.abs(Math.hypot(e[0], e[1], e[2]) - (0.93 + (id % 5) * 0.025)) < 1e-6, `id ${id}: its size`);
  }
});

test('the tote on a near body is the game\'s own market-bags.js on the game\'s own bodies along the drive from the Ferry Building', { skip, timeout: 900_000 }, () => {
  const poser = nearPoser(readNearClips(readFileSync(new URL(NEAR_CLIPS_FILE, dir))));
  const skins = scene.nearBodies.bodies.map((b) => readSkin(readFileSync(new URL(b.skin, dir))));
  const shoes = skins.map(shoesOf);
  const core = createDriveCore(sliceText, { traffic: true, nearBodies: record, nearGame: gameNearMaker(near) });
  core.populate(peopleText);
  const group = new Group(), bags = createMarketBags(group, 64), mesh = group.children[0], colour = new Color();
  let compared = 0, worst = 0, left = 0, right = 0, ticks = 0;
  const carriers = new Set();
  for (let tick = 0; tick < 1800; tick++) {
    core.stepAssist(cruise); core.takeEvents();
    const rows = rowsOf(core.nearPacked()), totes = Array.from(core.nearTotesPacked());
    assert.deepEqual(totes, bagged(core, rows), `tick ${tick}: the carriers among the near bodies, in view.js's order`);
    if (!totes.length) continue;
    ticks++;
    // (the game's: its bags on its own bodies as the core posed them, after the glance, as view.js calls them)
    bags.begin();
    for (const id of totes) bags.add(core.crowd.people.find((p) => p.id === id), core.nearBodies.bodyOf(id).root);
    bags.end();
    assert.equal(mesh.count, totes.length, `tick ${tick}: a bag each`);
    for (const [k, id] of totes.entries()) {
      const row = rows.find((r) => r[0] === id), b = row[1];
      const pose = nearPose(poser, skins[b], shoes[b], row);
      const tote = nearTote(poser.header, poser.header.bodies[b], pose, row);
      assert.ok(tote, `tick ${tick}: ${id}'s body has the hand market-bags.js holds`);
      const theirs = mesh.instanceMatrix.array.subarray(k * 16, k * 16 + 16);
      for (let i = 0; i < 16; i++) worst = Math.max(worst, Math.abs(tote.matrix[i] - theirs[i]));
      // (three.js keeps its instance colours in float32)
      mesh.getColorAt(k, colour);
      const want = new Color().set(TOTE_COLOURS[tote.colour]);
      assert.ok(Math.abs(colour.r - want.r) + Math.abs(colour.g - want.g) + Math.abs(colour.b - want.b) < 1e-6, `tick ${tick}: ${id}'s colour`);
      if (tote.cant > 0) right++; else if (tote.cant < 0) left++;
      carriers.add(id);
      compared++;
    }
  }
  console.log(`# market totes: ${compared} bags over ${ticks} ticks on ${carriers.size} people (${left} canted one way, ${right} the other): worst ${worst.toExponential(1)} (the bag's matrix)`);
  assert.ok(carriers.size >= 4 && compared > 500, 'carriers along the drive');
  assert.ok(left > 0 && right > 0, 'bags on both sides');
  // (three.js's instance matrices are float32: a few millimetres' worth of the world's thousands of metres at most)
  assert.ok(worst < 5e-4, 'the bag where the game hangs it');
});

test('the stand-ins name the same carriers as the game\'s own bodies', { timeout: 900_000 }, () => {
  const mine = createDriveCore(sliceText, { traffic: true, nearBodies: record });
  const theirs = createDriveCore(sliceText, { traffic: true, nearBodies: record, nearGame: gameNearMaker(near) });
  mine.populate(peopleText); theirs.populate(peopleText);
  let carried = 0;
  for (let tick = 0; tick < 1500; tick++) {
    mine.stepAssist(cruise); theirs.stepAssist(cruise); mine.takeEvents(); theirs.takeEvents();
    const a = Array.from(mine.nearTotesPacked());
    assert.deepEqual(a, Array.from(theirs.nearTotesPacked()), `tick ${tick}: the carriers`);
    assert.deepEqual(a, bagged(mine, rowsOf(mine.nearPacked())), `tick ${tick}: as view.js hands them`);
    carried += a.length;
  }
  console.log(`# market totes: ${carried} bags handed over in 1500 ticks, the stand-ins as the game's bodies`);
  assert.ok(carried > 500);
});

test('the bundle tells who carries a tote as the module does, and a carrier the cab knocks over has no bag while they tumble and their bag again once up', { timeout: 900_000 }, () => {
  const module = createDriveCore(sliceText);
  module.populate(peopleText);
  assert.ok(module.nearPeople(record) > 0);
  const context = vm.createContext(Object.create(null));
  vm.runInContext(readFileSync(BUNDLE_FILE, 'utf8'), context, { filename: 'DriveCore.js' });
  context.sliceText = sliceText;
  const bridge = vm.runInContext('FogCityDriveCore.createBridge(sliceText)', context);
  bridge.populate(peopleText);
  assert.ok(bridge.nearPeople(JSON.stringify(record)) > 0);
  const both = (fn) => { fn(module); fn(bridge.core); };
  let compared = 0, w = null;
  for (let t = 0; t < 600 && !w; t++) {
    both((c) => c.step({ throttle: 0, steer: 0 }));
    if (t % 10 === 0) { assert.deepEqual(Array.from(bridge.nearTotes()), Array.from(module.nearTotesPacked()), `tick ${t}: the bundle's carriers`); compared++; }
    // (a carrier on their feet near the cab, one the crowd's tumble takes: crowd.mjs stepPerson leaves out one walking a dog)
    const car = module.car;
    if (t >= 30) w = Array.from(module.nearTotesPacked()).map((id) => module.crowd.people.find((p) => p.id === id))
      .filter((p) => p && !p.fall && !p.dog && !module.crowd.taken?.(p.id) && Math.hypot(p.x - car.x, p.z - car.z) < 40)
      .sort((a, b) => Math.hypot(a.x - car.x, a.z - car.z) - Math.hypot(b.x - car.x, b.z - car.z))[0] ?? null;
  }
  assert.ok(w, 'a carrier near the cab');
  const id = w.id;
  for (const c of [module, bridge.core]) { const p = c.crowd.people.find((q) => q.id === id); knockOver(p, { x: p.x - Math.sin(p.heading) * 2.4, z: p.z + Math.cos(p.heading) * 2.4, heading: p.heading, speed: 9 }, p.y ?? c.crowd.surface(p.x, p.z, p.base ?? 0)); }
  let down = 0, back = -1;
  for (let t = 0; t < 60 * 30 && back < 0; t++) {
    both((c) => c.step({ throttle: 0, steer: 0, brake: 1 }));
    const totes = Array.from(module.nearTotesPacked());
    if (t % 10 === 0) { assert.deepEqual(Array.from(bridge.nearTotes()), totes, `tick ${t}: the bundle's carriers`); compared++; }
    const person = module.crowd.people.find((p) => p.id === id), drawn = rowsOf(module.nearPacked()).some((r) => r[0] === id);
    if (person.fall?.points) { down++; assert.ok(!totes.includes(id), `tick ${t}: no bag in the tumble`); }
    else if (down && drawn && totes.includes(id)) back = t;
  }
  console.log(`# a carrier knocked over: ${id} ${down} ticks in the tumble without the bag, carrying it again on tick ${back} (${compared} ticks compared with the bundle)`);
  assert.ok(down > 120, 'through the tumble');
  assert.ok(back > 0, 'their bag again once up');
});
