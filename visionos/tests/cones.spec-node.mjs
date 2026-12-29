// The work zone by the kerb just past the start: three loose traffic cones (waterfront/roadside.js
// createRoadside `cones`), knockables like the street's other light things: the game hands them to
// its knockables/knocks.mjs, which the core runs as it is. The roadside's own lines (where they
// stand, how they are drawn) are mirrored in the core and held by drift-guard.spec-node.mjs; this
// file holds the result: where they stand on the game's whole city, what a strike does by the
// game's knocks, how each is drawn (knockables/pose.js), and what the app is told.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createDriveCore, CONES, CONTACT_SYNTH } from '../core/drive-core.mjs';
import { tiltOf } from '../../waterfront/knockables/body.mjs';
import { SLICE_FILE } from '../tools/export-slice.mjs';
import { BUNDLE_FILE } from '../tools/build-core.mjs';
import { meshGroundHeight } from '../../src/sim/world.ts';
import { CAR } from '../../src/sim/car.ts';
import { city } from './traffic-city.mjs';

const sliceText = readFileSync(SLICE_FILE('embarcadero'), 'utf8');
const slice = JSON.parse(sliceText);
const DT = 1 / 60;
const cones = (events) => events.filter((e) => e.type === 'cone');

/** Drives the cab at a cone along the kerb by hand; returns every tick's cone events, sounds, the cones' bodies (the knocks' poses) and the cab's speed. */
function strike(core, home, ticks = 60 * 14) {
  const out = [];
  const want = core.route.nearest(home.x, home.z).d;
  for (let tick = 0; tick < ticks; tick++) {
    const f = core.frame(), near = core.route.nearest(f.x, f.z);
    const steer = Math.max(-1, Math.min(1, (want - near.d) * 0.4 - (f.heading - core.route.at(near.s).heading) * 2));
    core.step({ throttle: f.speed < 9 ? 0.7 : 0, brake: 0, steer });
    const events = core.takeEvents();
    const bodies = [0, 1, 2].map((i) => { const b = core.knocks.pose('cone-' + i); return b && { ...b, q: [...b.q] }; });
    out.push({ tick, speed: core.frame().speed, cones: cones(events), sounds: events.filter((e) => e.type === 'sound'), bodies });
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

test('a struck cone is one of the game\'s knockables: it flies off the cab, which hardly slows and hears nothing, tumbles and lies still where the game\'s bodies leave it, drawn as roadside.js draws it, and a new drive stands it up again', async () => {
  const T = await import('three');
  const { knockedMatrix } = await import('../../waterfront/knockables/pose.js');
  const core = createDriveCore(sliceText);
  const home = cones(core.takeEvents());
  const run = strike(core, home[0]);
  const first = run.findIndex((r) => r.cones.some((e) => e.index === 0));
  assert.ok(first > 0, 'the cab reached the first cone');
  // -- the strike: the cone (the weights table's 3.6 kg) flies, and the cab hardly feels it (knocks.mjs: "a cone or a crate flies and the car hardly feels it")
  const before = run[first - 1].speed, after = run[first].speed;
  assert.ok(before > 6 && before - after < 0.15, `the cab at ${before.toFixed(2)} m/s lost ${(before - after).toFixed(3)} m/s`);
  const told = run.flatMap((r) => r.cones.filter((e) => e.index === 0).map((e) => ({ ...e, tick: r.tick, body: r.bodies[0] })));
  // (struck low at the bumper it leaves spinning and hops off the sloped nose: body.mjs; knocks.mjs hop)
  const leaving = Math.hypot(told[0].body.vx, told[0].body.vz);
  assert.ok(leaving > 2 && leaving < before * 2.2 && told[0].body.vy > 0, `the cone left at ${leaving.toFixed(2)} m/s`);
  // -- a light blow stays out of the car's contacts (knocks.mjs step: only a heavy one joins them), so it makes no sound
  assert.deepEqual(run[first].sounds.filter((e) => e.kind === CONTACT_SYNTH.kind), []);
  // -- told every tick from the strike until it lies still, the last one `rest`
  assert.deepEqual(told.map((e) => e.tick), Array.from({ length: told.length }, (_, i) => first + i), 'one event a tick');
  assert.ok(told.at(-1).rest && told.slice(0, -1).every((e) => !e.rest) && told.at(-1).body.rest);
  // -- each drawn as roadside.js draws a loose cone: its root at knockedMatrix(pose), its model 7.5 mm over it, turned i * 2.4
  for (const r of run) for (const e of r.cones) {
    const body = r.bodies[e.index];
    const m = knockedMatrix(body).multiply(new T.Matrix4().makeTranslation(0, CONES.modelLift, 0)).multiply(new T.Matrix4().makeRotationY(e.index * CONES.modelTurn));
    const at = new T.Vector3(), q = new T.Quaternion(), scale = new T.Vector3();
    m.decompose(at, q, scale);
    assert.ok(Math.hypot(e.x - at.x, e.y - at.y, e.z - at.z) < 1e-9, `tick ${r.tick}: cone ${e.index} drawn at its body's base`);
    const dot = Math.abs(e.q[0] * q.x + e.q[1] * q.y + e.q[2] * q.z + e.q[3] * q.w);
    assert.ok(Math.abs(dot - 1) < 1e-9, `tick ${r.tick}: cone ${e.index} turned as its body (${dot})`);
    assert.equal(e.tilt, tiltOf(body));
  }
  // -- it goes over and lies on its side some metres on
  const last = told.at(-1), slid = Math.hypot(last.x - home[0].x, last.z - home[0].z);
  assert.ok(last.tilt > 1.2 && last.tilt < Math.PI / 2 + 0.2, `it lies tilted ${last.tilt.toFixed(2)} rad`);
  assert.ok(slid > 3 && slid < 60, `it lies ${slid.toFixed(1)} m on`);
  // -- the other two are struck on the way
  const others = run.flatMap((r) => r.cones.filter((e) => e.index !== 0));
  assert.deepEqual([...new Set(others.map((e) => e.index))].sort(), [1, 2]);
  // -- a new drive: all three at their places again, upright, and none loose
  core.reset();
  assert.deepEqual(cones(core.takeEvents()), home);
  assert.equal(core.knocks.pose('cone-0'), null);
  console.log(`cones: the cab at ${before.toFixed(1)} m/s sent the first off at ${leaving.toFixed(1)} m/s, ${slid.toFixed(1)} m in ${told.length} ticks, losing ${(before - after).toFixed(3)} m/s`);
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
