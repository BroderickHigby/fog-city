import test from 'node:test';
import assert from 'node:assert/strict';
import { createPause, checkPause, tickPause, countInDigit, COUNT_IN } from './pause.mjs';
import { createRaceState, stepRace, restartCountdown, GO_TICK, TIMING } from './state.mjs';

// Drawn frames at 60 fps: the menu (or a hidden tab) stops the race; closing it counts 3, 2, 1.
function frames(p, n, { stop = false, phase = 'racing', dt = 1 / 60 } = {}) {
  const seen = [];
  let held = 0;
  for (let i = 0; i < n; i++) {
    const r = checkPause(p, { stop, phase });
    p = tickPause(r.pause, dt);
    if (r.paused) held++;
    seen.push(countInDigit(r.pause));
  }
  return { p, held, seen };
}

test('closing the menu during a race counts 3, 2, 1 in 1.5 s before the sim runs again', () => {
  let p = createPause();
  let r = frames(p, 30, { stop: true });
  assert.equal(r.held, 30, 'the open menu holds the sim');
  r = frames(r.p, 200);
  // The sim stays held for the 1.5 s count-in (90 frames), then runs.
  assert.ok(r.held >= 90 && r.held <= 91, String(r.held));
  const digits = r.seen.filter(Boolean);
  assert.deepEqual([...new Set(digits)], ['3', '2', '1']);
  assert.ok(Math.abs(digits.filter((d) => d === '3').length - 30) <= 1 && Math.abs(digits.filter((d) => d === '1').length - 30) <= 1);
  assert.equal(countInDigit(r.p), null);
  assert.equal(COUNT_IN, 1.5);
});

test('a pause during the count-in starts the count-in again; outside a race nothing pauses', () => {
  let p = frames(createPause(), 5, { stop: true }).p;
  p = frames(p, 40).p; // the count-in is part way down
  assert.ok(p.countIn > 0 && p.countIn < 1.0);
  p = frames(p, 3, { stop: true }).p;
  const r = frames(p, 1);
  assert.equal(countInDigit(r.p), '3');
  for (const phase of ['idle', 'offered', 'banner', 'result']) {
    const q = checkPause(createPause(), { stop: true, phase });
    assert.equal(q.paused, false, phase);
  }
});

test('a pause in the three-honk countdown starts the countdown again (its own honks)', () => {
  let s = createRaceState();
  ({ state: s } = stepRace(s, { driving: true }));
  // Straight to the countdown: accept from an offer, then run the grid.
  s = { ...s, phase: 'offered', t: 5 };
  ({ state: s } = stepRace(s, { horn: true }));
  assert.equal(s.phase, 'grid');
  for (let i = 0; i < 2 * TIMING.fade; i++) ({ state: s } = stepRace(s, {}));
  assert.equal(s.phase, 'countdown');
  let honks = 0;
  for (let i = 0; i < TIMING.countIn + TIMING.honkGap + 5; i++) honks += stepRace(s, {}).events.filter((e) => e.type === 'honk').length, ({ state: s } = stepRace(s, {}));
  assert.ok(s.t > TIMING.countIn + TIMING.honkGap);
  let p = frames(createPause(), 4, { stop: true, phase: 'countdown' }).p;
  const r = checkPause(p, { phase: 'countdown' });
  assert.ok(r.restart && !r.paused);
  const q = restartCountdown(s);
  assert.equal(q.state.phase, 'countdown');
  assert.equal(q.state.t, 0);
  assert.deepEqual(q.events, [{ type: 'restart' }]);
  // From the restart Go comes a full countdown later, after all three honks again.
  s = q.state;
  const seen = [];
  for (let i = 0; i < GO_TICK + 2; i++) { const out = stepRace(s, {}); s = out.state; seen.push(...out.events.map((e) => e.type)); }
  assert.deepEqual(seen.filter((t) => t === 'honk' || t === 'go'), ['honk', 'honk', 'honk', 'go']);
  assert.equal(restartCountdown({ ...s, phase: 'racing' }).state.phase, 'racing');
});
