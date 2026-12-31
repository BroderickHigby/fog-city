// The bike-share stations a car scatters (waterfront/bike-share-layer.js): in the web game since Dec 24 each bike of a station is
// a thing of the knocks of its own, and the row of docks is one, which takes the bikes still in their docks with it; they stand
// where the station's close-up model has them under the station's root (the layer's `items`, offered once that model has come,
// within BIKE_SHARE_LOD1_M of the camera), and a struck one is drawn where its body lies (`drawLoose`: knockedMatrix). The drive
// core places the stations as the game does (core/walkers.mjs createBikeDocks) and their things from the people record's nodes
// of the models (tools/game-walkers.mjs bikeStationModels; core/bike-share.mjs); the scenery pack holds each bike's and each
// row's triangles of the far model the capture takes under its knock key, so the app lifts a struck one out and draws it where
// the core's "knock" events say. This file holds the core's things, the pack's and a station struck by the cab to the game's
// own code: the layer's items built here from the whole model file, as three's loader and the layer build them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as T from 'three';
import { createDriveCore } from '../core/drive-core.mjs';
import { SLICE_FILE } from '../tools/export-slice.mjs';
import { PEOPLE_FILE } from '../tools/export-people.mjs';
import { SCENERY_DIR } from '../tools/capture-scenery.mjs';
import { DT } from '../../src/sim/contract.ts';
import { circleBlocked } from '../../src/sim/world.ts';
import { createKnocks } from '../../waterfront/knockables/knocks.mjs';
import { knockedMatrix } from '../../waterfront/knockables/pose.js';
import { CURB_BASE_LIFT } from '../../waterfront/curbs.mjs';
import { BIKE_SHARE_LOD1_M } from '../../waterfront/bike-share-layer.js';

const sliceText = readFileSync(SLICE_FILE('embarcadero'), 'utf8');
const peopleText = readFileSync(PEOPLE_FILE('embarcadero'), 'utf8');
const manifest = JSON.parse(readFileSync(new URL('scenery.json', SCENERY_DIR('embarcadero')), 'utf8'));

/** A station's close-up model as three's GLTFLoader makes its scene: every node of the file, by its translation, rotation and scale (or matrix). */
function modelScene(file) {
  const b = readFileSync(new URL(`../../public/models/bike-share/${file}.glb`, import.meta.url));
  const doc = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString('utf8'));
  const make = (i) => {
    const n = doc.nodes[i], o = new T.Object3D();
    o.name = n.name ?? '';
    if (n.matrix) new T.Matrix4().fromArray(n.matrix).decompose(o.position, o.quaternion, o.scale);
    if (n.translation) o.position.fromArray(n.translation);
    if (n.rotation) o.quaternion.fromArray(n.rotation);
    if (n.scale) o.scale.fromArray(n.scale);
    for (const c of n.children ?? []) o.add(make(c));
    return o;
  };
  const scene = new T.Group();
  scene.name = 'Scene';
  for (const r of doc.scenes[doc.scene ?? 0].nodes) scene.add(make(r));
  return scene;
}

/** bike-share-layer.js's replan, ensure and items over the whole model: the station's things as the game offers them, and each one's drawn node. */
function layerItems(st) {
  const root = new T.Group();
  root.position.set(st.x, st.y, st.z);
  root.rotation.order = 'YZX';
  root.rotation.set(0, st.yaw, st.tilt);
  const lod0 = modelScene(st.file).clone();
  root.add(lod0);
  const bikes = lod0.children.flatMap(function find(o) { return /^bike_\d+$/.test(o.name) ? [o] : o.children.flatMap(find); });
  root.updateMatrixWorld();
  const spot = new T.Vector3();
  const out = bikes.map((bike) => {
    bike.parent.localToWorld(spot.copy(bike.position));
    return { key: 'bike-share/' + st.id + '/' + bike.name, kind: 'share-bike', x: spot.x, y: spot.y, z: spot.z, yaw: st.yaw };
  });
  const row = { key: 'bike-share/' + st.id, kind: 'bike-dock-row', x: st.x, y: st.y, z: st.z, yaw: st.yaw, size: [st.len, 1.05, .5], parts: out };
  const nodes = new Map([[row.key, lod0.getObjectByName(st.file + '_base')], ...bikes.map((bike, i) => [out[i].key, bike])]);
  return { items: [row, ...out], nodes };
}
/**
 * The turn a thing's drawing stands at where it stands: its node's own and every one above it (a unit quaternion: the files keep
 * a node's rotation in floats a hair off one, `bike_09`'s 1e-7, which three draws as it is), as a matrix; `drawn`, its node's world
 * matrix less its place and size, which that turn is, to the files' floats.
 */
const standing = (node) => {
  const q = new T.Quaternion();
  for (let p = node; p; p = p.parent) q.premultiply(p.quaternion);
  return new T.Matrix4().makeRotationFromQuaternion(q.normalize());
};
const drawn = (node) => new T.Matrix4().extractRotation(node.matrixWorld);
/** The quaternion's turn as a matrix. */
const turnOf = (q) => new T.Matrix4().makeRotationFromQuaternion(new T.Quaternion().fromArray(q));

/** Puts the cab `off` m from a station's place along its row's normal and runs the drive's frames until it plans again there. */
function standBy(core, at, off = 12, ticks = 16) {
  const x = at.x + Math.sin(at.yaw) * off, z = at.z + Math.cos(at.yaw) * off;
  core.placeCar({ x, z, y: core.ground(x, z), heading: Math.atan2(-Math.sin(at.yaw), Math.cos(at.yaw)), speed: 0 });
  for (let i = 0; i < ticks; i++) core.step({ throttle: 0, steer: 0 });
  core.takeEvents();
}

test('the bike-share stations\' bikes and rows are the game\'s knockables, each where the layer\'s items put it, and the pack holds each apart under its key', () => {
  assert.equal(BIKE_SHARE_LOD1_M, 45);
  const bare = createDriveCore(sliceText);
  assert.deepEqual(bare.bikeItems(), [], 'no stations without the people record\'s docks');
  const core = createDriveCore(sliceText);
  core.populate(peopleText);
  assert.deepEqual(core.bikeItems(), [], 'none offered before the cab has come near a station');
  const packed = manifest.furnishings.bikeShare;
  assert.ok(packed?.length, 'the pack holds the bike-share stations apart (captured since Dec 31)');
  const rows = packed.filter((p) => p.kind === 'bike-dock-row');
  assert.equal(rows.length * 12, packed.length, 'each station the capture took is a 19-dock one, its row and its eleven bikes');
  const byKey = new Map(packed.map((p) => [p.id, p]));
  // (the course, every 10 m: the capture also takes what stands along the drive's other ways, the park ride's and the loop fare's,
  // whose stations the core places only where the slice's kerbs reach them, as the layer plans a station on a kerb)
  const course = Array.from({ length: Math.ceil(core.route.length / 10) + 1 }, (_, i) => core.route.at(Math.min(i * 10, core.route.length), 0));
  const offCourse = (p) => Math.min(...course.map((c) => Math.hypot(c.x - p.x, c.z - p.z)));
  let things = 0;
  const checked = new Set();
  /** The core's things of a station it places now, beside the layer's own and the pack's. */
  const check = (row) => {
    const id = row.id.slice('bike-share/'.length);
    const st = core.streetWalkers.docks.placed().find((s) => s.id === id);
    const mine = core.bikeItems().filter((it) => it.key === row.id || it.key.startsWith(row.id + '/'));
    if (!st || !mine.length) return false;
    checked.add(row.id);
    assert.ok(Math.abs(st.x - row.x) < 1e-5 && Math.abs(st.y - row.y) < 1e-5 && Math.abs(st.z - row.z) < 1e-5 && Math.abs(st.yaw - row.yaw) < 1e-5, `${row.id}: where the page stood it`);
    // (the layer's own items over the whole model, beside the core's from the record's nodes: the same numbers, and each one's
    // own turn where it stands)
    const { items, nodes } = layerItems(st);
    assert.deepEqual(mine.map(({ key, kind, x, y, z, yaw }) => ({ key, kind, x, y, z, yaw })), items.map(({ key, kind, x, y, z, yaw }) => ({ key, kind, x, y, z, yaw })), `${row.id}: the layer's items`);
    for (const it of mine) {
      const want = standing(nodes.get(it.key)).elements, got = turnOf(it.rest).elements, seen = drawn(nodes.get(it.key)).elements;
      for (let i = 0; i < 16; i++) assert.ok(Math.abs(got[i] - want[i]) < 1e-12, `${it.key}: its turn where it stands, element ${i}`);
      for (let i = 0; i < 16; i++) assert.ok(Math.abs(got[i] - seen[i]) < 1e-6, `${it.key}: the turn three draws it at, element ${i}`);
      // the pack: its triangles held under its key, about the place the core has it
      const p = byKey.get(it.key);
      assert.ok(p, `${it.key} is held in the pack`);
      assert.ok(Math.abs(p.x - it.x) < 1e-5 && Math.abs(p.y - it.y) < 1e-5 && Math.abs(p.z - it.z) < 1e-5, `${it.key}: where the core has it`);
      assert.ok(p.kind === it.kind && Math.abs(p.yaw - it.yaw) < 1e-5, `${it.key}: of its kind, at the station's turn`);
      assert.ok(p.triangles > (it.parts ? 4000 : 1000), `${it.key}: ${p.triangles} triangles`);
      things++;
    }
    return true;
  };
  // (the cab along the course, 25 m at a time, as a drive passes the stations: the drive puts a cab it finds far ahead of where it
  // has come back on the course; each station met when the cab is within reach of its close-up model)
  const stand = (at, ticks = 16) => {
    core.placeCar({ ...at, y: core.ground(at.x, at.z), speed: 0 });
    for (let i = 0; i < ticks; i++) core.step({ throttle: 0, steer: 0 });
    core.takeEvents();
  };
  for (let s = 0; s <= core.route.length; s += 25) {
    stand(core.route.at(s, 0));
    for (const row of rows) if (!checked.has(row.id) && Math.hypot(core.car.x - row.x, core.car.z - row.z) < BIKE_SHARE_LOD1_M) check(row);
  }
  // (and those beside a side street of the slice, off the course, from 12 m in front of them or behind them)
  for (const row of rows) for (const off of [12, -12]) {
    if (checked.has(row.id)) break;
    stand({ x: row.x + Math.sin(row.yaw) * off, z: row.z + Math.cos(row.yaw) * off, heading: 0 });
    if (Math.hypot(core.car.x - row.x, core.car.z - row.z) < BIKE_SHARE_LOD1_M) check(row);
  }
  const unplaced = rows.filter((row) => !checked.has(row.id)).map((row) => `${row.id.slice('bike-share/'.length)} (${offCourse(row).toFixed(0)} m off the course)`);
  for (const row of rows) if (!checked.has(row.id)) assert.ok(offCourse(row) > 150, `${row.id}: the core places the station the page drew, ${offCourse(row).toFixed(0)} m off the course`);
  assert.equal(things, packed.length - unplaced.length * 12, 'every thing the pack holds is one the core offers, of the stations it places');
  assert.ok(rows.length - unplaced.length >= 6, `the stations along the course: ${rows.length - unplaced.length} of ${rows.length}`);
  // (every triangle of the far models the capture took is a row's or a bike's, less those the model has twice over)
  const kinds = Object.entries(manifest.kinds).filter(([k]) => k.startsWith('bike-share/'));
  assert.equal(kinds.length, rows.length);
  assert.equal(packed.reduce((n, p) => n + p.triangles, 0), kinds.reduce((n, [, [, tris]]) => n + tris, 0));
  console.log(`bike share: ${rows.length} stations held, ${packed.length} things, ${packed.reduce((n, p) => n + p.triangles, 0)} triangles; the core places ${rows.length - unplaced.length} of them, not ${unplaced.join(', ') || 'none'}`);
});

test('the cab driven at a station scatters its bikes and shoves its row as the game\'s knocks do, and the app is told where each lies as the game draws it', () => {
  // (the car the core's knocks take each tick and the people about then, as for the market's stalls)
  let tapped = null, about = [];
  const core = createDriveCore(sliceText, { knockTap: (car) => {
    tapped = car;
    about = [...(core.crossings?.people ?? []), ...(core.crowd?.people ?? []), ...(core.streetWalkers?.nearby(car) ?? []).filter((p) => p.person)].map(({ x, z, r }) => ({ x, z, r }));
  } });
  core.populate(peopleText);
  const ID = 'd82d9e94-bb62-4001-b6ad-50603199554d';
  const row = manifest.furnishings.bikeShare.find((p) => p.id === 'bike-share/' + ID);
  assert.ok(row, 'the station on the Embarcadero by Pier 27 is in the pack');
  standBy(core, row, 9, 16);
  const st = core.streetWalkers.docks.placed().find((s) => s.id === ID);
  const { items, nodes } = layerItems(st);
  // The game's own knockables beside the core's, with the layer's source as bike-share-layer.js adds it
  const peopleBy = (point) => about.filter((p) => Math.abs(p.x - point.x) < 20 && Math.abs(p.z - point.z) < 20);
  const game = createKnocks({ floor: (x, z) => core.ground(x, z) + CURB_BASE_LIFT + core.tireHeight(x, z), blocked: (x, z, r) => circleBlocked(core.world, x, z, r), people: peopleBy });
  game.add({
    near(point, reach) {
      const out = [];
      if (Math.abs(st.x - point.x) < reach + 9 && Math.abs(st.z - point.z) < reach + 9)
        for (const it of items) if (Math.hypot(it.x - point.x, it.z - point.z) < reach + (it.parts ? 9 : 1.2)) out.push(it);
      return out;
    },
  });
  const start = { x: core.car.x, z: core.car.z };
  let struck = -1, settled = -1, checked = 0;
  const told = new Map();
  for (let t = 0; t < 1200 && settled < 0; t++) {
    // (on at the station until it is struck, then braked to a stop before the pier's edge)
    core.step({ throttle: struck < 0 ? 0.3 : core.car.speed > 0.3 ? -1 : 0, steer: 0 });
    const events = core.takeEvents().filter((e) => e.type === 'knock');
    for (const e of events) assert.ok(e.id.startsWith('bike-share/' + ID), `tick ${t}: only the station struck moves (${e.id})`);
    const after = game.step(tapped, DT);
    if (struck < 0) {
      if (!items.some((it) => game.knocked(it.key))) { assert.equal(events.length, 0, `tick ${t}`); continue; }
      struck = t;
      assert.deepEqual([core.car.x, core.car.z, core.car.speed], [after.x, after.z, after.speed], 'the car after the blow, as the game\'s knocks leave it');
    }
    let moving = 0;
    for (const it of items) {
      const pose = game.pose(it.key);
      if (!pose) continue;
      const e = events.find((v) => v.id === it.key);
      if (!pose.rest) moving++;
      if (told.get(it.key) === true && pose.rest) { assert.ok(!e, `tick ${t}: ${it.key} lies still, told no more`); continue; }
      assert.ok(e, `tick ${t}: ${it.key} is told`);
      assert.equal(e.kind, pose.kind);
      assert.equal(e.rest, Boolean(pose.rest));
      // (drawLoose: the struck node drawn at knockedMatrix(pose) in the world; the app's, lifted out of the pack where it stood at its
      // own whole turn, is told its base and q past that turn)
      const want = knockedMatrix(pose, new T.Matrix4());
      const got = new T.Matrix4().makeTranslation(e.x, e.y, e.z).multiply(turnOf(e.q)).multiply(standing(nodes.get(it.key)));
      for (let i = 0; i < 16; i++) assert.ok(Math.abs(got.elements[i] - want.elements[i]) < 1e-9, `tick ${t}: ${it.key}, element ${i} of its drawn pose`);
      told.set(it.key, Boolean(pose.rest));
      checked++;
    }
    if (struck >= 0 && !moving && !game.moving()) settled = t;
  }
  assert.ok(struck > 0 && struck < 300, `struck on tick ${struck}`);
  assert.ok(settled > struck, `the things flew and slid for ${settled - struck} ticks`);
  assert.ok(told.has('bike-share/' + ID), 'the row of docks was shoved');
  assert.equal(told.size, items.length, 'and every bike still in its docks came off with it');
  const on = Math.hypot(core.car.x - start.x, core.car.z - start.z);
  console.log(`bike share: station ${ID.slice(0, 8)} struck on tick ${struck}; its row and ${told.size - 1} bikes told ${checked} times until all lay still on tick ${settled}; the cab ${on.toFixed(1)} m on`);
  // a new drive stands the station again, to be struck again
  core.reset();
  standBy(core, row, 9, 0);
  let again = 0;
  for (let t = 0; t <= struck + 16; t++) { core.step({ throttle: t < 16 ? 0 : 0.3, steer: 0 }); again += core.takeEvents().filter((e) => e.type === 'knock').length; }
  assert.ok(again > 0, 'the station stood again, to be struck again');
});
