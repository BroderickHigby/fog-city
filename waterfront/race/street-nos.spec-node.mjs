// The NOS outside a race: a press is a burst, an empty meter is nothing, the bottles fill as the car drives.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createStreetNos, stepStreetNos, STREET_NOS } from './street-nos.mjs';
import { createRaceKeysState, raceKeys } from './input.mjs';

const DT = 1 / 60;

test('four bottles, four bursts; the fifth press gives nothing but the empty sign', () => {
  let nos = createStreetNos(), push = 0, hard = 0, empty = 0;
  const run = (seconds, pressed) => { for (let i = 0; i < seconds * 60; i++) { const r = stepStreetNos(nos, pressed, 0, DT); nos = r.nos; push += r.phase > 0 ? DT : 0; hard += r.phase > 1 ? DT : 0; empty += r.events.filter((e) => e.type === 'empty').length; } };
  for (let n = 0; n < 4; n++) { run(2.2, true); run(.1, false); }
  assert.ok(Math.abs(push - 8) < .1 && Math.abs(hard - 1.2) < .1, `${push.toFixed(2)} s, ${hard.toFixed(2)} s hard`);
  assert.equal(empty, 0, 'a held button fires once');
  run(2, true);
  assert.ok(Math.abs(push - 8) < .1, 'nothing left');
  assert.equal(empty, 1);
});

test('the bottles fill as the car drives, not as it stands', () => {
  const after = (speed) => { let nos = { ...createStreetNos(), units: 0 }; for (let i = 0; i < STREET_NOS.bottleSeconds * 60; i++) nos = stepStreetNos(nos, false, speed, DT).nos; return nos.units; };
  assert.equal(after(0), 0);
  assert.ok(Math.abs(after(20) - 25) < .5);
});

test('Shift is no gas pedal: only a burst that runs gives full gas', () => {
  const gas = (held) => { let s = createRaceKeysState(), out; for (let i = 0; i < 30; i++) ({ input: out, state: s } = raceKeys(s, held, null, 20, DT)); return out.throttle; };
  assert.equal(gas({ boost: true }), 0);
  assert.ok(gas({ boost: true, firing: true }) > .99);
  assert.equal(gas({ boost: true, firing: true, brake: true }), 0, 'the brake wins');
});
