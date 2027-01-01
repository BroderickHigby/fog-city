// The people nearest the cab drawn as the web game draws those nearest its camera: the game's
// skinned crowd bodies (view.js's near tier: CrowdHumans and PlayerBodies) instead of its
// humanoid figure. The drive core runs the game's own CrowdHumans and PlayerBodies on stand-in
// bodies (core/near-bodies.mjs); the app poses the bones from what they choose and the clips'
// keyframes (tools/near-pose.mjs is the spec its Swift follows). Here: the scene's files are the
// game's, the stand-ins choose what the game's own bodies choose, the spec poses the bones,
// lifts the shoes and turns the head as three.js and the game do, the bundle runs it as the core
// module does, and someone drawn as a body is not drawn as a figure too.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import vm from 'node:vm';
import { Vector3 } from 'three';
import { createDriveCore } from '../core/drive-core.mjs';
import { NEAR_ROW, NEAR_PLAY, NEAR_VIEW } from '../core/near-bodies.mjs';
import { gameNearBodies, gameNearMaker, nearCore, writeNearClips, readNearClips, posedBones, RUNNER_FILES, VISITOR_FILES, NEAR_CLIPS_FILE, NEAR_CORE_FILE } from '../tools/game-near-bodies.mjs';
import { nearPoser, shoesOf, nearPose, nearVertex, FEET } from '../tools/near-pose.mjs';
import { readSkin } from '../tools/fcskin.mjs';
import { SLICE_FILE } from '../tools/export-slice.mjs';
import { PEOPLE_FILE } from '../tools/export-people.mjs';
import { BUNDLE_FILE } from '../tools/build-core.mjs';
import { RIDER_FILES } from '../../waterfront/occupants/roster.mjs';
import { RUNNERS } from '../../waterfront/promenade/runners/index.js';

const dir = new URL('../FogCityVision/Resources/Scene/embarcadero/', import.meta.url);
const scene = JSON.parse(readFileSync(new URL('scene.json', dir), 'utf8'));
const onDisk = existsSync(new URL(NEAR_CLIPS_FILE, dir)) && scene.nearBodies && scene.nearBodies.bodies.every((b) => existsSync(new URL(b.skin, dir)));
const skip = onDisk ? false : 'the scene is not exported (node visionos/tools/export-scene.mjs)';
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const slice = readFileSync(SLICE_FILE('embarcadero'), 'utf8'), people = readFileSync(PEOPLE_FILE('embarcadero'), 'utf8');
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

test('the scene\'s near clips and record are the game\'s, and its bodies are the riders\' and the runners\'', () => {
  assert.equal(scene.nearBodies.file, NEAR_CLIPS_FILE);
  assert.equal(scene.nearBodies.core, NEAR_CORE_FILE);
  assert.equal(scene.files[NEAR_CLIPS_FILE], sha256(writeNearClips(near)), 'stale near clips: run node visionos/tools/export-scene.mjs');
  assert.equal(scene.files[NEAR_CORE_FILE], sha256(Buffer.from(JSON.stringify(record) + '\n')), 'stale near record: run node visionos/tools/export-scene.mjs');
  assert.deepEqual([scene.nearBodies.cap, scene.nearBodies.nearM, scene.nearBodies.keepM], [NEAR_VIEW.cap, NEAR_VIEW.nearM, NEAR_VIEW.keepM]);
  assert.deepEqual(scene.nearBodies.feet, { clearance: FEET.clearance, most: FEET.most });
  // (the riders' bodies, then the view's runners in RUNNERS' order, each its own file and node, then the crowd's
  // bodies the riders leave out, which Marina Green's visitors wear, made as the runners' are)
  assert.deepEqual(scene.nearBodies.bodies.map((b) => b.source), [...RIDER_FILES.map((f) => 'public/' + f), ...RUNNER_FILES, ...VISITOR_FILES.map((f) => 'public/' + f)]);
  assert.deepEqual(VISITOR_FILES, ['models/crowd/Male_Adult_10.glb']);
  assert.deepEqual(RUNNER_FILES, RUNNERS.map((r) => `waterfront/promenade/runners/models/${r.id}.glb`));
  assert.deepEqual(scene.nearBodies.bodies.slice(0, RIDER_FILES.length).map((b) => [b.file, b.skin, b.node]), scene.rider.bodies.map((b) => [b.file, b.skin, undefined]));
  assert.deepEqual(scene.nearBodies.bodies.slice(RIDER_FILES.length, RIDER_FILES.length + RUNNERS.length).map((b) => [b.file, b.skin, b.node]), RUNNERS.map((r) => [`runner-${r.id}.fcm`, `runner-${r.id}.skin`, 'runner']));
  assert.deepEqual(scene.nearBodies.runners.ids, RUNNERS.map((r) => r.id));
  assert.equal(scene.nearBodies.runners.from, RIDER_FILES.length);
  const visitorIds = VISITOR_FILES.map((f) => f.split('/').at(-1).replace('.glb', ''));
  assert.deepEqual(scene.nearBodies.bodies.slice(RIDER_FILES.length + RUNNERS.length).map((b) => [b.file, b.skin, b.node]), visitorIds.map((id) => [`visitor-${id}.fcm`, `visitor-${id}.skin`, 'runner']));
  assert.deepEqual([scene.nearBodies.visitors.from, scene.nearBodies.visitors.ids], [RIDER_FILES.length + RUNNERS.length, visitorIds]);
  for (const b of scene.nearBodies.bodies) assert.ok(scene.files[b.file] && scene.files[b.skin], `${b.file} and its skin are among the scene's files`);
  const { header } = readNearClips(writeNearClips(near));
  assert.equal(header.bodies.length, RIDER_FILES.length + RUNNERS.length + VISITOR_FILES.length);
  for (const [i, body] of header.bodies.entries()) {
    // (the core's clip numbers are the file's: the body's own, then the activity bank's; a runner's or a visitor's own only)
    const kind = i < RIDER_FILES.length ? 'rider' : i < RIDER_FILES.length + RUNNERS.length ? 'runner' : 'visitor';
    const mine = kind === 'rider' ? record.bodies[i] : kind === 'runner' ? record.runners[i - RIDER_FILES.length] : record.visitors[i - RIDER_FILES.length - RUNNERS.length];
    const own = mine.clips, bank = kind === 'rider' ? record.activity : [];
    // (and a runner body's run club jumping jacks after its own: core/run-club.mjs plays them by these numbers)
    const club = kind === 'runner' ? Object.values(mine.runClub ?? {}) : [];
    club.forEach((c, j) => assert.equal(c.clip, own.length + j, body.file));
    assert.deepEqual(body.clips.map((c) => c.name), [...own.map(([name]) => name), ...bank.map(([name]) => `activity:${name}`), ...club.map((c) => c.name)], body.file);
    assert.deepEqual(body.clips.map((c) => Math.fround(c.duration)), [...own, ...bank].map(([, d]) => Math.fround(d)).concat(club.map(() => 1)), body.file);
    assert.equal(body.parents[0], -1, 'the top bone first');
    assert.equal(body.parents.filter((p) => p < 0).length, 1, `${body.file}: one top bone`);
  }
});

test('the stand-ins choose the clips, times, weights and turns the game\'s own bodies do', () => {
  const mine = createDriveCore(slice, { traffic: true, nearBodies: record });
  const theirs = createDriveCore(slice, { traffic: true, nearBodies: record, nearGame: gameNearMaker(near) });
  mine.populate(people); theirs.populate(people);
  let bodies = 0, blends = 0, glances = 0;
  const clips = new Set();
  for (let tick = 0; tick < 900; tick++) {
    mine.stepAssist(cruise); theirs.stepAssist(cruise); mine.takeEvents(); theirs.takeEvents();
    const a = rowsOf(mine.nearPacked()), b = rowsOf(theirs.nearPacked());
    assert.equal(a.length, b.length, `tick ${tick}: as many near bodies`);
    for (const [k, row] of a.entries()) {
      const glance = NEAR_ROW.indexOf('glance');
      // (the glance is read off the head's turn: the stand-in's head has no clip under it)
      assert.ok(Math.abs(row[glance] - b[k][glance]) < 1e-7, `tick ${tick}: glance`);
      assert.deepEqual(row.filter((_, c) => c !== glance), b[k].filter((_, c) => c !== glance), `tick ${tick}: body ${row[0]}`);
      bodies++;
      if (row[8] > 1) blends++;
      if (row[glance]) glances++;
      for (let p = 0; p < row[8]; p++) clips.add(row[9 + 3 * p]);
    }
  }
  // (about 8 a tick along today's opening: 7,188 in the 900 ticks on Dec 30, 10 or more before today's crowd)
  assert.ok(bodies > 900 * 6, `near bodies drawn (${bodies})`);
  assert.ok(blends > 50 && glances > 0, `clips blended (${blends}) and heads turned (${glances})`);
  assert.ok(clips.size >= 5, `several clips played (${[...clips]})`);
});

test('the posing spec poses each bone, lifts the shoes and turns the head as three.js and the game do', { skip }, () => {
  const poser = nearPoser(readNearClips(readFileSync(new URL(NEAR_CLIPS_FILE, dir))));
  const skins = scene.nearBodies.bodies.map((b) => readSkin(readFileSync(new URL(b.skin, dir))));
  const shoes = skins.map(shoesOf);
  const core = createDriveCore(slice, { traffic: true, nearBodies: record, nearGame: gameNearMaker(near) });
  core.populate(people);
  const worst = { position: 0, turn: 0, scale: 0, lift: 0, vertex: 0 };
  let lifted = 0, turned = 0, vertices = 0;
  const at = new Vector3();
  for (let tick = 0; tick < 600; tick++) {
    core.stepAssist(cruise); core.takeEvents();
    for (const row of rowsOf(core.nearPacked())) {
      const body = core.nearBodies.bodyOf(row[0]), skin = skins[row[1]];
      const pose = nearPose(poser, skin, shoes[row[1]], row);
      const meshes = [];
      body.root.updateMatrixWorld(true);
      body.root.traverse((o) => { if (o.isSkinnedMesh) meshes.push(o); });
      const bones = posedBones(body.root);
      assert.deepEqual(bones.map((b) => b.name), skin.header.joints.map((j) => j.name), 'the skin\'s joints are the game\'s bones');
      for (const [j, bone] of bones.entries()) {
        const l = pose.locals.subarray(j * 10, j * 10 + 10), q = bone.quaternion;
        for (let i = 0; i < 3; i++) worst.position = Math.max(worst.position, Math.abs(l[i] - bone.position.getComponent(i)));
        for (let i = 0; i < 3; i++) worst.scale = Math.max(worst.scale, Math.abs(l[7 + i] - bone.scale.getComponent(i)));
        // (as turns: three's mixer leaves a bone no clip moves as slerpFlat(stale, rest, 1), its rest normalised or negated)
        const dot = Math.abs(l[3] * q.x + l[4] * q.y + l[5] * q.z + l[6] * q.w) / Math.hypot(l[3], l[4], l[5], l[6]) / q.length();
        worst.turn = Math.max(worst.turn, 2 * Math.acos(Math.min(1, dot)));
      }
      worst.lift = Math.max(worst.lift, Math.abs(pose.lift - body.content.position.y));
      if (pose.lift > 0) lifted++;
      if (row[7]) turned++;
      if (tick % 10 === 0) for (const [p, mesh] of meshes.entries()) {
        for (let v = 0; v < skin.parts[p].positions.length / 3; v += 97) {
          const real = mesh.getVertexPosition(v, at).applyMatrix4(mesh.matrixWorld), mine = nearVertex(skin, pose, p, v);
          worst.vertex = Math.max(worst.vertex, Math.abs(mine[0] - real.x), Math.abs(mine[1] - real.y), Math.abs(mine[2] - real.z));
          vertices++;
        }
      }
    }
  }
  process.stdout.write(`near poses: worst position ${worst.position.toExponential(1)}, turn ${worst.turn.toExponential(1)} rad, scale ${worst.scale.toExponential(1)}, lift ${worst.lift.toExponential(1)} m, vertex ${worst.vertex.toExponential(1)} m over ${vertices} vertices; ${lifted} bodies lifted, ${turned} heads turned\n`);
  assert.ok(worst.position < 1e-9 && worst.scale < 1e-9, 'positions and scales');
  assert.ok(worst.turn < 1e-6, 'turns');
  assert.ok(worst.lift < 1e-6, 'the lift');
  assert.ok(worst.vertex < 1e-6, 'the skinned vertices in the world');
  assert.ok(lifted > 100 && turned > 0 && vertices > 10000);
});

test('a jogger near the cab wears one of the game\'s runner bodies, chosen, played and posed as the game\'s own runners', { skip }, () => {
  // (the cruise passes its first joggers 56 s in: the stand-ins and the game's own bodies side by side to there)
  const mine = createDriveCore(slice, { traffic: true, nearBodies: record });
  const theirs = createDriveCore(slice, { traffic: true, nearBodies: record, nearGame: gameNearMaker(near) });
  mine.populate(people); theirs.populate(people);
  const poser = nearPoser(readNearClips(readFileSync(new URL(NEAR_CLIPS_FILE, dir))));
  const skins = scene.nearBodies.bodies.map((b) => readSkin(readFileSync(new URL(b.skin, dir))));
  const shoes = skins.map(shoesOf);
  const runnerOf = (id) => mine.crowd.people.find((w) => w.id === id);
  const worst = { turn: 0, position: 0, lift: 0, vertex: 0 };
  let joggers = 0, posed = 0, vertices = 0;
  const bodies = new Set(), at = new Vector3();
  for (let tick = 0; tick < 3480; tick++) {
    mine.stepAssist(cruise); theirs.stepAssist(cruise); mine.takeEvents(); theirs.takeEvents();
    const a = rowsOf(mine.nearPacked()), b = rowsOf(theirs.nearPacked());
    assert.equal(a.length, b.length, `tick ${tick}: as many near bodies`);
    for (const [k, row] of a.entries()) {
      assert.ok(Math.abs(row[7] - b[k][7]) < 1e-7, `tick ${tick}: glance`);
      assert.deepEqual(row.filter((_, c) => c !== 7), b[k].filter((_, c) => c !== 7), `tick ${tick}: body ${row[0]}`);
      if (row[1] < RIDER_FILES.length) continue;
      // (a jogger: a runner's body, the one runners/index.js gives that person, no glance)
      joggers++;
      bodies.add(row[1]);
      const w = runnerOf(row[0]);
      assert.ok(w?.jog, `tick ${tick}: ${row[0]} jogs`);
      assert.equal(row[7], 0, 'no glance for a jogger');
      if (tick % 15) continue;
      const body = theirs.nearBodies.bodyOf(row[0]), skin = skins[row[1]];
      const pose = nearPose(poser, skin, shoes[row[1]], row);
      const meshes = [];
      body.root.updateMatrixWorld(true);
      body.root.traverse((o) => { if (o.isSkinnedMesh) meshes.push(o); });
      const bones = posedBones(body.root);
      assert.deepEqual(bones.map((x) => x.name), skin.header.joints.map((j) => j.name));
      for (const [j, bone] of bones.entries()) {
        const l = pose.locals.subarray(j * 10, j * 10 + 10), q = bone.quaternion;
        for (let i = 0; i < 3; i++) worst.position = Math.max(worst.position, Math.abs(l[i] - bone.position.getComponent(i)));
        const dot = Math.abs(l[3] * q.x + l[4] * q.y + l[5] * q.z + l[6] * q.w) / Math.hypot(l[3], l[4], l[5], l[6]) / q.length();
        worst.turn = Math.max(worst.turn, 2 * Math.acos(Math.min(1, dot)));
      }
      worst.lift = Math.max(worst.lift, Math.abs(pose.lift - body.content.position.y));
      for (const [p, mesh] of meshes.entries()) {
        for (let v = 0; v < skin.parts[p].positions.length / 3; v += 53) {
          const real = mesh.getVertexPosition(v, at).applyMatrix4(mesh.matrixWorld), got = nearVertex(skin, pose, p, v);
          worst.vertex = Math.max(worst.vertex, Math.abs(got[0] - real.x), Math.abs(got[1] - real.y), Math.abs(got[2] - real.z));
          vertices++;
        }
      }
      posed++;
    }
  }
  process.stdout.write(`joggers: ${joggers} runner bodies drawn (${[...bodies].map((b) => RUNNERS[b - RIDER_FILES.length].id)}), ${posed} posed: worst turn ${worst.turn.toExponential(1)} rad, position ${worst.position.toExponential(1)}, lift ${worst.lift.toExponential(1)} m, vertex ${worst.vertex.toExponential(1)} m over ${vertices} vertices\n`);
  assert.ok(joggers > 100 && posed > 5 && vertices > 1000, 'joggers drawn and posed');
  assert.ok(worst.position < 1e-9 && worst.turn < 1e-6 && worst.lift < 1e-6 && worst.vertex < 1e-6);
});

test('the bundle runs the near bodies as the core module does', () => {
  const context = vm.createContext(Object.create(null));
  vm.runInContext(readFileSync(BUNDLE_FILE, 'utf8'), context, { filename: 'DriveCore.js' });
  Object.assign(context, { sliceText: slice, peopleText: people, nearText: JSON.stringify(record) });
  const bundled = vm.runInContext('const c = FogCityDriveCore.createDriveCore(sliceText, { traffic: true }); c.populate(peopleText); c.nearPeople(nearText); c', context);
  const module = createDriveCore(slice, { traffic: true, nearBodies: record });
  module.populate(people);
  let bodies = 0;
  for (let tick = 0; tick < 600; tick++) {
    bundled.stepAssist(cruise); module.stepAssist(cruise); bundled.takeEvents(); module.takeEvents();
    const a = Array.from(bundled.nearPacked()), b = Array.from(module.nearPacked());
    assert.deepEqual(a, b, `tick ${tick}`);
    assert.deepEqual(Array.from(bundled.peoplePacked()), Array.from(module.peoplePacked()), `tick ${tick}: the figures`);
    bodies += rowsOf(a).length;
  }
  assert.ok(bodies > 600 * 6, `near bodies drawn (${bodies})`);
});

test('someone drawn as a body is not drawn as a figure too, and the figures fill the rest', () => {
  const both = createDriveCore(slice, { traffic: true, nearBodies: record });
  const figures = createDriveCore(slice, { traffic: true });
  both.populate(people); figures.populate(people);
  const W = 8;
  for (let tick = 0; tick < 600; tick++) {
    both.stepAssist(cruise); figures.stepAssist(cruise); both.takeEvents(); figures.takeEvents();
    const n = rowsOf(both.nearPacked()).length, mine = both.peoplePacked().length / W, all = figures.peoplePacked().length / W;
    assert.ok(n > 0 && n <= NEAR_VIEW.cap, `tick ${tick}: near bodies (${n})`);
    // (the figures' caps are far from full here: each near body takes one figure away)
    assert.equal(mine + n, all, `tick ${tick}: ${n} bodies and ${mine} figures, ${all} figures without bodies`);
  }
  // (and none without the record)
  assert.equal(figures.nearPacked().length, 0);
  assert.equal(both.nearPeople(null), 0);
  both.stepAssist(cruise);
  assert.equal(both.nearPacked().length, 0);
  assert.equal(both.nearPeople(JSON.stringify(record)), RIDER_FILES.length);
});
