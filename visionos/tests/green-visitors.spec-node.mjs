// The visitors on Marina Green as the web game has them (waterfront/marina-trail/green-visitors.js,
// made and updated first of all by run-club.js): four groups on the west end's open turf, two couples
// in the crowd's bodies who walk in to laugh, hug or kiss and two in the runners' clothes who dance or
// do push-ups. The drive core steps the module's own lines (core/green-visitors.mjs, with the game's
// green-social.mjs as it is) and hands the app each visitor's body, clips and activity; the app lays
// the activity over the body as green-poses.js does (FogCityDriveKit GreenPose.swift; tools/near-pose.mjs
// nearGreen is the same in JavaScript). Here the game's own module runs in Node on the game's own
// models beside the core, tick for tick through a visit, a visitor knocked down and a second visit:
// the same groups and moments, the same circles for a car, the same clips under the same weights and
// times, and the same bones where the game's pose puts them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createGreenVisitors, GREEN, GREEN_MOVE, kissReach } from '../core/green-visitors.mjs';
import { createDriveCore, NEAR_ROW, NEAR_PLAY } from '../core/drive-core.mjs';
import { gameNearBodies, nearCore, writeNearClips, readNearClips } from '../tools/game-near-bodies.mjs';
import { withGameGreen, GREEN_LAWN as ground, GREEN_JOINTS as JOINTS } from '../tools/game-green.mjs';
import { nearPoser, bonePlaces, multiply, greenActor, nearGreen } from '../tools/near-pose.mjs';
import { SLICE_FILE } from '../tools/export-slice.mjs';
import { BUNDLE_FILE } from '../tools/build-core.mjs';

const DT = 1 / 60;
const [CX, CZ] = GREEN.centre;
const near = await gameNearBodies();
const record = nearCore(near);
const poser = nearPoser(readNearClips(writeNearClips(near)));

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
const movesOf = (packed) => Array.from({ length: packed.length / GREEN_MOVE.length }, (_, i) => Array.from(packed.slice(i * GREEN_MOVE.length, (i + 1) * GREEN_MOVE.length)));

/**
 * The visit's camera (the cab), tick by tick: outside the green's reach, then in it for 95 s (a
 * visitor knocked down at 41 s, up again 2.5 s later), out past 150 m, and in again for a second
 * visit of 60 s.
 */
const PLAN = { outside: 20, first: 95 * 60, fall: { at: 41 * 60, moving: 90, lying: 60 }, away: 30, second: 60 * 60 };
const viewAt = (tick) => {
  if (tick < PLAN.outside) return { x: CX + 125, z: CZ };
  if (tick < PLAN.outside + PLAN.first) return { x: CX + 48 - tick * 0.004, z: CZ + 30 };
  if (tick < PLAN.outside + PLAN.first + PLAN.away) return { x: CX + 160, z: CZ };
  return { x: CX + 30, z: CZ - 40 };
};
const TICKS = PLAN.outside + PLAN.first + PLAN.away + PLAN.second;

/** The JavaScript pose (nearGreen over the clips, under the anchor) of a near row and its move: each bone's world matrix. */
const actors = new Map();
function jsPose(row, move) {
  const [, b, x, y, z, yaw, , , n] = row, body = poser.header.bodies[b];
  const plays = [];
  for (let k = 0; k < n; k++) plays.push(row.slice(9 + 3 * k, 12 + 3 * k));
  const locals = poser.pose(b, plays);
  let pivot = Float64Array.of(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1);
  if (move) {
    if (!actors.has(b)) {
      const outfit = [...record.green.social, ...record.green.sport].find((o) => o.body === b);
      actors.set(b, greenActor(poser.header, body, poser.pose(b, [[outfit.clips.idle[0], 0, 1]])));
    }
    pivot = nearGreen(poser.header, body, actors.get(b), locals, move);
  }
  const places = bonePlaces(body, locals);
  const c = Math.cos(-yaw), s = Math.sin(-yaw);
  const anchor = Float64Array.of(c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, x, y, z, 1), top = new Float64Array(16);
  multiply(top, 0, anchor, 0, pivot, 0);
  const named = new Map(body.skeleton.map((g, j) => [poser.header.bones[g], j]));
  return Object.fromEntries(JOINTS.filter((name) => named.has('Bip01_' + name)).map((name) => {
    const m = new Float64Array(16);
    multiply(m, 0, top, 0, places, named.get('Bip01_' + name) * 16);
    return [name, [m[12], m[13], m[14]]];
  }));
}

/**
 * The game's module (tools/game-green.mjs: on its page stand-in, its models from the repository)
 * and the core side by side along PLAN on the same lawn. Returns what differed most and what was seen.
 */
function sideBySide(seed) {
  return withGameGreen(async ({ make, settle }) => {
      const game = make(ground, seed);
      const core = createGreenVisitors(ground, { seed, outfits: () => record.green });
      const worst = { kiss: 0, place: 0, phase: 0, turn: 0, circle: 0, joint: 0, clipJoint: 0 };
      const seen = { activities: new Set(), visits: new Set(), poses: 0, clipPoses: 0, circles: 0, pushupCircles: 0, fallen: 0 };
      let fallen = null;
      for (let tick = 0; tick < TICKS; tick++) {
        const view = viewAt(tick);
        // (a visitor knocked down: the crowd's tumble moves them, the visit waits, in both alike)
        const f = tick - PLAN.outside - PLAN.fall.at;
        if (f === 0) {
          const g = game.people()[0], c = core.people()[0];
          assert.equal(g.id, c.id);
          fallen = [g, c];
          for (const p of fallen) { p.fall = { phase: 'wait' }; p.v = 0.9; }
        }
        if (fallen && f > 0 && f <= PLAN.fall.moving) for (const p of fallen) { p.x += Math.sin(p.heading) * p.v * DT; p.z -= Math.cos(p.heading) * p.v * DT; }
        if (fallen && f === PLAN.fall.moving) for (const p of fallen) p.v = 0;
        if (fallen && f === PLAN.fall.moving + PLAN.fall.lying) { for (const p of fallen) delete p.fall; fallen = null; }
        game.update(DT, view);
        core.step(view, DT);
        // (the page's models load after the frame that started the visit; the core's groups join at its end)
        await settle(game);
        const g = game.info(), c = core.info();
        assert.deepEqual([c.seed, c.visit, c.planned], [g.seed, g.visit, g.planned], `tick ${tick}: the visit`);
        assert.equal(c.time, g.time, `tick ${tick}: the visit's clock`);
        assert.deepEqual(c.groups.map((x) => x.id), g.groups.map((x) => x.id), `tick ${tick}: the groups`);
        assert.deepEqual(core.people().map((p) => p.id), game.people().map((p) => p.id), `tick ${tick}: the people`);
        const rows = rowsOf(core.packed()), moves = movesOf(core.greenPacked());
        assert.equal(rows.length, core.people().length, `tick ${tick}: a row for each visitor`);
        for (const [i, gg] of g.groups.entries()) {
          const cg = c.groups[i];
          assert.deepEqual(cg.center, gg.center);
          assert.equal(cg.kissDistance == null, gg.kissDistance == null, `tick ${tick}: group ${gg.id} kisses`);
          if (gg.kissDistance != null) worst.kiss = Math.max(worst.kiss, Math.abs(cg.kissDistance - gg.kissDistance));
          assert.equal(cg.members.length, gg.members.length);
          for (const [j, gm] of gg.members.entries()) {
            const cm = cg.members[j];
            assert.deepEqual([cm.model, cm.activity, cm.role], [gm.model, gm.activity, gm.role], `tick ${tick}: group ${gg.id} member ${j}`);
            worst.place = Math.max(worst.place, Math.abs(cm.x - gm.x), Math.abs(cm.y - gm.y), Math.abs(cm.z - gm.z));
            worst.phase = Math.max(worst.phase, Math.abs(cm.intensity - gm.intensity), Math.min(Math.abs(cm.phase - gm.phase), 1 - Math.abs(cm.phase - gm.phase)));
            worst.turn = Math.max(worst.turn, Math.abs(cm.heading - gm.heading));
            seen.activities.add(gm.activity); seen.visits.add(g.visit);
            if (fallen && fallen[1].id === cm.id) seen.fallen++;
            // (the bones: the clips alone for one walking or standing, the pose over them for an activity; every third tick)
            if (tick % 3) continue;
            const row = rows.find((r) => r[0] === cm.id), move = moves.find((m) => m[0] === cm.id);
            assert.ok(row, `tick ${tick}: ${cm.id} drawn`);
            assert.equal(!!move, gm.activity !== 'walk' && gm.activity !== 'idle' && gm.intensity > 0, `tick ${tick}: ${cm.id}'s pose laid over`);
            const mine = jsPose(row, move);
            assert.deepEqual(Object.keys(mine).sort(), Object.keys(gm.joints).sort());
            for (const name of Object.keys(mine)) for (let k = 0; k < 3; k++) {
              const d = Math.abs(mine[name][k] - gm.joints[name][k]);
              if (move) worst.joint = Math.max(worst.joint, d); else worst.clipJoint = Math.max(worst.clipJoint, d);
            }
            if (move) seen.poses++; else seen.clipPoses++;
          }
        }
        // (a car at each visitor, a little off, and far off: the circles it meets)
        for (const p of [...game.people().map((p) => ({ x: p.x + 0.3, z: p.z - 0.2 })), { x: CX + 70, z: CZ }]) {
          const a = game.nearby(p), b = core.nearby(p);
          assert.equal(b.length, a.length, `tick ${tick}: the circles at ${p.x.toFixed(2)},${p.z.toFixed(2)}`);
          for (const [k, h] of a.entries()) {
            assert.deepEqual([b[k].r, b[k].person], [h.r, h.person]);
            worst.circle = Math.max(worst.circle, Math.hypot(b[k].x - h.x, b[k].z - h.z));
          }
          seen.circles += a.length;
          seen.pushupCircles += a.filter((h) => h.r === 0.28).length;
        }
      }
      return { worst, seen };
  });
}

test('the green\'s visitors walk in, laugh, hug, kiss, dance and do push-ups where and when the game\'s own module has them, with its circles for a car and its bones', { timeout: 1_800_000 }, async () => {
  const { worst, seen } = await sideBySide(1);
  console.log(`green visitors: worst kiss ${worst.kiss.toExponential(2)} m, place ${worst.place.toExponential(2)} m, phase ${worst.phase.toExponential(2)}, heading ${worst.turn.toExponential(2)}, circle ${worst.circle.toExponential(2)} m, posed joint ${worst.joint.toExponential(2)} m (${seen.poses}), clip joint ${worst.clipJoint.toExponential(2)} m (${seen.clipPoses}); ${seen.circles} circles, ${seen.pushupCircles} along a push-up`);
  assert.deepEqual([...seen.visits].sort(), [1, 2], 'two visits');
  for (const activity of GREEN.activities) assert.ok(seen.activities.has(activity), `someone does ${activity}`);
  assert.ok(seen.fallen > 0 && seen.pushupCircles > 0);
  // (the kiss's reach is the record's, linear between millimetre steps of the heads' difference)
  assert.ok(worst.kiss < 1e-6, `kiss distance ${worst.kiss}`);
  assert.ok(worst.place < 1e-6 && worst.phase < 1e-5 && worst.turn < 1e-6, `${worst.place} ${worst.phase} ${worst.turn}`);
  // (a push-up's circles from the idle clip's sixtieths of a second, linear between them)
  assert.ok(worst.circle < 1e-5, `circles ${worst.circle}`);
  assert.ok(worst.clipJoint < 1e-5, `bones under the clips ${worst.clipJoint}`);
  assert.ok(worst.joint < 2e-6, `bones under the pose ${worst.joint}`);
});

test('the record holds what the pose decides for the core: heads, what each body can do, the kiss\'s reach and a push-up\'s idle points', () => {
  const { social, sport } = record.green;
  assert.deepEqual(social.map((o) => o.id), GREEN.social);
  assert.deepEqual(sport.map((o) => o.id), GREEN.sport);
  for (const o of [...social, ...sport]) {
    const body = poser.header.bodies[o.body];
    assert.ok(body, `${o.id}: a near body`);
    assert.equal(body.clips[o.clips.idle[0]].name, 'idle');
    assert.equal(body.clips[o.clips.walk[0]].name, 'walk');
    // (the actor worked from the clips file's body: the same head as the game's actor)
    const actor = greenActor(poser.header, body, poser.pose(o.body, [[o.clips.idle[0], 0, 1]]));
    assert.ok(Math.abs(actor.headHeight - o.headHeight) < 1e-6, `${o.id}: head ${actor.headHeight} vs ${o.headHeight}`);
    assert.equal(actor.hasMouth, o.mouth);
  }
  for (const o of social) {
    assert.equal(o.kiss.length, GREEN.kiss.count);
    assert.equal(kissReach(o, GREEN.kiss.from), o.kiss[0]);
    assert.equal(kissReach(o, 5), o.kiss.at(-1), 'the difference clamped as the pose clamps it');
  }
  for (const o of sport) assert.equal(o.idle.samples.length, (Math.round(o.clips.idle[1] * GREEN.idleRate) + 1) * 15);
});

test('the drive core draws the visitors among the near bodies and hands over their activities, and none without the record', () => {
  const sliceText = readFileSync(SLICE_FILE('embarcadero'), 'utf8');
  const core = createDriveCore(sliceText);
  assert.ok(core.greenVisitors && core.runClub, 'the drive has the visitors, beside the club');
  core.runClub.step({ x: CX + 60, z: CZ }, DT);
  assert.equal(core.greenVisitors.people().length, 0, 'no bodies, no visitors (the page without its models)');
  core.nearPeople(record);
  core.runClub.step({ x: CX + 300, z: CZ }, DT);
  const visitorRows = () => rowsOf(core.nearPacked()).filter((r) => r[0] >= GREEN.personId && r[0] < GREEN.personId + 100);
  assert.equal(visitorRows().length, 0, 'none drawn 300 m off');
  let posed = 0;
  for (let t = 0; t < 60 * 60; t++) {
    core.runClub.step({ x: CX + 60, z: CZ }, DT);
    const rows = visitorRows(), moves = movesOf(core.nearGreenPacked());
    if (t === 0) { assert.equal(rows.length, 0, 'their bodies come after the frame that starts the visit'); continue; }
    assert.deepEqual(rows, rowsOf(Float64Array.from(core.greenVisitors.packed())), `tick ${t}: the visitors' rows, the module's`);
    assert.deepEqual(moves, movesOf(Float64Array.from(core.greenVisitors.greenPacked())));
    assert.ok(rows.length === 6, `tick ${t}: two couples and two alone`);
    for (const m of moves) assert.ok(rows.some((r) => r[0] === m[0]), 'a move for a visitor drawn');
    for (const r of rows) assert.ok(r[1] < poser.header.bodies.length && r[6] < r[3] - 100, 'a near body, no feet lifted');
    posed += moves.length;
  }
  assert.ok(posed > 0, 'some activity in the first minute');
  // (the crowd's tumble has them among those a car knocks over: run-club.js `people.concat(social.people())`)
  const ids = core.runClub.people().map((p) => p.id);
  assert.deepEqual(ids.slice(-6), core.greenVisitors.people().map((p) => p.id));
  assert.ok(core.runClub.nearby({ x: core.greenVisitors.people()[0].x, z: core.greenVisitors.people()[0].z }).some((h) => h.r === 0.29));
  // (the bundle the app runs tells the same rows and moves)
  const context = vm.createContext(Object.create(null));
  vm.runInContext(readFileSync(BUNDLE_FILE, 'utf8'), context, { filename: 'DriveCore.js' });
  context.sliceText = sliceText;
  const bridge = vm.runInContext('FogCityDriveCore.createBridge(sliceText)', context), module = createDriveCore(sliceText);
  module.nearPeople(record);
  assert.ok(bridge.nearPeople(JSON.stringify(record)) > 0);
  let told = 0;
  for (let t = 0; t < 40 * 60; t++) {
    for (const c of [module, bridge.core]) c.runClub.step({ x: CX + 60, z: CZ }, DT);
    if (t % 7) continue;
    assert.deepEqual(Array.from(bridge.nearGreen()), Array.from(module.nearGreenPacked()), `tick ${t}: the bundle's moves`);
    assert.deepEqual(Array.from(bridge.nearPoses()), Array.from(module.nearPacked()), `tick ${t}: the bundle's rows`);
    told += bridge.nearGreen().length / GREEN_MOVE.length;
  }
  assert.ok(told > 0, 'moves through the bundle');
});
