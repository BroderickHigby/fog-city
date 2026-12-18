// LC_ALL=C node --test waterfront/race/tyre-smoke.spec-node.mjs
// Tyre smoke as real drifting cars make it (drive notes 2026-11-29, third pass): two thin dense streams
// from just behind the rear tyres, made in the world (the car drives away from them), trailing back along
// its path, swelling fast and thinning, 1.5 to 3 s; density from the slip angle and the wheel speed; the
// fronts only in a hard slide; spray on a wet road.
import assert from 'node:assert/strict';
import test from 'node:test';
import { Scene } from 'three';
import { createSmokeView } from './tyre-smoke-view.js';
import { TYRE_SMOKE, WHEELS, createSmoke, emitTyres, stepSmoke, look, smokeDensity } from './tyre-smoke.mjs';

const DT = 1 / 30;
/** A car drifting north (-z) at `speed` forward and `lateral` sideways for `seconds`, its heading 0. */
function drift({ speed = 16, lateral = -8, seconds = 2, wet = 0, smoking = true } = {}) {
  const sim = createSmoke(7);
  let car = { x: 0, y: 0, z: 0, heading: 0, speed, lateral };
  const made = [];
  for (let t = 0; t < seconds; t += DT) {
    const before = sim.list.length;
    car = { ...car, z: car.z - speed * DT };
    emitTyres(sim, 'player', car, { smoking, wet, ground: () => 0, dt: DT });
    for (const p of sim.list.slice(before)) made.push({ p: { ...p }, car: { ...car } });
    stepSmoke(sim, DT);
  }
  return { sim, car, made };
}

test('two thin streams start just behind the rear tyres, and nothing starts ahead of the rear axle', () => {
  const { made } = drift();
  assert.ok(made.length > 40);
  for (const { p, car } of made) {
    const along = (p.x - car.x) * Math.sin(car.heading) + (p.z - car.z) * -Math.cos(car.heading);
    const side = (p.x - car.x) * Math.cos(car.heading) + (p.z - car.z) * Math.sin(car.heading);
    assert.ok(along < -WHEELS.rear + .1, 'behind the rear axle: ' + along.toFixed(2));
    assert.ok(Math.abs(Math.abs(side) - WHEELS.track) < .5, 'at a rear tyre: ' + side.toFixed(2));
    assert.equal(p.kind, 'smoke');
    // (small at birth: under 0.85 m (smoke-2: 0.55 to 0.8, so the two rear streams join in about 0.3 s), and low on the road)
    const birth = look({ ...p, age: 0 });
    assert.ok(birth.size < .85 && birth.mid < .35, 'size ' + birth.size.toFixed(2));
  }
});

test('the smoke stays where it was made and trails back along the path, never round the car', () => {
  const { sim, car } = drift({ seconds: 2.5 });
  // (every particle lies behind the car, along the way it came: here south of it, near its line)
  for (const p of sim.list) {
    assert.ok(p.z > car.z + 1, 'behind: ' + (p.z - car.z).toFixed(1));
    assert.ok(Math.abs(p.x - car.x) < 4, 'near the path: ' + (p.x - car.x).toFixed(1));
  }
  // (the oldest are the farthest back: 30 m and more after 2.5 s at 16 m/s)
  const far = Math.max(...sim.list.map((p) => p.z - car.z));
  assert.ok(far > 25, 'trail ' + far.toFixed(1) + ' m');
});

test('a particle swells fast early and thins as it widens; it lives 1.5 to 3 s', () => {
  const p = { kind: 'smoke', y: 0, age: 0, life: 2.4, s0: .4, s1: 3.2, tau: .45, a0: .58, aspect: 1.8 };
  const at = (t) => look({ ...p, age: t });
  assert.ok(at(.5).size - p.s0 > .6 * (p.s1 - p.s0), 'most of the swell in half a second');
  assert.ok(at(1.5).size - at(.5).size < at(.5).size - at(0).size);
  assert.ok(at(.1).alpha > at(.6).alpha && at(.6).alpha > at(1.4).alpha && at(2.39).alpha < .02);
  assert.ok(at(1).width > at(1).size, 'wider than tall');
  const { made } = drift({ seconds: 2 });
  for (const { p: q } of made) assert.ok(q.life >= TYRE_SMOKE.smoke.life[0] * .75 - 1e-9 && q.life <= TYRE_SMOKE.smoke.life[1] + 1e-9);
});

test('density follows the slip angle and the wheel speed; the fronts smoke only in a hard slide', () => {
  assert.equal(smokeDensity({ speed: 20, lateral: 0 }), 0);
  assert.ok(smokeDensity({ speed: 20, lateral: -10 }) > smokeDensity({ speed: 20, lateral: -3 }));
  assert.ok(smokeDensity({ speed: 22, lateral: -9 }) > smokeDensity({ speed: 8, lateral: -3.3 }));
  const mild = drift({ speed: 18, lateral: -6 }).made, hard = drift({ speed: 14, lateral: -12 }).made;
  const fronts = (list) => list.filter(({ p, car }) => (p.z - car.z) * -1 > 0).length;
  assert.equal(fronts(mild), 0);
  assert.ok(fronts(hard) > 0, 'the fronts in a hard slide');
  assert.equal(drift({ smoking: false }).made.length, 0, 'no smoke without a drift on a dry road');
});

test('on a wet road it is mostly spray: lower, thinner and shorter than the smoke', () => {
  const dry = drift({ seconds: 1.5 }).made.map((m) => m.p), wet = drift({ seconds: 1.5, wet: 1 }).made.map((m) => m.p);
  const spray = wet.filter((p) => p.kind === 'spray'), smoke = wet.filter((p) => p.kind === 'smoke');
  assert.ok(spray.length > smoke.length * 2, spray.length + ' spray, ' + smoke.length + ' smoke');
  assert.ok(smoke.length < dry.length * .5);
  const mean = (list, f) => list.reduce((a, p) => a + f(p), 0) / list.length;
  assert.ok(mean(spray, (p) => p.life) < mean(dry, (p) => p.life));
  assert.ok(mean(spray, (p) => p.a0) < mean(dry, (p) => p.a0));
  assert.ok(mean(spray, (p) => p.s1) < mean(dry, (p) => p.s1));
  // (straight on at speed, no drift: spray only, off the rear tyres)
  const plain = drift({ seconds: 1, wet: 1, lateral: 0, speed: 22, smoking: false }).made;
  assert.ok(plain.length > 0 && plain.every(({ p }) => p.kind === 'spray'));
});

test('unpooled asphalt and airborne wheels throw no race spray; drifting still produces tyre smoke', () => {
  const pose = { x: 0, y: 2, z: 0, heading: 0, speed: 20, lateral: 0, grounded: true };
  const effects = (car, puddleAt, smoking = false) => {
    const sim = createSmoke(11);
    for (let i = 0; i < 30; i++) emitTyres(sim, 'player', car, { wet: 0.6, puddleAt, dt: DT, smoking });
    return sim.list;
  };
  assert.equal(effects(pose, () => 0).length, 0);
  assert.equal(effects({ ...pose, grounded: false, lateral: 8 }, () => 1, true).length, 0);
  const spray = effects(pose, x => x > 0 ? 1 : 0);
  assert(spray.length > 0 && spray.every(p => p.kind === 'spray' && p.x > 0));
  const smoke = effects({ ...pose, lateral: 8 }, () => 0, true);
  assert(smoke.length > 0 && smoke.every(p => p.kind === 'smoke'));
});

test('the clear-day grid needs no lamp plan, even with smoke, and dusk prepares it once', () => {
  let lit = 0, reads = 0;
  const roads = {
    nodes: [{ id:'a', y:0 }, { id:'b', y:0 }],
    get edges() {
      reads++;
      return [{id:'street', kind:'arterial', widthM:10, a:'a', b:'b', points:[[0,0],[0,-60]]}];
    },
  };
  const view = createSmokeView(new Scene(), null, { roads, night: () => lit });
  const { sim, car } = drift();
  view.update(sim, car);
  assert.equal(reads, 0);
  assert.equal(view.info().lamps, 0);
  assert.equal(view.info().lampShare, 0);
  lit = 1;
  view.update(sim, car);
  const first = reads;
  assert.ok(first > 0 && view.info().lamps > 0);
  assert.ok(view.own.geometry.attributes.fcGlow.array.some(v => v > 0));
  lit = 0;
  view.update(sim, car);
  assert.equal(view.info().lampShare, 0);
  lit = 1;
  view.update(sim, car);
  assert.equal(reads, first);
});
