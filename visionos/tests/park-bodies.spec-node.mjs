// The park's groups' and street acts' nearest grown-ups in the game's skinned crowd bodies (waterfront/park-life/
// index.js on a computer: one pool of park-life/near-bodies.js bodies for all of them) against the game's own modules:
//  - the chooser keeps index.js's numbers, and its bodyReach and skinnedFirst give what the game's own give;
//  - the pool takes whom the game's own skinnedFirst and near.choose take, with the reach moving as the game's;
//  - by the street acts along the drive (friends with cups, the cart's line with cones, a duel with baguettes and
//    phones, skaters, a guitar player, a tour group), stopped and rolling by, the chosen are the first 14 of the
//    game's skinnedFirst of the core's draw list, each with the joints of their figure, the body near-bodies.js
//    outfitOf deals and the switches pose() reads, the hand that holds a cup among them;
//  - each one, posed in their body by tools/near-pose.mjs nearFigure (the kit's CrowdBodyPose copies it line for
//    line), has every bone where the game's own pose() puts it, a cup's hand closed as its grip closes it;
//  - what they hold goes where the game puts it on the body: a cup or cone in the closed hand (near.held), a
//    phone or baguette at the palm (near.palm), a guitar, skates or a hat lifted with the body (draw()'s lift);
//  - through the bridge, the bundle's numbers are the module's, and none without the near bodies.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import * as THREE from 'three';
import { createDriveCore } from '../core/drive-core.mjs';
import { createBridge } from '../core/bridge.mjs';
import { createParkBodies, skinnedFirst, bodyReach, PARK_BODIES, PARK_BODY_FLAGS, HELD_UPRIGHT, parkBodyId } from '../core/park-bodies.mjs';
import { CROWD_BODY_ROW, CROWD_BODY_HEAD, outfitOf, bodyFlags } from '../core/crowd-bodies.mjs';
import { PARK_BODY_PROP, PARK_PROPS, BODY_PROP } from '../core/park-life.mjs';
import { FAN_JOINTS, FAN_BODY_FLAGS } from '../core/fans.mjs';
import { liveCaps } from '../../waterfront/park-life/places.mjs';
import { rand } from '../../waterfront/park-life/rig.mjs';
import { gameParkLifeModule } from '../tools/game-park-life.mjs';
import { gameNearBodies, nearCore, writeNearClips, readNearClips } from '../tools/game-near-bodies.mjs';
import { withGameFigureBodies, gameFigureHeights } from '../tools/game-figure-bodies.mjs';
import { nearPoser, figureActor, nearFigure, shoesOf, placeBodyProp } from '../tools/near-pose.mjs';
import { readSkin } from '../tools/fcskin.mjs';
import { SLICE_FILE } from '../tools/export-slice.mjs';
import { BUNDLE_FILE } from '../tools/build-core.mjs';
import { CROWD_FILES } from '../../src/render/crowd-humans.ts';
import { CLOSE_M } from '../../waterfront/park-life/near-bodies.js';
import { PARK_STOP_ACTS, parkStop, parkGrounded, roadBy } from '../tools/park-stops.mjs';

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
const game = await gameParkLifeModule();

test('the chooser keeps index.js\'s numbers, and its bodyReach and skinnedFirst give what the game\'s give', () => {
  assert.equal(PARK_BODIES.nearM, game.NEAR_M);
  assert.equal(PARK_BODIES.nearFarM, game.NEAR_FAR_M);
  assert.equal(PARK_BODIES.actNearMax, game.ACT_NEAR_MAX);
  assert.equal(PARK_BODIES.reachFrom, game.REACH_FROM);
  assert.equal(PARK_BODIES.reachMps, game.REACH_MPS);
  assert.equal(PARK_BODIES.close, CLOSE_M);
  assert.equal(PARK_BODIES.max, liveCaps(false).near, 'places.mjs liveCaps: one pool of 14');
  assert.deepEqual([...HELD_UPRIGHT].sort(), ['bottle', 'cone', 'cup']);
  assert.equal(parkBodyId(397, 3), 11_000_000 + 397 * 64 + 3);
  for (let i = 0; i < 400; i++) {
    const was = 90 * rand(i, 1), dt = [1 / 60, 1 / 30, 0.2, 2][i % 4], moving = i % 3 === 0;
    assert.equal(bodyReach(was, moving, dt), game.bodyReach(was, moving, dt));
  }
  for (let round = 0; round < 80; round++) {
    const list = [];
    for (let i = 0; i < 50; i++) {
      const act = rand(round * 100 + i, 2) < 0.4, kind = rand(round * 100 + i, 3) < 0.1 ? 'kid' : 'adult';
      list.push({ g: { act }, m: { kind }, wx: 0, wz: 0, dist: 70 * rand(round * 100 + i, 4), body: rand(round * 100 + i, 5) < 0.05 ? {} : null });
    }
    const reach = 26 + 34 * rand(round, 6);
    assert.deepEqual(skinnedFirst(list, reach).map((e) => list.indexOf(e)), game.skinnedFirst(list, reach).map((e) => list.indexOf(e)), `round ${round}`);
  }
  // (the park's groups keep apart from the places' crowds' 9000s, and each has fewer than 64 members: every body's id its own)
  const core = createDriveCore(sliceText);
  for (const g of core.parkLife.groups) assert.ok(g.id < 9000 || g.id >= 10000, `group ${g.id}`);
});

test('the pool takes whom the game\'s own skinnedFirst and near.choose take, the reach moving as the game\'s', async () => {
  await withGameFigureBodies(async ({ make, settle }) => {
    const pool = make(PARK_BODIES.max, { shoeContact: true });
    await settle(pool, CROWD_FILES.map((_, i) => ({ kind: 'adult', role: 'visitor', seed: 8 * i, d: null })));
    const bodies = createParkBodies();
    let reach = game.NEAR_FAR_M, chosenAll = 0, beyondClose = 0;
    let least = Infinity;
    for (let round = 0; round < 500; round++) {
      // (a street full of groups and acts round the eye; the cab speeding up for 100 frames, then slowing down)
      const moving = Math.floor(round / 100) % 2 === 1, dt = 1 / 60, list = [];
      for (let i = 0; i < 60; i++) {
        const act = i % 3 === 0, kind = i % 11 === 5 ? 'kid' : 'adult';
        list.push({ g: { act, id: i >> 2 }, m: { kind, seed: 5000 + round * 7 + i }, i: i & 3, wx: 0, wz: 0, dist: 65 * rand(round * 100 + i, 7), body: null });
      }
      const chosen = bodies.choose(list, moving, dt);
      reach = game.bodyReach(reach, moving, dt);
      assert.equal(bodies.reach, reach, `round ${round}`);
      least = Math.min(least, reach);
      const want = [...pool.choose(game.skinnedFirst(list, reach))];
      assert.deepEqual([...chosen].map((e) => list.indexOf(e)), want.map((e) => list.indexOf(e)), `round ${round}`);
      chosenAll += want.length;
      beyondClose += want.filter((e) => e.dist > CLOSE_M).length;
    }
    assert.equal(least, game.NEAR_M, 'the reach came down to NEAR_M while the cab went fast');
    assert.equal(reach, game.NEAR_FAR_M, 'and back out to NEAR_FAR_M once it slowed');
    assert.ok(chosenAll > 2000 && beyondClose > 1000, `${chosenAll} chosen, ${beyondClose} beyond 12 m`);
  });
});

test('by the street acts along the drive the nearest are chosen with their figures\' joints, posed where the game\'s pose puts them, and what they hold goes where the game puts it', { timeout: 1_800_000 }, async () => {
  const core = createDriveCore(sliceText);
  core.populate(peopleText);
  core.nearPeople(nearRecord);
  const slice = JSON.parse(sliceText), park = core.parkLife;
  // (the drive core's park: a group on ground the slice does not hold is never drawn, nor in a body)
  const grounded = parkGrounded(core);
  await withGameFigureBodies(async ({ make, settle, poseOf }) => {
    const posing = make(1, { shoeContact: true }), pool = make(PARK_BODIES.max, { shoeContact: true });
    await settle(posing, CROWD_FILES.map((_, i) => ({ kind: 'adult', role: 'visitor', seed: 8 * i, d: null })));
    const header = poser.header, cone = PARK_PROPS.indexOf('cone');
    let worst = 0, worstLift = 0, worstProp = 0, posed = 0, chosen = 0, holding = 0, acts = 0, places = 0;
    const kinds = [0, 0, 0], types = new Set();
    for (const activity of PARK_STOP_ACTS) {
      // (the act of that kind nearest a road the cab can be set on: a road off the drive's course sets it back on the course)
      if (!parkStop(core, slice, activity)) continue;
      places++;
      let seen = 0;
      for (let t = 0; t < 240; t++) {
        const was = core.frame();
        core.stepDigital(t >= 120 && Math.abs(was.speed ?? 0) < 2 ? { gas: true } : {});
        core.takeEvents();
        const car = core.frame();
        // (the tick the drive sets a cab that left the roads back on its course, the park chose from where it was)
        if (Math.hypot(car.x - was.x, car.z - was.z) > 1) continue;
        const rows = park.bodies(bodyOf), count = rows.length / CROWD_BODY_ROW;
        assert.ok(count <= PARK_BODIES.max, `${activity}: ${count}`);
        // (the game: `const nearSet = near.choose(skinnedFirst(drawList, reach, view))`, everybody round the eye seen)
        const list = park.frameList().filter((e) => grounded(e.g.x, e.g.z));
        const want = [...pool.choose(game.skinnedFirst(list, park.bodyPool.reach))];
        pool.begin(); pool.end(0);
        assert.equal(count, want.length, `${activity} tick ${t}`);
        if (!count) continue;
        seen++;
        const props = park.bodyPropsPacked();
        for (let n = 0; n < count; n++) {
          const row = rows.subarray(n * CROWD_BODY_ROW, (n + 1) * CROWD_BODY_ROW), e = want[n];
          assert.equal(row[0], e.g.id, `${activity} tick ${t}: the game's ${n}th`);
          assert.equal(row[1], e.i);
          assert.equal(row[2], bodyOf(outfitOf(e.m)));
          assert.deepEqual(Array.from(row.slice(3, 8)), [e.wx, e.wy, e.wz, e.wh, e.m.d.H]);
          const holds = e.m.holds === 'wrL' ? PARK_BODY_FLAGS.holdL : e.m.holds === 'wrR' ? PARK_BODY_FLAGS.holdR : 0;
          assert.equal(row[9], bodyFlags(e) | holds);
          let at = CROWD_BODY_HEAD.length;
          for (const [name, size] of FAN_JOINTS) for (let i = 0; i < size; i++) assert.equal(row[at++], e.j[name][i], `${activity} ${name}`);
          if (e.g.act) acts++;
          if (holds) holding++;
          chosen++;
          if (t % 7 || e.m.look?.print) continue;
          // (posed both ways: the game's pose() in its own body, its hand round a cup closed, and nearFigure)
          const joints = {};
          at = CROWD_BODY_HEAD.length;
          for (const [name, size] of FAN_JOINTS) { joints[name] = Array.from(row.subarray(at, at + size)); at += size; }
          joints.mouth = row[8];
          const flags = row[9], down = Boolean(flags & FAN_BODY_FLAGS.ground);
          const pose = { ground: down, pointL: (flags & FAN_BODY_FLAGS.pointL) ? 1 : 0, pointR: (flags & FAN_BODY_FLAGS.pointR) ? 1 : 0 };
          const member = { ...e.m, look: null };
          const theirs = poseOf(posing, { m: member, wx: row[3], wy: row[4], wz: row[5], wh: row[6], dist: 1, pose }, joints);
          const b = row[2], body = header.bodies[b], creation = poser.pose(b, []), actor = figureActor(header, body, creation);
          const ours = nearFigure(header, body, actor, creation,
            { x: row[3], y: row[4], z: row[5], heading: row[6], H: row[7], height: heights.get(files[b]), joints,
              upright: Boolean(flags & FAN_BODY_FLAGS.upright), ground: down, pointL: Boolean(flags & FAN_BODY_FLAGS.pointL), pointR: Boolean(flags & FAN_BODY_FLAGS.pointR),
              holds: e.m.holds ?? null },
            { skin: skins[b], shoes: shoesOf(skins[b]) });
          body.skeleton.forEach((g, k) => {
            const gm = theirs.bones.get(header.bones[g]);
            if (!gm) return;
            for (let c = 0; c < 3; c++) worst = Math.max(worst, Math.abs(ours.world[k * 16 + 12 + c] - gm[12 + c]));
          });
          worstLift = Math.max(worstLift, Math.abs(ours.lift - theirs.lift));
          posed++;
          // (their props: the game's attachProp with `rec.near` on its own posed body, against placeBodyProp on ours)
          const id = parkBodyId(row[0], row[1]);
          for (let k = 0; k < props.length / PARK_BODY_PROP; k++) {
            const p = props.subarray(k * PARK_BODY_PROP, (k + 1) * PARK_BODY_PROP);
            if (p[1] !== id) continue;
            const prop = { kind: p[0], side: p[2], type: p[3], figure: Array.from(p.subarray(5, 17)), at: Array.from(p.subarray(17, 20)) };
            const mine = placeBodyProp(prop, { actor, world: ours.world, lift: ours.lift }, cone);
            const joint = prop.side === 0 ? 'wrL' : 'wrR', want12 = prop.figure.slice();
            const heldAt = new THREE.Vector3(), heldUp = new THREE.Vector3();
            if (prop.kind === BODY_PROP.held && posing.held(member, joint, heldAt, heldUp)) {
              if (prop.type === cone) heldAt.addScaledVector(heldUp, 0.05);
              const m = new THREE.Matrix4().compose(heldAt, new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), heldUp), new THREE.Vector3(1, 1, 1)).elements;
              want12.splice(0, 12, ...[0, 1, 2, 4, 5, 6, 8, 9, 10, 12, 13, 14].map((i) => m[i]));
            } else if (prop.kind === BODY_PROP.held || prop.kind === BODY_PROP.palm) {
              const palm = posing.palm(member, joint);
              for (let c = 0; c < 3; c++) want12[9 + c] = prop.figure[9 + c] - prop.at[c] + palm[c];
            } else want12[10] += theirs.lift;
            for (let c = 0; c < 12; c++) worstProp = Math.max(worstProp, Math.abs(mine[c] - want12[c]));
            kinds[prop.kind]++;
            types.add(PARK_PROPS[prop.type]);
          }
        }
      }
      assert.ok(seen > 60, `${activity}: bodies on ${seen} ticks`);
    }
    console.log(`# park bodies: ${places} acts stopped by, ${chosen} chosen (${acts} of acts, ${holding} holding cups), ${posed} posed both ways, worst bone ${worst.toExponential(2)} m, worst lift ${worstLift.toExponential(2)} m; props ${kinds[0]} lifted, ${kinds[1]} at the palm, ${kinds[2]} held checked (${[...types].join(', ')}), worst ${worstProp.toExponential(2)}`);
    assert.ok(places >= 6, `${places} acts by the roads`);
    assert.ok(posed > 300 && holding > 20, `${posed} posed, ${holding} holding`);
    assert.ok(kinds.every((n) => n > 5), `props of each kind: ${kinds.join(', ')}`);
    assert.ok(worst < 5e-6, `the bones are ${worst} m off the game's`);
    assert.ok(worstLift < 5e-6, `the lift is ${worstLift} m off the game's`);
    assert.ok(worstProp < 5e-6, `the props are ${worstProp} off the game's`);
  });
});

test('the drive core hands the park\'s bodies and their props over after the places\' crowds, none without the near bodies, and the bundle the app runs hands the same', { timeout: 600_000 }, () => {
  const context = vm.createContext(Object.create(null));
  vm.runInContext(readFileSync(BUNDLE_FILE, 'utf8'), context, { filename: 'DriveCore.js' });
  context.sliceText = sliceText;
  const app = vm.runInContext('FogCityDriveCore.createBridge(sliceText)', context);
  const module = createBridge(sliceText);
  // (by the friends with cups on the Embarcadero's sidewalk)
  const slice = JSON.parse(sliceText), g = module.core.parkLife.groups.filter((g) => g.activity === 'town-friends').map((g) => ({ g, road: roadBy(slice, g.x, g.z) })).sort((a, b) => a.road.d - b.road.d)[0];
  for (const b of [app, module]) b.core.placeCar({ x: g.road.x, y: b.core.ground(g.road.x, g.road.z), z: g.road.z, heading: g.road.heading, speed: 0 });
  for (let t = 0; t < 30; t++) { app.tick(3, 0, 1, 0, 0, 0, 0); module.tick(3, 0, 1, 0, 0, 0, 0); app.events(); module.events(); }
  assert.equal(module.crowdBodies().length, 0, 'no bodies without the near bodies');
  assert.equal(module.parkBodyProps().length, 0, 'no body props without the near bodies');
  const text = JSON.stringify(nearRecord);
  app.nearPeople(text); module.nearPeople(text);
  let seen = 0, held = 0;
  for (let t = 0; t < 120; t++) {
    app.tick(3, 0.05, 0, 0, 0, 0, 0); module.tick(3, 0.05, 0, 0, 0, 0, 0);
    app.events(); module.events();
    const mine = Array.from(module.crowdBodies()), props = Array.from(module.parkBodyProps());
    assert.deepEqual(Array.from(app.crowdBodies()), mine, `tick ${t}`);
    assert.deepEqual(Array.from(app.parkBodyProps()), props, `tick ${t}`);
    const c = module.core, each = [...c.cableLineCrowds, c.turnaroundCrowd, c.jeffersonCrowd, c.aquaticLife].filter(Boolean).flatMap((crowd) => Array.from(crowd.bodies(bodyOf)));
    assert.deepEqual(mine, [...each, ...Array.from(c.parkLife.bodies(bodyOf))], `tick ${t}`);
    if (c.parkLife.bodies(bodyOf).length) seen++;
    held += props.length / PARK_BODY_PROP;
  }
  assert.ok(seen > 100 && held > 100, `park bodies on ${seen} ticks, ${held} props`);
});
