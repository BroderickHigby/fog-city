// The taxi shift: the web game's fares round the drive's cab (visionos/core/fare-session.mjs).
//
// The rules are the game's own modules (city-dispatch.mjs, journey.mjs, fare-kerb.mjs,
// taximeter.mjs, passenger-door.mjs, promenade/crowd.mjs); the glue main.js keeps round them is
// mirrored in fare-session.mjs and held to main.js's lines by drift-guard.spec-node.mjs. Here the
// shift itself is held to the game:
//   the streets    the dispatch over the course's streets books the same rides on the slice as on
//                  the game's whole city
//   a shift        with the assisted driver at the game's own pace: riders picked up and set down
//                  inside the drive, each ride paid in full, the wallet kept, the cab pulled up at
//                  the end of the course
//   the game's     the same shift on the game's whole city, with the game's own crowd on its page's
//   city           kerbs, is the same on every tick
//   by hand        a ride asked for, one given up, and a pull-over beside someone hailing
//   what is drawn  the rider among the people in sight, the stop's mark and its chevrons as the
//                  game's own markers.js draws them (a page file that needs only three.js)
//   the bundle     the same through the bridge in a bare JavaScript context
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import * as THREE from 'three';
import { createDriveCore, FRAME_FIELDS, PEOPLE_ROW, PEOPLE_VIEW, FARE_RIDER_IDS } from '../core/drive-core.mjs';
import { createBridge, MODES } from '../core/bridge.mjs';
import { FARES, FARE_PHASES, RIDER_STATES, FARE_MARK, MARK_STOP, MARK_CHEVRON, FARE_WORDS, TRIPS_KEY, courseStreets } from '../core/fare-session.mjs';
import { KEY as PROGRESS_KEY } from '../../waterfront/progress/store.mjs';
import { MathUtils } from '../core/no-three.mjs';
import { FARE_RUN_STATES } from '../core/fare-run.mjs';
import { BUNDLE_FILE } from '../tools/build-core.mjs';
import { PEOPLE_FILE } from '../tools/export-people.mjs';
import { SCENERY_DIR } from '../tools/capture-scenery.mjs';
import { gameCrowd, gameCrosswalks } from '../tools/game-crowd.mjs';
import { CAB_MODEL, CAB_SEAT_LINES, CAB_DOOR_LINE, GAME_CAB_MODEL, GAME_CAB_LINE, cabCabin, cabSeats, cabDoorNode, cabJSON } from '../tools/cab-model.mjs';
import { FARE_RIDERS } from '../tools/game-figures.mjs';
import { sliceText, slice, city, wholeCity, snap } from './traffic-city.mjs';
import { gameWalkers } from './game-walkers.mjs';
import { namedParked, parkedIds } from './parked-events.mjs';
import { createCityDispatch } from '../../waterfront/city-dispatch.mjs';
import { tourInput, clearFareStop } from '../../waterfront/journey.mjs';
import { kerbFree } from '../../waterfront/fare-kerb.mjs';
import { priceFare, quoteRide } from '../../waterfront/taximeter.mjs';
import { fareArrows } from '../../waterfront/fare-arrows.mjs';
import { gameMarkers as madeMarkers } from '../tools/game-markers.mjs';
import { seatedRiders, RIDER_FILES, riderFileFor } from '../tools/game-occupants.mjs';
import { crowdDigest } from '../../waterfront/promenade/crowd.mjs';
import { BOARD, VAULT_OUT } from '../../waterfront/boarding/script.mjs';
import { LIVELY } from '../../waterfront/lively-fares/pace.mjs';
import { DT } from '../../src/sim/contract.ts';

const def = slice.drive;
const recordText = readFileSync(PEOPLE_FILE('embarcadero'), 'utf8');
const record = JSON.parse(recordText);
const manifest = JSON.parse(readFileSync(new URL('scenery.json', SCENERY_DIR('embarcadero')), 'utf8'));
/** The game's own guide asks for this pace (main.js step, tour mode: `pedestrianSpeedLimit(car, movingPeople, 23.8)`). */
const GAME_PACE = 23.8;
const WALLET_KEY = 'fog-city-waterfront.wallet.v2';
const riderName = Object.fromEntries(Object.entries(RIDER_STATES).map(([name, n]) => [n, name]));

/** A drive core on the slice as the app makes it for a shift: traffic, the scenery's furnishings, the people. */
function shiftCore({ furnish = true, people = true, kept } = {}) {
  const core = createDriveCore(sliceText, { traffic: true });
  if (furnish) core.furnish(manifest);
  if (people) core.populate(recordText);
  core.startShift({ kept });
  return core;
}

/** What the game charges for a ride (taximeter.mjs priceFare), from a 'paid' event's own terms. */
const priceOf = (paid) => Math.max(0, paid.quote - paid.damageCents - Math.floor(paid.overdue * 50 + 1e-7));

/**
 * The game's own fare markers beside a core (waterfront/markers.js, which main.js makes with
 * `createMarkers(scene, ground, !promenade)` and shows each frame with
 * `markers(fare, fareTarget(fare), seconds, car)`): its pieces by what they are, and `differ(f)`,
 * which shows the core's fare as the game does after the core's tick and lists every way the
 * core's mark row (fareMarks) says otherwise. Each number is the game's to the bit.
 */
function gameMarkers(core, fallbackRider) {
  const { show, group, pieces: made } = madeMarkers(core.ground, fallbackRider);
  const pieces = { ...made, arrows: made.chevron, ring: made.band };
  const at = (o, x, y, z) => o.position.x === x && o.position.y === y && o.position.z === z;
  const pose = new THREE.Object3D();
  function differ(f) {
    const { ring, disc, halo, beacon, column, rider, arrows } = pieces;
    const row = core.fareMarks(), out = [];
    show(core.shift.fare, core.shift.target(), f.tick * DT, core.car);
    if (group.visible !== row.length > 0) return [`the game ${group.visible ? 'marks a stop' : 'marks none'}, the core ${row.length ? 'does' : 'does not'}`];
    if (!row.length) return out;
    const r = Object.fromEntries(MARK_STOP.map((k, i) => [k, row[i]]));
    const paint = ring.material;
    if ('#' + paint.color.getHexString() !== (r.kind === 1 ? FARE_MARK.pickup : FARE_MARK.drop)) out.push(`colour #${paint.color.getHexString()} for kind ${r.kind}`);
    if (!at(ring, r.x, r.y + FARE_MARK.bandLift, r.z)) out.push('the band is elsewhere');
    if (!at(disc, r.x, r.y + FARE_MARK.discLift, r.z)) out.push('the disc is elsewhere');
    if (paint.opacity !== r.band) out.push(`band ${r.band}, the game's ${paint.opacity}`);
    if (disc.material.opacity !== r.disc) out.push(`disc ${r.disc}, the game's ${disc.material.opacity}`);
    if (beacon.material.opacity !== r.beacon) out.push(`beacon ${r.beacon}, the game's ${beacon.material.opacity}`);
    if (Math.abs(r.beacon - 0.008) > 1e-9 && beacon.visible !== r.beacon > 0.008) out.push(`the beacon ${beacon.visible ? 'shows' : 'is hidden'} at ${r.beacon}`);
    if (!at(beacon, r.x, r.beaconY, r.z) || beacon.rotation.y !== r.beaconTurn) out.push('the beacon is elsewhere');
    if (Math.abs(r.column - 0.01) > 1e-9 && column.visible !== r.column > 0.01) out.push(`the column ${column.visible ? 'shows' : 'is hidden'} at ${r.column}`);
    if (!at(column, r.x, r.y, r.z) || column.scale.x !== r.columnWidth || column.scale.z !== r.columnWidth || column.scale.y !== 1) out.push('the column is elsewhere');
    column.children.forEach((m, i) => { if (m.material.opacity !== FARE_MARK.column.opacity[i] * r.column) out.push(`column shell ${i} at ${m.material.opacity}`); });
    if (rider.visible !== (r.rider === 1) || halo.visible !== (r.rider === 1)) out.push(`the stand-in rider ${rider.visible ? 'shows' : 'is hidden'}, the core's ${r.rider}`);
    if (!at(rider, r.riderX, r.riderY, r.riderZ) || rider.rotation.y !== r.riderTurn) out.push('the stand-in rider is elsewhere');
    if (!at(halo, r.riderX, r.riderY + FARE_MARK.rider.haloLift, r.riderZ)) out.push('the halo is elsewhere');
    if (arrows.count !== r.chevrons || arrows.visible !== r.chevrons > 0) out.push(`${r.chevrons} chevrons, the game's ${arrows.count}`);
    else if (r.chevrons > 0 && !arrows.material.color.equals(paint.color)) out.push('the chevrons are not the stop\'s colour');
    for (let i = 0; i < Math.min(arrows.count, r.chevrons); i++) {
      const c = Object.fromEntries(MARK_CHEVRON.map((k, j) => [k, row[MARK_STOP.length + i * MARK_CHEVRON.length + j]]));
      pose.position.set(c.x, c.y, c.z);
      pose.rotation.set(c.pitch, -c.heading, c.roll, 'YXZ');
      pose.scale.setScalar(c.scale);
      pose.updateMatrix();
      // (an instanced mesh keeps its matrices in 32-bit floats)
      const kept = arrows.instanceMatrix.array.subarray(i * 16, i * 16 + 16), want = new Float32Array(pose.matrix.elements);
      if (want.some((v, k) => v !== kept[k])) out.push(`chevron ${i} is posed otherwise`);
    }
    return out;
  }
  return { pieces, differ };
}

test('the drive core\'s smoothstep is three.js\'s own', () => {
  const values = [-3, -1e-9, 0, 1e-9, 0.1, 0.25, 1 / 3, 0.5, 0.75, 0.999999, 1, 1.5, 4.99, 5, 5.01, 7, 11.9, 12, 13, 22, 39, 40, 68, 79.5, 80, 81, 107.9, 108, 150, 1e6];
  const spans = [[0, 1], [5, 12], [7, 22], [12, 40], [12, 68], [80, 108], [3, 3.5], [-2, 9]];
  let compared = 0;
  for (const [min, max] of spans) for (const x of values) { assert.equal(MathUtils.smoothstep(x, min, max), THREE.MathUtils.smoothstep(x, min, max), `smoothstep(${x}, ${min}, ${max})`); compared++; }
  for (let i = 0; i <= 2000; i++) assert.equal(MathUtils.smoothstep(i * 0.0731, 5, 108), THREE.MathUtils.smoothstep(i * 0.0731, 5, 108));
  assert.ok(compared === values.length * spans.length);
});

test('the stop\'s mark is markers.js\'s own: its band, disc, light column, beacon and stand-in rider', () => {
  const { pieces } = gameMarkers({ ground: () => 0 }, true);
  const { ring, disc, halo, beacon, column, rider } = pieces;
  assert.deepEqual([ring.geometry.parameters.innerRadius, ring.geometry.parameters.outerRadius], FARE_MARK.band);
  assert.equal(disc.geometry.parameters.radius, FARE_MARK.band[0]);
  assert.deepEqual(column.children.map((m) => m.geometry.parameters.radiusTop), FARE_MARK.column.radii);
  assert.deepEqual(column.children.map((m) => m.geometry.parameters.height), [FARE_MARK.column.height, FARE_MARK.column.height]);
  assert.deepEqual(column.children.map((m) => m.userData.opacity), FARE_MARK.column.opacity);
  assert.equal(beacon.geometry.parameters.radius, FARE_MARK.beacon.radius);
  // (the band, the halo and the beacon are the bright paint; the disc a faint fill; the column glows)
  assert.equal(halo.material, ring.material);
  for (const m of [ring.material, disc.material, beacon.material, ...column.children.map((c) => c.material)]) assert.ok(m.transparent && !m.depthWrite && m.side === THREE.DoubleSide);
  assert.equal(rider.children.length, 6);
});

test('the cab the drive draws is the game\'s taxi, seats its rider and swings its door as vehicle.js does, and the people are made for it', () => {
  const vehicle = readFileSync(new URL('../../waterfront/vehicle.js', import.meta.url), 'utf8');
  for (const line of [...CAB_SEAT_LINES, CAB_DOOR_LINE, GAME_CAB_LINE]) assert.ok(vehicle.includes(line), line);
  assert.ok(vehicle.includes('const cabin = cabNode.userData.cabin;'));
  assert.ok(vehicle.includes('const url = ride?.url ?? (convertible ? openCabUrl : cabUrl);'), 'the open taxi is the game\'s own');
  assert.ok(vehicle.includes('if (door) door.rotation.y = door.userData.openAngle * doorFraction;'));
  // (the four-seat crossover: in by the rear right door, out over the side; the copy the browser
  // loads and the source the cab's README keeps for Apple's ports are one model: the same seat
  // contract, the same nodes with the same places and extras, as many triangles)
  const cabin = cabCabin();
  assert.equal(CAB_MODEL, 'waterfront/assets/cab/cab-cross-open.glb');
  assert.equal(GAME_CAB_MODEL, 'waterfront/assets/cab/cab-cross-open-web.glb');
  assert.ok(!cabin.frontRight && cabin.rearRight && cabin.bodyStyle === 'convertible' && cabin.seatCount === 4);
  assert.deepEqual(cabSeats(cabin), { vaultEntry: false, vaultExit: true });
  assert.equal(cabDoorNode(cabin), 'door_RR');
  const mine = cabJSON(CAB_MODEL), theirs = cabJSON(GAME_CAB_MODEL);
  assert.deepEqual(cabCabin(GAME_CAB_MODEL), cabin);
  const nodeOf = (j) => j.nodes.map((n) => JSON.stringify([n.name, n.translation, n.rotation, n.scale, n.extras, n.children?.map((c) => j.nodes[c].name)]));
  assert.deepEqual(nodeOf(mine), nodeOf(theirs));
  const triangles = (j) => j.meshes.flatMap((m) => m.primitives).reduce((t, p) => t + j.accessors[p.indices].count / 3, 0);
  assert.equal(triangles(mine), triangles(theirs));
  // (the open cab it replaces: a front right seat, so its rider vaulted in beside the driver; the closed cab keeps its doors)
  assert.deepEqual(cabSeats(cabCabin('waterfront/assets/cab/cab-open.glb')), { vaultEntry: true, vaultExit: true });
  assert.equal(cabDoorNode(cabCabin('waterfront/assets/cab/cab-open.glb')), 'door_FR');
  assert.deepEqual(cabSeats(cabCabin('waterfront/assets/cab/cab.glb')), { vaultEntry: false, vaultExit: false });
  // (the door the scene names is that one, a hinge's place with no turn of its own, so the app's
  // turn after it is three.js's rotation.y, about the hinge's upright axis)
  const scene = JSON.parse(readFileSync(new URL('../FogCityVision/Resources/Scene/embarcadero/scene.json', import.meta.url), 'utf8'));
  assert.equal(scene.cab.source, CAB_MODEL);
  const doorNode = mine.nodes.find((n) => n.name === 'door_RR');
  // (with the sounds street-audio.js plays for it: door-sounds.spec-node.mjs)
  const { sounds, soundAt, ...hinge } = scene.cab.door;
  assert.deepEqual(hinge, { node: 'door_RR', hingeAxis: [0, 1, 0], openAngle: doorNode.extras.openAngle, source: 'waterfront/vehicle.js' });
  assert.deepEqual(Object.keys(sounds), ['unlatch', 'shut']);
  assert.equal(soundAt.length, 3);
  assert.ok(!doorNode.rotation && !doorNode.scale && !doorNode.matrix && doorNode.translation);
  // (the people's crowd was made for its seats: main.js `convertible: cab.vaultEntry, vaultExit: cab.vaultExit`)
  assert.equal(record.source.made.convertible, false);
  assert.equal(record.source.made.vaultExit, true);
  const core = shiftCore({ furnish: false });
  assert.equal(core.crowd.convertible, false);
  assert.equal(core.crowd.vaultExit, true);
});

test('the rides are booked over the course\'s own streets, and the game\'s dispatch books the same rides there on its whole city', async () => {
  const loaded = await city;
  const core = createDriveCore(sliceText, { traffic: true });
  const route = core.route;
  const mine = courseStreets(slice.roads, route, def), theirs = courseStreets(loaded.roads, route, def);
  // -- the streets: every street of the course that begins inside the drive, in the course's order, none other
  const ids = route.streets.filter((street) => street.s < def.to).map((street) => street.id);
  assert.deepEqual(new Set(mine.edges.map((e) => e.id)), new Set(ids));
  assert.deepEqual(new Set(theirs.edges.map((e) => e.id)), new Set(ids));
  assert.ok(ids.length >= 25, `${ids.length} streets`);
  assert.deepEqual(mine.edges.map((e) => [e.id, e.a, e.b, e.name, e.width, e.lanes, e.oneway, e.points]), theirs.edges.map((e) => [e.id, e.a, e.b, e.name, e.width, e.lanes, e.oneway, e.points]),
    'the slice\'s streets are the city\'s');
  assert.ok(route.streets.find((street) => street.s >= def.to), 'the route runs on past the drive, where no ride is booked');
  // -- the game's dispatch over them, from places all along the course: the ride it books on the
  // whole city (its world, its parked fleet) is the ride it books on the slice
  const context = await wholeCity();
  const cityDispatch = createCityDispatch(theirs, context.world, context.parked, { standing: () => [] });
  const sliceDispatch = createCityDispatch(mine, core.world, core.fleet, { standing: () => [] });
  const anyStop = () => true;
  let booked = 0, asked = 0, shortest = Infinity, longest = 0;
  for (let s = def.start + 2; s < def.to - 40; s += 97) {
    for (const sequence of [1, 2, 5]) {
      const at = route.at(s, route.lane(s)), car = { x: at.x, z: at.z, heading: at.heading, speed: 0 };
      const a = cityDispatch.booking(car, sequence, anyStop, null, false, []), b = sliceDispatch.booking(car, sequence, anyStop, null, false, []);
      asked++;
      assert.equal(Boolean(a), Boolean(b), `a ride from metre ${s}, ride ${sequence}`);
      if (!a) continue;
      booked++;
      assert.deepEqual(b.fare, a.fare, `the ride from metre ${s}, ride ${sequence}`);
      assert.deepEqual(b.route.streets.map((street) => [street.id, street.s]), a.route.streets.map((street) => [street.id, street.s]));
      assert.equal(b.route.length, a.route.length);
      // (what it pays is the game's quote for its own streets)
      assert.deepEqual({ quoteCents: a.fare.quoteCents, allowance: a.fare.allowance }, quoteRide(a.route, a.fare.pickup, a.fare.drop));
      const metres = Math.abs(a.fare.drop.s - a.fare.pickup.s);
      shortest = Math.min(shortest, metres); longest = Math.max(longest, metres);
    }
  }
  assert.ok(booked >= asked * 0.8, `${booked} of ${asked} asks found a ride`);
  assert.ok(shortest > 150 && longest > 1200, `rides of ${shortest.toFixed(0)} to ${longest.toFixed(0)} m`);
  console.log(`fares: ${ids.length} streets; ${booked} of ${asked} asks along the course booked the same ride on the slice as on the whole city (${shortest.toFixed(0)} to ${longest.toFixed(0)} m)`);
});

/** The assisted driver's whole shift at the game's pace, on the slice as the app has it; run once for the tests that read it. */

let wholeShift = null;
function guidedShift() {
  wholeShift ??= (() => {
    const core = shiftCore();
    const route = core.route, startKept = core.shift.kept();
    // (with the crowd: main.js gives the markers no stand-in rider)
    const game = gameMarkers(core, false);
    const events = [], stored = {}, problems = [], seen = { doorOpen: 0, doorMost: 0, loopEnds: -1, runOver: -1, awaitingPay: false, lastPaid: -1, kerbChecked: 0, states: new Set(), phases: new Set(), riderRows: 0, riderHidden: 0, seated: 0, marks: 0, chevrons: 0, mostChevrons: 0, markersCompared: 0, words: new Set(), signalTicks: 0 };
    const W = PEOPLE_ROW.length;
    const LIMIT = 60 * 900;
    let ticks = LIMIT, was = core.frame();
    const turns = [];
    const note = (text) => { if (problems.length < 12) problems.push(text); };
    for (let tick = 0; tick < LIMIT; tick++) {
      const f = core.stepAssist({ cruise: GAME_PACE });
      for (const e of core.takeEvents()) {
        if (e.type === 'store') stored[e.key] = e.text;
        else if (['fare', 'door', 'hit', 'recover', 'run'].includes(e.type)) events.push({ tick: f.tick, s: f.routeS, speed: f.speed, ...e });
        // (DriveLoop.swift's own account of a ride set down and not yet paid)
        if (e.type === 'fare') {
          if (e.phase === 'arrived') seen.awaitingPay = true; else if (['paid', 'cancelled', 'booked'].includes(e.phase)) seen.awaitingPay = false;
          if (e.phase === 'paid') seen.lastPaid = f.tick;
        }
        // (a booked stop is clear of the kerb cars that stand, by the game's own test on the streets it was
        // booked on, fare-kerb.mjs kerbFree: a kerb planned already, or one far enough off for the cars
        // planned round its held clearway to be left out unseen, kerb-tiles.mjs; and once the cab is
        // there, still none stands in its way)
        if (e.type === 'fare' && e.phase === 'booked') {
          const fare = core.shift.fare;
          for (const stop of [fare.pickup, fare.drop]) if (!kerbFree(fare.streetRoute, stop, core.standingKerb)) note(`tick ${f.tick}: ${e.trip}'s stop at (${stop.x.toFixed(1)}, ${stop.z.toFixed(1)}) reaches a kerb car`);
          seen.kerbChecked += 2;
        }
        if (e.type === 'fare' && (e.phase === 'aboard' || e.phase === 'arrived')) {
          const fare = core.shift.fare, stop = e.phase === 'aboard' ? fare.pickup : fare.drop;
          if (!kerbFree(fare.streetRoute, stop, core.standingKerb)) note(`tick ${f.tick}: ${e.trip}'s stop at (${stop.x.toFixed(1)}, ${stop.z.toFixed(1)}) has a kerb car in it as the cab is there`);
          seen.kerbChecked++;
        }
      }
      seen.states.add(f.rider); seen.phases.add(f.farePhase);
      // (the crossover's rear right door swings only while its rider gets in: they vault out over the side)
      if (f.door > 0) {
        seen.doorOpen++;
        seen.doorMost = Math.max(seen.doorMost, f.door);
        if (riderName[f.rider] !== 'boarding') note(`tick ${f.tick}: the door is open ${f.door.toFixed(2)} while the rider is ${riderName[f.rider]}`);
      }
      // -- where the headset's loop ends the drive (DriveLoop.swift shiftBusy): stood past the line, or
      // once the fare run's card is up (the loop then brakes), with no ride in hand, none set down
      // unpaid, and no rider at the cab
      const busy = f.farePhase === FARE_PHASES.pickup || f.farePhase === FARE_PHASES.drop || seen.awaitingPay
        || ['approaching', 'boarding', 'boarded', 'exiting', 'alighting'].includes(riderName[f.rider]);
      if (seen.loopEnds < 0 && (f.finished || f.run === FARE_RUN_STATES.over) && Math.abs(f.speed) < 0.5 && !busy) seen.loopEnds = f.tick;
      if (seen.runOver < 0 && f.run === FARE_RUN_STATES.over) seen.runOver = f.tick;
      if (f.rider !== was.rider) turns.push([f.tick, riderName[was.rider], riderName[f.rider]]);
      if (f.waiting === 1) seen.signalTicks++;
      const p = core.crowd.passenger, rider = riderName[f.rider];
      // -- the cab holds still while its rider gets in or out (main.js handlingDoor: the brake, no gas, no wheel)
      if (rider === 'boarding' || rider === 'exiting') {
        if (Math.abs(f.speed) > 0.3 || f.throttle !== 0) note(`tick ${f.tick}: the cab moves (${f.speed.toFixed(2)} m/s, throttle ${f.throttle}) while its rider is ${rider}`);
      }
      // -- the frame says what the session holds
      if ((p ? RIDER_STATES[p.state] : 0) !== f.rider) note(`tick ${f.tick}: frame rider ${f.rider}, crowd's ${p?.state}`);
      if (f.farePhase !== (FARE_PHASES[core.shift.fare?.phase] ?? 0)) note(`tick ${f.tick}: frame phase ${f.farePhase}`);
      // -- the rider among the people in sight: first, with their own look, while the game's view shows them
      const rows = core.peoplePacked();
      const index = p ? (p.id < FARE_RIDER_IDS.from ? p.id : record.count + (p.id - FARE_RIDER_IDS.from)) : -1;
      // -- the frame says whose look the rider has (the body the game seats beside the driver is theirs)
      if (f.riderLook !== index) note(`tick ${f.tick}: frame riderLook ${f.riderLook}, the rider's look ${index}`);
      if (rider === 'boarded') seen.seated++;
      const near = p ? Math.hypot(p.x - core.car.x, p.z - core.car.z) <= PEOPLE_VIEW.farM : false;
      if (p?.visible && near) {
        seen.riderRows++;
        if (rows[0] !== index) note(`tick ${f.tick}: the rider (${p.state}) is not the first in sight`);
        else if (Math.abs(rows[4] - p.x) > 1e-9 || Math.abs(rows[6] - p.z) > 1e-9 || rows[7] !== p.heading) note(`tick ${f.tick}: the rider is drawn away from where they are`);
        for (let at = W; at < rows.length; at += W) if (rows[at] === index) note(`tick ${f.tick}: the rider is listed twice`);
      } else if (p) {
        seen.riderHidden++;
        for (let at = 0; at < rows.length; at += W) if (rows[at] === index) note(`tick ${f.tick}: the rider (${p.state}) is listed while the game's view hides them`);
      }
      // -- the stop's mark and its chevrons: the game's own arrows for the booked streets
      const marks = core.fareMarks(), stop = core.shift.target();
      if (!stop) { if (marks.length) note(`tick ${f.tick}: a mark with no stop`); }
      else {
        seen.marks++;
        const n = marks[MARK_STOP.indexOf('chevrons')];
        if (marks.length !== MARK_STOP.length + n * MARK_CHEVRON.length) note(`tick ${f.tick}: ${marks.length} numbers for ${n} chevrons`);
        if (marks[0] !== (f.farePhase === FARE_PHASES.pickup ? 1 : 2)) note(`tick ${f.tick}: mark kind ${marks[0]} in phase ${f.farePhase}`);
        if (marks[1] !== stop.x || marks[3] !== stop.z || marks[2] !== core.ground(stop.x, stop.z)) note(`tick ${f.tick}: the mark is not at the stop`);
        if (tick % 7 === 0) {
          const theirs = fareArrows(core.navigation, stop, core.car);
          if (theirs.length !== n) note(`tick ${f.tick}: ${n} chevrons, the game's ${theirs.length}`);
          else theirs.forEach((arrow, i) => {
            const row = marks.slice(MARK_STOP.length + i * MARK_CHEVRON.length, MARK_STOP.length + (i + 1) * MARK_CHEVRON.length);
            const pose = arrow.upright ? FARE_MARK.chevron.upright : FARE_MARK.chevron.flat;
            const want = [arrow.x, core.ground(arrow.x, arrow.z) + pose.lift, arrow.z, arrow.heading, pose.pitch, arrow.roll, arrow.scale * pose.scale];
            if (row.some((v, k) => v !== want[k])) note(`tick ${f.tick}: chevron ${i} is not the game's`);
          });
          seen.chevrons += n; seen.mostChevrons = Math.max(seen.mostChevrons, n);
        }
      }
      // -- and the game's own markers.js, shown the same fare, draws what the row says
      if (tick % 7 === 0) {
        for (const d of game.differ(f)) note(`tick ${f.tick}: markers.js: ${d}`);
        seen.markersCompared++;
      }
      if (tick % 20 === 0) {
        const t = core.fareText();
        if (t.direction) seen.words.add(t.direction.replace(/[0-9.]+ (m|km)$/, 'N'));
        if (t.note) seen.words.add(t.note.replace(/\$[0-9.]+/g, '$').replace(/· [0-9]+ s$/, '· N s').replace(/on .*$/, 'on'));
        if (t.button !== null && !core.shift.lettingRiderOut() && !stop) note(`tick ${f.tick}: a button (${t.button}) while the assisted driver has the wheel and no ride`);
      }
      was = f;
      const state = riderName[f.rider];
      if (f.finished && Math.abs(f.speed) < 0.02 && f.routeS > def.finish + 3 && (state === 'none' || state === 'gone')) { ticks = tick + 1; break; }
    }
    return { core, route, events, stored, startKept, problems, seen, turns, ticks, LIMIT, last: was };
  })();
  return wholeShift;
}

test('a shift with the assisted driver at the game\'s pace: riders picked up and set down inside the drive, every ride paid in full, the cab pulled up past the line', () => {
  const { core, route, events, stored, startKept, problems, seen, ticks, LIMIT, last } = guidedShift();
  assert.deepEqual(problems, []);
  assert.ok(ticks < LIMIT, 'the cab pulled up at the end of the course');
  const fares = events.filter((e) => e.type === 'fare');
  const booked = fares.filter((e) => e.phase === 'booked'), paid = fares.filter((e) => e.phase === 'paid');
  assert.ok(booked.length >= 3, `${booked.length} rides booked`);
  // -- each ride in the game's order: booked, the rider aboard, arrived, paid; one at a time
  assert.deepEqual(fares.map((e) => e.phase), booked.flatMap(() => ['booked', 'aboard', 'arrived', 'paid']));
  assert.deepEqual(booked.map((e) => e.trip), booked.map((_, i) => 'vision-' + (i + 1)));
  fares.forEach((e, i) => assert.equal(e.trip, 'vision-' + (Math.floor(i / 4) + 1)));
  for (const b of booked) {
    assert.equal(b.manual, false);
    // (inside the drive, short of its far end by the app's own margin; the game's quote for the streets between)
    for (const stop of [b.pickup, b.drop]) {
      const on = route.nearest(stop.x, stop.z);
      assert.ok(on.s >= def.start - 1 && on.s <= def.to - FARES.edgeM, `a stop at course metre ${on.s.toFixed(0)}`);
      assert.ok(on.dist < 12, 'a stop at the kerb of the course');
      assert.equal(stop.side, 1, 'the kerb on the right');
    }
    assert.ok(route.nearest(b.drop.x, b.drop.z).s > route.nearest(b.pickup.x, b.pickup.z).s + 150, 'a ride goes on along the course');
    assert.equal(b.quoteCents, 1250 + Math.round(b.metres * 1.25));
    assert.ok(b.allowance >= Math.ceil(7 + b.metres / 15.2), 'the game\'s time for the distance, and for the signs the driver stops at');
  }
  // (the first ride of a new wallet is the game's short first fare)
  assert.ok(booked[0].metres > 300 && booked[0].metres < 700, `the first ride is ${booked[0].metres.toFixed(0)} m`);
  // -- the rider gets in with the cab stood at their stop, and out at the drop
  for (const e of fares.filter((x) => x.phase === 'aboard')) {
    const b = booked.find((x) => x.trip === e.trip);
    assert.ok(Math.abs(e.speed) < 0.05, 'stood while the rider gets in');
    assert.ok(Math.abs(e.s - route.nearest(b.pickup.x, b.pickup.z).s) < 3.5, 'at the booked stop');
    assert.ok(e.left > 0 && e.left <= b.allowance);
  }
  for (const e of fares.filter((x) => x.phase === 'arrived')) {
    const b = booked.find((x) => x.trip === e.trip);
    assert.equal(e.depleted, false);
    assert.ok(Math.abs(e.speed) < 0.6 && Math.abs(e.s - route.nearest(b.drop.x, b.drop.z).s) < 3.5, 'pulled up at the drop');
  }
  // -- paid in full: nothing struck, no one late (the game's own price)
  assert.equal(events.filter((e) => e.type === 'hit').length, 0, 'the cab struck nothing');
  assert.equal(events.filter((e) => e.type === 'recover').length, 0, 'and was never put back');
  // (and the game's fare run pays its tips on each fare into the wallet under its own id, after the meter's pay;
  // a ride that ends after the run's card is the meter's alone, as sticky/index.js has it: `shift.on` is false)
  const pays = events.filter((e) => e.type === 'run' && e.cue === 'pay');
  const inRun = paid.filter((e) => seen.runOver < 0 || e.tick < seen.runOver);
  assert.ok(inRun.length >= 2, `${inRun.length} rides paid before the card`);
  assert.deepEqual(pays.map((e) => e.trip), inRun.map((e) => e.trip), 'the fare run pays each fare the meter paid while it is on');
  let cents = 0;
  paid.forEach((e, i) => {
    const b = booked[i];
    assert.equal(e.quote, b.quoteCents);
    assert.equal(e.amount, priceOf(e));
    assert.equal(e.amount, e.quote, `ride ${i + 1} paid in full (${e.overdue.toFixed(1)} s late, damage ${e.damageCents})`);
    assert.ok(Math.abs(e.metres - b.metres) < 12, 'the metres ridden are the metres booked');
    cents += e.amount;
    assert.equal(e.shiftCents, cents);
    assert.equal(e.rides, i + 1);
    if (i >= pays.length) return;
    assert.equal(pays[i].tick, e.tick, 'the run pays on the tick the meter does');
    assert.equal(pays[i].fare, e.amount);
    assert.equal(pays[i].fare + pays[i].extra, pays[i].total);
    cents += pays[i].extra;
  });
  assert.equal(last.shiftCents, cents);
  assert.equal(last.shiftRides, paid.length);
  assert.deepEqual((({ cents: c, rides }) => ({ cents: c, rides }))(core.shift.wallet()), { cents, rides: paid.length });
  // -- what the device is told to keep is the wallet, under the game's own key, and the trips booked
  // (on top of what the drive's one store held as the shift began: the garage's progress, which the
  // game's page writes as it starts, progress/index.js startProgress `shop.recover()`)
  assert.deepEqual({ ...startKept, ...stored }, core.shift.kept());
  assert.deepEqual(Object.keys(startKept), [PROGRESS_KEY]);
  assert.equal(stored[TRIPS_KEY], String(booked.length));
  const wallet = JSON.parse(stored[WALLET_KEY]);
  assert.equal(wallet.cents, cents);
  assert.equal(wallet.rides, paid.length);
  assert.deepEqual(wallet.recent, Object.fromEntries([...paid.map((e) => [e.trip, e.amount]), ...pays.filter((e) => e.extra).map((e) => ['sticky:' + e.trip, e.extra])]));
  // -- the game's taxi: each rider in by its rear right door, which unlatches, swings open and
  // shuts behind them (passenger-door.mjs), and out over the side with the door shut
  const aboard = events.filter((e) => e.type === 'fare' && e.phase === 'aboard').length;
  assert.deepEqual(events.filter((e) => e.type === 'door').map((e) => e.event), Array.from({ length: aboard }, () => ['unlatch', 'shut']).flat());
  assert.ok(seen.doorOpen > 60 * aboard && seen.doorMost > 0.99, `the door open on ${seen.doorOpen} ticks, ${seen.doorMost.toFixed(3)} at most`);
  const reached = events.filter((e) => e.type === 'fare' && (e.phase === 'aboard' || e.phase === 'arrived')).length;
  assert.equal(seen.kerbChecked, booked.length * 2 + reached, 'every stop booked, and every stop the cab reached, was checked against the kerb\'s cars');
  assert.ok(!seen.states.has(undefined));
  for (const state of ['waiting', 'hailing', 'approaching', 'boarding', 'boarded', 'exiting', 'alighting', 'walking-off', 'gone']) assert.ok(seen.states.has(RIDER_STATES[state]), `the rider was ${state}`);
  for (const phase of ['none', 'pickup', 'drop', 'complete']) assert.ok(seen.phases.has(FARE_PHASES[phase]), `a fare was ${phase}`);
  // -- drawn: the rider at the kerb and walking, hidden aboard; the mark at every stop, chevrons on the way
  assert.ok(seen.riderRows > 600 && seen.riderHidden > 600, `the rider in sight on ${seen.riderRows} ticks, aboard or at the door on ${seen.riderHidden}`);
  assert.ok(seen.seated > 3000, `the rider seated in the cab, in their own look, on ${seen.seated} ticks`);
  assert.ok(seen.marks > ticks / 2 && seen.mostChevrons >= 5 && seen.mostChevrons <= 9, `a stop marked on ${seen.marks} ticks, ${seen.mostChevrons} chevrons at most`);
  assert.ok(seen.markersCompared > ticks / 8, `markers.js beside the core on ${seen.markersCompared} ticks`);
  // -- the dashboard's words are the game's
  for (const words of [FARE_WORDS.boarding, FARE_WORDS.pickUp, FARE_WORDS.pullOver, 'Drop off on', FARE_WORDS.paid(0, 0).replace(/\$[0-9.]+/g, '$'),
    FARE_WORDS.boardingDir, FARE_WORDS.holdBrake, FARE_WORDS.pickupDir + ' · N', FARE_WORDS.dropDir + ' · N', 'TURN IN N'])
    assert.ok(seen.words.has(words), `"${words}" was shown (${[...seen.words].join(' | ')})`);
  // -- the end: stood past the line at the course's own stop, as the sightseeing drive ends
  assert.ok(last.finished === 1 && Math.abs(last.routeS - core.finishStop.s) < 3, `stood at course metre ${last.routeS.toFixed(1)}`);
  // (and the headset's loop ends it after the last ride is paid, never with a ride in hand: at the
  // fare run's card, which comes before the course's end at the game's pace, and asks for no more rides)
  assert.ok(seen.loopEnds > seen.lastPaid && seen.lastPaid > 0, `the loop ends the drive at tick ${seen.loopEnds}, the last ride paid at ${seen.lastPaid}`);
  assert.ok(seen.runOver > 0 && seen.loopEnds >= seen.runOver, `the run's card at tick ${seen.runOver}, the loop's end at ${seen.loopEnds}`);
  assert.ok(seen.loopEnds <= last.tick, 'by the time the cab has pulled up');
  assert.ok(booked.every((b) => b.tick < seen.runOver), 'no ride booked once the card is up');
  assert.equal(core.navigation, core.route, 'back on the course');
  const stats = core.shift.stats();
  assert.equal(stats.booked, booked.length);
  assert.equal(stats.paid, paid.length);
  console.log(`fares: a shift of ${ticks} ticks (${Math.floor(ticks / 3600)}:${String(Math.round(ticks / 60) % 60).padStart(2, '0')}): ${paid.length} rides of ${booked.map((b) => b.metres.toFixed(0)).join(', ')} m paid ${paid.map((e) => '$' + (e.amount / 100).toFixed(2)).join(', ')} in full, ${stats.hailed} of them hailed from the pavement; ${stats.asked} asks; ${seen.signalTicks} ticks at red lights; the last drop at course metre ${route.nearest(booked.at(-1).drop.x, booked.at(-1).drop.z).s.toFixed(0)} of ${def.to}`);
});

test('the rider gets in by the door and vaults out in the game\'s own time, and a rider the dispatch sends has a look of their own', () => {
  const { events, core, turns } = guidedShift();
  const fares = events.filter((e) => e.type === 'fare');
  // (boarding/script.mjs: in by the door and the vault out over the side, each at its own rate,
  // and quicker for the game's lively riders, lively-fares/pace.mjs; crowd.mjs counts them a tick at a time)
  const ticksOf = (motion, lively) => { let t = 0, n = 0; while (t < motion.duration) { t += DT * motion.playbackRate * lively; n++; } return n; };
  const lasted = (state) => turns.filter(([, from]) => from === state).map(([tick]) => tick - turns.findLast(([at, , to]) => to === state && at < tick)[0]);
  const rides = fares.filter((e) => e.phase === 'paid').length;
  assert.deepEqual(lasted('boarding'), Array(rides).fill(ticksOf(BOARD, LIVELY.board)));
  assert.deepEqual(lasted('exiting'), Array(rides).fill(ticksOf(VAULT_OUT, LIVELY.exit)));
  assert.ok(ticksOf(BOARD, LIVELY.board) > 60 && ticksOf(VAULT_OUT, LIVELY.exit) > 60);
  // (and in the game's order, every ride)
  const order = turns.map(([, , to]) => to).filter((state) => !['waiting', 'hailing'].includes(state));
  assert.deepEqual(order.slice(0, rides * 6), Array.from({ length: rides }, () => ['approaching', 'boarding', 'boarded', 'exiting', 'alighting', 'walking-off']).flat());
  // -- the looks: every resident's, then one for each rider the dispatch can send (then the F line's riders', the people at the crosswalks' and the walkers' of the side streets and the market)
  const info = core.peopleInfo();
  assert.deepEqual(FARE_RIDER_IDS, FARE_RIDERS);
  assert.equal(record.figures.riders.length, FARE_RIDER_IDS.count);
  assert.equal(info.looks.length, record.count + FARE_RIDER_IDS.count + record.figures.transit.length + record.figures.crosswalk.length + record.figures.walkers.length + record.figures.fliers.length);
  assert.deepEqual(info.looks.slice(0, record.count), record.figures.looks);
  assert.deepEqual(info.looks.slice(record.count, record.count + FARE_RIDER_IDS.count), record.figures.riders);
  for (const [shape, row, height, phase] of record.figures.riders) {
    assert.ok(Number.isInteger(shape) && shape >= 0 && shape < record.figures.shapes.length);
    assert.ok(Number.isInteger(row) && row >= 0 && row < record.figures.palette.length);
    assert.ok(height > 0.5 && height < 1.5 && Number.isFinite(phase));
  }
  assert.ok(new Set(record.figures.riders.map((l) => l[1])).size > 100, 'the riders are not all dressed alike');
  // (both kinds rode in the shift: one who hailed from the pavement, one the dispatch sent)
  const booked = fares.filter((e) => e.phase === 'booked');
  assert.ok(booked.some((e) => e.hailed) && booked.some((e) => !e.hailed), 'a resident and a dispatch rider');
});

test('the same shift on the game\'s whole city, with the game\'s own crowd on its page\'s kerbs, is the same on every tick', async () => {
  const loaded = await city, context = await wholeCity();
  const game = await gameCrowd(loaded, { traffic: context.traffic.vehicles });
  // (and the game's people at the crosswalks, made on the whole city)
  const crossings = await gameCrosswalks(loaded, game);
  const reference = createDriveCore(sliceText, {
    traffic: true,
    // (and the game's walkers of the side streets and the market, over the core's own stream on the whole city)
    context: { ...context, people: { fresh: () => game.make(), before: (car) => game.curbs.stream.update(car), curbs: game.curbs, crosswalks: () => crossings,
      walkers: await gameWalkers(loaded, { stream: context.sideCurbs, routeSegments: context.curbs.segments }) } },
  });
  const vision = createDriveCore(sliceText, { traffic: true });
  vision.populate(recordText);
  reference.startShift({});
  vision.startShift({});
  // (the whole city's fleet has cars the slice's has not: both cores' parked events by their cars' ids)
  const kept = parkedIds(vision), nameTheirs = namedParked(reference, kept), nameMine = namedParked(vision, kept);
  // (the page's crowd comes with no figures, so no looks: its frames say no rider's look, and the rider's own id is held to the game's below)
  const fields = FRAME_FIELDS.filter((k) => k !== 'riderLook');
  const see = (core, frame, events) => JSON.stringify([fields.map((k) => frame[k]), events, core.traffic.vehicles.map(snap), core.waiting(), core.fareText(), core.fareMarks()]);
  const LIMIT = 60 * 420;
  let paid = 0, ticks = LIMIT, booked = [];
  for (let tick = 0; tick < LIMIT; tick++) {
    const a = reference.stepAssist({ cruise: GAME_PACE }), b = vision.stepAssist({ cruise: GAME_PACE });
    const ea = nameTheirs(reference.takeEvents()), eb = nameMine(vision.takeEvents());
    if (see(vision, b, eb) !== see(reference, a, ea)) {
      const k = fields.find((name) => a[name] !== b[name]);
      assert.fail(`the slice's shift leaves the whole city's at tick ${tick}${k ? ` (${k}: ${b[k]} against ${a[k]})` : ''}: ${JSON.stringify(eb).slice(0, 300)} against ${JSON.stringify(ea).slice(0, 300)}`);
    }
    if (crowdDigest(vision.crowd) !== crowdDigest(reference.crowd)) assert.fail(`the crowd leaves the game's at tick ${tick}`);
    const p = vision.crowd.passenger, q = reference.crowd.passenger;
    if (JSON.stringify(p && [p.id, p.state, p.x, p.z, p.heading, p.visible]) !== JSON.stringify(q && [q.id, q.state, q.x, q.z, q.heading, q.visible])) assert.fail(`the rider leaves the game's at tick ${tick}`);
    for (const e of eb) if (e.type === 'fare') { if (e.phase === 'paid') paid++; if (e.phase === 'booked') booked.push(e); }
    // (two rides paid, and the third booked and its rider aboard)
    if (paid >= 2 && booked.length >= 3 && b.rider === RIDER_STATES.boarded) { ticks = tick + 1; break; }
  }
  assert.ok(ticks < LIMIT, `two rides paid and a third under way (${paid} paid, ${booked.length} booked)`);
  // (every stop the slice's shift booked is one the game's own city lets a cab load at)
  for (const b of booked) for (const stop of [b.pickup, b.drop]) assert.ok(clearFareStop(context.world, game.curbs, context.parked, stop), 'a stop clear on the whole city');
  console.log(`fares: ${ticks} ticks of the shift equal on the slice and on the game's whole city (frames, events, traffic, crowd, rider, words, marks): ${paid} rides paid, ${booked.length} booked`);
});

/** A player at the wheel: follows the booked streets (or the course), stops at `stop`, and stands while the rider needs the cab still. */
function byHand(core, { pace = 13, stop = null } = {}) {
  const way = core.navigation, car = core.car, near = way.nearest(car.x, car.z);
  const goal = stop ?? core.shift.target() ?? way.at(Math.min(way.length - 4, near.s + 400), way.lane(near.s));
  const d = tourInput(way, car, near, goal, core.shift.standStill() ? 0 : pace);
  const braking = d.brake > 0.05;
  return core.step({ throttle: braking ? (car.speed > 0.4 ? -d.brake : 0) : d.throttle, steer: d.steer, handbrake: braking && car.speed <= 0.4 ? 1 : 0 });
}

test('by hand: the player asks for a ride, drives it and is paid the game\'s price; a ride given up pays nothing and its rider gets out', () => {
  // -- asked for at the start: someone hailing nearby is the rider (main.js requestRider)
  const core = shiftCore({ furnish: false });
  let f = core.frame();
  assert.equal(f.farePhase, FARE_PHASES.none);
  assert.equal(core.cancelFare(), false, 'no ride to give up');
  for (let i = 0; i < 12; i++) f = byHand(core);
  assert.ok(f.hail > 0, 'someone hails near the start');
  let text = core.fareText();
  assert.ok([FARE_WORDS.pickUpRider, FARE_WORDS.find].includes(text.button));
  assert.equal(text.shift.total, '$0.00');
  assert.equal(text.shift.rides, '0 rides');
  core.takeEvents();
  assert.equal(core.requestFare(), true);
  assert.equal(core.requestFare(), false, 'one ride at a time');
  const events = [], pays = [];
  let aboardAt = -1, standing = 0;
  for (let tick = 0; tick < 60 * 150; tick++) {
    f = byHand(core);
    for (const e of core.takeEvents()) {
      if (e.type === 'fare') events.push({ ...e, tick: f.tick });
      if (e.type === 'run' && e.cue === 'pay') pays.push({ ...e, tick: f.tick });
    }
    if (f.rider === RIDER_STATES.boarding && Math.abs(f.speed) < 0.05) standing++;
    if (aboardAt < 0 && f.farePhase === FARE_PHASES.drop) aboardAt = f.tick;
    if (events.some((e) => e.phase === 'paid')) break;
  }
  assert.deepEqual(events.map((e) => e.phase), ['booked', 'aboard', 'arrived', 'paid']);
  const [booked, , , paid] = events;
  assert.equal(booked.manual, true);
  assert.equal(booked.hailed, true);
  assert.ok(standing > 60, 'the cab stood while its rider got in');
  // (with the player's own hands on the wheel the deadline has no time for signs: the game's quote alone)
  assert.equal(booked.allowance, Math.ceil(7 + booked.metres / 15.2));
  assert.equal(paid.amount, priceOf(paid));
  assert.ok(paid.amount > 0 && paid.amount <= paid.quote);
  // (the fare run pays its tips on top, in the same tick: sticky/index.js endFare into meter.adjust)
  assert.equal(pays.length, 1);
  assert.equal(pays[0].tick, paid.tick);
  assert.equal(pays[0].fare, paid.amount);
  assert.equal(pays[0].fare + pays[0].extra, pays[0].total);
  assert.equal(core.frame().shiftCents, paid.amount + pays[0].extra);
  text = core.fareText();
  assert.equal(text.note, paid.depleted ? FARE_WORDS.bailed : FARE_WORDS.paid(paid.amount, paid.quote));
  assert.equal(text.shift.rides, '1 ride');

  // -- given up with the rider aboard: no pay, and the rider gets out where the cab next stands
  const second = shiftCore({ furnish: false });
  for (let i = 0; i < 12; i++) byHand(second);
  assert.equal(second.requestFare(), true);
  second.takeEvents();
  let g = second.frame(), gaveUp = false, out = false, cancelled = [];
  for (let tick = 0; tick < 60 * 90; tick++) {
    g = byHand(second);
    for (const e of second.takeEvents()) if (e.type === 'fare') cancelled.push(e.phase);
    if (!gaveUp && g.rider === RIDER_STATES.boarded && g.fareMetres > 0 && g.fareMetres < 320) {
      assert.equal(second.fareText().button, FARE_WORDS.cancel);
      assert.equal(second.cancelFare(), true);
      gaveUp = true;
      assert.equal(second.fareText().button, FARE_WORDS.exiting);
      assert.equal(second.requestFare(), false, 'no new ride until the rider is out');
    }
    if (gaveUp && g.rider === RIDER_STATES['walking-off']) { out = true; break; }
  }
  assert.ok(gaveUp && out, 'the rider got out');
  assert.deepEqual(cancelled, ['aboard', 'cancelled']);
  assert.equal(g.shiftCents, 0);
  assert.equal(g.farePhase, FARE_PHASES.none);
  assert.equal(second.shift.wallet().rides, 0);
});

test('by hand: pulling over beside someone hailing books their ride, as the game\'s driver does', () => {
  const core = shiftCore({ furnish: false });
  const route = core.route;
  let f = core.frame();
  for (let i = 0; i < 12; i++) f = byHand(core);
  const hail = core.shift.hail;
  assert.ok(hail?.stop, 'someone hails near the start');
  // (the cab comes along the kerb lane from 30 m back, at a town pace, and stops beside them)
  const at = route.nearest(hail.stop.x, hail.stop.z);
  const from = route.at(at.s - 30, route.lane(at.s - 30));
  core.placeCar({ x: from.x, z: from.z, heading: from.heading, speed: 0 });
  core.takeEvents();
  let booked = null, fastest = 0, stoodAt = -1;
  for (let tick = 0; tick < 60 * 40 && !booked; tick++) {
    const now = core.shift.hail;
    f = byHand(core, { pace: 7, stop: now ? { ...now.stop, s: route.nearest(now.stop.x, now.stop.z).s } : null });
    fastest = Math.max(fastest, f.speed);
    for (const e of core.takeEvents()) if (e.type === 'fare' && e.phase === 'booked') booked = { ...e, tick: f.tick };
    if (stoodAt < 0 && fastest > FARES.armSpeed && Math.abs(f.speed) < FARES.pullOverSpeed && now && Math.hypot(f.x - now.stop.x, f.z - now.stop.z) < FARES.pullOverM) stoodAt = f.tick;
  }
  assert.ok(booked, 'the ride was booked by pulling over');
  assert.ok(fastest > FARES.armSpeed, 'the cab had been under way');
  assert.equal(booked.manual, true);
  assert.equal(booked.hailed, true);
  // (after the game's own dwell at the kerb: `curbDwell > .85`)
  assert.ok(stoodAt > 0 && booked.tick - stoodAt >= Math.floor(FARES.dwellS / DT) && booked.tick - stoodAt < Math.floor(FARES.dwellS / DT) + 30, `booked ${booked.tick - stoodAt} ticks after the cab stood`);
  assert.equal(core.frame().hail, 0, 'no one hails a cab with a ride');
  assert.equal(core.frame().farePhase, FARE_PHASES.pickup);
  assert.ok(core.frame().fareMetres < 12, 'the stop is where the cab stands');
});

test('a slow cruise is late at the game\'s price, and a second shift takes up the wallet the device kept', () => {
  const core = shiftCore({ furnish: false });
  let paid = null, pay = null, late = false;
  for (let tick = 0; tick < 60 * 150 && !paid; tick++) {
    const f = core.stepAssist({ cruise: 8.94 });
    for (const e of core.takeEvents()) {
      if (e.type === 'fare' && e.phase === 'paid') paid = e;
      if (e.type === 'run' && e.cue === 'pay') pay = e;
    }
    if (f.farePhase === FARE_PHASES.drop && tick % 30 === 0) {
      // (the page hides the trip meter while the fare run is on: the meter's own words, read beneath it)
      assert.equal(core.fareText().meter, null);
      const meter = core.shift.text(core.car, { tour: true }).meter;
      if (meter.time === FARE_WORDS.late) { late = true; assert.ok(meter.loss.startsWith(FARE_WORDS.late + ' · −$'), meter.loss); assert.equal(meter.urgent, true); }
    }
  }
  assert.ok(paid, 'the first ride was paid');
  assert.ok(paid.overdue > 1 && paid.damageCents === 0, `${paid.overdue.toFixed(1)} s late`);
  assert.equal(paid.amount, paid.quote - Math.floor(paid.overdue * 50 + 1e-7), 'fifty cents a second late');
  assert.ok(late, 'the meter said so');
  // (the fare run's tips on a late ride: no speed tip, and its combo pays only what the moves earned)
  assert.ok(pay && pay.fare === paid.amount && pay.late === true, 'the run paid the late ride');
  assert.equal(pay.fare + pay.extra, pay.total);
  // -- the next shift on this device: the same wallet, and trips numbered on
  const kept = core.shift.kept();
  const next = shiftCore({ furnish: false, kept });
  assert.deepEqual(next.shiftInfo().wallet, { cents: paid.amount + pay.extra, rides: 1 });
  assert.equal(next.frame().shiftCents, paid.amount + pay.extra);
  let booked = null;
  for (let tick = 0; tick < 300 && !booked; tick++) {
    next.stepAssist({ cruise: GAME_PACE });
    for (const e of next.takeEvents()) if (e.type === 'fare' && e.phase === 'booked') booked = e;
  }
  assert.equal(booked.trip, 'vision-2', 'a trip id the wallet has not seen');
  // (an unreadable wallet is an empty one, as in the game)
  const fresh = shiftCore({ furnish: false, people: false, kept: { [WALLET_KEY]: '{not json', [TRIPS_KEY]: 'x' } });
  assert.deepEqual(fresh.shiftInfo().wallet, { cents: 0, rides: 0 });
});

test('on empty pavements the rides run without a rider drawn and the door is heard shut, as the game\'s do without its crowd; a shift needs the street\'s traffic; a new drive ends it', () => {
  const core = shiftCore({ furnish: false, people: false });
  // (no crowd: main.js gives the markers their stand-in rider, shown at the pickup)
  const game = gameMarkers(core, true);
  const phases = [], problems = [];
  let f = core.frame(), standIn = 0, compared = 0;
  for (let tick = 0; tick < 60 * 80 && phases.at(-1) !== 'paid'; tick++) {
    f = core.stepAssist({ cruise: GAME_PACE });
    assert.equal(f.rider, RIDER_STATES.none);
    assert.deepEqual(core.peoplePacked(), []);
    for (const e of core.takeEvents()) {
      if (e.type === 'fare') phases.push(e.phase);
      // (no rider works the door: main.js plays it shut as the ride is taken on and as it ends)
      if (e.type === 'door') phases.push(`door ${e.event}`);
    }
    if (tick % 5 === 0) {
      for (const d of game.differ(f)) if (problems.length < 8) problems.push(`tick ${f.tick}: markers.js: ${d}`);
      compared++;
      if (game.pieces.rider.visible) standIn++;
    }
  }
  assert.deepEqual(problems, []);
  assert.ok(standIn > 20 && compared > standIn, `the stand-in rider at the pickup on ${standIn} of ${compared} ticks compared`);
  assert.deepEqual(phases, ['booked', 'door shut', 'aboard', 'door shut', 'arrived', 'paid']);
  assert.ok(f.shiftCents > 1250);
  // (a shift's frame fields are zero outside one)
  core.reset();
  const reset = core.frame();
  for (const k of ['farePhase', 'fareLeft', 'farePrice', 'fareQuote', 'fareBearing', 'rider', 'door', 'shiftCents', 'shiftRides', 'hail']) assert.equal(reset[k], 0, k);
  assert.equal(reset.fareMetres, -1);
  assert.equal(reset.riderLook, -1);
  assert.equal(core.shift, null);
  assert.equal(core.shiftInfo(), null);
  assert.equal(core.fareText(), null);
  assert.deepEqual(core.fareMarks(), []);
  assert.equal(core.requestFare(), false);
  assert.equal(core.cancelFare(), false);
  assert.equal(core.navigation, core.route);
  assert.throws(() => createDriveCore(sliceText).startShift({}), /traffic/);
});

test('the bundle runs the shift through the bridge in a bare JavaScript context exactly as the module does', () => {
  const context = vm.createContext(Object.create(null));
  vm.runInContext(readFileSync(BUNDLE_FILE, 'utf8'), context, { filename: 'DriveCore.js' });
  context.sliceText = sliceText;
  context.peopleText = recordText;
  const bundled = vm.runInContext('var bridge = FogCityDriveCore.createBridge(sliceText, { traffic: true }); bridge', context);
  const module = createBridge(sliceText, { traffic: true });
  assert.equal(vm.runInContext('bridge.populate(peopleText)', context), module.populate(recordText));
  const info = module.startShift('');
  assert.equal(vm.runInContext('bridge.startShift("")', context), info);
  assert.deepEqual(JSON.parse(info).mark, JSON.parse(JSON.stringify(FARE_MARK)));
  assert.deepEqual(JSON.parse(info).phases, FARE_PHASES);
  assert.deepEqual(JSON.parse(info).riders, RIDER_STATES);
  const call = [MODES.assist, GAME_PACE, 0, 0, 0, 0];
  let paid = null, pay = null, kept = {}, ticks = 0;
  for (; ticks < 60 * 80 && !paid; ticks++) {
    const a = module.tick(...call), b = bundled.tick(...call);
    assert.deepEqual([...b], a, `frame at tick ${ticks}`);
    const ea = module.events();
    assert.equal(bundled.events(), ea, `events at tick ${ticks}`);
    for (const e of JSON.parse(ea)) {
      if (e.type === 'store') kept[e.key] = e.text;
      if (e.type === 'fare' && e.phase === 'paid') paid = e;
      if (e.type === 'run' && e.cue === 'pay') pay = e;
    }
    if (ticks % 15 === 0) {
      assert.equal(bundled.fareText(), module.fareText(), `words at tick ${ticks}`);
      assert.equal(bundled.fareRunText(), module.fareRunText(), `the fare run's words at tick ${ticks}`);
      assert.deepEqual([...bundled.fareMarks()], module.fareMarks(), `marks at tick ${ticks}`);
      assert.deepEqual([...bundled.peoplePoses()], module.peoplePoses(), `people at tick ${ticks}`);
    }
  }
  assert.ok(paid && paid.amount === paid.quote, 'the first ride paid in the bundle (its wallet is booked at once: no Web Locks in JavaScriptCore)');
  // (and the fare run's tips with it, booked by meter.adjust in the same tick)
  assert.ok(pay && pay.fare === paid.amount, 'the fare run paid the ride');
  assert.equal(JSON.parse(kept[WALLET_KEY]).cents, paid.amount + pay.extra);
  // (asking and giving up through the bridge; the next shift takes up what was kept)
  assert.equal(bundled.requestFare(0), 0, 'a ride is paid, the next not yet asked for by hand while the rider gets out');
  context.kept = JSON.stringify(kept);
  const again = JSON.parse(vm.runInContext('bridge.startShift(kept)', context));
  assert.deepEqual(again.wallet, { cents: paid.amount + pay.extra, rides: 1 });
  assert.equal(JSON.parse(vm.runInContext('bridge.startShift("{not json")', context)).wallet.cents, 0);
  assert.equal(vm.runInContext('bridge.fareText()', context) !== 'null', true);
  vm.runInContext('bridge.reset()', context);
  assert.equal(vm.runInContext('bridge.fareText()', context), 'null');
  assert.deepEqual([...vm.runInContext('bridge.fareMarks()', context)], []);
  console.log(`fares: ${ticks} ticks of the shift equal in the bundle and the module (frames, events, words, marks, people in sight)`);
});

test("the rider seated in the cab is the game's own: every body it seats, posed by its occupants code in the cab's curbside seat, the one each look wears", async () => {
  const scene = JSON.parse(readFileSync(new URL('../FogCityVision/Resources/Scene/embarcadero/scene.json', import.meta.url), 'utf8'));
  const record = JSON.parse(readFileSync(PEOPLE_FILE('embarcadero'), 'utf8'));
  const cabin = cabCabin();
  assert.ok(cabin.rearRight && !cabin.frontRight, "the taxi's curbside seat is the rear one, behind the empty front passenger seat");
  const seated = await seatedRiders(cabin);
  assert.equal(seated.seat, 'rearRight');
  assert.equal(scene.rider.seat, 'rearRight');
  // (every body the game can seat, in its order, each as many triangles as the scene has of it)
  assert.deepEqual(scene.rider.bodies.map((b) => b.source), RIDER_FILES.map((f) => 'public/' + f));
  assert.deepEqual(seated.bodies.map((b) => b.skins.reduce((t, s) => t + s.indices.length / 3, 0)), scene.rider.bodies.map((b) => b.triangles));
  for (const b of seated.bodies) {
    // seated in the curbside seat: right of the cab's middle and within reach of the seat's middle,
    // the feet on its floor's mat, the head under 1.5 m, from the footwell to the seat's back
    let lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (const s of b.skins) for (let i = 0; i < s.positions.length; i += 3) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], s.positions[i + k]); hi[k] = Math.max(hi[k], s.positions[i + k]); }
    const seat = cabin.rearRight;
    assert.ok(lo[0] > 0.1 && lo[0] > seat.seatX - 0.35 && hi[0] < seat.seatX + 0.35, `${b.file}: across ${lo[0].toFixed(3)} to ${hi[0].toFixed(3)} m, the seat's middle at ${seat.seatX}`);
    assert.ok(lo[1] > seat.floor.matTopY - 0.02 && hi[1] < 1.5, `${b.file}: from ${lo[1].toFixed(3)} to ${hi[1].toFixed(3)} m up, the mat at ${seat.floor.matTopY}`);
    assert.ok(lo[2] > seat.hip[2] - 1 && hi[2] < seat.back.line[1][0] + 0.15, `${b.file}: from ${lo[2].toFixed(3)} to ${hi[2].toFixed(3)} m back`);
    assert.ok(b.skins.every((s) => s.normals.every(Number.isFinite)), `${b.file}: normals`);
  }
  // (the body each look wears: the game's riderFileFor of the person's id; a dispatched rider's from FARE_RIDER_IDS.from)
  const looks = record.count + record.figures.riders.length;
  assert.equal(scene.rider.byLook.length, looks);
  for (let i = 0; i < looks; i++) {
    const id = i < record.count ? i : FARE_RIDER_IDS.from + (i - record.count);
    assert.equal(RIDER_FILES[scene.rider.byLook[i]], riderFileFor(id), `look ${i}`);
  }
});
