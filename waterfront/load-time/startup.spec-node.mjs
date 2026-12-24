import assert from 'node:assert/strict';
import test from 'node:test';
import { startupMeter } from './startup.mjs';
import { createStartHold } from '../air-perf/ready.js';

function screen(t) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const bar = { style: { setProperty(k,v) { bar.fill = v; } }, setAttribute(k,v) { this[k] = v; } };
  const label = {}, button = {}, count = {};
  const root = { hidden: false, retries: 0, querySelector: s => ({
    '[role="progressbar"]': bar, '[role="status"]': label, '.load-count': count, button,
  })[s] };
  const step = startupMeter(root, () => root.retries++);
  return { step, root, label, bar, button, count };
}

test('startup advances only on real milestones and never shows a completed bar before a frame', t => {
  const { step, root, label, bar, button, count } = screen(t);
  for (const [n,stage] of ['download','start','world','streets','city','built'].entries()) {
    step(stage);
    t.mock.timers.tick(8000);
    assert.equal(bar.fill, n / 6);
    assert.equal(count.textContent, (n+1)+' / 6');
    assert.equal(button.hidden, true);
    assert.equal(root.hidden, false);
  }
  step('start');
  assert.equal(label.textContent, 'Drawing the first frame');
  step('playable');
  assert.equal(bar.fill, 1);
  assert.equal(root.hidden, true);
  t.mock.timers.tick(20000);
  assert.equal(button.hidden, true);
});

test('a stalled step offers manual retry without forcing a slow download to restart', t => {
  const { step, root, bar, button } = screen(t);
  step('start');
  t.mock.timers.tick(14999);
  assert.equal(button.hidden, true);
  step('start');
  t.mock.timers.tick(1);
  assert.equal(button.hidden, false);
  assert.equal(root.retries, 0);
  assert.equal(bar.fill, 1 / 6);
  button.onclick();
  assert.equal(root.retries, 1);
  step('world');
  assert.equal(button.hidden, true);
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
