// The race's nearest fans in the game's skinned crowd bodies (waterfront/park-life/near-bodies.js
// createNearBodies, as the race's view fans-view.js createFans draws them) against the game's own module:
//  - each fan wears the crowd file fans-view.js member deals them (near-bodies.js outfitOf of member);
//  - through a race, every tick the core gives bodies to the fans the game's own near.choose gives
//    them among the same fans (the nearest within 32 m, 14 at most), with solvePose's mouth and the
//    pose's switches;
//  - each fan, posed in their body by tools/near-pose.mjs nearFigure (what the kit's CrowdBodyPose
//    copies line for line), has every bone where the game's own pose() puts it, with the lift
//    draw() returns, through a race and in poses no fan takes (toes pointed, down, not upright);
//  - the scene's heights are the ones near-bodies.js measures;
//  - through the bridge, the bundle's numbers are the module's.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import vm from 'node:vm';
import { createDriveCore } from '../core/drive-core.mjs';
import { restoreFans, fanOutfit, fanRole, FAN_VIEW, FAN_ROW, FAN_BODY_ROW, FAN_BODY_FLAGS } from '../core/fans.mjs';
import { FANS_FILE, member } from '../tools/export-fans.mjs';
import { gameNearBodies, nearCore, writeNearClips, readNearClips } from '../tools/game-near-bodies.mjs';
import { withGameFigureBodies, gameFigureHeights } from '../tools/game-figure-bodies.mjs';
import { nearPoser, figureActor, nearFigure, shoesOf } from '../tools/near-pose.mjs';
import { readSkin } from '../tools/fcskin.mjs';
import { SLICE_FILE } from '../tools/export-slice.mjs';
import { BUNDLE_FILE } from '../tools/build-core.mjs';
import { outfitOf } from '../../waterfront/park-life/near-bodies.js';
import { CROWD_FILES } from '../../src/render/crowd-humans.ts';

const json = readFileSync(SLICE_FILE('embarcadero'), 'utf8');
const recordText = readFileSync(FANS_FILE('embarcadero'), 'utf8');
const sceneryText = readFileSync(new URL('../FogCityVision/Resources/Scenery/embarcadero/scenery.json', import.meta.url), 'utf8');
const dir = new URL('../FogCityVision/Resources/Scene/embarcadero/', import.meta.url);
const scene = JSON.parse(readFileSync(new URL('scene.json', dir), 'utf8'));
const onDisk = scene.nearBodies && scene.nearBodies.bodies.every((b) => existsSync(new URL(b.skin, dir)));
const skip = onDisk ? false : 'the scene is not exported (node visionos/tools/export-scene.mjs)';
const near = await gameNearBodies();
const nearRecord = nearCore(near);
const poser = nearPoser(readNearClips(writeNearClips(near)));
const files = [...nearRecord.bodies, ...(nearRecord.runners ?? []), ...(nearRecord.visitors ?? [])].map((b) => b.file);
const heights = await gameFigureHeights();

/** The game's member of a fan, as fans-view.js makes it (export-fans.mjs copies it word for word). */
const memberOf = (f) => member({ action: f.action, seed: f.seed, slot: f.slot });

test('each fan wears the crowd body fans-view.js deals them', () => {
  const { fans } = restoreFans(recordText);
  const worn = new Map();
  for (const f of fans) {
    const m = memberOf(f);
    assert.equal(fanOutfit(f), outfitOf(m), `fan ${f.slot}`);
    assert.equal(fanRole(f), m.role, `fan ${f.slot}`);
    worn.set(fanOutfit(f), (worn.get(fanOutfit(f)) ?? 0) + 1);
    // (every crowd file is one of the near bodies)
    assert.ok(files.includes(fanOutfit(f)), fanOutfit(f));
  }
  assert.equal(worn.size, CROWD_FILES.length, 'the cast wears every one of the crowd\'s files');
});

test('the scene\'s bodies carry the heights near-bodies.js measures', { skip: scene.nearBodies?.bodies.some((b) => b.height) ? false : 'the scene is not exported with heights (node visionos/tools/export-scene.mjs)' }, () => {
  for (const [i, b] of scene.nearBodies.bodies.entries()) {
    const height = heights.get(files[i]);
    if (height === undefined) assert.equal(b.height, undefined, b.file);
    else assert.equal(b.height, height, b.file);
  }
});

/**
 * A fan in their body both ways: the game's own pose() (poseOf, the plain body: a print's fitted
 * clothes are not the headset's) and nearFigure. Returns the worst bone apart (m) and the lifts.
 */
function bothWays(poseOf, nb, skins, f, m, pose, j, { upright, ground, pointL, pointR }) {
  const b = files.indexOf(outfitOf(m)), header = poser.header, body = header.bodies[b];
  const e = { m: { ...m, look: null }, wx: f.wx, wy: f.wy, wz: f.wz, wh: f.wh, dist: 1, pose };
  const game = poseOf(nb, e, j);
  const creation = poser.pose(b, []);
  const actor = figureActor(header, body, creation);
  const out = nearFigure(header, body, actor, creation, { x: f.wx, y: f.wy, z: f.wz, heading: f.wh, H: m.d.H, height: heights.get(files[b]), joints: j, upright, ground, pointL, pointR },
    { skin: skins[b], shoes: shoesOf(skins[b]) });
  let worst = 0, bones = 0;
  body.skeleton.forEach((g, i) => {
    const gm = game.bones.get(header.bones[g]);
    if (!gm) return;
    bones++;
    worst = Math.max(worst, Math.hypot(gm[12] - out.world[i * 16 + 12], gm[13] - out.world[i * 16 + 13], gm[14] - out.world[i * 16 + 14]));
  });
  assert.equal(bones, body.skeleton.length);
  return { worst, lift: [game.lift, out.lift] };
}

test('through a race, the core gives bodies to the fans near.choose gives them, each posed in it as the game\'s own pose() poses them', { skip, timeout: 1_800_000 }, async () => {
  const skins = scene.nearBodies.bodies.map((b) => readSkin(readFileSync(new URL(b.skin, dir))));
  const core = createDriveCore(json);
  core.furnish(sceneryText);
  core.cheer(recordText);
  assert.equal(core.nearPeople(nearRecord), nearRecord.bodies.length);
  core.startRace({ rivals: 3, seed: 7 });
  await withGameFigureBodies(async ({ make, settle, poseOf, module }) => {
    const chooser = make(FAN_VIEW.full.bodies, { shoeContact: true }), posing = make(1, { shoeContact: true });
    // (every crowd file loaded first: the view's choose takes one only in a ready outfit, and the headset has them all)
    await settle(chooser, CROWD_FILES.map((_, i) => ({ kind: 'adult', role: 'visitor', seed: 8 * i, d: null })));
    const members = new Map();
    let ticks = 0, chosen = 0, posed = 0, worst = 0, worstLift = 0, lifted = 0, mouths = 0, prints = 0;
    const kept = [];
    for (let t = 0; t < 60 * 150; t++) {
      const frame = core.stepRaceDriver({ boost: true });
      core.takeEvents();
      const car = { x: frame.x, y: frame.y, z: frame.z };
      if (!core.race.cheering(car) || t % 7) continue;
      const solved = new Map();
      const rows = core.fans.packed(car, undefined, { every: true, joints: (f, j) => solved.set(f.slot, { f, j }) });
      const drawn = [];
      for (let i = 0; i < rows.length / FAN_ROW; i++) drawn.push(solved.get(rows[i * FAN_ROW]));
      const bodies = core.fans.bodies();
      // (the view's choice among the same fans, nearest first: fans-view.js `near.choose(visible.filter(f => f.distance < 32))`)
      const list = drawn.filter(({ f }) => f.distance < FAN_VIEW.full.skinned).map(({ f }) => {
        if (!members.has(f.slot)) members.set(f.slot, memberOf(f));
        return { m: members.get(f.slot), dist: f.distance, slot: f.slot };
      });
      chooser.begin();
      const theirs = [...chooser.choose(list)].map((e) => e.slot);
      chooser.end(0);
      const ours = [];
      for (let k = 0; k < bodies.length; k += FAN_BODY_ROW.length) ours.push(bodies[k]);
      assert.deepEqual(ours, theirs, `tick ${t}`);
      ticks++;
      chosen += ours.length;
      for (let k = 0; k < bodies.length; k += FAN_BODY_ROW.length) {
        const [slot, b, mouth, flags] = bodies.slice(k, k + FAN_BODY_ROW.length);
        const { f, j } = solved.get(slot), m = members.get(slot);
        assert.equal(b, files.indexOf(module.outfitOf(m)), `tick ${t}: fan ${slot}'s body`);
        assert.equal(mouth, j.mouth);
        const upright = (m.role === 'dancer' || m.role === 'visitor') && !f.pose.ground;
        assert.equal(flags, (upright ? FAN_BODY_FLAGS.upright : 0) | (f.pose.pointL ? FAN_BODY_FLAGS.pointL : 0) | (f.pose.pointR ? FAN_BODY_FLAGS.pointR : 0)
          | (f.pose.ground ? FAN_BODY_FLAGS.ground : 0) | (m.look?.print ? FAN_BODY_FLAGS.print : 0), `tick ${t}: fan ${slot}'s switches`);
        if (mouth > 0.01) mouths++;
        if (flags & FAN_BODY_FLAGS.print) prints++;
        // (posed in it both ways, a few a tick)
        if ((slot + t) % 3) continue;
        const got = bothWays(poseOf, posing, skins, f, m, f.pose, j, { upright, ground: Boolean(f.pose.ground), pointL: Boolean(f.pose.pointL), pointR: Boolean(f.pose.pointR) });
        worst = Math.max(worst, got.worst);
        worstLift = Math.max(worstLift, Math.abs(got.lift[0] - got.lift[1]));
        if (got.lift[0] > 0) lifted++;
        posed++;
        if (kept.length < 40 && posed % 11 === 0) kept.push({ f: { ...f }, m, pose: { ...f.pose }, j });
      }
    }
    // (poses no fan takes: toes pointed, down, not upright, the jaw open)
    let other = 0;
    for (const { f, m, pose, j } of kept) {
      for (const [change, switches] of [
        [{ pose: { ...pose, pointL: 0.8 }, m }, { upright: true, ground: false, pointL: true, pointR: false }],
        [{ pose: { ...pose, pointR: 0.4 }, m }, { upright: true, ground: false, pointL: false, pointR: true }],
        [{ pose: { ...pose, ground: true }, m }, { upright: false, ground: true, pointL: false, pointR: false }],
        [{ pose, m: { ...m, role: 'runner' } }, { upright: false, ground: false, pointL: false, pointR: false }],
        [{ pose, m, j: { ...j, mouth: 0.9 } }, { upright: true, ground: false, pointL: false, pointR: false }],
      ]) {
        const got = bothWays(poseOf, posing, skins, f, change.m, change.pose, change.j ?? j, switches);
        worst = Math.max(worst, got.worst);
        worstLift = Math.max(worstLift, Math.abs(got.lift[0] - got.lift[1]));
        other++;
      }
    }
    process.stdout.write(`fan bodies: ${ticks} ticks, ${(chosen / ticks).toFixed(1)} bodies a tick, ${mouths} open mouths, ${prints} in prints; ${posed} posed in the race and ${other} otherwise, worst bone ${worst.toExponential(2)} m, worst lift ${worstLift.toExponential(2)} m, ${lifted} lifted\n`);
    assert.ok(ticks > 500 && chosen / ticks > 8, 'the nearest fans wear bodies through the race');
    assert.ok(mouths > 100, 'cheering fans open their mouths');
    assert.ok(posed > 1000 && other === kept.length * 5 && kept.length === 40);
    // (the game's shoes are its parsed file's, the mirror's the scene's skin file of them: the lift, and with it the whole
    // body, within a micrometre or so; 9.5e-7 m at worst through this race)
    assert.ok(worst < 5e-6, `worst bone ${worst}`);
    assert.ok(worstLift < 5e-6, `worst lift ${worstLift}`);
    assert.ok(lifted > posed / 4, 'HumanFeet lifts the shoes');
  });
});

test('through the bridge, the bundle gives the fans\' bodies with the module\'s numbers', () => {
  const context = vm.createContext(Object.create(null));
  vm.runInContext(readFileSync(BUNDLE_FILE, 'utf8'), context, { filename: 'DriveCore.js' });
  Object.assign(context, { sliceText: json, fansText: recordText, sceneryText, nearText: JSON.stringify(nearRecord) });
  const bridge = vm.runInContext('FogCityDriveCore.createBridge(sliceText)', context);
  bridge.furnish(context.sceneryText);
  bridge.cheer(context.fansText, false);
  assert.equal(bridge.nearPeople(context.nearText), nearRecord.bodies.length);
  const info = JSON.parse(bridge.fans());
  assert.deepEqual(info.bodyRow, FAN_BODY_ROW);
  assert.deepEqual(info.bodyFlags, FAN_BODY_FLAGS);
  const mine = createDriveCore(json);
  mine.furnish(sceneryText);
  mine.cheer(recordText);
  mine.nearPeople(nearRecord);
  bridge.startRace(3, 7, '', '');
  mine.startRace({ rivals: 3, seed: 7 });
  const modes = vm.runInContext('FogCityDriveCore.MODES', context);
  let told = 0;
  for (let t = 0; t < 1200; t++) {
    bridge.tick(modes.driver, 1);
    mine.stepRaceDriver({ boost: true });
    assert.deepEqual(Array.from(bridge.fanPoses()), Array.from(mine.fansPacked()), `tick ${t}`);
    const theirs = bridge.fanBodies();
    assert.equal(Object.prototype.toString.call(theirs), '[object Float64Array]');
    assert.deepEqual(Array.from(theirs), Array.from(mine.fanBodiesPacked()), `tick ${t}`);
    told += theirs.length / FAN_BODY_ROW.length;
  }
  assert.ok(told > 1000, `${told} bodies told`);
});
