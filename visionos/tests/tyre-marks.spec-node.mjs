// The tyres' marks and a controller's pulses as the web game makes them: the drive core runs the
// game's own tire-trails.js view (core/tyre-marks.mjs) and gamepad-feedback.mjs, as main.js's step
// does. The marks the core reports are held, tick by tick, to a second, untouched copy of the game's
// view fed the same tyre patches; the pulses to main.js's own rule for playing one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import * as T from 'three';
import { createDriveCore } from '../core/drive-core.mjs';
import { MARK_HEAD, MARK_WIDTH, SOIL_HEAD, SOIL_ROW, SOIL_SURFACES, createSliceTrails } from '../core/tyre-marks.mjs';
import { makeCar } from '../../src/sim/car.ts';
import { restingSuspension } from '../../waterfront/suspension.mjs';
import { tireFeedback } from '../../waterfront/tire-feedback.mjs';
import { tireContactLimits } from '../../waterfront/landscape/driving-surface.mjs';
import { SOIL_KINDS } from '../../waterfront/contact-effects/soil.mjs';
import { createTireTrails } from '../../waterfront/tire-trails.js';
import { impactFeedback } from '../../waterfront/gamepad-feedback.mjs';
import { withoutPage } from '../tools/game-crowd.mjs';
import { SLICE_FILE } from '../tools/export-slice.mjs';
import { BUNDLE_FILE } from '../tools/build-core.mjs';
import { DRIVE, SOIL_DRIVE, opening } from './representative-drive.mjs';

const slice = readFileSync(SLICE_FILE('embarcadero'), 'utf8');
const DT = 1 / 60;

/** The quads as the core reports them, put together from its readings (the app's TyreMarks). */
function mirror(segments) {
  const quads = new Array(segments).fill(null);
  const state = { quads, used: 0, visible: false, cleared: 0, readings: 0 };
  state.apply = (packed) => {
    const p = Array.from(packed);
    assert.equal(p.length, MARK_HEAD.length + p[3] * MARK_WIDTH, 'a reading is its head and its quads');
    if (p[0]) { quads.fill(null); state.cleared++; }
    state.visible = p[1] === 1;
    state.used = p[2];
    for (let i = 0; i < p[3]; i++) {
      const k = MARK_HEAD.length + i * MARK_WIDTH;
      quads[p[k]] = p.slice(k + 1, k + MARK_WIDTH);
    }
    state.readings++;
  };
  return state;
}

/** The game's own view, made as main.js makes it (`createTireTrails(scene, ground, curbs)`), on a page that draws nothing. */
async function gameTrails(core) {
  let trails, scene = new T.Scene();
  await withoutPage(async () => { trails = createTireTrails(scene, core.ground, { contact: core.kerbContact }); });
  const streaks = scene.getObjectByName('Tire impressions');
  return { trails, streaks, position: streaks.geometry.getAttribute('position'), tint: streaks.geometry.getAttribute('color'),
    soil: SOIL_KINDS.map((kind) => scene.getObjectByName('Tyre ' + kind)) };
}

/** The place in three's instance matrix of each matrix number of a SOIL_ROW. */
const MATRIX = SOIL_ROW.filter((name) => /^m\d+$/.test(name)).map((name) => Number(name.slice(1)));

/**
 * The soil the core reports (a tyreSoilPacked() reading) is what the game's own view draws: as many
 * bits of each kind, each one's instance matrix to the bit, and its colour the row's faded toward the
 * turf by its share, within float32's rounding of the view's colour.
 */
function sameSoil(game, packed, info, label) {
  const p = Array.from(packed), width = SOIL_ROW.length, row = SOIL_ROW.indexOf('row'), share = SOIL_ROW.indexOf('share');
  let at = SOIL_HEAD.length, drawn = 0, fading = 0, farthest = 0;
  game.soil.forEach((mesh, k) => {
    assert.equal(p[k], mesh.count, `${label}: ${SOIL_KINDS[k]} drawn`);
    const m = mesh.instanceMatrix.array, c = mesh.instanceColor.array;
    for (let i = 0; i < mesh.count; i++, at += width) {
      MATRIX.forEach((e, j) => { if (p[at + j] !== m[i * 16 + e]) assert.fail(`${label}: ${SOIL_KINDS[k]} ${i} matrix ${e}: ${p[at + j]}, the game's ${m[i * 16 + e]}`); });
      for (const e of [3, 7, 11]) assert.equal(m[i * 16 + e], 0);
      assert.equal(m[i * 16 + 15], 1);
      const colour = info.rows[p[at + row]];
      assert.equal(colour?.kind, SOIL_KINDS[k], `${label}: a ${SOIL_KINDS[k]} bit's row is its kind's`);
      assert.ok(p[at + share] >= 0 && p[at + share] <= 1);
      if (p[at + share] < 1) fading++;
      for (let ch = 0; ch < 3; ch++)
        farthest = Math.max(farthest, Math.abs(info.turf[ch] + (colour.colour[ch] - info.turf[ch]) * p[at + share] - c[i * 3 + ch]));
      drawn++;
    }
  });
  assert.equal(p.length, at, `${label}: a reading is its head and its bits`);
  assert.ok(farthest < 1e-6, `${label}: every colour is its row's fade (${farthest})`);
  return { drawn, fading, farthest };
}

/**
 * The quads the game's view draws and whether it shows them are the core's reported ones; with
 * `whole`, every number of every quad, to the bit (its six vertices being corners 0, 1, 2, 0, 2, 3).
 */
function same(game, seen, label, whole) {
  const used = game.streaks.geometry.drawRange.count / 6;
  assert.equal(seen.used, used, `${label}: quads drawn`);
  assert.equal(seen.visible, game.streaks.visible, `${label}: shown`);
  if (!whole) return used;
  const p = game.position.array, c = game.tint.array;
  for (let n = 0; n < used; n++) {
    const quad = seen.quads[n];
    assert.ok(quad, `${label}: quad ${n} reported`);
    for (let v = 0; v < 6; v++) {
      const at = n * 6 + v, corner = [0, 1, 2, 0, 2, 3][v];
      for (let k = 0; k < 4; k++) if (c[at * 4 + k] !== quad[k]) assert.fail(`${label}: quad ${n} colour ${k}: ${quad[k]}, the game's ${c[at * 4 + k]}`);
      for (let k = 0; k < 3; k++) if (p[at * 3 + k] !== quad[4 + corner * 3 + k]) assert.fail(`${label}: quad ${n} corner ${corner}: ${quad[4 + corner * 3 + k]}, the game's ${p[at * 3 + k]}`);
    }
  }
  return used;
}

/** main.js manualInput's `gamepadDriving` for a tick of the script (the assisted driver and the keys are not the pad). */
function padDriving(was, method, input) {
  if (method !== 'stepPad') return method === 'stepDigital' && !Object.values(input).some(Boolean) ? was : false;
  const axis = input.stickX ?? 0;
  const wheel = Math.abs(axis) > 0.1 ? (Math.sign(axis) * (Math.abs(axis) - 0.1)) / 0.9 : 0;
  return wheel || [input.rb, input.lt, input.rt].some((v) => (v ?? 0) > 0.05) ? true : was;
}

/** A script of [seconds, method, input] phases on a core whose tyres the game's view also reads; checks each tick. */
async function drive(script, { traffic = false } = {}) {
  let tap = null;
  const core = createDriveCore(slice, { traffic, tyreTap: (read) => { tap = read; } });
  const game = await gameTrails(core);
  const seen = mirror(core.tyreMarksInfo().segments);
  seen.apply(core.tyreMarksPacked());
  const soilInfo = core.tyreSoilInfo(), soil = { readings: 0, most: 0, fading: 0, farthest: 0, kinds: SOIL_KINDS.map(() => 0) };
  const pulses = [], wanted = [];
  let pad = false, nextPulse = 0, version = core.frame().marks, soilVersion = core.frame().soil, most = 0, ticks = 0, put = [];
  for (const [seconds, method, input] of script) {
    for (let i = 0; i < Math.round(seconds * 60); i++) {
      pad = padDriving(pad, method, input);
      tap = null;
      const f = core[method](input);
      // (main.js step: the game's view is ticked with the same patches; a car put back empties it)
      if (tap) {
        game.trails.tick(tap.tires, DT);
        if (pad && tap.tick >= nextPulse) {
          const pulse = impactFeedback(tap.suspension, tap.previous, tap.car, tap.before);
          if (pulse) { nextPulse = tap.tick + 6; wanted.push({ tick: tap.tick, ...pulse }); }
        }
      }
      const events = core.takeEvents();
      if (events.some((e) => e.type === 'recover')) { game.trails.reset(); put.push(f.tick); }
      for (const e of events) if (e.type === 'rumble') { const { type, ...pulse } = e; pulses.push({ tick: f.tick, ...pulse }); }
      if (f.marks !== version) { version = f.marks; seen.apply(core.tyreMarksPacked()); }
      most = Math.max(most, same(game, seen, `tick ${f.tick}`, ticks % 30 === 0));
      // (the soil: read when the frame says it moved; while it does not, the view draws none)
      if (f.soil !== soilVersion) {
        soilVersion = f.soil;
        const packed = core.tyreSoilPacked(), got = sameSoil(game, packed, soilInfo, `tick ${f.tick}`);
        soil.readings++;
        soil.most = Math.max(soil.most, got.drawn);
        soil.fading += got.fading;
        soil.farthest = Math.max(soil.farthest, got.farthest);
        SOIL_KINDS.forEach((_, k) => { soil.kinds[k] = Math.max(soil.kinds[k], packed[k]); });
      } else assert.equal(game.soil.reduce((n, m) => n + m.count, 0), 0, `tick ${f.tick}: no soil while the frame's soil stands`);
      ticks++;
    }
  }
  same(game, seen, 'the end', true);
  return { core, game, seen, pulses, wanted, most, ticks, put, soil };
}

/** The representative drive, run once for the marks' test and the soil's. */
let representative = null;
const representativeRun = () => (representative ??= drive(DRIVE));
/** The soil's: the first 45 s of SOIL_DRIVE, the representative drive's landing on the plaza's lawn. */
let soilDrive = null;
const soilRun = () => (soilDrive ??= drive(opening(SOIL_DRIVE, 2700)));

test('the marks the core reports are the game\'s own view\'s, quad for quad, over the representative drive', async () => {
  const run = await representativeRun();
  const { seen, most, ticks, put } = run;
  process.stdout.write(`tyre marks: ${ticks} ticks, up to ${most} quads drawn, ${seen.readings} readings, emptied ${seen.cleared} times (put back at ticks ${put.join(', ')}); ${run.pulses.length} pulses\n`);
  assert.ok(most > 50, 'the hand-brake turn lays a stretch of marks');
  assert.ok(seen.cleared >= 2, 'the start and the put-back empty the marks, as recoverCab does');
  // (the controller's pulses: on the kerb, the palms and the walls, by main.js's own rule)
  assert.deepEqual(run.pulses, run.wanted);
  assert.ok(run.pulses.length >= 2, 'the kerb strike and the knocks pulse the controller');
  assert.ok(run.pulses.every((p) => p.duration >= 42 && p.strongMagnitude <= 0.85 && p.weakMagnitude <= 0.9));
});

test('the soil the core reports is the game\'s own view\'s, bit for bit, over the soil\'s drive onto the plaza\'s lawn, from its own shapes and palette', async () => {
  const run = await soilRun();
  const { soil } = run, info = run.core.tyreSoilInfo();
  process.stdout.write(`tyre soil: ${soil.readings} readings, up to ${soil.most} bits drawn (most of each kind: ${SOIL_KINDS.map((k, i) => `${k} ${soil.kinds[i]}`).join(', ')}), ${soil.fading} fading bits read, colours within ${soil.farthest.toExponential(1)}; ${info.rows.length} palette rows\n`);
  assert.ok(soil.most > 100, 'the drive across the grass throws a spray of soil');
  assert.ok(soil.kinds.every((n) => n > 0), 'every kind is thrown');
  // (the race puts the car back from the grass before its bits come to rest: their fade is the next test's)
  // (the shapes and finishes are the game's view's own meshes)
  const game = await gameTrails(run.core);
  assert.deepEqual(info.kinds, SOIL_KINDS);
  info.shapes.forEach((shape, k) => {
    const mesh = game.soil[k], g = mesh.geometry;
    assert.deepEqual(shape.positions, Array.from(g.getAttribute('position').array));
    assert.deepEqual(shape.normals, Array.from(g.getAttribute('normal').array));
    assert.deepEqual(shape.indices, g.index ? Array.from(g.index.array) : Array.from({ length: g.getAttribute('position').count }, (_, i) => i));
    assert.equal(shape.doubleSided, mesh.material.side === T.DoubleSide);
    assert.deepEqual([shape.roughness, shape.metalness, shape.castShadow, shape.receiveShadow], [mesh.material.roughness, mesh.material.metalness, mesh.castShadow, mesh.receiveShadow]);
    assert.deepEqual(shape.tint, [mesh.material.color.r, mesh.material.color.g, mesh.material.color.b]);
  });
  assert.equal(info.capacity, game.soil[0].instanceMatrix.count);
  // (every colour of the view's palette is a row: each kind's, and earth's on every soft ground)
  assert.equal(new Set(info.rows.map((r) => r.colour.join(' '))).size, info.rows.length, 'no row twice');
  assert.ok(info.rows.filter((r) => r.kind === 'earth').length >= 2 * SOIL_SURFACES.length, 'earth has colours on each ground');
});

test('the soil of every soft ground, flying, resting and fading into the turf, is the game\'s own view\'s', async () => {
  // (a car held at a place, its tyres' patches the game's own tireFeedback, as the game's soil test makes them;
  // the core's reading of the view and an untouched view fed the same patches)
  const ground = (x, z) => 0.2 + 0.05 * Math.sin(x * 0.7 + z * 0.3), contact = () => 0;
  const core = createSliceTrails(ground, contact), info = core.soilInfo();
  const scene = new T.Scene();
  let trails;
  await withoutPage(async () => { trails = createTireTrails(scene, ground, { contact }); });
  const game = { soil: SOIL_KINDS.map((kind) => scene.getObjectByName('Tyre ' + kind)) };
  const rest = restingSuspension();
  const patches = (car, surfaces, input) => tireFeedback(car, rest, input.brake ?? 0, 0, surfaces, { ...tireContactLimits(car, rest, surfaces, 0), ...input });
  const phases = [];
  for (const surface of SOIL_SURFACES) {
    const surfaces = [surface, surface, surface, surface];
    phases.push([1, { ...makeCar(3, 0, 0.4), speed: 7, lateral: 2.5 }, surfaces, { throttle: 1, kickdown: true }]);
    phases.push([0.5, { ...makeCar(3, 0, 0.4), speed: 9 }, surfaces, { throttle: 0 }]);
  }
  phases.push([14, { ...makeCar(3, 0, 0.4), speed: 0 }, ['meadow', 'meadow', 'meadow', 'meadow'], { throttle: 0 }]);
  let version = core.soilVersion(), readings = 0, most = 0, fading = 0, farthest = 0, tick = 0;
  const kinds = SOIL_KINDS.map(() => 0), grounds = new Set();
  for (const [seconds, car, surfaces, input] of phases) {
    for (let i = 0; i < Math.round(seconds * 60); i++, tick++) {
      const read = patches(car, surfaces, input);
      core.tick(read, DT);
      trails.tick(read, DT);
      if (core.soilVersion() === version) {
        assert.equal(game.soil.reduce((n, m) => n + m.count, 0), 0, `tick ${tick}: no soil while the version stands`);
        continue;
      }
      version = core.soilVersion();
      const packed = core.soilPacked(), got = sameSoil(game, packed, info, `tick ${tick}`);
      readings++;
      most = Math.max(most, got.drawn);
      fading += got.fading;
      farthest = Math.max(farthest, got.farthest);
      SOIL_KINDS.forEach((_, k) => { kinds[k] = Math.max(kinds[k], packed[k]); });
      const row = SOIL_ROW.indexOf('row');
      for (let at = SOIL_HEAD.length; at < packed.length; at += SOIL_ROW.length) grounds.add(packed[at + row]);
    }
  }
  process.stdout.write(`tyre soil on every ground: ${readings} readings, up to ${most} bits (${SOIL_KINDS.map((k, i) => `${k} ${kinds[i]}`).join(', ')}), ${fading} fading bits read, ${grounds.size} of ${info.rows.length} rows seen, colours within ${farthest.toExponential(1)}\n`);
  assert.ok(kinds.every((n) => n > 20), 'every kind is thrown');
  assert.ok(fading > 50, 'the bits rest and fade into the turf');
  assert.equal(game.soil.reduce((n, m) => n + m.count, 0), 0, 'every bit has gone');
  assert.ok(info.rows.filter((r) => r.kind === 'earth').every((r) => grounds.has(info.rows.indexOf(r))), 'earth of every ground is drawn in its own colours');
  assert.ok(core.soilPacked().length === SOIL_HEAD.length, 'the last reading is empty');
});

test('the marks fade over their last five seconds and the view stops drawing them after 32', async () => {
  const run = await drive([[4, 'stepPad', { rt: 1 }], [1, 'stepPad', { rt: 1, stickX: 0.8, rb: 1 }], [3, 'stepPad', { lt: 1 }], [33, 'stepPad', {}]]);
  const { seen, game } = run;
  assert.ok(run.most > 50, `a slide lays marks (${run.most})`);
  assert.equal(seen.visible, false, 'the view hides them 32 s after the last');
  assert.equal(game.streaks.visible, false);
  assert.ok(seen.quads.slice(0, seen.used).every((q) => q[3] === 0), 'every mark faded out');
});

test('the core leaves no page behind', () => {
  createDriveCore(slice, {});
  assert.equal(globalThis.document, undefined);
});

test('the bundle lays the same marks and pulses as the module', () => {
  const context = vm.createContext(Object.create(null));
  vm.runInContext(readFileSync(BUNDLE_FILE, 'utf8'), context, { filename: 'DriveCore.js' });
  context.sliceText = slice;
  const bundled = vm.runInContext('FogCityDriveCore.createDriveCore(sliceText)', context);
  const module = createDriveCore(slice, {});
  assert.deepEqual(JSON.parse(JSON.stringify(bundled.tyreMarksInfo())), module.tyreMarksInfo());
  assert.deepEqual(JSON.parse(JSON.stringify(bundled.tyreSoilInfo())), JSON.parse(JSON.stringify(module.tyreSoilInfo())));
  let tick = 0, laid = 0, pulses = 0, thrown = 0;
  for (const [seconds, method, input] of SOIL_DRIVE) {
    for (let i = 0; i < Math.round(seconds * 60) && tick < 2700; i++, tick++) {
      const a = bundled[method](input), b = module[method](input);
      assert.equal(a.marks, b.marks, `tick ${tick}`);
      assert.equal(a.soil, b.soil, `tick ${tick}: soil`);
      const sa = Array.from(bundled.tyreSoilPacked()), sb = Array.from(module.tyreSoilPacked());
      assert.deepEqual(sa, sb, `tick ${tick}: soil`);
      thrown = Math.max(thrown, sb[0] + sb[1] + sb[2]);
      const ea = bundled.takeEvents().filter((e) => e.type === 'rumble'), eb = module.takeEvents().filter((e) => e.type === 'rumble');
      assert.deepEqual(JSON.parse(JSON.stringify(ea)), eb, `tick ${tick}: pulses`);
      pulses += eb.length;
      const pa = Array.from(bundled.tyreMarksPacked()), pb = Array.from(module.tyreMarksPacked());
      assert.deepEqual(pa, pb, `tick ${tick}`);
      laid += pb[3];
    }
  }
  assert.ok(laid > 50 && pulses >= 2, `marks (${laid}) and pulses (${pulses}) in the first 45 s`);
  assert.ok(thrown > 100, `soil (${thrown}) in the first 45 s`);
});
