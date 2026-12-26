// LC_ALL=C node --test waterfront/flight.spec-node.mjs
// Jumps (flight.mjs) and the player's rollover (rollover.mjs), through the game's own step and drawing math.
// (owner, 2026-12-24: "It looks like I'm going through some of the asphalt"; "it shouldn't land perfectly straight")
import assert from 'node:assert/strict';
import test from 'node:test';
import { createRig, startAt, profileWorld, DT, HZ } from './physics-eval/rig.mjs';
import { createDrawn } from './physics-eval/sink.mjs';
import { makeCar } from '../src/sim/car.ts';
import { crooked, FLIGHT } from './flight.mjs';

const deg = (a) => a * 180 / Math.PI;
/** A 15% ramp 6 m high with a drop to a flat, or to a street that falls away on the far side. */
const flat = profileWorld((z) => (z > -20 ? 0 : z > -60 ? .15 * (-20 - z) : 0), { cell: .5, from: -320 });
const hill = profileWorld((z) => (z > -20 ? 0 : z > -60 ? .15 * (-20 - z) : Math.max(0, 6 + .17 * (z + 60))), { cell: .5, from: -320 });

function jump(world, { v = 30, setup = 'street', steer = 0, seconds = 7 } = {}) {
  const rig = createRig({ setup, world, car: startAt(v) }), draw = createDrawn(world);
  const out = { sunk: 0, landings: [], tumbled: false, before: [] };
  let air = 0, first = null;
  for (let i = 0; i < seconds * HZ; i++) {
    const before = rig.car, s0 = rig.suspension;
    rig.step({ throttle: .3, steer: before.z > -58 && before.z < -45 ? steer : 0 });
    const car = rig.car;
    if (rig.suspension.tumble) { out.tumbled = true; break; }
    const d = draw(before, car, s0, rig.suspension);
    out.sunk = Math.max(out.sunk, -Math.min(...d.wheels, ...d.floor));
    if (!car.grounded) { first ??= car; air++; }
    else if (first) {
      if (air > 12) out.landings.push({ air: air * DT, bank: deg(before.roll - car.roll), nose: deg(before.pitch - car.pitch), slide: deg(Math.atan2(car.lateral, car.speed)), far: Math.hypot(car.x - first.x, car.z - first.z) });
      first = null; air = 0;
    }
    out.end = car; out.offset = rig.suspension.offset;
  }
  return out;
}

test('a jump never draws the wheels or the floor more than 4 cm into the road, on the flat or on a falling street, for the player and a rival', () => {
  for (const world of [flat, hill]) for (const setup of ['street', 'race', 'rival']) for (const v of [18, 30, 45]) {
    const r = jump(world, { v, setup });
    assert.ok(r.landings.length >= 1 || v < 20, `${setup} ${v} m/s flew`);
    assert.ok(r.sunk < .04, `${setup} at ${v} m/s: ${(r.sunk * 100).toFixed(1)} cm`);
    assert.equal(r.tumbled, false);
  }
});

test('the player lands a little crooked, one corner first, and drives on; a rival lands straight', () => {
  for (const v of [24, 30, 38, 46]) {
    const r = jump(flat, { v }), [l] = r.landings;
    assert.ok(Math.abs(l.bank) > 2 && Math.abs(l.bank) < 8, `${v} m/s: banked ${l.bank.toFixed(1)} degrees`);
    assert.ok(Math.abs(l.slide) > .8 && Math.abs(l.slide) < 7, `${v} m/s: sliding ${l.slide.toFixed(1)} degrees`);
    assert.ok(Math.abs(r.end.lateral) < 1 && r.end.speed > v * .7, 'drives on: ' + r.end.speed.toFixed(1));
  }
  const [rival] = jump(flat, { v: 30, setup: 'rival' }).landings;
  assert.ok(Math.abs(rival.bank) < 1 && Math.abs(rival.slide) < 1);
});

test('the player\'s car falls a little faster than a rival\'s, never slower, and a car that slides off the lip never lands far sideways', () => {
  const mine = jump(flat, { v: 30 }).landings[0], his = jump(flat, { v: 30, setup: 'rival' }).landings[0];
  assert.ok(mine.air <= his.air && mine.air > his.air * .9, `${mine.air.toFixed(2)} s and ${his.air.toFixed(2)} s`);
  for (const steer of [-1, 1]) for (const l of jump(flat, { v: 34, steer }).landings) assert.ok(Math.abs(l.slide) < 9, l.slide.toFixed(1) + ' degrees');
  const wild = crooked({ x: 1, z: 2, speed: 50, lateral: 20, yawRate: 2 }, 2);
  assert.ok(Math.abs(wild.slide) <= FLIGHT.slide + 1e-9);
});

test('the same jump twice is the same jump', () => {
  assert.deepEqual(jump(hill, { v: 37 }), jump(hill, { v: 37 }));
});

test('a car put down on a sloping street stands still from the first tick: its body moves less than 1 cm', () => {
  const side = profileWorld((z) => .08 * z, { cell: .5, from: -320 });
  for (const heading of [0, 1.2, -2.4]) for (const setup of ['street', 'race', 'rival']) {
    const z = -40, rig = createRig({ setup, world: side, car: { ...makeCar(0, z, heading, .08 * z), speed: 0 } });
    let most = 0;
    for (let i = 0; i < HZ * 2; i++) {
      rig.step({});
      const s = rig.suspension;
      // (after its first tick, how far the bumpers and the sides rise or fall)
      most = Math.max(most, Math.abs(s.offset) + Math.abs(2.1 * s.pitch), Math.abs(s.offset) + Math.abs(.82 * s.roll));
    }
    assert.ok(most < .01, `${setup}, heading ${heading}: ${(most * 100).toFixed(1)} cm`);
  }
});

test('a car that lands against a steep rise stays down: no second flight', () => {
  // (Fillmore St at Geary: a drop of 6 m, then up 4 m within 9 m, then flat)
  const at = [[-20, 0], [-38, -6], [-46, -5.2], [-55, -1.8], [-63, -.7]];
  const trench = profileWorld((z) => {
    if (z >= -20) return 0;
    for (let i = 1; i < at.length; i++) if (z >= at[i][0]) { const [a, b] = [at[i - 1], at[i]]; return a[1] + (b[1] - a[1]) * (a[0] - z) / (a[0] - b[0]); }
    return -.7;
  }, { cell: .5, from: -320 });
  for (const v of [24, 27, 30]) {
    const rig = createRig({ setup: 'street', world: trench, car: startAt(v) });
    let air = 0, first = 0, again = 0, top = -Infinity;
    for (let i = 0; i < 4 * HZ && rig.car.z > -300; i++) {
      rig.step({ throttle: .5 });
      if (rig.car.grounded === false) { air += DT; if (first) { again = Math.max(again, air); top = Math.max(top, rig.car.y); } } else { if (air > .3) first ||= air; air = 0; }
    }
    assert.ok(first > .3, `${v} m/s: it jumped (${first.toFixed(2)} s)`);
    assert.ok(again < .5 && top < 0, `${v} m/s: in the air again for ${again.toFixed(2)} s, up to ${top.toFixed(1)} m`);
  }
});
