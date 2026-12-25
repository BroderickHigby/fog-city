// The NOS hint rule (owner, 2026-11-30): shown at the first bottles of the first race, once after the
// first bottle while the boost is unused, never again once the player has fired a boost (remembered).
import test from 'node:test';
import assert from 'node:assert/strict';
import { BOOST_KEY, NOS_HINT, hintText, readHint, writeHint, createHint, stepHint, firstCellMetre } from './nos-hint.mjs';
import { createRaceKeysState, raceKeys } from './input.mjs';

const memory = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), m }; };
/** Drive the rule frame by frame at 60 Hz: plan(t) gives the frame's inputs; returns the shows and the last state. */
function run(h, seconds, plan, store = null) {
  const shows = [];
  for (let i = 0; i < seconds * 60; i++) {
    const r = stepHint(h, { dt: 1 / 60, ...plan(i / 60) });
    h = r.hint;
    if (r.save && store) writeHint(store, r.save);
    shows.push(r.show);
  }
  return { h, shows };
}

test('the words: Shift on a keyboard, tap Boost on a phone, LB on a gamepad', () => {
  assert.equal(hintText('grab', 'keys'), 'Grab the NOS · Shift to use it');
  assert.equal(hintText('grab', 'touch'), 'Grab the NOS · tap Boost');
  assert.equal(hintText('ready', 'pad'), 'NOS ready · LB to use it');
});

test('first race: the hint shows as the car nears the first row, and not long before', () => {
  const first = 420;
  // (25 m/s from metre 0)
  const { shows } = run(createHint(), 20, (t) => ({ racing: true, at: t * 25, first, taken: 0, bursts: 0 }));
  const on = shows.findIndex(Boolean);
  assert.ok(on > 0, 'shown');
  assert.equal(shows[on], 'grab');
  assert.ok(Math.abs(on / 60 * 25 - (first - NOS_HINT.ahead)) < 1, 'starts ' + NOS_HINT.ahead + ' m before the row');
  const len = shows.filter((k) => k === 'grab').length / 60;
  assert.ok(Math.abs(len - NOS_HINT.show) < .05, 'shown for ' + len + ' s');
});

test('after the first bottle, if the boost is unused: "NOS ready" once; the grab hint goes when a bottle is taken', () => {
  const { shows } = run(createHint(), 15, (t) => ({ racing: true, at: 300 + t * 25, first: 420, taken: t >= 4 ? 1 + Math.floor(t - 4) : 0, bursts: 0 }));
  const firstReady = shows.indexOf('ready');
  assert.ok(firstReady > 0);
  assert.ok(Math.abs(firstReady / 60 - (4 + NOS_HINT.afterPickup)) < .05, 'ready shows ' + NOS_HINT.afterPickup + ' s after the first bottle');
  assert.equal(shows.slice(4 * 60, firstReady).filter(Boolean).length, 0, 'the grab hint went with the first bottle');
  // (once: one unbroken run, then never again this race)
  const runs = shows.filter((k, i) => k === 'ready' && shows[i - 1] !== 'ready').length;
  assert.equal(runs, 1);
});

test('a boost fired: the hint goes at once and never comes back (remembered on this browser)', () => {
  const store = memory();
  let { h, shows } = run(createHint(readHint(store)), 8, (t) => ({ racing: true, at: 290 + t * 25, first: 420, taken: 0, bursts: t >= 1 ? 1 : 0 }), store);
  assert.equal(shows[30], 'grab');
  assert.ok(shows.slice(61).every((k) => k === null), 'gone the frame the boost fires');
  assert.deepEqual(readHint(store), { approached: true, used: true });
  // A later race (a reload): nothing, even after a bottle with the boost unused.
  ({ shows } = run(createHint(readHint(store)), 12, (t) => ({ racing: true, at: 250 + t * 25, first: 420, taken: t >= 3 ? 1 : 0, bursts: 0 }), store));
  assert.ok(shows.every((k) => k === null));
});

test('the first-race hint is not shown in a second race; the ready hint still is while the boost is unused', () => {
  const store = memory();
  run(createHint(readHint(store)), 12, (t) => ({ racing: true, at: 250 + t * 25, first: 420, taken: 0, bursts: 0 }), store);
  assert.equal(readHint(store).approached, true);
  const { shows } = run(createHint(readHint(store)), 12, (t) => ({ racing: true, at: 250 + t * 25, first: 420, taken: t >= 6 ? 1 : 0, bursts: 0 }), store);
  assert.equal(shows.indexOf('grab'), -1);
  assert.ok(shows.includes('ready'));
});

test('outside a race nothing shows; a race after a race starts the ready hint over', () => {
  let h = createHint({ approached: true, used: false });
  let r = run(h, 3, () => ({ racing: false, at: 500, first: 420, taken: 0 }));
  assert.ok(r.shows.every((k) => k === null));
  r = run(r.h, 4, (t) => ({ racing: true, at: 500, first: 420, taken: t >= 1 ? 1 : 0 }));
  assert.ok(r.shows.includes('ready'));
  r = run(r.h, 1, () => ({ racing: false }));
  r = run(r.h, 4, (t) => ({ racing: true, at: 500, first: 420, taken: t >= 1 ? 1 : 0 }));
  assert.ok(r.shows.includes('ready'), 'a new race: once more');
});

test('a broken or blocked storage never throws; first bottle metre', () => {
  assert.deepEqual(readHint({ getItem: () => { throw new Error('blocked'); } }), { approached: false, used: false });
  assert.deepEqual(readHint({ getItem: () => '{bad' }), { approached: false, used: false });
  assert.equal(writeHint({ setItem: () => { throw new Error('full'); } }, { approached: true, used: true }), false);
  assert.equal(firstCellMetre([{ type: 'gold', s: 100 }, { type: 'boost', s: 430 }, { type: 'boost', s: 420 }]), 420);
  assert.equal(firstCellMetre([]), null);
});

test('the button named beside the bottles is the button that works, on a keyboard and on a gamepad', () => {
  const BUTTONS = { A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5 };
  const pad = (n) => ({ connected: true, axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: i === n, value: i === n ? 1 : 0 })) });
  assert.equal(raceKeys(createRaceKeysState(), {}, pad(BUTTONS[BOOST_KEY.pad]), 20, 1 / 60).input.boost, true, BOOST_KEY.pad);
  assert.equal(raceKeys(createRaceKeysState(), {}, pad(9), 20, 1 / 60).input.boost, false);
  assert.equal(raceKeys(createRaceKeysState(), { boost: true }, null, 20, 1 / 60).input.boost, true);
  assert.equal(BOOST_KEY.keys, 'Shift');
  assert.equal(BOOST_KEY.touch, null, 'a phone has its own Boost button on the screen');
});
