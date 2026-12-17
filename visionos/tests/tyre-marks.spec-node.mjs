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
import { MARK_HEAD, MARK_WIDTH } from '../core/tyre-marks.mjs';
import { createTireTrails } from '../../waterfront/tire-trails.js';
import { impactFeedback } from '../../waterfront/gamepad-feedback.mjs';
import { withoutPage } from '../tools/game-crowd.mjs';
import { SLICE_FILE } from '../tools/export-slice.mjs';
import { BUNDLE_FILE } from '../tools/build-core.mjs';
import { DRIVE } from './representative-drive.mjs';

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
  return { trails, streaks, position: streaks.geometry.getAttribute('position'), tint: streaks.geometry.getAttribute('color') };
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
  const pulses = [], wanted = [];
  let pad = false, nextPulse = 0, version = core.frame().marks, most = 0, ticks = 0, put = [];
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
      ticks++;
    }
  }
  same(game, seen, 'the end', true);
  return { core, game, seen, pulses, wanted, most, ticks, put };
}

test('the marks the core reports are the game\'s own view\'s, quad for quad, over the representative drive', async () => {
  const run = await drive(DRIVE);
  const { seen, most, ticks, put } = run;
  process.stdout.write(`tyre marks: ${ticks} ticks, up to ${most} quads drawn, ${seen.readings} readings, emptied ${seen.cleared} times (put back at ticks ${put.join(', ')}); ${run.pulses.length} pulses\n`);
  assert.ok(most > 50, 'the hand-brake turn lays a stretch of marks');
  assert.ok(seen.cleared >= 2, 'the start and the put-back empty the marks, as recoverCab does');
  // (the controller's pulses: on the kerb, the palms and the walls, by main.js's own rule)
  assert.deepEqual(run.pulses, run.wanted);
  assert.ok(run.pulses.length >= 2, 'the kerb strike and the knocks pulse the controller');
  assert.ok(run.pulses.every((p) => p.duration >= 42 && p.strongMagnitude <= 0.85 && p.weakMagnitude <= 0.9));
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
  let tick = 0, laid = 0, pulses = 0;
  for (const [seconds, method, input] of DRIVE) {
    for (let i = 0; i < Math.round(seconds * 60) && tick < 2700; i++, tick++) {
      const a = bundled[method](input), b = module[method](input);
      assert.equal(a.marks, b.marks, `tick ${tick}`);
      const ea = bundled.takeEvents().filter((e) => e.type === 'rumble'), eb = module.takeEvents().filter((e) => e.type === 'rumble');
      assert.deepEqual(JSON.parse(JSON.stringify(ea)), eb, `tick ${tick}: pulses`);
      pulses += eb.length;
      const pa = Array.from(bundled.tyreMarksPacked()), pb = Array.from(module.tyreMarksPacked());
      assert.deepEqual(pa, pb, `tick ${tick}`);
      laid += pb[3];
    }
  }
  assert.ok(laid > 50 && pulses >= 2, `marks (${laid}) and pulses (${pulses}) in the first 45 s`);
});
