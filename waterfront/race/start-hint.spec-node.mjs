// The Start race pop-up, the key named per device, and the gamepad's View button (owner, 2026-11-30).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { START, startButton, startKeyName } from './start.mjs';
import { START_HINT, createStartHint, readStartHint, startHintText, stepStartHint, writeStartHint } from './start-hint.mjs';
import { createStartHintView, padEdge } from './start-hint-view.js';

const store = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), m }; };
const run = (h, seconds, s, dt = 0.1) => { let show = false, shownFor = 0; for (let t = 0; t < seconds - 1e-9; t += dt) { const r = stepStartHint(h, { ...s, dt }); h = r.hint; show = r.show; if (show) shownFor += dt; } return { h, show, shownFor }; };

test('the start key is T, not R (R stays the crash reset) and not H (the horn); the pad uses View (8)', () => {
  assert.equal(START.key, 'T');
  assert.equal(START.padButton, 8);
  const main = readFileSync(new URL('../main.js', import.meta.url), 'utf8');
  assert.match(main, /if \(k === 'r'\) recover\(\);/, 'R is the reset');
  assert.match(main, /if \(k === 't' && !walking\.player\) race\.start\(car, raceStartBlocked\(\)\);/, 'T starts a race');
  // No other key handler takes T, and no other game code reads gamepad button 8.
  assert.equal((main.match(/k === 't'/g) ?? []).length, 1);
  assert.doesNotMatch(main, /buttons\[8\]/);
});

test('the button names the key for the device: T, View on a gamepad, none on a touch screen', () => {
  assert.equal(startKeyName('keys'), 'T');
  assert.equal(startKeyName('pad'), 'View');
  assert.equal(startKeyName('touch'), '');
  const at = (device, where = 'here') => startButton({ inCar: true, driving: true, phase: 'idle', where, device }).label;
  assert.equal(at('keys'), 'Start race · T · $1,000');
  assert.equal(at('pad'), 'Start race · View · $1,000');
  assert.equal(at('touch'), 'Start race · $1,000');
  assert.equal(at('touch', 'ferry'), 'Start race at the Ferry Building');
  assert.equal(startButton({ inCar: true, driving: true, phase: 'idle', blocked: 'busy', device: 'touch' }).label, 'Start race');
  // (always there while driving a car before a race; never on foot, in a streetcar or during a race)
  assert.equal(startButton({ inCar: true, driving: true, phase: 'offered' }).shown, true);
  for (const ctx of [{ inCar: false, driving: true }, { inCar: true, driving: false }, { inCar: true, driving: true, phase: 'racing' }])
    assert.equal(startButton({ phase: 'idle', ...ctx }).shown, false, JSON.stringify(ctx));
});

test('the pop-up words name the device', () => {
  assert.equal(startHintText('keys'), 'Press T to start a race · or honk at Dax');
  assert.equal(startHintText('pad'), 'Press View to start a race · or honk at Dax');
  assert.match(startHintText('touch'), /^Tap Start race \(top right\)/);
});

test('after 6 s of driving with the button ready, the pop-up shows for 7 s, once per page load', () => {
  let r = run(createStartHint(), START_HINT.after - 0.2, { ready: true });
  assert.equal(r.show, false, 'not before 6 s');
  r = run(r.h, 0.5, { ready: true });
  assert.equal(r.show, true);
  assert.equal(r.h.saved.shown, 1);
  r = run(r.h, 10, { ready: true });
  assert.ok(Math.abs(r.shownFor - START_HINT.show) < 0.25, 'shown ' + r.shownFor.toFixed(2) + ' s');
  r = run(r.h, 30, { ready: true });
  assert.equal(r.shownFor, 0, 'not again in this page');
});

test('readiness must be continuous; the button going away ends the pop-up', () => {
  let r = run(createStartHint(), 4, { ready: true });
  r = run(r.h, 0.2, { ready: false });
  r = run(r.h, 4, { ready: true });
  assert.equal(r.show, false, 'the 6 s start again after a gap');
  r = run(r.h, 2.5, { ready: true });
  assert.equal(r.show, true);
  r = run(r.h, 0.1, { ready: false });
  assert.equal(r.show, false);
  r = run(r.h, 20, { ready: true });
  assert.equal(r.shownFor, 0);
});

test('at most three page loads, and never after a race was started by any way', () => {
  const s = store();
  for (let load = 1; load <= 4; load++) {
    const r = run(createStartHint(readStartHint(s)), 8, { ready: true });
    if (r.h.saved.shown !== readStartHint(s).shown) writeStartHint(s, r.h.saved);
    assert.equal(r.shownFor > 0, load <= START_HINT.times, 'load ' + load);
  }
  const t = store();
  let r = run(createStartHint(readStartHint(t)), 6.5, { ready: true });
  assert.equal(r.show, true);
  const x = stepStartHint(r.h, { ready: true, raced: true, dt: 0.1 });
  assert.equal(x.show, false, 'a race starts: the pop-up goes at once');
  assert.deepEqual(x.save, { shown: 1, used: true });
  writeStartHint(t, x.save);
  r = run(createStartHint(readStartHint(t)), 20, { ready: true });
  assert.equal(r.shownFor, 0, 'never again');
  assert.deepEqual(readStartHint({ getItem: () => '{bad' }), { shown: 0, used: false });
});

test('touch driving keeps the map clear without spending a keyboard hint', () => {
  const storage = store();
  let coarse = true;
  const v = createStartHintView({ doc: null, storage, env: { matchMedia: () => ({ get matches() { return coarse; } }) } });
  const button = { shown: true, enabled: true };
  for (let now = 0; now <= 16000; now += 100) {
    v.update({ button, now });
    assert.equal(v.info().shown, false);
  }
  assert.deepEqual(readStartHint(storage), { shown: 0, used: false });
  coarse = false;
  for (let now = 16100; now <= 25000; now += 100) v.update({ button, now });
  assert.equal(v.info().shown, true);
  assert.equal(readStartHint(storage).shown, 1);
});

test('the pad: View presses Start race on its rising edge only, never with the menu open or the button disabled', () => {
  assert.deepEqual(padEdge(false, true), { pressed: true, edge: true });
  assert.deepEqual(padEdge(true, true), { pressed: true, edge: false });
  assert.deepEqual(padEdge(true, false), { pressed: false, edge: false });
  const pad = { connected: true, buttons: Array.from({ length: 17 }, () => ({ pressed: false })) };
  const env = { navigator: { getGamepads: () => [pad] }, matchMedia: () => ({ matches: false }) };
  const v = createStartHintView({ doc: null, storage: null, env });
  assert.equal(v.device(), 'pad');
  const ready = { shown: true, enabled: true };
  let presses = 0;
  const frame = (o = {}, now = 0) => v.update({ button: ready, onPadStart: () => presses++, now, ...o });
  frame({}, 0);
  pad.buttons[8].pressed = true;
  assert.equal(frame({}, 16), true);
  assert.equal(frame({}, 32), false, 'held: no repeat');
  pad.buttons[8].pressed = false; frame({}, 48);
  pad.buttons[8].pressed = true; frame({ menuOpen: true }, 64);
  pad.buttons[8].pressed = false; frame({}, 80);
  pad.buttons[8].pressed = true; frame({ button: { shown: true, enabled: false } }, 96);
  assert.equal(presses, 1);
  assert.equal(v.info().padPresses, 1);
});
