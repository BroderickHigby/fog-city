// Jefferson Street on the drive (core/jefferson.mjs), held to the game's own module (waterfront/wharf-west/jefferson.js
// jeffersonSteps, made in Node with its page drawing nothing): the circles a car meets there (the crab stands at Taylor, the
// wayfinding pylons, planters, lamp banners and bollards) at every half metre of the street, standing and after a car has
// knocked a stand about through the game's own knocks; the drive core asking them through the Hyde pier as the game does;
// the scenery pack holding each stand's triangles apart where the core stands it; and the cab driven into a stand, the
// app told where it lies as the game draws it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as T from 'three';
import { createJefferson } from '../core/jefferson.mjs';
import { createDriveCore } from '../core/drive-core.mjs';
import { createKnocks } from '../../waterfront/knockables/knocks.mjs';
import { knockedMatrix } from '../../waterfront/knockables/pose.js';
import { CRAB_STANDS, PYLONS, PLANTERS, BOLLARDS, BANNERS, streetPoint } from '../../waterfront/wharf-west/jefferson-site.mjs';
import { circleBlocked, meshGroundHeight } from '../../src/sim/world.ts';
import { CURB_BASE_LIFT } from '../../waterfront/curbs.mjs';
import { DT } from '../../src/sim/contract.ts';
import { withoutPage } from '../tools/game-crowd.mjs';
import { SLICE_FILE } from '../tools/export-slice.mjs';
import { SCENERY_DIR } from '../tools/capture-scenery.mjs';

const sliceText = readFileSync(SLICE_FILE('embarcadero'), 'utf8');
const manifest = JSON.parse(readFileSync(new URL('scenery.json', SCENERY_DIR('embarcadero')), 'utf8'));
// (a ground of its own, tilted, the same for both: the stands stand on whatever ground they are given)
const ground = (x, z) => 3.1 + 0.003 * (x + 1960) - 0.002 * (z + 1410);
/** The game's Jefferson Street props and the core's, over `floor`. */
async function both(floor = ground) {
  const game = await withoutPage(async () => {
    const G = await import('three');
    const { jeffersonSteps } = await import('../../waterfront/wharf-west/jefferson.js');
    const { runSteps } = await import('../../waterfront/air-perf/steps.mjs');
    return runSteps(jeffersonSteps(new G.Group(), floor));
  });
  return { game, mine: createJefferson(floor) };
}
/** Every `step` metres over the street's box and a little past it. */
function* street(step = 0.5) { for (let x = -2405; x <= -1635; x += step) for (let z = -1485; z <= -1315; z += step) yield { x, z }; }

test('a car meets the circles of Jefferson Street\'s stands, pylons, planters, banners and bollards the game\'s gives, at every half metre of the street, before and after the knocks are given them', async () => {
  const { game, mine } = await both();
  // (their places: the game's site module's, as its drawing functions stand them)
  assert.equal(mine.obstacles.length, PYLONS.length + PLANTERS.length + BANNERS.length + BOLLARDS.length);
  assert.deepEqual(mine.stands.map((s) => s.key), CRAB_STANDS.map((_, i) => `crab-stand:${i}`));
  const ask = (label) => {
    let asked = 0, met = 0;
    for (const p of street()) {
      const want = JSON.stringify(game.nearby(p));
      assert.equal(JSON.stringify(mine.nearby(p)), want, `${label} at ${p.x}, ${p.z}`);
      asked++;
      if (want !== '[]') met++;
    }
    console.log(`jefferson ${label}: ${asked} points asked, ${met} by its circles`);
    return met;
  };
  assert.ok(ask('standing') > 20000);
  const theirs = createKnocks(), ours = createKnocks();
  game.loosen(theirs);
  mine.loosen(ours);
  assert.ok(ask('loosened') > 20000);
  // (a stand's circles carry its knock key once loosened: the car's own list leaves them to the knocks)
  const [x, z] = streetPoint(CRAB_STANDS[0].x, CRAB_STANDS[0].off);
  assert.deepEqual([...new Set(mine.nearby({ x, z }).map((o) => o.knock).filter(Boolean))], ['crab-stand:0']);
});

test('a car driven into a crab stand knocks it as the game\'s knocks do, and the circles follow it', async () => {
  const { game, mine } = await both();
  const theirs = createKnocks(), ours = createKnocks();
  game.loosen(theirs);
  mine.loosen(ours);
  // (from the street at 7 m/s into the chowder stand on the corner plaza, then at 9 m/s into the first west of Taylor)
  for (const [i, speed] of [[4, 7], [0, 9]]) {
    const it = mine.stands[i];
    // (the street runs east at the bearing PI / 2 - yaw, the stand north of it: the car comes from the street, heading -yaw)
    const north = -it.yaw;
    let carA = { x: it.x - Math.sin(north) * 9, z: it.z + Math.cos(north) * 9, heading: north, speed, lateral: 0 }, carB = { ...carA };
    for (let t = 0; t < 120; t++) {
      for (const c of [carA, carB]) { c.x += Math.sin(c.heading) * c.speed * DT; c.z -= Math.cos(c.heading) * c.speed * DT; }
      carA = theirs.step(carA, DT);
      carB = ours.step(carB, DT);
      assert.deepEqual(carB, carA, `${it.key} tick ${t}: the car after the knocks`);
      if (t % 10) continue;
      for (let x = it.x - 8; x <= it.x + 8; x += 1) for (let z = it.z - 8; z <= it.z + 8; z += 1) {
        assert.equal(JSON.stringify(mine.nearby({ x, z })), JSON.stringify(game.nearby({ x, z })), `${it.key} tick ${t} at ${x}, ${z}`);
      }
    }
    assert.ok(ours.knocked(it.key), `${it.key} was struck`);
    assert.deepEqual(ours.pose(it.key), theirs.pose(it.key));
  }
});

test('the drive core asks Jefferson Street\'s props through the Hyde pier, its stands the knocks\' last source (the wharf, built after main.js\'s own, loosens them), and the pack holds each stand apart where the core stands it', () => {
  const core = createDriveCore(sliceText);
  const props = core.jefferson;
  assert.ok(props, 'the slice has the city\'s places, so Jefferson Street\'s props');
  // (on the drive's own ground, as wharf-west/index.js gives them: `meshGroundHeight(world, x, z)`)
  const own = createJefferson((x, z) => meshGroundHeight(core.world, x, z));
  assert.deepEqual(props.stands, own.stands);
  // (wharf-west/index.js: `hydePier.nearby = (p) => [...own(p), ...street.nearby(p)]`)
  let met = 0;
  for (const p of street(3)) {
    const got = core.placeContacts.each.hydePier(p), streetOnes = props.nearby(p);
    assert.deepEqual(got.slice(got.length - streetOnes.length), streetOnes, `at ${p.x}, ${p.z}`);
    if (streetOnes.length) met++;
  }
  assert.ok(met > 400, `${met} points meet them`);
  // (the pack: each stand's triangles held apart under its knock key, its place the core's, on the ground its counter stands on)
  const packed = manifest.furnishings.jefferson;
  assert.deepEqual(packed.map((s) => s.id), props.stands.map((s) => s.key));
  for (const [i, s] of packed.entries()) {
    const it = props.stands[i];
    assert.ok(Math.abs(s.x - it.x) < 1e-5 && Math.abs(s.z - it.z) < 1e-5, `${s.id}: where the core stands it`);
    assert.ok(Math.abs(s.y - it.y) < 0.01, `${s.id}: on the ground there (${s.y} vs ${it.y})`);
    assert.ok(Math.abs(s.yaw - it.yaw) < 1e-5, `${s.id}: turned as the core turns it`);
    assert.equal(s.kind, 'crab-stand');
    assert.ok(s.triangles > 300, `${s.id}: ${s.triangles} triangles, its counter, pots, posts, board and awning`);
  }
  // (and the street's props once, the near level only: wharf-west/jefferson.js's LOD)
  assert.deepEqual(Object.keys(manifest.kinds).filter((k) => /Jefferson Street props/.test(k)), ['Wharf west: Hyde pier fleet and Jefferson Street/Jefferson Street props']);
});

test('the cab driven from the street into a crab stand knocks it as the game\'s knocks throw it, and the app is told where it lies as the game draws it', () => {
  // (the chowder stand on the corner plaza east of Taylor, from the nearest point of the drive's ways)
  let tapped = null;
  const make = () => createDriveCore(sliceText, { knockTap: (car) => { tapped = car; } });
  const core = make();
  const it = core.jefferson.stands[4];
  let best = null;
  for (const way of core.ways) for (let s = way.from; s <= way.to; s += 1) {
    const p = way.route.at(s, 0), d = Math.hypot(p.x - it.x, p.z - it.z);
    if (!best || d < best.d) best = { d, p };
  }
  assert.ok(best.d < 15, `the drive passes ${best.d.toFixed(1)} m from it`);
  const dx = (it.x - best.p.x) / best.d, dz = (it.z - best.p.z) / best.d;
  const heading = Math.atan2(dx, -dz), back = Math.min(9, best.d);
  const x = it.x - dx * back, z = it.z - dz * back;
  core.placeCar({ x, z, heading, y: core.ground(x, z), speed: 7 });
  // The game's own knockables beside the core's, with the game's Jefferson Street as their source, as main.js makes them and the wharf loosens the stands
  const game = createKnocks({ floor: (px, pz) => core.ground(px, pz) + CURB_BASE_LIFT + core.tireHeight(px, pz), blocked: (px, pz, r) => circleBlocked(core.world, px, pz, r), people: () => [] });
  const theirs = createJefferson((px, pz) => meshGroundHeight(core.world, px, pz));
  theirs.loosen(game);
  let struck = -1, rested = -1, checked = 0;
  for (let t = 0; t < 600 && rested < 0; t++) {
    core.step({ throttle: 0.3, steer: 0 });
    const events = core.takeEvents().filter((e) => e.type === 'knock' && e.id === it.key);
    const after = game.step(tapped, DT);
    if (struck < 0) {
      if (!game.knocked(it.key)) { assert.equal(events.length, 0, `tick ${t}`); continue; }
      struck = t;
      assert.deepEqual([core.car.x, core.car.z, core.car.speed], [after.x, after.z, after.speed], 'the car after the blow, as the game\'s knocks leave it');
    }
    const pose = game.pose(it.key), e = events[0];
    if (pose.rest && !e) { rested = t; break; }
    assert.ok(e, `tick ${t}: the stand is told`);
    assert.equal(e.kind, 'crab-stand');
    // (jefferson.js looseStand: the stand's model about its base at no turn, drawn by knockedMatrix, piece-view.js; the app's piece
    // stands at its yaw already, so it is told q past it)
    const want = knockedMatrix(pose, new T.Matrix4()).multiply(new T.Matrix4().makeRotationY(-it.yaw));
    const got = new T.Matrix4().makeTranslation(e.x, e.y, e.z).multiply(new T.Matrix4().makeRotationFromQuaternion(new T.Quaternion().fromArray(e.q)));
    for (let i = 0; i < 16; i++) assert.ok(Math.abs(got.elements[i] - want.elements[i]) < 1e-9, `tick ${t}: element ${i} of its drawn pose`);
    checked++;
    if (pose.rest) rested = t;
  }
  assert.ok(struck >= 0 && struck < 200, `struck on tick ${struck}`);
  assert.ok(rested > struck && checked > 5, `it moved for ${rested - struck} ticks`);
  // (gone from everyone's circles once knocked; a new drive stands it again)
  assert.equal(core.jefferson.nearby({ x: it.x, z: it.z }).some((c) => c.knock === it.key), false);
  core.reset();
  assert.equal(core.jefferson.nearby({ x: it.x, z: it.z }).some((c) => c.knock === it.key), true);
});
