// The places' crowds' nearest people in the game's skinned crowd bodies (waterfront/park-life/near-crowd.js
// createNearCrowd on a computer: each crowd's own pool of park-life/near-bodies.js bodies) against the game's own
// modules:
//  - the chooser takes the people the game's own nearestInView and near.choose take (the game's pool, its
//    outfits loaded), everybody round the eye seen (no direction: nearestInView's `l < 0.3`);
//  - with the cab stopped or rolling by Jefferson Street, the turnaround's queue, the cable car line and Aquatic
//    Park, each crowd's chosen people are its nearest within 45 m, 14 at most, each with the joints of the
//    figure near-crowd.js would draw (rig.mjs solvePose of their pose), the body near-bodies.js outfitOf deals
//    and the switches pose() reads;
//  - each one, posed in their body by tools/near-pose.mjs nearFigure (the kit's CrowdBodyPose copies it line for
//    line), has every bone where the game's own pose() puts it, with the lift draw() returns, sitting and lying
//    people at the cove too;
//  - through the bridge, the bundle's numbers are the module's.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createDriveCore, BOATS_EYE_M } from '../core/drive-core.mjs';
import { createBridge } from '../core/bridge.mjs';
import { createCrowdBodies, nearestInView, CROWD_BODIES, CROWD_BODY_ROW, CROWD_BODY_HEAD, crowdBodyId, outfitOf, bodyFlags } from '../core/crowd-bodies.mjs';
import { FAN_JOINTS, FAN_BODY_FLAGS } from '../core/fans.mjs';
import { streetPoint, STREET } from '../../waterfront/wharf-west/jefferson-site.mjs';
import { solvePose, bodyDims, rand } from '../../waterfront/park-life/rig.mjs';
import { stand, walk, lie, sit } from '../../waterfront/park-life/moves.mjs';
import { gameNearBodies, nearCore, writeNearClips, readNearClips } from '../tools/game-near-bodies.mjs';
import { withGameFigureBodies, gameFigureHeights } from '../tools/game-figure-bodies.mjs';
import { withoutPage } from '../tools/game-crowd.mjs';
import { nearPoser, figureActor, nearFigure, shoesOf } from '../tools/near-pose.mjs';
import { readSkin } from '../tools/fcskin.mjs';
import { SLICE_FILE } from '../tools/export-slice.mjs';
import { BUNDLE_FILE } from '../tools/build-core.mjs';
import { CROWD_FILES } from '../../src/render/crowd-humans.ts';

const sliceText = readFileSync(SLICE_FILE('embarcadero'), 'utf8');
const peopleText = readFileSync(new URL('../FogCityVision/Resources/embarcadero.people.json', import.meta.url), 'utf8');
const dir = new URL('../FogCityVision/Resources/Scene/embarcadero/', import.meta.url);
const scene = JSON.parse(readFileSync(new URL('scene.json', dir), 'utf8'));
const near = await gameNearBodies();
const nearRecord = nearCore(near);
const poser = nearPoser(readNearClips(writeNearClips(near)));
const files = [...nearRecord.bodies, ...(nearRecord.runners ?? []), ...(nearRecord.visitors ?? [])].map((b) => b.file);
const bodyOf = (file) => files.indexOf(file);
const heights = await gameFigureHeights();
const skins = scene.nearBodies.bodies.map((b) => readSkin(readFileSync(new URL(b.skin, dir))));
const game = await withoutPage(() => import('../../waterfront/park-life/near-crowd.js'));

test('the chooser keeps near-crowd.js\'s numbers and nearestInView word for word', () => {
  assert.equal(CROWD_BODIES.max, game.CROWD_NEAR_MAX);
  assert.equal(CROWD_BODIES.far, game.FAR_BODIES);
  assert.equal(CROWD_BODIES.reach, game.CROWD_NEAR_M);
  assert.equal(CROWD_BODY_ROW, CROWD_BODY_HEAD.length + FAN_JOINTS.reduce((n, [, k]) => n + k, 0));
  assert.equal(CROWD_BODY_ROW, 88, 'the kit reads 88 numbers a person (CrowdSkinned.width)');
  assert.equal(crowdBodyId(9001, 5), 10_001_005);
  for (const m of [{ seed: 7100 }, { seed: 52000 }, { seed: 63000 + 9001 }]) assert.ok(CROWD_FILES.includes(outfitOf(m)));
});

test('the chooser takes whom the game\'s own nearestInView and near.choose take, everybody round the eye seen', async () => {
  await withGameFigureBodies(async ({ make, settle }) => {
    const pool = make(CROWD_BODIES.max, { shoeContact: true });
    await settle(pool, CROWD_FILES.map((_, i) => ({ kind: 'adult', role: 'visitor', seed: 8 * i, d: null })));
    let chosenAll = 0, closeAll = 0;
    for (let round = 0; round < 60; round++) {
      // (a crowd of 40 strewn round an eye within 90 m, some down: on odd rounds a few within 12 m, on even ones
      // nobody that close, so the farther eight are taken)
      const eye = { x: 100 * rand(round, 1), y: 3, z: -50 * rand(round, 2) };
      const bodies = createCrowdBodies({ group: 9001 });
      const entries = [];
      bodies.begin();
      for (let i = 0; i < 40; i++) {
        const u = rand(round * 100 + i, 3), r = round % 2 ? (i % 7 === 0 ? 12 : 90) * u : 12 + 78 * u, a = 6.283 * rand(round * 100 + i, 4);
        const d = bodyDims({ height: 1.55 + 0.35 * rand(i, 5), build: 0 });
        const m = { kind: 'adult', role: 'visitor', seed: 7100 + round * 41 + i, d, look: {} };
        const pose = i % 9 === 4 ? lie(d) : i % 5 === 1 ? walk(d, rand(i, 6)) : stand(d);
        const e = { m, wx: eye.x + r * Math.sin(a), wy: 0.02, wz: eye.z - r * Math.cos(a), wh: a, pose };
        e.dist = Math.hypot(e.wx - eye.x, e.wy + 1 - eye.y, e.wz - eye.z);
        m.drawn = { j: solvePose(d, pose), at: { x: e.wx, y: e.wy, z: e.wz, heading: e.wh } };
        entries.push(e);
        bodies.add(e, i);
      }
      bodies.end(eye);
      // (the game: `chosen = near.choose(nearestInView(entries, eye, dir, reach))`, the camera looking straight down)
      const want = [...pool.choose(game.nearestInView(entries, eye, { x: 0, z: 0 }, game.CROWD_NEAR_M))];
      const rows = bodies.rows(bodyOf), got = [];
      for (let k = 0; k < rows.length; k += CROWD_BODY_ROW) got.push(entries[rows[k + 1]]);
      assert.deepEqual(got.map((e) => entries.indexOf(e)), want.map((e) => entries.indexOf(e)), `round ${round}`);
      for (let k = 0, n = 0; k < rows.length; k += CROWD_BODY_ROW, n++) {
        const e = got[n];
        assert.equal(rows[k], 9001);
        assert.equal(rows[k + 2], bodyOf(outfitOf(e.m)));
        assert.deepEqual(Array.from(rows.slice(k + 3, k + 8)), [e.wx, e.wy, e.wz, e.wh, e.m.d.H]);
        assert.equal(rows[k + 9], bodyFlags(e));
        let at = k + CROWD_BODY_HEAD.length;
        for (const [name, size] of FAN_JOINTS) for (let i = 0; i < size; i++) assert.equal(rows[at++], e.m.drawn.j[name][i], `${name}`);
      }
      // (the same with the game's own camera direction ignored: it would have taken fewer)
      const looking = game.nearestInView(entries, eye, { x: 0, z: -1 }, game.CROWD_NEAR_M);
      assert.ok(looking.length <= want.length);
      chosenAll += want.length;
      closeAll += want.filter((e) => e.dist < game.CROWD_NEAR_M && e.dist >= 12).length;
    }
    assert.ok(chosenAll > 300 && closeAll > 100, `${chosenAll} chosen, ${closeAll} beyond 12 m`);
  });
});

/** The places to stop and roll by: where, which way, and the crowd's group. */
function places(core) {
  const [jx, jz] = streetPoint((STREET.west + STREET.east) / 2, 0);
  const out = [{ name: 'Jefferson Street', x: jx, z: jz - 14, heading: Math.PI / 2, crowd: core.jeffersonCrowd },
    // (on the cove's lower promenade among its walkers, above the beach where some lie in the sun)
    { name: 'the cove', x: -2625, z: -1250, heading: -Math.PI / 2, crowd: core.aquaticLife }];
  if (core.turnaroundCrowd) out.push({ name: 'the turnaround', x: core.turnaroundCrowd.centre[0] + 18, z: core.turnaroundCrowd.centre[1], heading: -Math.PI / 2, crowd: core.turnaroundCrowd });
  for (const line of core.cableLineCrowds) out.push({ name: 'a cable car line', x: line.centre[0] + 9, z: line.centre[1] + 9, heading: 0, crowd: line });
  return out.filter((p) => p.crowd);
}

/** A crowd's cast entry of a member (the plan's entry for Jefferson Street's). */
const castOf = (crowd, member) => crowd.cast?.[member] ?? crowd.plan[member].entry;

test('by each place\'s crowd the nearest are chosen with their figures\' joints and posed where the game\'s pose puts them', { timeout: 1_800_000 }, async () => {
  const core = createDriveCore(sliceText);
  core.populate(peopleText);
  core.nearPeople(nearRecord);
  await withGameFigureBodies(async ({ make, settle, poseOf }) => {
    const posing = make(1, { shoeContact: true });
    await settle(posing, CROWD_FILES.map((_, i) => ({ kind: 'adult', role: 'visitor', seed: 8 * i, d: null })));
    let worst = 0, worstLift = 0, posed = 0, chosen = 0, lying = 0, lifted = 0;
    const header = poser.header, beyond = [];
    for (const place of places(core)) {
      core.placeCar({ x: place.x, y: core.ground(place.x, place.z), z: place.z, heading: place.heading, speed: 0 });
      let seen = 0;
      for (let t = 0; t < 360; t++) {
        // (stopped, then rolling by at about walking pace)
        const was = core.frame();
        core.stepDigital(t >= 120 && Math.abs(was.speed ?? 0) < 2 ? { gas: true } : {});
        core.takeEvents();
        // (a crowd the drive never comes near: the cab can't be set down beside it, so it is put back on the course)
        if (t === 0 && Math.hypot(core.frame().x - place.x, core.frame().z - place.z) > 5) { beyond.push(place); break; }
        const rows = place.crowd.bodies(bodyOf);
        const count = rows.length / CROWD_BODY_ROW;
        assert.ok(count <= CROWD_BODIES.max, `${place.name}: ${count}`);
        if (!count) continue;
        const car = core.frame(), eye = { x: car.x, y: car.y + BOATS_EYE_M, z: car.z };
        // (the tick the drive sets a cab that left the roads back on its course, the crowds chose from where it was)
        if (Math.hypot(car.x - was.x, car.z - was.z) > 1) continue;
        seen++;
        let last = -1;
        for (let n = 0; n < count; n++) {
          const row = rows.subarray(n * CROWD_BODY_ROW, (n + 1) * CROWD_BODY_ROW), member = row[1], e = castOf(place.crowd, member);
          assert.equal(row[2], bodyOf(outfitOf(e.m)), `${place.name} ${member}`);
          // (nearest first, within 45 m: by the distance the crowd measured from the cab's eye before the tumble met
          // them, as near-crowd.js measures it; a tumbling one is drawn where the tumble has them)
          const dist = e.dist;
          assert.ok(Math.abs(dist - Math.hypot(e.wx - eye.x, e.wy + 1 - eye.y, e.wz - eye.z)) < 0.2, `${place.name}: the cab's eye`);
          assert.ok(dist < CROWD_BODIES.reach, `${place.name}: ${dist.toFixed(1)} m`);
          assert.ok(dist >= last - 1e-9, `${place.name}: nearest first`);
          last = dist;
          const flags = row[9], down = Boolean(flags & FAN_BODY_FLAGS.ground);
          // (a standing or walking one's joints are solvePose's of their pose)
          if (!e.m.person?.fall) {
            const j = solvePose(e.m.d, e.pose);
            let at = CROWD_BODY_HEAD.length;
            for (const [name, size] of FAN_JOINTS) for (let i = 0; i < size; i++) assert.equal(row[at++], j[name][i], `${place.name} ${member} ${name}`);
            assert.equal(down, Boolean(e.pose.ground));
          }
          if (down) lying++;
          chosen++;
          if (t % 7) continue;
          // (posed both ways: the game's pose() in its own body, and nearFigure)
          const joints = {};
          let at = CROWD_BODY_HEAD.length;
          for (const [name, size] of FAN_JOINTS) { joints[name] = Array.from(row.subarray(at, at + size)); at += size; }
          joints.mouth = row[8];
          const pose = { ground: down, pointL: (flags & FAN_BODY_FLAGS.pointL) ? 1 : 0, pointR: (flags & FAN_BODY_FLAGS.pointR) ? 1 : 0 };
          const b = row[2], body = header.bodies[b], creation = poser.pose(b, []);
          const gameEntry = { m: { ...e.m, look: null }, wx: row[3], wy: row[4], wz: row[5], wh: row[6], dist: 1, pose };
          const theirs = poseOf(posing, gameEntry, joints);
          const ours = nearFigure(header, body, figureActor(header, body, creation), creation,
            { x: row[3], y: row[4], z: row[5], heading: row[6], H: row[7], height: heights.get(files[b]), joints,
              upright: Boolean(flags & FAN_BODY_FLAGS.upright), ground: down, pointL: Boolean(flags & FAN_BODY_FLAGS.pointL), pointR: Boolean(flags & FAN_BODY_FLAGS.pointR) },
            { skin: skins[b], shoes: shoesOf(skins[b]) });
          body.skeleton.forEach((g, k) => {
            const gm = theirs.bones.get(header.bones[g]);
            if (!gm) return;
            for (let c = 0; c < 3; c++) worst = Math.max(worst, Math.abs(ours.world[k * 16 + 12 + c] - gm[12 + c]));
          });
          worstLift = Math.max(worstLift, Math.abs(ours.lift - theirs.lift));
          if (theirs.lift > 0) lifted++;
          posed++;
        }
      }
      if (!beyond.includes(place)) assert.ok(seen > 100, `${place.name}: bodies on ${seen} ticks`);
    }
    // (only the Powell Street line at Market, a kilometre from the drive's streets, lies beyond them)
    assert.ok(beyond.length <= 1 && beyond.every((p) => p.name === 'a cable car line' && p.z > 1000), beyond.map((p) => p.name).join());
    console.log(`# crowd bodies: ${chosen} chosen (${lying} down), ${posed} posed both ways, worst bone ${worst.toExponential(2)} m, worst lift ${worstLift.toExponential(2)} m, ${lifted} lifted`);
    assert.ok(posed > 500, `${posed} posed`);
    assert.ok(lying > 0, 'sitting or lying people at the cove in bodies');
    // (the game skins the shoes from its parsed file, the mirror from the scene's skin: micrometres apart)
    assert.ok(worst < 5e-6, `the bones are ${worst} m off the game's`);
    assert.ok(worstLift < 5e-6, `the lift is ${worstLift} m off the game's`);
  });
});

test('the drive core hands the places\' bodies over crowd by crowd, none without the near bodies, and the bundle the app runs hands the same', { timeout: 600_000 }, () => {
  const context = vm.createContext(Object.create(null));
  vm.runInContext(readFileSync(BUNDLE_FILE, 'utf8'), context, { filename: 'DriveCore.js' });
  context.sliceText = sliceText;
  const app = vm.runInContext('FogCityDriveCore.createBridge(sliceText)', context);
  const module = createBridge(sliceText);
  // (by the turnaround's queue, where the cable car line's waiting line stands too)
  const [cx, cz] = module.core.turnaroundCrowd.centre, x = cx + 18, z = cz;
  for (const b of [app, module]) b.core.placeCar({ x, y: b.core.ground(x, z), z, heading: -Math.PI / 2, speed: 0 });
  for (let t = 0; t < 30; t++) { app.tick(3, 0, 1, 0, 0, 0, 0); module.tick(3, 0, 1, 0, 0, 0, 0); app.events(); module.events(); }
  assert.equal(module.crowdBodies().length, 0, 'none without the near bodies');
  const text = JSON.stringify(nearRecord);
  app.nearPeople(text); module.nearPeople(text);
  let seen = 0;
  for (let t = 0; t < 120; t++) {
    app.tick(3, 0.12, 0, 0, 0, 0, 0); module.tick(3, 0.12, 0, 0, 0, 0, 0);
    app.events(); module.events();
    const mine = Array.from(module.crowdBodies());
    assert.deepEqual(Array.from(app.crowdBodies()), mine, `tick ${t}`);
    if (mine.length) seen++;
    // (the crowds in the order the core makes and steps them: the cable car lines, the turnaround, Jefferson Street, the cove;
    // then the park's groups and street acts, tests/park-bodies.spec-node.mjs)
    const c = module.core, each = [...c.cableLineCrowds, c.turnaroundCrowd, c.jeffersonCrowd, c.aquaticLife].filter(Boolean).flatMap((crowd) => Array.from(crowd.bodies(bodyOf)));
    each.push(...Array.from(c.parkLife.bodies(bodyOf)));
    assert.deepEqual(mine, each, `tick ${t}`);
  }
  assert.ok(seen > 100, `bodies on ${seen} ticks`);
});
