import assert from 'node:assert/strict';
import test from 'node:test';
import { startupSteps } from './startup.mjs';
import { signalMark } from './signals.mjs';
import { createStartHold } from '../air-perf/ready.js';

function screen(t, moved) {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const line = { textContent: 'Loading San Francisco…' }, button = { hidden: true };
  let retries = 0;
  const step = startupSteps({ line, button, retry: () => { retries++; }, moved });
  return { step, line, button, retries: () => retries, wait: (s) => t.mock.timers.tick(s * 1000) };
}

test('the line names each step once, in order, and never goes back', (t) => {
  const { step, line, button, wait } = screen(t, () => 'same');
  const words = [];
  for (const name of ['download', 'start', 'world', 'streets', 'city', 'built']) {
    step(name);
    words.push(line.textContent);
    wait(14);
    assert.equal(button.hidden, true, name);
  }
  assert.equal(new Set(words).size, 6);
  assert.ok(words.every((text) => text.endsWith('…')));
  step('start');
  step('no-such-step');
  assert.equal(line.textContent, words.at(-1));
  // The first frame: nothing is left to wait for, however long the menu stays open.
  step('playable');
  wait(60);
  assert.equal(button.hidden, true);
});

test('a stopped load offers to load again, and the load itself goes on', (t) => {
  const { step, line, button, retries, wait } = screen(t, () => 'same');
  step('start');
  wait(15);
  assert.equal(button.hidden, true);
  step('start'); // (the same step again is no progress)
  wait(1);
  assert.equal(button.hidden, false);
  assert.equal(retries(), 0);
  assert.equal(line.textContent, 'Loading the taxi…');
  button.onclick();
  assert.equal(retries(), 1);
  step('world');
  assert.equal(button.hidden, true);
});

test('a slow download that still moves gets no button, and one that moves again loses it', (t) => {
  let bytes = 0;
  const { step, button, wait } = screen(t, () => bytes);
  step('download');
  for (let i = 0; i < 12; i++) { bytes += 1000; wait(10); assert.equal(button.hidden, true); }
  wait(16);
  assert.equal(button.hidden, false);
  bytes += 1000;
  wait(1);
  assert.equal(button.hidden, true);
});

test('bytes of the page\'s own packs and the start-up marks count as movement', (t) => {
  t.after(() => { delete globalThis.__fcOpeningPlan; });
  const plan = globalThis.__fcOpeningPlan = { got: 0 };
  const { step, button, wait } = screen(t);
  step('download');
  wait(10); plan.got = 5000;
  wait(10); plan.seen = { 'data/rest.pack': 700 };
  wait(10); signalMark('start');
  wait(15);
  assert.equal(button.hidden, true);
  wait(1);
  assert.equal(button.hidden, false);
});

test('a queued driver can leave on the first safe road frame while a tour still waits', () => {
  let road = false;
  const hold = createStartHold({ ready: choice => choice === 'driver' && road });
  assert.equal(hold.ask('driver'), false);
  assert.equal(hold.take(), null);
  road = true;
  assert.equal(hold.take(), 'driver');
  assert.equal(hold.take(), null);
  assert.equal(hold.ask('tour'), false);
  assert.equal(hold.take(), null);
});
