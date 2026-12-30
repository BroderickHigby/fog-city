// A booked fare's kerb held clear of the neighbourhood's kerb cars, as the web game holds it
// (waterfront/fare-kerb.mjs: main.js holdStops books a fare's stops as clearways, and street-life's
// plan of a tile leaves out the cars reaching into one beyond CLEARWAY_VIEW_M of the camera; a stop
// on a kerb not planned yet is booked only that far off, settledKerb). Here the core's account of it
// (core/kerb-tiles.mjs, drive-core.mjs streamKerb, holdStops, releaseStops) is held to the game's
// own functions:
//   the plan     the streets planned round a cab driven along both ways are those the game's
//                streamer wants (tile-select.ts), and a street's plan leaves out exactly the cars
//                the game's inClearway puts in a held clearway beyond CLEARWAY_VIEW_M of the cab
//   the ride     the park ride reserved at the race's start has the stops it has on a bare street,
//                the kerb at each is held, the cars in its way leave the street far out of sight,
//                and the cab pulls in to a kerb no car stands in
//   the app      what the "kerbOut" events say is what the core has left out, and a new drive has
//                every car back
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createDriveCore } from '../core/drive-core.mjs';
import { createKerbTiles, KERB_TILES } from '../core/kerb-tiles.mjs';
import { SLICE_FILE } from '../tools/export-slice.mjs';
import { PEOPLE_FILE } from '../tools/export-people.mjs';
import { SCENERY_DIR } from '../tools/capture-scenery.mjs';
import { fareClearway, clearwayBox, inClearway, kerbFree, boxDistance, CLEARWAY_VIEW_M, CLEARWAY_RELEASE_M, KERB_SIDE_M, UNPLANNED_STOP_M } from '../../waterfront/fare-kerb.mjs';
import { distanceToBounds } from '../../src/render/tile-select.ts';
import { PARKED_LEVEL } from '../../waterfront/parked-share.mjs';

const sliceText = readFileSync(SLICE_FILE('embarcadero'), 'utf8');
const slice = JSON.parse(sliceText);
const manifest = JSON.parse(readFileSync(new URL('scenery.json', SCENERY_DIR('embarcadero')), 'utf8'));
const homes = manifest.kerbCars.cars;
const peopleText = readFileSync(PEOPLE_FILE('embarcadero'), 'utf8');
const bounds = slice.tiles.map((t) => ({ id: `t${t.ix}_${t.iz}`, minX: t.ix * 500, minZ: t.iz * 500, maxX: t.ix * 500 + 500, maxZ: t.iz * 500 + 500 }));
// (parked-share.mjs PARKED_LEVEL: the game parks no cars today, its street life's kerb rows included (owner,
// 2026-12-25), so the scenery capture has no kerb cars and there is no kerb to hold clear of them: the tests of
// how a clearway leaves cars out wait for them, as kerb-cars.spec-node.mjs's do. A core without kerb cars has
// every kerb settled, which the last test still holds.)
const NONE_PARKED = PARKED_LEVEL === 0 && homes.length === 0 ? `the game parks no cars today (parked-share.mjs PARKED_LEVEL ${PARKED_LEVEL})` : false;

test('the streets planned round the cab are those the game\'s streamer wants, and a held clearway leaves out of each plan exactly the cars the game\'s does', { timeout: 120_000, skip: NONE_PARKED }, () => {
  const core = createDriveCore(sliceText);
  const park = core.ways.find((w) => w.id === 'park').route, course = core.route;
  // (two stops held, a park ride's: at the kerb of its way, 160 m on and on Marine Dr short of its end)
  const stopAt = (s) => { const p = park.at(s, park.street(s).width / 2 - KERB_SIDE_M); return { x: p.x, z: p.z, heading: p.heading, side: 1 }; };
  const dropS = slice.drive.parkRide.to - slice.drive.parkRide.runOut - 60;
  const zone = [...fareClearway(park, stopAt(163.5)), ...fareClearway(park, stopAt(dropS))], box = clearwayBox(zone);
  const tiles = createKerbTiles(homes, slice.tiles);
  assert.equal(tiles.clearway(zone), zone.length);
  // a cab along the course to its line and on along the park way, at 20 m/s, a tick at a time
  const path = [];
  for (let s = slice.drive.start; s <= slice.race.finish; s += 20 / 60) path.push(course.at(s, course.lane(s)));
  for (let s = 0; s <= slice.drive.parkRide.to; s += 20 / 60) path.push(park.at(s, park.lane(s)));
  let planned = homes.map(() => false), out = homes.map(() => false), events = 0, left = 0, back = 0, kept = 0;
  const told = new Set();
  for (const p of path) {
    const cab = { x: p.x, z: p.z, heading: p.heading, speed: 20 };
    const changes = tiles.update(cab);
    if (changes) {
      events++;
      for (const i of changes.out) told.add(i);
      for (const i of changes.back) told.delete(i);
    }
    for (let i = 0; i < homes.length; i++) {
      const now = tiles.planned(i), isOut = tiles.isOut(i);
      if (now && !planned[i]) {
        // (street-life/index.js plan: a car is left out where it reaches into the clearway, by the
        // game's own test, and is beyond CLEARWAY_VIEW_M of the eye)
        const reaches = inClearway(homes[i], zone, box);
        const far = Math.hypot(homes[i].x - cab.x, homes[i].z - cab.z) >= CLEARWAY_VIEW_M;
        assert.equal(isOut, reaches && far, `${homes[i].id}: left out of its street's plan only where the game's would leave it out`);
        if (reaches && !far) kept++;
        if (isOut) left++;
      } else if (!now) {
        assert.equal(isOut, false, `${homes[i].id}: a street not planned leaves out none`);
        if (out[i]) back++;
      } else {
        assert.equal(isOut, out[i], `${homes[i].id}: a street planned keeps its plan`);
      }
      planned[i] = now; out[i] = isOut;
    }
    // (city.js's streamer: a tile within its radius of the cab, less the lead and a reselect step, is in; none past radius + hysteresis + lead and step)
    for (const b of bounds) {
      const d = distanceToBounds(b, cab.x, cab.z);
      const has = tiles.plannedOver([b.minX + 10, b.minZ + 10, b.maxX - 10, b.maxZ - 10]);
      if (d <= KERB_TILES.radiusM - KERB_TILES.leadMaxM - KERB_TILES.reselectM * Math.SQRT2) assert.ok(has, `${b.id} is planned ${d.toFixed(0)} m from the cab`);
      if (d > KERB_TILES.radiusM + KERB_TILES.hysteresisM + KERB_TILES.leadMaxM + KERB_TILES.reselectM * Math.SQRT2) assert.ok(!has, `${b.id} is dropped ${d.toFixed(0)} m from the cab`);
    }
  }
  // what the core would tell the app is what it has left out
  assert.deepEqual([...told].sort((a, b) => a - b), tiles.outPlaces());
  const info = tiles.info();
  assert.ok(left >= 4 && info.leftOut === left, `cars left out of their streets as they were planned (${left})`);
  assert.equal(info.keptInView, kept, 'and those planned within sight stand where they stand');
  console.log(`kerb tiles: ${path.length} ticks, ${info.plans} streets planned, ${events} changes told, ${left} cars left out, ${back} back as their streets were dropped, ${kept} kept in sight; ${info.tiles} planned at the end`);
});

test('plannedOver is street-life\'s: every 500 m tile under the box, with its pad, planned', () => {
  const tiles = createKerbTiles(homes, slice.tiles);
  assert.equal(tiles.plannedOver([0, 0, 1, 1]), false, 'nothing is planned before the cab is placed');
  const start = createDriveCore(sliceText).car;
  tiles.update({ x: start.x, z: start.z, heading: start.heading, speed: 0 });
  // (the cab's own tile, and a box reaching over a tile edge by less than the pad, by more, and outside the slice)
  const ix = Math.floor(start.x / 500), iz = Math.floor(start.z / 500);
  assert.equal(tiles.plannedOver([start.x - 1, start.z - 1, start.x + 1, start.z + 1]), true);
  const planned = (i, j) => tiles.plannedOver([i * 500 + 250, j * 500 + 250, i * 500 + 251, j * 500 + 251]);
  let edges = 0, open = 0;
  for (let di = -3; di <= 3; di++) for (let dj = -3; dj <= 3; dj++) {
    const i = ix + di, j = iz + dj, inSlice = bounds.some((b) => b.id === `t${i}_${j}`);
    if (!inSlice) assert.equal(planned(i, j), false, `t${i}_${j} is not a street the drive has`);
    if (!planned(i, j)) continue;
    // (a box within 3 m of the next tile reaches it, one 3.5 m off does not: street-life plannedOver's pad)
    assert.equal(tiles.plannedOver([i * 500 + 400, j * 500 + 200, i * 500 + 497.5, j * 500 + 210]), planned(i + 1, j), `t${i}_${j} by its east edge`);
    assert.equal(tiles.plannedOver([i * 500 + 400, j * 500 + 200, i * 500 + 496.4, j * 500 + 210]), true);
    if (planned(i + 1, j)) edges++; else open++;
  }
  assert.ok(edges > 0 && open > 0, `edges between planned streets (${edges}) and to streets not planned (${open})`);
  assert.equal(tiles.plannedOver(null), false);
});

test('the park ride holds its kerbs from the race\'s start: its stops are the bare street\'s, the cars in their way leave the street out of sight, and the cab pulls in to a clear kerb', { timeout: 600_000, skip: NONE_PARKED }, () => {
  // (the ride to Fort Point is the game's only with ?loopFare=1 since 2026-12-24: sticky/index.js)
  const bare = createDriveCore(sliceText, { traffic: true, loopFare: true });
  bare.startRace({ rivals: 3, seed: 1 });
  const core = createDriveCore(sliceText, { traffic: true, loopFare: true });
  core.populate(peopleText);
  core.furnish(manifest);
  core.startRace({ rivals: 3, seed: 1 });
  const reserved = core.parkTrip, info = core.kerbInfo();
  assert.ok(reserved && bare.parkTrip, 'the ride is reserved as the race starts (main.js reserveParkRide)');
  // (no street round the Marina is planned yet: the stops go at the kerb, as on a street with no cars)
  for (const k of ['pickup', 'drop']) assert.deepEqual(reserved.fare[k], bare.parkTrip.fare[k], `the ${k} is the bare street's`);
  const held = core.fareKerb;
  assert.equal(held.stops, 2, 'both stops held (main.js holdStops)');
  assert.deepEqual(held.zone, [...fareClearway(reserved.route, reserved.fare.pickup), ...fareClearway(reserved.route, reserved.fare.drop)], 'as the game\'s clearways');
  const reach = new Set();
  homes.forEach((c, i) => { if (inClearway(c, held.zone, clearwayBox(held.zone))) reach.add(i); });
  assert.ok(reach.size >= 3, `kerb cars stand in the stops' way on the bare record (${reach.size})`);

  const out = new Set(), left = [], stands = {};
  let booked = null, paidAt = -1, frame = null;
  for (let t = 0; t < 60 * 60 * 25; t++) {
    frame = core.stepRaceDriver();
    for (const e of core.takeEvents()) {
      if (e.type === 'kerbOut') {
        for (const i of e.hide) {
          const c = homes[i];
          out.add(i);
          left.push({ t, i, d: Math.hypot(c.x - core.car.x, c.z - core.car.z) });
          assert.ok(reach.has(i), `${c.id}: only a car in a held stop's way leaves the street`);
        }
        for (const i of e.show) out.delete(i);
        assert.deepEqual([...out].sort((a, b) => a - b), core.kerbOut, `tick ${t}: the app is told what the core left out`);
      }
      if (e.type === 'fare' && e.phase === 'booked') booked = e;
      if (e.type === 'fare' && (e.phase === 'aboard' || e.phase === 'arrived')) {
        const fare = core.shift.fare, stop = e.phase === 'aboard' ? fare.pickup : fare.drop;
        // (fare-kerb.mjs kerbFree on the cars that stand now: none reaches where the cab pulls in, stands and pulls out)
        assert.ok(kerbFree(fare.streetRoute, stop, core.standingKerb), `${e.phase}: no kerb car stands in the stop`);
        const at = fare.streetRoute.nearest(core.car.x, core.car.z), want = fare.streetRoute.nearest(stop.x, stop.z);
        stands[e.phase] = { d: at.d, want: want.d };
      }
      if (e.type === 'fare' && e.phase === 'paid') paidAt = t;
    }
    if (paidAt >= 0 && Math.abs(frame.speed) < 0.5) break;
  }
  assert.ok(booked && paidAt > 0, 'the ride was booked and paid');
  for (const k of ['pickup', 'drop']) {
    assert.equal(booked[k].x, reserved.fare[k].x, `the ${k} booked is the one reserved`);
    assert.equal(booked[k].z, reserved.fare[k].z);
  }
  for (const [phase, at] of Object.entries(stands)) assert.ok(Math.abs(at.d - at.want) < 0.8, `${phase}: the cab stands at its kerb stop (${at.d.toFixed(2)} m off its way for ${at.want.toFixed(2)})`);
  assert.deepEqual(Object.keys(stands).sort(), ['aboard', 'arrived']);
  // every car that left did so far out of sight (street-life: beyond CLEARWAY_VIEW_M of the camera), and those at both stops did
  assert.ok(left.length >= 4, `cars left the street (${left.length})`);
  for (const { i, d, t } of left) assert.ok(d >= CLEARWAY_VIEW_M, `${homes[i].id} left ${d.toFixed(0)} m from the cab at tick ${t}`);
  const near = (stop) => [...reach].filter((i) => inClearway(homes[i], fareClearway(reserved.route, stop))).sort((a, b) => a - b);
  for (const k of ['pickup', 'drop']) {
    const theirs = near(reserved.fare[k]);
    assert.ok(theirs.length > 0 && theirs.every((i) => left.some((o) => o.i === i)), `the ${k}'s cars (${theirs.map((i) => info.cars[i].id).join(', ')}) left their street`);
  }
  // the pickup's kerb was given back once the cab was CLEARWAY_RELEASE_M from it, and its street planned again has its cars
  assert.equal(core.fareKerb.stops, 1, 'the cab still at the drop: its kerb is held, the pickup\'s given back');
  assert.deepEqual(core.fareKerb.zone, fareClearway(reserved.route, reserved.fare.drop));
  const pickup = reserved.fare.pickup;
  assert.ok(Math.hypot(core.car.x - pickup.x, core.car.z - pickup.z) > CLEARWAY_RELEASE_M);
  assert.ok(near(pickup).every((i) => !core.kerbOut.includes(i)), 'the pickup\'s cars are back');
  console.log(`park ride kerbs: ${left.length} cars left out, at ${left.map((o) => o.d.toFixed(0)).join(', ')} m; the cab stood ${stands.aboard.d.toFixed(2)} and ${stands.arrived.d.toFixed(2)} m off its way at the kerb stops (${stands.aboard.want.toFixed(2)}, ${stands.arrived.want.toFixed(2)})`);

  // a new drive: no stop held, every car back, and the app told so
  core.reset();
  const again = core.takeEvents().filter((e) => e.type === 'kerbOut');
  const wasOut = [...out].sort((a, b) => a - b);
  assert.deepEqual(again, wasOut.length ? [{ type: 'kerbOut', hide: [], show: wasOut }] : []);
  assert.deepEqual(core.kerbOut, []);
  assert.equal(core.fareKerb.stops, 0);
});

test('a kerb is settled for a stop where it is planned, or else only far from the cab (main.js settledKerb), and a core without kerb cars has every kerb settled', () => {
  const bareCore = createDriveCore(sliceText), nowhere = [-5000, 0, -4990, 10];
  assert.equal(bareCore.settledKerb(nowhere, { x: nowhere[0], z: nowhere[1] }), true, 'no kerb cars: every kerb is settled');
  assert.deepEqual(bareCore.standingKerb(nowhere), []);
  if (NONE_PARKED) return;
  const core = createDriveCore(sliceText);
  core.furnish(manifest);
  // (the cab at the park way's end, in Golden Gate Park, near the edge of the streets the slice has)
  const park = core.ways.find((w) => w.id === 'park').route, end = park.at(park.length - 5, park.lane(park.length - 5));
  core.placeCar({ x: end.x, z: end.z, heading: end.heading });
  const at = core.car, far = (box) => boxDistance(box, at.x, at.z);
  // (its own street is planned; one 5 km off is not, and settled; one past 460 m and not planned is settled, one nearer not planned is not)
  assert.equal(core.settledKerb([at.x - 2, at.z - 2, at.x + 2, at.z + 2], at), true);
  const away = [at.x - 5000, at.z, at.x - 4990, at.z + 10];
  assert.ok(far(away) > 4900 && core.settledKerb(away, at));
  // (round the cab, out to 1.2 km each way: settled where planned, else only past UNPLANNED_STOP_M of the cab)
  const seen = { planned: 0, far: 0, near: 0 };
  for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1], [0.7, 0.7], [-0.7, 0.7], [0.7, -0.7], [-0.7, -0.7]]) {
    for (let d = 0; d <= 1200; d += 10) {
      const x = at.x + dx * d, z = at.z + dz * d, b = [x - 5, z - 5, x + 5, z + 5];
      // (seen from inside the box itself, a kerb is settled only where it is planned)
      const planned = core.settledKerb(b, { x, z });
      assert.equal(core.settledKerb(b, at), planned || far(b) > UNPLANNED_STOP_M, `a kerb ${d} m off`);
      if (planned) seen.planned++; else if (far(b) > UNPLANNED_STOP_M) seen.far++; else seen.near++;
    }
  }
  // (none near and not planned: the streamer wants every street within 700 m of its focus, and the
  // core plans a street as it is wanted, where the game waits for it to load first)
  assert.ok(seen.planned > 0 && seen.far > 0 && seen.near === 0, `kerbs planned, far and not planned, near and not planned: ${JSON.stringify(seen)}`);
  assert.equal(bareCore.settledKerb(away, { x: away[0], z: away[1] }), true, 'no kerb cars: every kerb is settled');
  assert.deepEqual(bareCore.standingKerb(away), []);
});
