// The reset prompt as the web game shows it (waterfront/reset-hint: flipped, stuck in a race, off the
// course, and how to put the car back): the drive core steps the game's own reset-hint.mjs once a tick,
// where main.js calls `resetHint.update(...)`. What the core says, tick by tick, is held to untouched
// copies of the game's own view (reset-hint-view.js createResetHintView, no page), one for each control
// it names (a keyboard, a touch screen, a controller), fed what the core asked: whether it shows, why,
// its words, the tip and the record the device keeps.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createDriveCore, RESET_REASONS, FRAME_FIELDS } from '../core/drive-core.mjs';
import { RACE_PHASES } from '../core/race-session.mjs';
import { createResetHintView } from '../../waterfront/reset-hint/reset-hint-view.js';
import { RESET_HINT } from '../../waterfront/reset-hint/reset-hint.mjs';
import { SLICE_FILE } from '../tools/export-slice.mjs';
import { BUNDLE_FILE } from '../tools/build-core.mjs';
import { DRIVE } from './representative-drive.mjs';

const slice = readFileSync(SLICE_FILE('embarcadero'), 'utf8');
const DT = 1 / 60;

/** A page for the game's view, as hintDevice reads one: a connected gamepad, a coarse pointer, or neither. */
const PAGES = {
  keys: { navigator: { getGamepads: () => [] }, matchMedia: () => ({ matches: false }) },
  touch: { navigator: { getGamepads: () => [] }, matchMedia: () => ({ matches: true }) },
  pad: { navigator: { getGamepads: () => [{ connected: true, buttons: [] }] }, matchMedia: () => ({ matches: false }) },
};

/** The game's own view for each control, each with its own localStorage (`kept`: what it holds at the start). */
function gameViews(kept = {}) {
  return Object.fromEntries(Object.entries(PAGES).map(([device, env]) => {
    const store = { ...kept }, writes = [];
    const storage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; writes.push([k, v]); } };
    return [device, { view: createResetHintView({ parent: null, storage, env, onReset: () => {} }), writes }];
  }));
}

/**
 * Drives `core` through `steps` ([ticks, method, input]), the game's views fed each tick what the core
 * asked its prompt (the resetTap), and holds the core to them. Returns what was seen.
 */
function hold(core, views, steps, tapped) {
  const seen = { shown: {}, tips: 0, ticks: 0, recovers: [], quiet: [], stores: [], words: new Map(), putBackAt: [] };
  let asked = 0, wasShown = false;
  for (const [ticks, method, input] of steps) {
    for (let i = 0; i < ticks; i++) {
      const before = tapped.count;
      const f = core[method](input);
      const t = seen.ticks++;
      const events = core.takeEvents();
      for (const e of events) {
        // (the prompt's own record; a race also keeps today's game's record that Dax has been met, race/story.js)
        if (e.type === 'store' && e.key === RESET_HINT.key) seen.stores.push([e.key, e.text]);
        if (e.type === 'recover') seen.recovers.push(t);
        // (a put-back with no prompt showing: main.js counts down unseen while Ride Along's driver has the wheel, `driving` false)
        if (e.type === 'recover' && !wasShown) seen.quiet.push([t, method]);
      }
      // (asked once a tick it drives, as main.js does; not on a tick the core only puts the car back)
      if (tapped.count > before) asked++;
      const info = views.keys.view.info();
      wasShown = Boolean(info.shown);
      assert.equal(f.resetHint, RESET_REASONS[info.reason] ?? 0, `tick ${t}: why the prompt shows`);
      assert.equal(f.resetTip, info.tip ? 1 : 0, `tick ${t}: the tip`);
      const words = core.resetHintWords();
      if (!info.shown) assert.equal(words, null, `tick ${t}: no words`);
      else {
        seen.shown[info.reason] = (seen.shown[info.reason] ?? 0) + 1;
        if (info.tip) seen.tips++;
        for (const [device, { view }] of Object.entries(views)) {
          assert.equal(view.info().device, device);
          assert.deepEqual(words[device], view.info().text, `tick ${t}: the words for ${device}`);
        }
        seen.words.set(words.keys.title + ' | ' + words.keys.detail.replace(/[\d.]+ s$/, 'n s'), words);
      }
      // (the seconds the prompt counts are the seconds to the put-back the core makes: the tick it
      // puts the car back, the prompt it showed had none left)
      if (seen.recovers.at(-1) === t && f.resetCountdown >= 0 && f.resetCountdown < 1.5 * DT) seen.putBackAt.push(t);
    }
  }
  // (the device's record: each change the core says to keep is the one the game's page writes)
  assert.deepEqual(seen.stores, views.keys.writes, 'the record kept');
  seen.asked = asked;
  return seen;
}

test('along the representative drive the prompt is the game\'s own view\'s on every tick, for a keyboard, the panel and a controller', () => {
  const tapped = { count: 0 };
  const views = gameViews();
  const core = createDriveCore(slice, {
    resetTap: (s) => {
      tapped.count++;
      for (const { view } of Object.values(views)) view.update({ ...s, menuOpen: false });
    },
  });
  const steps = DRIVE.map(([seconds, method, input]) => [Math.round(seconds / DT), method, input]);
  const seen = hold(core, views, steps, tapped);
  const lines = [...seen.words.keys()];
  process.stdout.write(`# reset prompt: ${seen.ticks} ticks, shown ${JSON.stringify(seen.shown)} ticks, ${seen.tips} with the tip; put back at ${seen.recovers.join(', ')}; lines: ${JSON.stringify(lines)}\n`);
  assert.ok(seen.asked > 0.95 * seen.ticks, 'the prompt is asked on the ticks that drive');
  assert.ok(seen.shown.off > 60, 'leaving the course says so, and how long before the car is put back');
  // (today's faster cab meets the promenade's wall head on and never rolls on this drive: the next test tips it over)
  assert.ok(seen.recovers.length >= 2, 'the put-backs the prompt counts down to');
  // (leaving the course across the plaza, the count runs out and the car is put back; driven off again, Ride Along's
  // driver takes the wheel with the count still going, the prompt hidden as main.js hides it, and it runs out unseen)
  assert.ok(seen.quiet.every(([, method]) => method === 'stepAssist'), `a put-back without a prompt only under Ride Along's driver: ${JSON.stringify(seen.quiet)}`);
  assert.deepEqual(seen.putBackAt, seen.recovers.filter((t) => !seen.quiet.some(([q]) => q === t)), 'the car is put back as the prompt\'s count runs out');
  assert.ok(seen.putBackAt.length >= 1);
  // (the game's words, as the game's page draws them for each control)
  const first = [...seen.words.values()][0];
  assert.equal(first.keys.title, 'Press R to reset');
  assert.equal(first.pad.title, `Press ${RESET_HINT.padName} to reset`);
  assert.equal(first.touch.title, 'Tap Reset to reset');
  assert.match(first.keys.detail, /^Off the course · auto reset in \d\.\d s$/);
  // (the first three prompts on a device carry the tip; the record says how many have: this drive shows two)
  assert.deepEqual(seen.stores.map(([, text]) => JSON.parse(text).shown), [1, 2]);
});

test('a cab tipped over says so, in the game\'s own words, and is put back as the count runs out', () => {
  const tapped = { count: 0 };
  const views = gameViews();
  const core = createDriveCore(slice, {
    resetTap: (s) => {
      tapped.count++;
      for (const { view } of Object.values(views)) view.update({ ...s, menuOpen: false });
    },
  });
  // (from the start flat out on the pad, then a hard left with the drift held: the cab digs in and rolls onto its side)
  const seen = hold(core, views, [[165, 'stepPad', { rt: 1 }], [60, 'stepPad', { rt: 1, stickX: -1, b: true }], [600, 'stepPad', {}]], tapped);
  process.stdout.write(`# reset prompt, tipped over: shown ${JSON.stringify(seen.shown)} ticks; put back at ${seen.recovers.join(', ')}; lines: ${JSON.stringify([...seen.words.keys()])}\n`);
  assert.ok(seen.shown.flip > 0, 'a car on its side says so');
  const flipped = [...seen.words.values()].find((w) => /^Flipped/.test(w.keys.detail));
  assert.ok(flipped, 'as "Flipped"');
  assert.equal(flipped.keys.title, 'Press R to reset');
  assert.ok(seen.recovers.length >= 1, 'and the car is put back');
  assert.deepEqual(seen.putBackAt, seen.recovers, 'as the prompt\'s count runs out');
});

/** A race on the slice, the car left standing on the grid after Go. */
function standingRace(core) {
  core.startRace({ rivals: 1, seed: 3 });
  return [[60 * 30, 'stepPad', {}]];
}

test('in a race a car left standing is said to be stuck in the race\'s words and put back, rolling, when the prompt\'s count runs out, as main.js does', () => {
  const kept = { [RESET_HINT.key]: JSON.stringify({ shown: 2 }) };
  const tapped = { count: 0 };
  const views = gameViews(kept);
  const core = createDriveCore(slice, {
    resetTap: (s) => {
      tapped.count++;
      for (const { view } of Object.values(views)) view.update({ ...s, menuOpen: false });
    },
  });
  // (what the device remembers: two prompts have carried the tip, so only the next one does)
  core.keep(kept);
  const steps = standingRace(core);
  const phases = new Set();
  const seen = hold(core, views, steps, tapped);
  phases.add(core.frame().racePhase);
  process.stdout.write(`# reset prompt in a race: shown ${JSON.stringify(seen.shown)} ticks, ${seen.tips} with the tip; put back at ${seen.recovers.join(', ')}; lines: ${JSON.stringify([...seen.words.keys()])}\n`);
  assert.equal(core.frame().racePhase, RACE_PHASES.racing);
  assert.ok(seen.shown.stuck > 60, 'standing still in a race is "stuck"');
  const words = [...seen.words.values()][0];
  assert.equal(words.keys.title, 'Press R to rejoin the race');
  assert.match(words.pad.detail, /^Stuck · auto reset in \d\.\d s$/);
  assert.equal(words.pad.tip, `Tip: ${RESET_HINT.padName} puts the car back on the course, rolling, any time.`);
  assert.ok(seen.recovers.length >= 2, 'put back each time the count runs out');
  assert.equal(seen.putBackAt.length, seen.recovers.length, 'every put-back comes as the prompt\'s count runs out');
  assert.deepEqual(seen.stores, [[RESET_HINT.key, JSON.stringify({ shown: 3 })]], 'one more prompt with the tip, then none');
  assert.ok(seen.tips > 0 && seen.tips < seen.shown.stuck, 'the tip on the first prompt only');
});

test('the bundle prompts through the bridge as the module does', () => {
  const context = vm.createContext(Object.create(null));
  vm.runInContext(readFileSync(BUNDLE_FILE, 'utf8'), context, { filename: 'DriveCore.js' });
  context.sliceText = slice;
  const bridge = vm.runInContext('FogCityDriveCore.createBridge(sliceText)', context);
  const modes = vm.runInContext('FogCityDriveCore.MODES', context);
  const core = createDriveCore(slice);
  const kept = { [RESET_HINT.key]: JSON.stringify({ shown: 1 }) };
  bridge.keep(JSON.stringify(kept));
  core.keep(kept);
  bridge.startRace(1, 3, JSON.stringify({}), '');
  core.startRace({ rivals: 1, seed: 3, kept: {} });
  const at = ['resetHint', 'resetCountdown', 'resetTip'].map((k) => FRAME_FIELDS.indexOf(k));
  let shown = 0;
  for (let t = 0; t < 60 * 12; t++) {
    const packed = bridge.tick(modes.pad, 0, 0, 0, 0, 0, 0);
    const f = core.stepPad({});
    assert.deepEqual(at.map((i) => packed[i]), [f.resetHint, f.resetCountdown, f.resetTip], `tick ${t}`);
    assert.equal(bridge.resetHintWords(), JSON.stringify(core.resetHintWords()), `tick ${t}: the words`);
    assert.equal(bridge.events(), JSON.stringify(core.takeEvents()), `tick ${t}: events`);
    if (f.resetHint) shown++;
  }
  assert.ok(shown > 60);
});
