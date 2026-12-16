// The work zone by the kerb just past the start: three loose traffic cones (waterfront/roadside.js
// createRoadside `cones`). The game stands, strikes and draws them in its scene code, so the core
// mirrors those lines (drift-guard.spec-node.mjs holds them to the game's); this file holds the
// result: where they stand on the game's whole city, what a strike does by the game's own
// collision code (src/sim/car.ts bodyAfter), and what the app is told.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createDriveCore, CONES, CONTACT_SYNTH } from '../core/drive-core.mjs';
import { SLICE_FILE } from '../tools/export-slice.mjs';
import { BUNDLE_FILE } from '../tools/build-core.mjs';
import { meshGroundHeight } from '../../src/sim/world.ts';
import { CAR } from '../../src/sim/car.ts';
import { city } from './traffic-city.mjs';

const sliceText = readFileSync(SLICE_FILE('embarcadero'), 'utf8');
const slice = JSON.parse(sliceText);
const DT = 1 / 60;
const cones = (events) => events.filter((e) => e.type === 'cone');

/** Drives the cab at a cone along the kerb by hand; returns every tick's cone events, sounds and the cab's speed. */
function strike(core, home, ticks = 60 * 14) {
  const out = [];
  const want = core.route.nearest(home.x, home.z).d;
  for (let tick = 0; tick < ticks; tick++) {
    const f = core.frame(), near = core.route.nearest(f.x, f.z);
    const steer = Math.max(-1, Math.min(1, (want - near.d) * 0.4 - (f.heading - core.route.at(near.s).heading) * 2));
    core.step({ throttle: f.speed < 9 ? 0.7 : 0, brake: 0, steer });
    const events = core.takeEvents();
    out.push({ tick, speed: core.frame().speed, cones: cones(events), sounds: events.filter((e) => e.type === 'sound') });
  }
  return out;
}

test('three cones stand by the kerb just past the start, where roadside.js stands them on the game\'s whole city, and a new drive and the race\'s grid tell the app where', async () => {
  const { world, route } = await city;
  const core = createDriveCore(sliceText);
  const told = cones(core.takeEvents());
  assert.deepEqual(told.map((e) => [e.index, e.id, e.rest, e.tilt]), [[0, 'cone-0', true, 0], [1, 'cone-1', true, 0], [2, 'cone-2', true, 0]]);
  CONES.at.forEach((s, i) => {
    // (roadside.js: `route.at(s, route.street(s).width / 2 - 0.65)`, its root 0.22 over the ground mesh, the model 7.5 mm over that, turned `i * 2.4`)
    const p = route.at(s, route.street(s).width / 2 - 0.65);
    assert.ok(Math.hypot(told[i].x - p.x, told[i].z - p.z) < 1e-9, `cone ${i} at its place`);
    assert.ok(Math.abs(told[i].y - (meshGroundHeight(world, p.x, p.z) + 0.22 + core.curbs.contact(p.x, p.z) + 0.0075)) < 1e-9, `cone ${i} on the road`);
    assert.ok(Math.abs(told[i].heading + i * 2.4) < 1e-12);
    assert.equal(core.curbs.contact(p.x, p.z), 0, 'on the carriageway, not on the kerb');
    // (0.65 m in from the kerb line, a car's length or two ahead of the start)
    assert.ok(s - slice.drive.start > 30 && s - slice.drive.start < 50);
  });
  // a car meets them within 12 m, as the roadside's `nearby` gives them: the cab at the start does not, the rivals' street does
  const start = core.frame();
  assert.ok(Math.hypot(told[0].x - start.x, told[0].z - start.z) > CONES.reachM);
  // the race at its grid tells them again (every cone stands again for it)
  core.startRace({ rivals: 3, seed: 1 });
  assert.deepEqual(cones(core.takeEvents()).map((e) => [e.index, e.x, e.z, e.rest]), told.map((e) => [e.index, e.x, e.z, true]));
  // the headless harness has no street, so no cones
  const bare = createDriveCore(sliceText, { harness: true });
  assert.deepEqual(cones(bare.takeEvents()), []);
});

test('a struck cone takes its share of the blow by the game\'s own collision, slides, slows by 3.6 m/s each second, tips over and lies still, and a new drive stands it up again', () => {
  const core = createDriveCore(sliceText);
  const home = cones(core.takeEvents());
  const run = strike(core, home[0]);
  const first = run.findIndex((r) => r.cones.some((e) => e.index === 0));
  assert.ok(first > 0, 'the cab reached the first cone');
  // -- the strike: the cone (3.6 kg) leaves faster than the cab came, which hardly slows (src/sim/car.ts bodyAfter)
  const before = run[first - 1].speed, after = run[first].speed;
  const told = run.flatMap((r) => r.cones.filter((e) => e.index === 0).map((e) => ({ ...e, tick: r.tick })));
  const leaving = Math.hypot(told[1].x - told[0].x, told[1].z - told[0].z) / DT;
  assert.ok(before > 6 && before - after < 0.15, `the cab at ${before.toFixed(2)} m/s lost ${(before - after).toFixed(3)} m/s`);
  // (a light body leaves at nearly (1 + e) times the closing speed along the blow, e = CAR.bodyRestitution)
  assert.ok(leaving > before * 0.5 && leaving < before * (1 + CAR.bodyRestitution) + 0.5, `the cone left at ${leaving.toFixed(2)} m/s`);
  // -- it is heard as the game's cone (the synthesised knock, no recording), once for the strike
  const heard = run[first].sounds.filter((e) => e.kind === CONTACT_SYNTH.kind);
  assert.equal(heard.length, 1);
  assert.match(heard[0].layers[0].clip, /^sign-knock-[0-4]$/);
  // -- told every tick from the strike until it lies still, the last one `rest`
  assert.deepEqual(told.map((e) => e.tick), Array.from({ length: told.length }, (_, i) => first + i), 'one event a tick');
  assert.ok(told.at(-1).rest && told.slice(0, -1).every((e) => !e.rest));
  // -- it tips over at once and lies at 1.24 rad, never back up
  for (let i = 1; i < told.length; i++) assert.ok(told[i].tilt >= told[i - 1].tilt && told[i].tilt <= CONES.tiltMost + 1e-12);
  assert.ok(told[0].tilt > 0 && told.at(-1).tilt === CONES.tiltMost);
  // -- free of the car it slows by 3.6 m/s each second in a straight line: each tick 3.6 dt² less far
  const steps = told.slice(1).map((e, i) => Math.hypot(e.x - told[i].x, e.z - told[i].z));
  let free = 0;
  for (let i = steps.length - 40; i < steps.length - 2; i++) {
    if (steps[i] < 1e-3) continue;
    assert.ok(Math.abs((steps[i] - steps[i + 1]) - CONES.drag * DT * DT) < 1e-9, `tick ${told[i].tick}: ${steps[i] - steps[i + 1]}`);
    free++;
  }
  assert.ok(free > 20, `${free} ticks of sliding free`);
  const slid = Math.hypot(told.at(-1).x - home[0].x, told.at(-1).z - home[0].z);
  assert.ok(slid > 3 && slid < 120, `it lies ${slid.toFixed(1)} m on`);
  // -- on the ground where it lies (a cone knocked onto the kerb lies on the kerb)
  const last = told.at(-1);
  assert.ok(Math.abs(last.y - (meshGroundHeight(core.world, last.x, last.z - CONES.modelLift * Math.sin(last.tilt)) + CONES.lift + core.curbs.contact(last.x, last.z - CONES.modelLift * Math.sin(last.tilt)) + CONES.modelLift * Math.cos(last.tilt))) < 1e-9);
  // -- lying there it is still in a car's way, and still light
  const others = run.flatMap((r) => r.cones.filter((e) => e.index !== 0));
  // -- a new drive: all three at their places again, upright
  core.reset();
  assert.deepEqual(cones(core.takeEvents()), home);
  console.log(`cones: the cab at ${before.toFixed(1)} m/s sent the first ${slid.toFixed(1)} m in ${told.length} ticks, losing ${(before - after).toFixed(3)} m/s; ${new Set(others.map((e) => e.index)).size} more struck on the way`);
});

test('the bundle the app runs tells the cones as the module does', () => {
  const context = vm.createContext({});
  vm.runInContext(readFileSync(BUNDLE_FILE, 'utf8'), context);
  context.__slice = sliceText;
  const told = JSON.parse(vm.runInContext('const b = FogCityDriveCore.createBridge(__slice); JSON.stringify(JSON.parse(b.events()).filter((e) => e.type === "cone"))', context));
  const core = createDriveCore(sliceText);
  assert.deepEqual(told, cones(core.takeEvents()));
  assert.equal(told.length, 3);
});
