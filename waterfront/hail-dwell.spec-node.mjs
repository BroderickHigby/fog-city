// A waving rider is not booked while the pause menu is open (hail-dwell.mjs; keyboard crew finding 6).
import assert from 'node:assert/strict';
import test from 'node:test';
import { hailDwell, HAIL_DWELL } from './hail-dwell.mjs';

const DT = 1 / 60;
const by = { armed: true, close: true, speed: .1, waitingFor: null, menuOpen: false };
/** Steps until the rider is booked (or `max`), from 0. */
function stepsToBook(at, max = 600, from = 0) {
  let dwell = from;
  for (let i = 1; i <= max; i++) { dwell = hailDwell(dwell, typeof at === 'function' ? at(i) : at, DT); if (dwell > HAIL_DWELL) return i; }
  return null;
}

/** About `HAIL_DWELL` s of steps (a step either way: the sum of the steps rounds). */
const aboutDwell = (steps) => Math.abs(steps * DT - HAIL_DWELL) <= DT + 1e-9;

test('a cab that stands by a waving rider books them after 0.85 s', () => {
  assert.ok(aboutDwell(stepsToBook(by)), String(stepsToBook(by)));
  for (const not of [{ armed: false }, { close: false }, { speed: .5 }, { speed: -.5 }, { waitingFor: 'rider' }]) assert.equal(stepsToBook({ ...by, ...not }), null, JSON.stringify(not));
});

test('no booking while the pause menu is open, for any time; after it closes the wait starts again at 0', () => {
  assert.equal(stepsToBook({ ...by, menuOpen: true }), null);
  // (the menu opens 0.5 s in and stays open 10 s: the rider is booked 0.85 s after it closes)
  const at = (i) => ({ ...by, menuOpen: i > 30 && i <= 630 });
  const booked = stepsToBook(at, 2000);
  assert.ok(booked > 630 && aboutDwell(booked - 630), String(booked));
});
