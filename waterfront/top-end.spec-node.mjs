import { test } from 'node:test';
import assert from 'node:assert/strict';
import { topEndMix, topEndEvents } from './top-end.mjs';
import { POWERTRAINS, stepPowertrain } from './car-sound.mjs';

const MPH = 0.44704;
const at = (mph, load = 0.8, more = {}) => ({ rpm: 6500, redlineRpm: 9000, load, speed: mph * MPH, boost: 0, gear: 5, cut: 0, ...more });
const sum = (m) => m.growl + m.intake + m.rasp;

test('the top end is silent in town and grows all the way to top speed', () => {
  assert.equal(sum(topEndMix(at(45))), 0);
  const levels = [70, 90, 120, 134].map((mph) => sum(topEndMix(at(mph))));
  for (let i = 1; i < levels.length; i++) assert.ok(levels[i] > levels[i - 1] * 1.1, levels.join(' '));
  for (const v of Object.values(topEndMix(at(160, 1, { boost: 1 })))) assert.ok(v > 0.8 && v <= 1);
  assert.equal(sum(topEndMix(null)), 0);
  assert.ok(Number.isFinite(sum(topEndMix({ rpm: NaN, speed: NaN, load: NaN }))));
});
test('it follows the gas, and steps back while a gear changes', () => {
  assert.ok(sum(topEndMix(at(120, 0))) < 0.3 * sum(topEndMix(at(120, 1))));
  assert.ok(sum(topEndMix(at(120, 1, { cut: 0.03 }))) < 0.3 * sum(topEndMix(at(120, 1))));
});
test('a full-gas shift barks once, and lifting off at speed pops', () => {
  assert.ok(topEndEvents(at(90, 0.8, { gear: 3 }), at(90, 0.8, { gear: 4 })).bark > 0.8);
  assert.equal(topEndEvents(at(90), at(90)).bark, 0);
  assert.equal(topEndEvents(at(90, 0.1, { gear: 3 }), at(90, 0.1, { gear: 4 })).bark, 0, 'a light shift is quiet');
  assert.ok(topEndEvents(at(120, 0.5), at(120, 0.4)).pops >= 4);
  assert.equal(topEndEvents(at(30, 0.5), at(30, 0.4)).pops, 0);
  assert.equal(topEndEvents(null, at(120)).pops, 0);
});
test('over a full pull each gear barks once, and a shift is never taken for a lift', () => {
  let s = null, v = 0, last = null, barks = 0, pops = 0;
  const seen = (state) => ({ ...state.params, speed: state.speed, gear: state.gear, cut: state.cut });
  for (let i = 0; i < 60 * 14; i++) {
    v = Math.min(66, v + 0.25);
    s = stepPowertrain(s, 'foschia-spider', v, 1, 1 / 60, { load: 1 }, false);
    const e = topEndEvents(last, seen(s));
    barks += e.bark > 0 ? 1 : 0; pops += e.pops; last = seen(s);
  }
  assert.equal(barks, POWERTRAINS['foschia-spider'].gears.length - 1);
  assert.equal(pops, 0);
  for (let i = 0; i < 60; i++) { s = stepPowertrain(s, 'foschia-spider', v -= 0.1, 0, 1 / 60, { load: 1 }, false); pops += topEndEvents(last, seen(s)).pops; last = seen(s); }
  assert.ok(pops >= 4, String(pops));
});
