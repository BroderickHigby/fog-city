// The groups of people doing things together on Marina Green and in Golden Gate Park (the web
// game's waterfront/park-life/index.js). The drive core steps them with core/park-life.mjs, whose
// update mirrors index.js's (drift-guard.spec-node.mjs pins its lines) and whose figures are drawn
// by the game's own figures.js; here the drive's parts are held to the game's own index.js, built
// for Node and run beside it (tools/game-park-life.mjs), part for part: the same shapes in the same
// drawing order, the same matrices and colours, along the opening course and the whole park ride,
// and in the drive core as the cab drives the course. And the Swift kit's reference, the game's
// figures drawn where the drive lists them (export-reference.mjs exportParkLifeReference), is fresh.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createDriveCore, BOATS_EYE_M } from '../core/drive-core.mjs';
import { createParkLife, PARK_SHAPES, PARK_PART, PARK_HAIR, PARK_LIFE } from '../core/park-life.mjs';
import { createBridge, MODES } from '../core/bridge.mjs';
import { BUNDLE_FILE } from '../tools/build-core.mjs';
import { SLICE_FILE } from '../tools/export-slice.mjs';
import { gameParkLife, coreFigureParts } from '../tools/game-park-life.mjs';
import { exportParkLifeReference, PARK_LIFE_REFERENCE_FILE } from '../tools/export-reference.mjs';
import { exportParkLife } from '../tools/export-scene.mjs';
import { readFCMesh } from '../tools/fcmesh.mjs';
import { meshGroundHeight, cellKey } from '../../src/sim/world.ts';
import { TILE_SIZE_M } from '../../src/geo/project.ts';
import { DT } from '../../src/sim/contract.ts';

const sliceText = readFileSync(SLICE_FILE('embarcadero'), 'utf8');

/** Every part the game draws, shape by shape, is the drive's: returns the parts compared and the worst difference. */
function sameParts(game, core) {
  const want = game.figures(), got = coreFigureParts(core, PARK_SHAPES, PARK_PART);
  let parts = 0, worst = 0;
  for (const k of PARK_SHAPES) {
    assert.equal(got[k].length, want[k].count, `the game draws ${want[k].count} of ${k}, the drive ${got[k].length}`);
    got[k].forEach((part, i) => {
      const m = want[k].matrices.subarray(i * 16, i * 16 + 16), c = want[k].colours.subarray(i * 3, i * 3 + 3);
      const ref = [m[0], m[1], m[2], m[4], m[5], m[6], m[8], m[9], m[10], m[12], m[13], m[14], c[0], c[1], c[2]];
      for (let j = 0; j < 15; j++) worst = Math.max(worst, Math.abs(ref[j] - part[j]));
      parts++;
    });
  }
  // (the game's instance matrices and colours are float32: a place 5 km out is good to half a millimetre)
  assert.ok(worst < 1e-3, `the drive's parts are the game's to ${worst}`);
  return { parts, worst };
}

test('the drive\'s park life is the game\'s own index.js, part for part, along the opening course and the whole park ride', { timeout: 900_000 }, async () => {
  const drive = createDriveCore(sliceText);
  const world = drive.world;
  const ground = (x, z) => meshGroundHeight(world, x, z);
  const grounded = (x, z) => world.tileGround.has(cellKey(Math.floor(x / TILE_SIZE_M), Math.floor(z / TILE_SIZE_M)));
  const core = createParkLife({ ground }), game = await gameParkLife(ground);
  const step = 13 * DT;
  let ticks = 0, compared = 0, most = { live: 0, parts: 0 }, parts = 0, worst = 0;
  const venues = new Set(), activities = new Set();
  for (const way of drive.ways) {
    const line = way.route;
    for (let s = way.from; s <= way.to; s += step) {
      const p = line.at(s, line.lane(s)), car = { x: p.x, z: p.z, speed: 13 };
      const eye = { x: p.x, y: ground(p.x, p.z) + BOATS_EYE_M, z: p.z };
      core.step(DT, eye, car);
      game.update(DT, eye, car);
      ticks++;
      if (!core.awake || ticks % 10) continue;
      // (the slice holds the ground of every group the drive comes near)
      for (const g of core.groups) if (g.live) { assert.ok(grounded(g.x, g.z), `group ${g.id} (${g.activity}) stands on ground the slice holds`); venues.add(g.venue); activities.add(g.activity); }
      const same = sameParts(game, core);
      compared++;
      parts += same.parts;
      worst = Math.max(worst, same.worst);
      most = { live: Math.max(most.live, core.stats.live), parts: Math.max(most.parts, core.stats.parts) };
    }
  }
  console.log(`park life: ${compared} frames of ${ticks} compared, ${parts} parts, worst ${worst.toExponential(2)}; at most ${most.live} groups and ${most.parts} parts; venues ${[...venues].join(', ')}; ${activities.size} activities`);
  assert.ok(compared > 500, 'awake for a good part of the drive');
  assert.ok(venues.has('marina') && venues.size > 2, 'Marina Green and the park\'s own venues');
  assert.ok(most.live >= 15 && most.parts > 2000, 'the park busy at its busiest');
});

test('the drive core steps the park as the cab goes: asleep at the Ferry Building, the game\'s own groups by Marina Green at the finish', { timeout: 600_000 }, async () => {
  const core = createDriveCore(sliceText);
  const ground = (x, z) => meshGroundHeight(core.world, x, z);
  const game = await gameParkLife(ground);
  // (at the start: no group within WAKE_M of the cab)
  const start = core.parkLifeInfo();
  assert.deepEqual([start.shapes, start.hair, start.part, start.groups.length], [PARK_SHAPES, PARK_HAIR, PARK_PART, 0]);
  assert.equal(core.parkLifePacked().length, 0);
  const bridge = createBridge(sliceText);
  assert.equal(bridge.parkLifeVersion(), 0, 'the bridge says how many times the groups changed');
  assert.deepEqual(JSON.parse(bridge.parkLife()).groups, []);
  let last, woke = -1, ticks = 0, compared = 0;
  for (let i = 0; i < 60 * 600; i++) {
    last = core.stepAssist({ cruise: 13 });
    ticks++;
    // (main.js frame, after the step: the car as drawn, the camera the cab's)
    const car = core.car;
    game.update(DT, { x: car.x, y: car.y + BOATS_EYE_M, z: car.z }, { x: car.x, z: car.z, speed: car.speed });
    if (core.parkLife.awake && woke < 0) woke = ticks;
    if (core.parkLife.awake && ticks % 20 === 0) { sameParts(game, core.parkLife); compared++; }
    if (last.finished && Math.abs(last.speed) < 0.05) break;
  }
  assert.equal(last.finished, 1, 'the assisted drive reached the line');
  assert.ok(woke > 0 && compared > 20, `the park woke at tick ${woke} of ${ticks}`);
  sameParts(game, core.parkLife);
  // (by the line the groups on Marina Green are live, as the app reads them)
  const info = core.parkLifeInfo(), packed = core.parkLifePacked();
  const marina = info.groups.filter((g) => g.venue === 'marina');
  assert.ok(marina.length >= 5, `${marina.length} groups on Marina Green`);
  assert.equal(packed.length, info.groups.reduce((n, g) => n + g.members.reduce((k, m) => k + m.length, 0), 0) * PARK_PART);
  for (const g of info.groups) {
    assert.ok(Math.hypot(g.origin[0] - core.car.x, g.origin[2] - core.car.z) < PARK_LIFE.liveM + 60, 'a live group is within reach');
    for (const m of g.members) for (const [shape, r, gg, b] of m) assert.ok(shape >= 0 && shape < PARK_SHAPES.length && [r, gg, b].every((c) => c >= 0 && c <= 1.5));
  }
});

test('the bundle the app runs, in a bare JavaScript context, tells the park\'s groups and poses as the core module does', { timeout: 600_000 }, () => {
  const context = vm.createContext(Object.create(null));
  vm.runInContext(readFileSync(BUNDLE_FILE, 'utf8'), context, { filename: 'DriveCore.js' });
  context.sliceText = sliceText;
  const bridge = vm.runInContext('FogCityDriveCore.createBridge(sliceText)', context);
  const module = createDriveCore(sliceText);
  let last, compared = 0, version = -1, read = 0;
  for (let t = 0; t < 60 * 600; t++) {
    bridge.tick(MODES.assist, 13, 0, 0, 0, 0);
    last = module.stepAssist({ cruise: 13 });
    if (t % 30) continue;
    assert.equal(bridge.parkLifeVersion(), module.parkLife.version, `tick ${t}`);
    // (as DriveLoop reads it: the groups only when they changed, the poses while there are groups)
    if (bridge.parkLifeVersion() !== version) {
      version = bridge.parkLifeVersion(); read++;
      assert.equal(bridge.parkLife(), JSON.stringify(module.parkLifeInfo()), `tick ${t}`);
    }
    if (module.parkLife.awake) { assert.deepEqual(Array.from(bridge.parkLifePoses()), Array.from(module.parkLifePacked()), `tick ${t}`); compared++; }
    if (last.finished && Math.abs(last.speed) < 0.05) break;
  }
  assert.equal(last.finished, 1, 'the assisted drive reached the line');
  assert.ok(compared > 20 && read > 2, `${compared} poses and ${read} group lists compared`);
});

test('the park\'s figures are the game\'s own shapes, and the Swift kit\'s reference is fresh', async () => {
  const { file, view } = exportParkLife();
  const mesh = readFCMesh(file);
  assert.deepEqual(view.shapes, PARK_SHAPES);
  assert.deepEqual(view.hair, PARK_HAIR);
  assert.equal(view.part, PARK_PART);
  assert.deepEqual(mesh.header.materials.map((m) => [m.name, m.roughness, m.metallic]), [['park-figure', 0.82, 0], ['park-hair', 0.6, 0]]);
  for (const k of PARK_SHAPES) {
    const node = mesh.header.nodes.find((n) => n.name === view.nodes[k].node);
    assert.ok(node && node.parts.length === 1, `${k} is one part`);
    const part = mesh.part(node.parts[0]);
    assert.equal(node.parts[0].material, PARK_HAIR.includes(k) ? 1 : 0);
    assert.equal(part.colors.length, part.positions.length, `${k} keeps its vertex colours`);
    assert.equal(part.positions.length / 3, view.nodes[k].vertices);
  }
  const fresh = await exportParkLifeReference();
  assert.equal(readFileSync(PARK_LIFE_REFERENCE_FILE, 'utf8'), JSON.stringify(fresh) + '\n', 'stale: run node visionos/tools/export-reference.mjs');
  assert.ok(fresh.corners.length > 100 && fresh.info.groups.length === 3);
});
