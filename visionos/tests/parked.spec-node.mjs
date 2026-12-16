// Kerb-parked cars. The drive core parks them with the game's own createParked on the slice's
// streets; this file holds the result to the game's whole fleet, built in Node as waterfront/main.js
// builds it (visionos/tools/export-slice.mjs gameParked): the same cars in the same places, the
// same models and paint, drawn in the same pose, shoved the same way tick for tick, kept off the
// opening race's street by the same zones, and shown at the tiers the game's view would pick.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createDriveCore, PARKED_VIEW, FRAME_FIELDS } from '../core/drive-core.mjs';
import { SLICE_FILE, gameParked } from '../tools/export-slice.mjs';
import { BUNDLE_FILE } from '../tools/build-core.mjs';
import { loadWorld, waterfrontCurbs } from '../../waterfront/world.mjs';
import { sampleGround } from '../../src/sim/car.ts';
import { vehiclePose } from '../../waterfront/vehicle-ground.mjs';
import { bakeryDrawLift } from '../../waterfront/pier45/bakery-court.js';
import { parkedTint } from '../../waterfront/sports-cars.mjs';
import { STREET_COLORS } from '../../waterfront/fleet-colors.mjs';
import { fleetTier, FLEET_TIER_EDGES_M, FLEET_TIER_HYSTERESIS_M } from '../../waterfront/fleet-tiers.mjs';
import { buildCourse } from '../../waterfront/race/courses.mjs';
import { OPENING_COURSE } from '../../waterfront/sticky/opening-course.mjs';
import { courseKeepOut } from '../../waterfront/race/race-traffic.mjs';
import { keepOutLookup } from '../../waterfront/street-life/keep-out.mjs';
import { vehicleCircles } from '../../waterfront/street-vehicles.mjs';
import { namedParked, parkedIds } from './parked-events.mjs';
import { gameSideCurbs } from './game-side-curbs.mjs';
import { gameSouthDeck } from './game-tyre.mjs';

const sliceText = readFileSync(SLICE_FILE('embarcadero'), 'utf8');
const slice = JSON.parse(sliceText);
const tiles = new URL('../../public/tiles/sf/', import.meta.url);
const city = loadWorld(async (url) => new Response(readFileSync(new URL(url.split('/').at(-1), tiles))));

/** The game's whole city as a drive core's context, with a fleet of its own (a fleet keeps what was shoved). */
async function wholeCity() {
  const loaded = await city;
  const { world, roads, route, lawns } = loaded;
  const game = await gameParked(loaded);
  return { game, context: { world, roads, route, lawns, curbs: waterfrontCurbs(route, roads, world).routeCurbs, parked: game.fleet, sideCurbs: await gameSideCurbs(loaded), southDeck: await gameSouthDeck(loaded) } };
}

/** The parked car on the course's own street that stands nearest the route's line, and a place `back` m behind it. */
function kerbCar(core, back = 14) {
  let best = null;
  core.parkedInfo().cars.forEach((c, index) => {
    const near = core.route.nearest(c.x, c.z);
    if (near.s > 100 && near.s < slice.drive.finish - 100 && (!best || near.dist < best.near.dist)) best = { c, index, near };
  });
  const { c } = best;
  const x = c.x - Math.sin(c.heading) * back, z = c.z + Math.cos(c.heading) * back;
  return { ...best, behind: { x, z, heading: c.heading, y: core.ground(x, z) } };
}

test('the slice parks the game\'s own cars: the same places, models and paint', async () => {
  const { world, route } = await city;
  const game = await gameParked(await city);
  const core = createDriveCore(sliceText);
  const info = core.parkedInfo();
  assert.equal(info.cars.length, slice.parked.count);
  assert.equal(core.info().parked, info.cars.length);
  assert.ok(info.cars.length >= 200, `${info.cars.length} cars`);
  const byId = new Map(game.cars.map((v) => [v.id, v]));
  const kerb = new Set(game.kerb.map((v) => v.id));
  // (what main.js vehicleSurface answers for a car at a kerb, with the game's own decks and court)
  const surface = { deckAt: game.deckAt, drawLift: bakeryDrawLift, plane: (c) => sampleGround(world, c.x, c.z, c.heading, c.y) };
  const models = new Set(), tints = new Set();
  let electric = 0;
  core.fleet.cars.forEach((v, i) => {
    const g = byId.get(v.id), listed = info.cars[i];
    assert.ok(g && kerb.has(v.id), `${v.id} is one of the game's kerb cars`);
    assert.deepEqual([v.home.x, v.home.z, v.home.y, v.home.heading], [g.home.x, g.home.z, g.home.y, g.home.heading], `${v.id} stands where the game parks it`);
    assert.equal(v.model.id, g.model.id, `${v.id}: the model, after the game's show cars and variants`);
    assert.deepEqual(v.model.dimensions, g.model.dimensions);
    assert.equal(v.mass, g.mass);
    assert.equal(v.seed, g.seed);
    assert.equal(Boolean(v.show), Boolean(g.show));
    // as listed for the app: the paint and the pose of waterfront/parked-view.js (parkedTint, placeVehicle)
    assert.equal(listed.id, v.id);
    assert.equal(listed.model, g.model.id);
    assert.equal(listed.tint, parkedTint(g, STREET_COLORS));
    assert.match(listed.tint, /^#[0-9a-f]{6}$/);
    assert.equal(game.deckAt(g.home.x, g.home.z), null, `${v.id} stands on no deck`);
    const pose = vehiclePose(g.state, null, surface);
    assert.deepEqual([listed.x, listed.y, listed.z, listed.heading, listed.pitch, listed.roll], [g.state.x, pose.y, g.state.z, g.state.heading, pose.pitch, pose.roll], `${v.id} as drawn`);
    assert.ok(listed.y - g.home.y > 0.02 && listed.y - g.home.y < 0.2, `${v.id} sits on the road's ribbon`);
    models.add(listed.model);
    tints.add(listed.tint);
    if (/^bay-/.test(listed.model)) electric++;
  });
  assert.ok(models.size >= 9 && tints.size >= 15, `${models.size} models in ${tints.size} paints`);
  assert.ok(electric >= 10, 'the electric variants');
  // every car the game parks within the slice's reach of the drive is here
  const have = parkedIds(core);
  let near = 0;
  for (const g of game.kerb) {
    let d = Infinity;
    for (let s = slice.drive.from; s <= slice.drive.to; s += 2) { const p = route.at(s); d = Math.min(d, Math.hypot(p.x - g.home.x, p.z - g.home.z)); }
    if (d > slice.drive.buffer) continue;
    near++;
    assert.ok(have.has(g.id), `${g.id}, ${d.toFixed(0)} m from the route`);
  }
  assert.ok(near >= 150, `${near} of the game's kerb cars within ${slice.drive.buffer} m`);
  // the slice names the cars its streets would add, and the game's show cars among its own
  for (const id of slice.parked.absent) assert.ok(!have.has(id) && !(byId.get(id) && kerb.has(id) && sameHome(byId.get(id), id, core)), id);
  assert.deepEqual(slice.parked.show.map((s) => s.id).sort(), game.kerb.filter((g) => g.show && have.has(g.id)).map((g) => g.id).sort());
  for (const s of slice.parked.show) assert.equal(core.fleet.cars.find((v) => v.id === s.id).model.sports, true);
});
// (a car the slice leaves out is not one of the game's at that place)
function sameHome(g, id, core) {
  const v = core.fleet.cars.find((it) => it.id === id);
  return Boolean(v) && v.home.x === g.home.x && v.home.z === g.home.z;
}

test('a shove on the slice is the game\'s: the cab and the struck car move the same tick for tick on the whole city', async () => {
  const { context } = await wholeCity();
  const source = createDriveCore(slice, { context });
  const vision = createDriveCore(sliceText);
  const target = kerbCar(vision);
  assert.ok(target.near.dist < 12, `a car on the course's own street (${target.near.dist.toFixed(1)} m from its line)`);
  const only = parkedIds(vision), named = { source: namedParked(source, only), vision: namedParked(vision, only) };
  const sourceCar = source.fleet.cars.find((v) => v.id === target.c.id), visionCar = vision.fleet.cars[target.index];
  for (const core of [source, vision]) { core.placeCar({ ...target.behind, speed: 9 }); core.takeEvents(); }
  const seen = { poses: [], sound: null, hit: 0, others: new Set() };
  for (let t = 0; t < 420; t++) {
    const input = { throttle: t < 60 ? 0.6 : 0, steer: 0 };
    const want = source.step(input), got = vision.step(input);
    FRAME_FIELDS.forEach((k) => assert.equal(got[k], want[k], `tick ${t}: ${k}`));
    const events = named.vision(vision.takeEvents());
    assert.deepEqual(events, named.source(source.takeEvents()), `tick ${t}: events`);
    assert.deepEqual(visionCar.state, sourceCar.state, `tick ${t}: the struck car`);
    for (const e of events) {
      if (e.type === 'parked' && e.id === target.c.id) seen.poses.push({ t, ...e });
      else if (e.type === 'parked') seen.others.add(e.id);
      if (e.type === 'sound' && !seen.sound) seen.sound = e;
      if (e.type === 'hit') seen.hit = Math.max(seen.hit, e.speed);
    }
  }
  assert.ok(seen.hit > 1, `the cab felt it (${seen.hit.toFixed(1)} m/s)`);
  assert.equal(seen.sound.kind, 'vehicle', 'heard as a car struck');
  assert.ok(seen.sound.layers.length >= 1, 'with the game\'s recording');
  const first = seen.poses[0], last = seen.poses.at(-1);
  assert.ok(seen.poses.length > 30, `told to the app for ${seen.poses.length} ticks`);
  assert.deepEqual(seen.poses.map((p) => p.t), seen.poses.map((p, k) => first.t + k), 'every tick while it moves');
  assert.equal(last.rest, true, 'then once more at rest');
  assert.ok(seen.poses.slice(0, -1).every((p) => p.rest === false));
  const moved = Math.hypot(last.x - target.c.x, last.z - target.c.z);
  assert.ok(moved > 1 && moved < 8, `shoved ${moved.toFixed(2)} m along the kerb, with its parking brake on`);
  const rocked = Math.max(...seen.poses.map((p) => Math.abs(p.pitch - target.c.pitch)));
  assert.ok(rocked > 0.01 && rocked < 0.2, `it rocks on its springs (${rocked.toFixed(3)} rad)`);
  assert.ok(Math.abs(last.pitch - target.c.pitch) < 0.03 && Math.abs(last.roll - target.c.roll) < 0.03, 'and settles level with the road');
  // a new drive stands it at its kerb again, and says so
  vision.reset();
  assert.equal(visionCar.state, visionCar.home);
  const again = vision.takeEvents().filter((e) => e.type === 'parkedView');
  assert.deepEqual(again.map((e) => e.reset), [true]);
});

test('the cars shown are the game view\'s: every car within its draw distance of the cab, at the tier its distance gives', () => {
  const core = createDriveCore(sliceText);
  const cars = core.fleet.cars;
  const shown = new Map();
  const apply = (e) => {
    if (e.reset) shown.clear();
    assert.equal(e.show.length % 2, 0);
    for (let k = 0; k < e.show.length; k += 2) {
      assert.notEqual(shown.get(e.show[k]), e.show[k + 1], 'only changes are told');
      shown.set(e.show[k], e.show[k + 1]);
    }
    for (const i of e.hide) { assert.ok(shown.has(i), 'only a car that was shown is hidden'); shown.delete(i); }
  };
  const first = core.takeEvents().filter((e) => e.type === 'parkedView');
  assert.deepEqual(first.map((e) => e.reset), [true], 'a new drive starts with the whole view');
  first.forEach(apply);
  const [near, far] = FLEET_TIER_EDGES_M, [nearBand, farBand] = FLEET_TIER_HYSTERESIS_M;
  assert.deepEqual([PARKED_VIEW.edges, PARKED_VIEW.hysteresis], [FLEET_TIER_EDGES_M, FLEET_TIER_HYSTERESIS_M]);
  let most = 0, views = 0, touched = 0, tiers = [0, 0, 0], last;
  for (let t = 0; t < 60 * 600; t++) {
    last = core.stepAssist({ cruise: 13 });
    const events = core.takeEvents();
    touched += events.filter((e) => e.type === 'parked' || e.type === 'hit').length;
    const view = events.filter((e) => e.type === 'parkedView');
    assert.ok(view.length <= 1);
    if (!view.length) {
      // (between changes the view is at most the step out of date: looked at again every 8 m)
      const slack = PARKED_VIEW.stepM + 1;
      cars.forEach((v, i) => {
        const d = Math.hypot(v.state.x - core.car.x, v.state.z - core.car.z);
        if (d <= PARKED_VIEW.drawM - slack) assert.ok(shown.has(i), `tick ${t}: ${v.id} at ${d.toFixed(1)} m is not shown`);
        if (d > PARKED_VIEW.drawM + slack) assert.ok(!shown.has(i), `tick ${t}: ${v.id} at ${d.toFixed(1)} m is still shown`);
      });
    } else {
      views++;
      apply(view[0]);
      const at = { x: core.car.x, z: core.car.z };
      // the whole view, against the cab's place now
      cars.forEach((v, i) => {
        const d = Math.hypot(v.state.x - at.x, v.state.z - at.z);
        assert.equal(shown.has(i), d <= PARKED_VIEW.drawM, `tick ${t}: ${v.id} at ${d.toFixed(1)} m`);
        if (!shown.has(i)) return;
        const tier = shown.get(i), plain = fleetTier(d);
        const band = Math.abs(d - near) <= nearBand || Math.abs(d - far) <= farBand;
        assert.ok(tier === plain || (band && Math.abs(tier - plain) === 1), `tick ${t}: ${v.id} at ${d.toFixed(1)} m in tier ${tier}`);
        tiers[tier]++;
      });
      most = Math.max(most, shown.size);
    }
    if (last.finished && Math.abs(last.speed) < 0.05) break;
  }
  assert.equal(last.finished, 1, 'the assisted drive reached the line');
  assert.equal(touched, 0, 'and touched no parked car on the way, nor where it pulled up');
  assert.ok(core.fleet.open(core.car.x, core.car.z, 4.8), 'it pulled up clear of the parked cars');
  assert.ok(views > 150, `${views} changes of view`);
  assert.ok(most >= 25 && most <= 60, `at most ${most} parked cars drawn at once`);
  assert.ok(tiers[0] > 0 && tiers[1] > 0 && tiers[2] > 0, 'near, middle and far');
});

test('the opening race keeps the kerb cars off its street, by the game\'s own zones; a free drive has them back', async () => {
  const { roads } = await city;
  // (race/index.js: `if (course.opening) body?.kerbCars?.(courseKeepOut(course))`, on the game's own course)
  const inside = keepOutLookup(courseKeepOut(buildCourse(roads, OPENING_COURSE)));
  const core = createDriveCore(sliceText);
  core.takeEvents();
  const cars = core.fleet.cars;
  assert.ok(cars.every((v) => !v.taken), 'a free drive has every car');
  const onStreet = cars.filter((v) => inside(v.home));
  assert.ok(onStreet.length >= 20, `${onStreet.length} cars stand at the course's own kerbs`);
  core.startRace({ rivals: 3, seed: 7 });
  assert.deepEqual(cars.filter((v) => v.taken).map((v) => v.id), onStreet.map((v) => v.id));
  const view = core.takeEvents().filter((e) => e.type === 'parkedView');
  assert.deepEqual(view.map((e) => e.reset), [true]);
  // none of them is drawn or met through the whole race, and no racer touches a car left on a side street
  const shown = new Set();
  const apply = (e) => { if (e.reset) shown.clear(); for (let k = 0; k < e.show.length; k += 2) shown.add(e.show[k]); for (const i of e.hide) shown.delete(i); };
  view.forEach(apply);
  let last, drawn = 0;
  for (let t = 0; t < 60 * 240; t++) {
    last = core.stepRaceDriver({ boost: true });
    for (const e of core.takeEvents()) {
      assert.notEqual(e.type, 'parked', `tick ${t}: a parked car was shoved`);
      if (e.type === 'parkedView') apply(e);
    }
    for (const i of shown) assert.ok(!cars[i].taken, `tick ${t}: ${cars[i].id} is drawn on the race's street`);
    drawn = Math.max(drawn, shown.size);
    if (t % 30 === 0) assert.deepEqual(core.fleet.nearby(core.car).filter((o) => onStreet.some((v) => v.id === o.body.key)), []);
    if (last.finished) break;
  }
  assert.equal(last.finished, 1);
  assert.ok(drawn >= 10, `side streets keep their cars (${drawn} drawn at once)`);
  // each side-street car left stands clear of the road: no body within the lanes the racers use
  for (const v of cars.filter((it) => !it.taken)) {
    for (const c of vehicleCircles(v)) {
      const near = core.route.nearest(c.x, c.z);
      if (near.s < slice.race.start || near.s > slice.race.finish) continue;
      assert.ok(near.dist - c.r > core.route.street(near.s).width / 2, `${v.id} reaches into the course at metre ${near.s.toFixed(0)}`);
    }
  }
  core.reset();
  assert.ok(cars.every((v) => !v.taken), 'back at their kerbs for a free drive');
});

test('the bundle parks and shoves in a bare JavaScript context exactly as the core module', () => {
  const context = vm.createContext(Object.create(null));
  vm.runInContext(readFileSync(BUNDLE_FILE, 'utf8'), context, { filename: 'DriveCore.js' });
  context.sliceText = sliceText;
  const bridge = vm.runInContext('FogCityDriveCore.createBridge(sliceText)', context);
  const module = createDriveCore(sliceText);
  assert.equal(bridge.parked(), JSON.stringify(module.parkedInfo()));
  assert.equal(bridge.events(), JSON.stringify(module.takeEvents()));
  const target = kerbCar(module);
  context.pose = JSON.stringify({ ...target.behind, speed: 9 });
  vm.runInContext('placed = JSON.parse(pose)', context);
  bridge.core.placeCar(vm.runInContext('placed', context));
  module.placeCar({ ...target.behind, speed: 9 });
  let shoved = 0;
  for (let t = 0; t < 240; t++) {
    bridge.tick(3, t < 60 ? 0.6 : 0, 0, 0, 0, 0);
    module.step({ throttle: t < 60 ? 0.6 : 0, steer: 0 });
    const events = module.takeEvents();
    assert.equal(bridge.events(), JSON.stringify(events), `tick ${t}`);
    shoved += events.filter((e) => e.type === 'parked').length;
  }
  assert.ok(shoved > 30);
});
