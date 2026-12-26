import assert from 'node:assert/strict';
import test from 'node:test';
import { ALL_CHALLENGES, forward, resolveChallenge } from './challenges.mjs';
import { createRun } from './runs.mjs';
import { MPH } from './kinds/shared.mjs';

const traps = ALL_CHALLENGES.filter((c) => c.kind === 'trap');
assert.ok(traps.length >= 12);
for (const data of traps) {
  const ch = resolveChallenge(data);
  const { fx, fz } = forward(ch.heading);
  for (const target of [70, 92, 110]) test(ch.id + ' shows the earned speed at ' + target, () => {
    const mismatches = [];
    for (let i = -12; i < 12; i++) {
      const speed = (target + i / 100) / MPH, mph = speed * MPH;
      const run = createRun(ch);
      let out;
      for (const a of [-1, 1]) {
        const car = { x: ch.gate.x + fx * a, z: ch.gate.z + fz * a, speed, personBumps: 0 };
        out = run.step({ t: 1 + a / speed, dt: 2 / speed, car });
      }
      assert.equal(out.status, 'done');
      const { medal, score, detail } = out.result;
      assert.equal(score, Math.round(mph * 10));
      assert.equal(medal, mph >= 110 ? 'gold' : mph >= 92 ? 'silver' : mph >= 70 ? 'bronze' : null);
      // Each sample lies less than one mph either side of an integer threshold.
      const whole = i < 0 ? target - 1 : target;
      assert.equal(detail, whole + ' mph through the gate', ch.id + ' at ' + mph);
      if ((parseFloat(detail) >= target) !== (mph >= target)) mismatches.push(mph);
    }
    assert.deepEqual(mismatches, []);
  });
}
