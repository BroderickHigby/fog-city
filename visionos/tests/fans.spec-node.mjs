// The opening race's fans in the visionOS drive against their source, the web game's race fans
// (waterfront/race/fans.mjs, fans-city.mjs and the race view fans-view.js createFans):
//  - the record is the game's cast, fan for fan, with the look the game's view gives each (member),
//    and a fresh export of it is the committed one;
//  - through a whole race with the game's race test driver, every tick, the core draws the fans the
//    game's view draws (those within its reach of the eye, none where the street's furniture
//    stands, the nearest first, as many as its budget) posed exactly as the view poses them (the
//    game's fanPose and solvePose on the view's clock, turned to the car), holding the cards as the
//    view holds them, one card a slogan; the app's own drawing (half posed a tick) is never more
//    than a tick behind that;
//  - they cheer when the game's race says so: from the grid to the result, and after a paid finish
//    near the line; not in a free drive;
//  - through the bridge, the bundle's numbers are the module's.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createDriveCore } from '../core/drive-core.mjs';
import { restoreFans, holdCard, FAN_VIEW, FAN_CHEER, FAN_LOOK, FAN_HEAD, FAN_BODY, FAN_JOINTS, FAN_ROW, FAN_ACTIONS } from '../core/fans.mjs';
import { FANS_FILE, gameFans, exportFans } from '../tools/export-fans.mjs';
import { fanPose, furnitureBlocksFans, SIGNS } from '../../waterfront/race/fans.mjs';
import { bodyDims, solvePose } from '../../waterfront/park-life/rig.mjs';
import { DT } from '../../src/sim/contract.ts';
import { SLICE_FILE } from '../tools/export-slice.mjs';
import { BUNDLE_FILE } from '../tools/build-core.mjs';

const json = readFileSync(SLICE_FILE('embarcadero'), 'utf8');
const recordText = readFileSync(FANS_FILE('embarcadero'), 'utf8');
const record = JSON.parse(recordText);
const sceneryText = readFileSync(new URL('../FogCityVision/Resources/Scenery/embarcadero/scenery.json', import.meta.url), 'utf8');
const knockables = JSON.parse(sceneryText).furnishings.knockables;
const game = await gameFans();
const col = (k) => FAN_HEAD.indexOf(k);

test('the record is the game\'s cast along the opening course, each fan with the look the game\'s view gives them', async () => {
  const back = restoreFans(recordText);
  assert.equal(back.fans.length, game.length);
  assert.ok(game.length > 1500 && game.length < 2500);
  for (const [i, f] of game.entries()) {
    const r = back.fans[i];
    for (const k of ['x', 'y', 'z', 's', 'heading', 'side', 'seed', 'action', 'sign', 'slot']) assert.equal(r[k], f[k], `fan ${i} ${k}`);
    const { look, d } = f.m;
    for (const k of FAN_LOOK) assert.deepEqual([...r.look[k]], [...look[k]], `fan ${i} ${k}`);
    for (const k of ['style', 'skirt', 'shorts', 'shortSleeve', 'skates']) assert.equal(r.look[k], look[k], `fan ${i} ${k}`);
    assert.equal(Boolean(r.look.print), Boolean(look.print));
    // (the same body again from the record's height and build)
    assert.deepEqual(bodyDims({ height: r.height, build: r.build }), d);
  }
  assert.deepEqual(new Set(game.map((f) => f.action)), new Set(FAN_ACTIONS));
  assert.equal((await exportFans('embarcadero', game)).fansVersion, record.fansVersion, 'stale fans record: run node visionos/tools/export-fans.mjs');
});

/**
 * The game's view beside the core (fans-view.js createFans frame): its choice of fans round the eye
 * (the eye where the core puts it, the cab lifted to the sphere's height; no camera frustum), and
 * each one posed as it poses them, with the look member gives them.
 */
function gameView() {
  const occupied = furnitureBlocksFans(knockables);
  const { budget, reach } = FAN_VIEW.full;
  let time = 0;
  return {
    tick(dt) { time += dt; },
    frame(viewer) {
      const eye = { x: viewer.x, y: viewer.y + FAN_VIEW.centre, z: viewer.z }, visible = [];
      for (const f of game) {
        if (Math.abs(f.x - eye.x) > reach || Math.abs(f.z - eye.z) > reach) continue;
        const distance = Math.hypot(f.x - eye.x, f.y + 1.25 - eye.y, f.z - eye.z);
        if (distance > reach || occupied(f.x, f.z)) continue;
        f.distance = distance;
        visible.push(f);
      }
      visible.sort((a, b) => a.distance - b.distance);
      if (visible.length > budget) visible.length = budget;
      const cards = new Map();
      const drawn = visible.map((f) => {
        const pose = fanPose(f, f.m.d, time, viewer);
        const joints = solvePose(f.m.d, pose);
        if (f.sign) cards.set(f.sign, { slot: f.slot, ...holdCard({ wx: f.x, wy: f.y, wz: f.z, wh: f.heading }, joints) });
        return { f, joints };
      });
      return { drawn, cards };
    },
  };
}

/** A packed row's numbers by name. */
function readRow(rows, i) {
  const at = i * FAN_ROW, head = Object.fromEntries(FAN_HEAD.map((k, n) => [k, rows[at + n]]));
  let n = at + FAN_HEAD.length;
  const body = Object.fromEntries(FAN_BODY.map((k) => [k, rows[n++]]));
  const joints = {};
  for (const [k, size] of FAN_JOINTS) { joints[k] = Array.from(rows.subarray(n, n + size)); n += size; }
  return { head, body, joints };
}

function sameAsGame(rows, view, tick) {
  assert.equal(rows.length, view.drawn.length * FAN_ROW, `tick ${tick}: fans drawn`);
  for (const [i, { f, joints }] of view.drawn.entries()) {
    const { head, body, joints: mine } = readRow(rows, i);
    assert.equal(head.fan, f.slot, `tick ${tick}: fan ${i}`);
    assert.deepEqual([head.x, head.y, head.z, head.heading, head.distance], [f.x, f.y, f.z, f.heading, f.distance]);
    for (const k of FAN_BODY) assert.equal(body[k], f.m.d[k]);
    for (const [k] of FAN_JOINTS) assert.deepEqual(mine[k], [...joints[k]], `tick ${tick}: fan ${f.slot} ${k}`);
    const card = view.cards.get(f.sign);
    if (card?.slot === f.slot) {
      assert.equal(head.card, SIGNS.indexOf(f.sign));
      assert.deepEqual([head.cardX, head.cardY, head.cardZ, head.cardYaw, head.cardRoll], [...card.position, card.yaw, card.roll]);
    } else assert.equal(head.card, -1, `tick ${tick}: fan ${f.slot} holds no card`);
  }
}

test('through a whole race, every tick, the core draws the fans the game\'s view draws, posed and holding their cards as it poses them', () => {
  const core = createDriveCore(json);
  core.furnish(sceneryText);
  assert.equal(core.cheer(recordText), game.length);
  // (a free drive: no one cheers)
  core.step({ throttle: 0.4 });
  assert.equal(core.fansPacked().length, 0);
  core.startRace({ rivals: 3, seed: 7 });
  const view = gameView();
  let cheered = 0, drew = 0, signs = 0, finished = null, phases = new Set(), clock = 0;
  for (let t = 0; t < 60 * 170; t++) {
    const f = core.stepRaceDriver({ boost: true });
    core.takeEvents();
    const car = { x: f.x, y: f.y, z: f.z };
    const phase = core.race.state.phase;
    // (race/index.js drawFans: the race's phases on the opening course, or a paid finish near the line)
    const { cents, how } = core.race.summary();
    const paid = core.race.crossed() && how === 'line' && cents > 0;
    const marina = core.race.course.route.at(core.race.course.finish);
    const want = (paid && Math.hypot(car.x - marina.x, car.z - marina.z) < FAN_CHEER.finishM) || FAN_CHEER.phases.includes(phase);
    assert.equal(core.race.cheering(car), want, `tick ${t}: ${phase}`);
    if (!want) { assert.equal(core.fansPacked().length, 0); continue; }
    view.tick(DT);
    // (the view's clock runs only while they cheer, a tick at a time)
    clock += DT;
    assert.equal(core.fans.time(), clock);
    cheered++;
    phases.add(phase);
    if (f.finished && finished === null) finished = t;
    // (every fan the view draws posed now, as the view poses them every frame)
    const rows = core.fans.packed(car, undefined, { every: true });
    const game = view.frame(car);
    sameAsGame(rows, game, t);
    drew += game.drawn.length;
    signs += game.cards.size;
    if (phase === 'result' && t > (finished ?? Infinity) + 60 * 4) break;
  }
  process.stdout.write(`fans: ${cheered} ticks cheering (${[...phases].join(', ')}), ${(drew / cheered).toFixed(1)} drawn a tick, ${signs} cards held, finish at tick ${finished}\n`);
  assert.ok(finished > 60 * 60, 'the race finished');
  assert.ok(drew / cheered > 50, 'most ticks draw nearly the whole budget');
  assert.ok(signs > 200, 'cards held up along the course');
  // (the drive's race starts at its count: the player is already on the grid)
  assert.ok(['countdown', 'racing', 'banner', 'result'].every((p) => phases.has(p)), [...phases].join());
  // (after a paid finish they keep cheering near the line, not far from it)
  const marina = core.race.course.route.at(core.race.course.finish);
  assert.ok(core.race.cheering({ x: marina.x + 20, z: marina.z }));
  assert.equal(core.race.cheering({ x: marina.x + 400, z: marina.z }), core.race.state.phase !== 'idle' && FAN_CHEER.phases.includes(core.race.state.phase));
});

test('the app\'s drawing poses half the fans a tick, never more than a tick behind the game\'s view', () => {
  const core = createDriveCore(json);
  core.furnish(sceneryText);
  core.cheer(recordText);
  core.startRace({ rivals: 3, seed: 7 });
  const view = gameView();
  let last = new Map(), posed = 0, kept = 0;
  for (let t = 0; t < 60 * 30; t++) {
    const f = core.stepRaceDriver({ boost: true });
    if (!core.race.cheering(f)) continue;
    view.tick(DT);
    const car = { x: f.x, y: f.y, z: f.z };
    const rows = core.fansPacked();
    const now = new Map(view.frame(car).drawn.map((d) => [d.f.slot, d.joints]));
    assert.equal(rows.length / FAN_ROW, now.size);
    for (let i = 0; i < rows.length / FAN_ROW; i++) {
      const { head, joints } = readRow(rows, i);
      const fresh = now.get(head.fan), before = last.get(head.fan);
      const same = (j) => j && FAN_JOINTS.every(([k]) => joints[k].every((v, n) => v === j[k][n]));
      if (same(fresh)) posed++;
      else { assert.ok(same(before), `tick ${t}: fan ${head.fan} is its pose of this tick or the last`); kept++; }
    }
    last = now;
  }
  assert.ok(posed > kept * 0.9 && kept > posed * 0.9, `posed ${posed}, kept ${kept}`);
});

test('through the bridge, the bundle cheers with the module\'s numbers', () => {
  const context = vm.createContext(Object.create(null));
  vm.runInContext(readFileSync(BUNDLE_FILE, 'utf8'), context, { filename: 'DriveCore.js' });
  Object.assign(context, { sliceText: json, fansText: recordText, sceneryText });
  const bridge = vm.runInContext('FogCityDriveCore.createBridge(sliceText)', context);
  bridge.furnish(context.sceneryText);
  assert.equal(bridge.cheer(context.fansText, false), game.length);
  const info = JSON.parse(bridge.fans());
  assert.deepEqual(info.row, { head: FAN_HEAD, body: FAN_BODY, joints: FAN_JOINTS.map(([name, size]) => ({ name, size })), size: FAN_ROW });
  assert.equal(info.palette.length, record.colours.length);
  // (the app draws the fans as figures and the nearest in skinned bodies: it is told the budget, the reach, and the bodies' reach and count)
  assert.deepEqual(info.view, { budget: FAN_VIEW.full.budget, reach: FAN_VIEW.full.reach, skinned: FAN_VIEW.full.skinned, bodies: FAN_VIEW.full.bodies });
  const mine = createDriveCore(json);
  mine.furnish(sceneryText);
  mine.cheer(recordText);
  bridge.startRace(3, 7, '', '');
  mine.startRace({ rivals: 3, seed: 7 });
  const modes = vm.runInContext('FogCityDriveCore.MODES', context);
  for (let t = 0; t < 600; t++) {
    bridge.tick(modes.driver, 1);
    mine.stepRaceDriver({ boost: true });
    const theirs = bridge.fanPoses(), ours = mine.fansPacked();
    assert.equal(Object.prototype.toString.call(theirs), '[object Float64Array]');
    assert.deepEqual(Array.from(theirs), Array.from(ours), `tick ${t}`);
  }
});
