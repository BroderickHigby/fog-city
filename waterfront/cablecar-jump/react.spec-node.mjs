// LC_ALL=C node --test waterfront/cablecar-jump/react.spec-node.mjs
// The riders' reaction (react.mjs), the driver's lift (air-lift.mjs) and the cable car's roof (cable-car/index.js).
import assert from 'node:assert/strict';
import test from 'node:test';
import { flyover, stepReaction, restingReaction, reactionPose, REACT } from './react.mjs';
import { stepAirLift, restingLift, AIR_LIFT } from './air-lift.mjs';
import { bodyDims } from '../park-life/rig.mjs';

const car = { x: 0, y: 0.25, z: 0, tx: 0, tz: -1 }; // a cable car heading north, rail top 0.25 m

test('a car flying over the roof starts the reaction; one on the street or flying elsewhere does not', () => {
  // over the roof, coming down the street at 40 m/s
  const flying = { x: 0, y: 4.6, z: 30, vx: 0, vy: 1, vz: -40, grounded: false };
  const t = flyover(car, [flying]);
  assert.ok(t && t.eta > 0.5 && t.eta < 1.0, JSON.stringify(t));
  assert.ok(flyover(car, [{ ...flying, z: 0 }]).over);
  // on the street (grounded), however close
  assert.equal(flyover(car, [{ ...flying, y: 0.3, z: 6, vy: 0, grounded: true }]), null);
  // in the air but beside the car (a lane over, 6 m), or far ahead going away
  assert.equal(flyover(car, [{ ...flying, x: 6 }]), null);
  assert.equal(flyover(car, [{ ...flying, z: -20, vz: -40 }]), null);
  // in the air but low and falling: it lands short, nowhere near the roof
  assert.equal(flyover(car, [{ ...flying, y: 0.8, vy: -6, z: 12 }]), null);
});

test('look, then gasp as it comes over, then follow it, then rest; once per pass', () => {
  let st = restingReaction(), b = { x: 0, y: 4.6, z: 30, vx: 0, vy: 0, vz: -40, grounded: false };
  const seen = [];
  for (let i = 0; i < 6 * 60; i++) {
    const dt = 1 / 60;
    b = { ...b, z: b.z + b.vz * dt };
    st = stepReaction(st, flyover(car, [b]), dt);
    if (seen.at(-1) !== st.phase) seen.push(st.phase);
    if (st.phase === 'gasp' && st.t < dt * 1.5) assert.ok(b.z < 30 && b.z > -6, 'gasps as it comes over: ' + b.z.toFixed(1));
  }
  assert.deepEqual(seen, ['look', 'gasp', 'after', 'idle']);
  assert.equal(st.count, 1);
  assert.equal(st.w, 0);
});

test('the gasp pose: head up and round to the car, mouth open, the free hand up; the pole hand stays put', () => {
  const d = bodyDims({ height: 1.75 });
  const grip = [-0.3, 1.45, -0.05];
  const base = { hipY: d.hipY, handL: grip };
  const st = { phase: 'gasp', t: 0.4, w: 1 };
  const p = reactionPose(base, 'L', [3, 3.5, -1], st, 0.2, d);
  assert.deepEqual(p.handL, grip);
  assert.ok(p.hNod < -0.3, 'looks up: ' + p.hNod);
  assert.ok(p.hTurn > 0.3, 'turns to the car: ' + p.hTurn);
  assert.ok(p.mouth > 0.8 && p.hipY < d.hipY - 0.03);
  assert.ok(p.handR.c[1] > 0.2, 'free hand up');
  assert.equal(reactionPose(base, 'L', [3, 3.5, -1], restingReaction(), 0.2, d), base);
  assert.ok(REACT.gaspEta > 0);
});

test('the driver lifts 10 to 20 cm in big air and settles on landing; a short hop lifts nothing', () => {
  const fly = (air, after = 1.2) => {
    let s = restingLift(), top = 0, low = 0;
    for (let i = 0; i < 60; i++) s = stepAirLift(s, true, 1 / 60);
    for (let i = 0; i < air * 60; i++) { s = stepAirLift(s, false, 1 / 60); top = Math.max(top, s.y); }
    for (let i = 0; i < after * 60; i++) { s = stepAirLift(s, true, 1 / 60); low = Math.min(low, s.y); }
    return { top, low, end: s.y };
  };
  const big = fly(1.7), hop = fly(0.12), mid = fly(0.6);
  assert.ok(big.top >= 0.10 && big.top <= 0.20, 'big air: ' + big.top.toFixed(3));
  assert.ok(big.low < -0.02 && big.low > -0.08, 'seat squashed on landing: ' + big.low.toFixed(3));
  assert.ok(Math.abs(big.end) < 0.01, 'settled: ' + big.end.toFixed(4));
  assert.ok(hop.top < 0.005, 'a hop: ' + hop.top.toFixed(4));
  assert.ok(mid.top > 0.02 && mid.top < big.top);
  // a long frame (0.16 s) is stable
  let s = restingLift();
  for (let i = 0; i < 20; i++) s = stepAirLift(s, false, 0.16);
  assert.ok(Math.abs(s.y - AIR_LIFT.rise) < 0.01);
});
