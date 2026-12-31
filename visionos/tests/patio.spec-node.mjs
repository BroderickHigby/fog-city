// The café patios' sets the cab knocks over (patio-layer.js, a source of the knockables since Dec 24), on the drive as the game
// places and offers them. The drive core's patios (core/walkers.mjs createPatios) place each set on its stone as the layer's
// write does; their `near` offers each placed set whole, as the layer's source does a single set; the knocks take them as the
// game's own knocks do; and the street capture holds each set apart under its key, for the app to lift where it lies.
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
import { PATIO_PLAN } from '../../waterfront/patio-plan.mjs';

const sliceText = readFileSync(SLICE_FILE('embarcadero'), 'utf8');
const peopleText = readFileSync(PEOPLE_FILE('embarcadero'), 'utf8');
const record = JSON.parse(peopleText);
const manifest = JSON.parse(readFileSync(new URL('scenery.json', SCENERY_DIR('embarcadero')), 'utf8'));
// (the layer's PLAN: patio-layer.js `import PLAN from './patio-plan.json';`)
const PLAN = JSON.parse(readFileSync(PATIO_PLAN, 'utf8'));

/**
 * patio-layer.js's source of the knockables, its code as the layer has it (the drift guard keeps the two so), over the layer's
 * `placed` (key -> the set's stone top, or false) and `pieces` (kind -> the pieces found once a group's close-up model loads).
 */
function layerSource(plan, placed, pieces = new Map()) {
  const home = (p, y, piece) => {
    const c = Math.cos(p.yaw), n = Math.sin(p.yaw);
    return { x: p.x + piece.cx * c + piece.cz * n, y: y + piece.box[1], z: p.z - piece.cx * n + piece.cz * c, yaw: p.yaw };
  };
  return {
    near(point, reach) {
      const out = [];
      for (const p of plan) {
        const y = placed.get(p.key);
        if (y === undefined || y === false || Math.abs(p.x - point.x) > reach + 3.5 || Math.abs(p.z - point.z) > reach + 3.5) continue;
        const parts = pieces.get(p.kind);
        if (!parts) out.push({ key: p.key, kind: p.kind, x: p.x, z: p.z, y, yaw: p.yaw });
        else parts.forEach((piece, i) => out.push({ key: p.key + '#' + i, kind: p.kind, ...home(p, y, piece), size: piece.size, kg: piece.kg }));
      }
      return out;
    },
  };
}
// (patio-layer.js findPieces: `if (!knocks || !/^group-/.test(kind) || kind === 'group-parklet-umbrellas') return;`, the kinds that
// come apart once their model has loaded)
const comesApart = (kind) => /^group-/.test(kind) && kind !== 'group-parklet-umbrellas';
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/** The core's patios placed along the whole course, the cab stood on it every 25 m (a longer jump can have it put back at the start). */
function placedAlong(core) {
  const placed = new Map();
  for (let s = 0; s < core.route.length; s += 25) {
    const p = core.route.at(s, 0);
    core.placeCar({ x: p.x, z: p.z, y: core.ground(p.x, p.z), heading: p.heading ?? 0, speed: 0 });
    for (let i = 0; i < 4; i++) core.step({ throttle: 0, steer: 0 });
    core.takeEvents();
    for (const [key, y] of core.streetWalkers.patios.placed()) if (!placed.has(key) || y !== false) placed.set(key, y);
  }
  return placed;
}

/** The course's point nearest a set, and a start `off` metres from it towards the set, heading straight at it. */
function towards(core, set, off) {
  let best = null;
  for (let s = 0; s < core.route.length; s += 2) {
    const q = core.route.at(s, 0), d = Math.hypot(q.x - set.x, q.z - set.z);
    if (!best || d < best.d) best = { s, d, q };
  }
  const { q } = best, dx = set.x - q.x, dz = set.z - q.z, L = Math.hypot(dx, dz);
  const x = q.x + (dx / L) * off, z = q.z + (dz / L) * off;
  return { s: best.s, off: best.d, x, z, y: core.ground(x, z), heading: Math.atan2(dx, -dz) };
}

test('the café patios\' sets the game\'s layer stands by the course are its knockables, offered as the layer offers them, and the pack holds each apart under its key', () => {
  const core = createDriveCore(sliceText);
  core.populate(peopleText);
  // the record's patios are the layer's own plan's sets
  const byKey = new Map(PLAN.map((p) => [p.key, p]));
  for (const p of record.walkers.patios) {
    const g = byKey.get(p.key);
    assert.ok(g, `${p.key} is a set of the layer's plan`);
    assert.deepEqual([p.kind, p.x, p.z, p.yaw, p.floorY], [g.kind, g.x, g.z, g.yaw, g.floorY], `${p.key} as the plan has it`);
  }
  const placed = placedAlong(core);
  const standing = [...placed].filter(([, y]) => y !== false).map(([key]) => byKey.get(key));
  assert.ok(standing.length >= 6, `${standing.length} sets stand by the course`);
  // (no set that comes apart stands: the core offers every set whole, as the layer does a single set)
  for (const p of standing) assert.ok(!comesApart(p.kind), `${p.key} (${p.kind}) is offered whole by the layer too`);
  // the core's offer is the layer's, over the same placing, round every set and at every reach the knocks ask with
  const game = layerSource(PLAN, placed);
  let asked = 0;
  for (const p of standing) for (let dx = -9; dx <= 9; dx += 3) for (let dz = -9; dz <= 9; dz += 3) for (const reach of [0.5, 2, 4.5]) {
    const at = { x: p.x + dx, z: p.z + dz };
    assert.deepEqual(core.streetWalkers.patios.near(at, reach), game.near(at, reach), `${p.key}: offered at ${dx}, ${dz} within ${reach}`);
    asked++;
  }
  // the pack: every set standing within the capture's reach held under its key, where the layer's batch draws it
  const pack = manifest.furnishings.patio ?? [];
  assert.ok(pack.length >= 6, `the pack holds ${pack.length} sets`);
  for (const F of pack) {
    const p = byKey.get(F.id);
    assert.ok(p && typeof placed.get(F.id) === 'number', `${F.id}: a set that stands by the course`);
    assert.equal(F.kind, p.kind);
    // (the page's instance matrices are single floats, the pack's numbers rounded to the micrometre)
    const near = (a, b) => Math.abs(a - b) <= Math.abs(b) * 2 ** -24 + 1e-6;
    assert.ok(near(F.x, p.x) && near(F.z, p.z) && near(F.y, placed.get(F.id)), `${F.id}: its foot where the layer's write puts it`);
    assert.ok(Math.abs(wrap(F.yaw - p.yaw)) < 1e-6, `${F.id}: turned by its yaw`);
    assert.ok(F.triangles > 0, `${F.id}: its far model's triangles`);
  }
  for (const p of standing) assert.ok(pack.some((F) => F.id === p.key), `${p.key}: held in the pack`);
  const triangles = pack.reduce((n, F) => n + F.triangles, 0);
  console.log(`patios: ${record.walkers.patios.length} of the plan's ${PLAN.length} sets kept by the course, ${standing.length} stand (${standing.map((p) => p.key).join(', ')}); offered as the layer offers them ${asked} times; the pack holds ${pack.length}, ${triangles} triangles`);
});

test('the cab driven onto Hillstone\'s terrace knocks a table over as the game\'s knocks do, and the app is told where it lies as the layer draws it', () => {
  // (the car the core's knocks take each tick and the people about then, as for the market's stalls)
  let tapped = null, about = [];
  const core = createDriveCore(sliceText, { knockTap: (car) => {
    tapped = car;
    about = [...(core.crossings?.people ?? []), ...(core.crowd?.people ?? []), ...(core.streetWalkers?.nearby(car) ?? []).filter((p) => p.person)].map(({ x, z, r }) => ({ x, z, r }));
  } });
  core.populate(peopleText);
  const table = record.walkers.patios.find((p) => p.key === 'hillstone-table-4');
  const from = towards(core, table, 8);
  const stand = () => {
    core.placeCar({ x: from.x, y: from.y, z: from.z, heading: from.heading, speed: 0 });
    for (let i = 0; i < 4; i++) core.step({ throttle: 0, steer: 0 });
    core.takeEvents();
  };
  stand();
  const placed = core.streetWalkers.patios.placed();
  assert.equal(placed.get(table.key), table.floorY, 'the terrace\'s tables stand on its floor');
  // The game's own knockables beside the core's, with the layer's source as patio-layer.js adds it
  const peopleBy = (point) => about.filter((p) => Math.abs(p.x - point.x) < 20 && Math.abs(p.z - point.z) < 20);
  const game = createKnocks({ floor: (x, z) => core.ground(x, z) + CURB_BASE_LIFT + core.tireHeight(x, z), blocked: (x, z, r) => circleBlocked(core.world, x, z, r), people: peopleBy });
  game.add(layerSource(PLAN, placed));
  const sets = PLAN.filter((p) => typeof placed.get(p.key) === 'number');
  let struck = -1, settled = -1, checked = 0;
  const told = new Map();
  for (let t = 0; t < 1200 && settled < 0; t++) {
    // (on at the table until it is struck, then braked to a stop)
    core.step({ throttle: struck < 0 ? 0.35 : core.car.speed > 0.3 ? -1 : 0, steer: 0 });
    const events = core.takeEvents().filter((e) => e.type === 'knock');
    for (const e of events) assert.ok(sets.some((p) => p.key === e.id), `tick ${t}: only the terrace's tables move (${e.id})`);
    const after = game.step(tapped, DT);
    if (struck < 0) {
      if (!sets.some((p) => game.knocked(p.key))) { assert.equal(events.length, 0, `tick ${t}`); continue; }
      struck = t;
      assert.deepEqual([core.car.x, core.car.z, core.car.speed], [after.x, after.z, after.speed], 'the car after the blow, as the game\'s knocks leave it');
    }
    let moving = 0;
    for (const p of sets) {
      const pose = game.pose(p.key);
      if (!pose) continue;
      const e = events.find((v) => v.id === p.key);
      if (!pose.rest) moving++;
      if (told.get(p.key) === true && pose.rest) { assert.ok(!e, `tick ${t}: ${p.key} lies still, told no more`); continue; }
      assert.ok(e, `tick ${t}: ${p.key} is told`);
      assert.equal(e.kind, pose.kind);
      assert.equal(e.rest, Boolean(pose.rest));
      // (the layer's write: a struck set's instance at knockedMatrix(pose); the app's, lifted out of the pack where it stood at its
      // yaw, is told its base and q past that yaw)
      const want = knockedMatrix(pose, new T.Matrix4());
      const got = new T.Matrix4().makeTranslation(e.x, e.y, e.z).multiply(new T.Matrix4().makeRotationFromQuaternion(new T.Quaternion().fromArray(e.q))).multiply(new T.Matrix4().makeRotationY(p.yaw));
      for (let i = 0; i < 16; i++) assert.ok(Math.abs(got.elements[i] - want.elements[i]) < 1e-9, `tick ${t}: ${p.key}, element ${i} of its drawn pose`);
      told.set(p.key, Boolean(pose.rest));
      checked++;
    }
    if (struck >= 0 && !moving && !game.moving()) settled = t;
  }
  assert.ok(struck > 0 && struck < 400, `struck on tick ${struck}`);
  assert.ok(settled > struck, `the table slid and tipped for ${settled - struck} ticks`);
  assert.ok(told.has(table.key), 'the table the cab was driven at was knocked over');
  console.log(`patios: driven from course metre ${from.s} (the table ${from.off.toFixed(1)} m off the line), ${[...told.keys()].join(', ')} struck on tick ${struck}, told ${checked} times until all lay still on tick ${settled}`);
  // a new drive stands the tables again, to be knocked over again
  core.reset();
  stand();
  let again = 0;
  for (let t = 0; t <= struck + 8; t++) { core.step({ throttle: 0.35, steer: 0 }); again += core.takeEvents().filter((e) => e.type === 'knock').length; }
  assert.ok(again > 0, 'the tables stood again, to be knocked over again');
});
