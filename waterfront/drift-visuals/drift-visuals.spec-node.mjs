import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SKID, markAlpha, markStrength, markWidth, createSkids, layMarks } from './skid-marks.mjs';
import { DRIFT_CAMERA, createDriftCamera, stepDriftCamera } from './camera.mjs';
import { squealCents } from './squeal.mjs';
import { windAt, smokeHardness, TYRE_SMOKE, createSmoke, emitTyres, stepSmoke } from '../race/tyre-smoke.mjs';
import { lampGrid, lampLight, SMOKE_VIEW } from '../race/tyre-smoke-view.js';
import { lampPlan } from '../night-lights/plan.mjs';

const drive = (sk, key, n, { slip = .49, speed = 22, surface = null, level = 2, ground = null, wet = 0, dt = 1 / 60, t0 = 0 } = {}) => {
  const out = [];
  let x = 0, z = 0, now = t0;
  const heading = Math.PI / 2; // east
  const lateral = -Math.tan(slip) * speed;
  for (let i = 0; i < n; i++) {
    out.push(...layMarks(sk, key, { x, z, y: 0, heading, speed, lateral }, { drifting: true, level, wet, now, ground, surface }));
    x += speed * dt; now += dt;
  }
  return out;
};

test('a mark keeps its strength 6 s, then fades out by 60 s, monotone', () => {
  assert.equal(markAlpha(0, .8), .8);
  assert.equal(markAlpha(SKID.hold, .8), .8);
  assert.ok(markAlpha(30, 1) > .2 && markAlpha(30, 1) < .8);
  assert.ok(markAlpha(55, 1) < .05);
  assert.equal(markAlpha(SKID.life, 1), 0);
  assert.equal(markAlpha(120, 1), 0);
  assert.equal(markAlpha(-1, 1), 0);
  let last = 1;
  for (let a = 0; a <= 61; a += .5) { const v = markAlpha(a, 1); assert.ok(v <= last + 1e-12); last = v; }
  assert.equal(SKID.life, 60);
});

test('the ring holds a full minute of a two-wheel drift at 25 m/s', () => {
  // (rear marks every SKID.min m at least: 2 wheels x 25 m/s / 0.6 m = 83 a second at most)
  assert.ok(SKID.count >= 60 * 2 * 25 / SKID.min * .7, 'a minute of steady drifting (with the line breaks between drifts)');
});

test('a harder slide marks darker and wider; fronts only at full lock; wet marks are faint', () => {
  const soft = markStrength({ slip: .2, speed: 20 }), hard = markStrength({ slip: .6, speed: 20 });
  assert.ok(hard > soft + .3, `${hard} vs ${soft}`);
  assert.ok(markStrength({ slip: .5, speed: 8 }) < markStrength({ slip: .5, speed: 20 }));
  assert.ok(markStrength({ slip: .4, speed: 20, level: 3 }) > markStrength({ slip: .4, speed: 20, level: 0 }));
  assert.equal(markStrength({ slip: .3, speed: 20, front: true }), 0);
  assert.ok(markStrength({ slip: .6, speed: 20, front: true }) < .5 * markStrength({ slip: .6, speed: 20 }));
  assert.ok(markStrength({ slip: .5, speed: 20, wet: 1 }) < .5 * markStrength({ slip: .5, speed: 20 }));
  assert.ok(markWidth(.6) > markWidth(.1));
});

test('a held drift lays two dark rear lines with no gaps; none on grass', () => {
  const sk = createSkids();
  const road = drive(sk, 'p', 120);
  assert.ok(road.length > 60, `${road.length} marks in 2 s`);
  for (const m of road) { assert.ok(m.len >= SKID.min && m.len <= SKID.max + SKID.overlap + .05); assert.ok(m.strength > .25); assert.equal(m.born >= 0, true); }
  assert.ok(Math.max(...road.map((m) => m.strength)) > .85, 'the rears are dark');
  // (a grass verge from x 10 to 25: nothing laid on it, and no mark bridges it)
  const sk2 = createSkids();
  const grass = (x) => (x > 10 && x < 25 ? 'meadow' : 'pavement');
  const marks = drive(sk2, 'p', 120, { surface: (x) => grass(x) });
  assert.ok(marks.length > 20);
  for (const m of marks) {
    const x0 = m.x - m.ax * m.len / 2, x1 = m.x + m.ax * m.len / 2;
    assert.ok(x1 <= 10.2 || x0 >= 24.8, `mark from ${x0.toFixed(2)} to ${x1.toFixed(2)} lies on the grass`);
  }
  assert.ok(sk2.refused > 0);
});

test('a mark lies along the road slope (a 15 % hill), not flat through it', () => {
  const sk = createSkids();
  const marks = drive(sk, 'p', 60, { ground: (x) => .15 * x });
  for (const m of marks) { assert.ok(Math.abs(m.ay / Math.hypot(m.ax, m.az) - .15) < 1e-6); assert.ok(Math.abs(m.y - (.15 * m.x + SKID.lift)) < .05); }
});

test('no drift, no marks; a lift starts the line afresh', () => {
  const sk = createSkids();
  drive(sk, 'p', 30);
  assert.equal(layMarks(sk, 'p', { x: 50, z: 0, heading: 0, speed: 20, lateral: 0 }, { drifting: false }).length, 0);
  // (back to drifting 40 m on: no mark across the gap)
  const next = layMarks(sk, 'p', { x: 90, z: 0, heading: Math.PI / 2, speed: 20, lateral: -10 }, { drifting: true, now: 3 });
  assert.equal(next.length, 0);
});

test('a long drift opens the FOV and swings the camera after the velocity; both settle after it', () => {
  const s = createDriftCamera();
  let r = { fov: 0, swing: 0 };
  for (let i = 0; i < 18; i++) r = stepDriftCamera(s, { drifting: true, slipSign: -1, dt: 1 / 30 });
  assert.ok(r.fov < .5, 'nothing in the first 0.6 s');
  for (let i = 0; i < 90; i++) r = stepDriftCamera(s, { drifting: true, slipSign: -1, dt: 1 / 30 });
  assert.ok(r.fov > DRIFT_CAMERA.fov * .8 && r.fov <= DRIFT_CAMERA.fov + 1e-9, `fov ${r.fov}`);
  assert.ok(r.swing < 0 && Math.abs(r.swing) <= DRIFT_CAMERA.swing + 1e-9);
  for (let i = 0; i < 90; i++) r = stepDriftCamera(s, { drifting: false, dt: 1 / 30 });
  assert.ok(r.fov < .05 && Math.abs(r.swing) < .002);
  const q = createDriftCamera();
  for (let i = 0; i < 120; i++) r = stepDriftCamera(q, { drifting: true, slipSign: 1, dt: 1 / 30, reduced: true });
  assert.equal(r.swing, 0);
  assert.ok(r.fov <= DRIFT_CAMERA.fov / 2 + 1e-9);
});

test('the squeal: high and thin at the edge of grip, lower in a full slide, none at rest (no sound is played)', () => {
  assert.equal(squealCents(0), 0);
  assert.ok(squealCents(.05) > 100);
  assert.ok(squealCents(1) < -150);
  let last = Infinity;
  for (let s = .05; s <= 1; s += .05) { const c = squealCents(s); assert.ok(c <= last); last = c; }
  assert.equal(squealCents(NaN), 0);
});

test('the smoke wind gusts and swings around the mean wind, and moves the smoke downwind', () => {
  const W = TYRE_SMOKE.smoke.wind, mean = Math.hypot(...W);
  let lo = Infinity, hi = 0, sx = 0, sz = 0;
  for (let t = 0; t < 120; t += .25) { const [x, z] = windAt(t, 10, -40); const v = Math.hypot(x, z); lo = Math.min(lo, v); hi = Math.max(hi, v); sx += x; sz += z; }
  assert.ok(hi > mean * 1.25 && lo < mean * .8, `${lo} to ${hi}`);
  assert.ok(sx > 0 && (sx * W[0] + sz * W[1]) > 0, 'mean way kept');
  assert.notDeepEqual(windAt(5, 0, 0), windAt(5, 300, 0));
  // (a puff left alone drifts downwind)
  const sim = createSmoke(3);
  emitTyres(sim, 'p', { x: 0, z: 0, heading: 0, speed: 20, lateral: 9 }, { smoking: true, dt: 1 / 30 });
  emitTyres(sim, 'p', { x: 0, z: -.7, heading: 0, speed: 20, lateral: 9 }, { smoking: true, dt: 1 / 30 });
  const p = sim.list[0];
  for (const q of sim.list) { q.vx = 0; q.vz = 0; q.life = 99; }
  const x0 = p.x;
  for (let i = 0; i < 60; i++) stepSmoke(sim, 1 / 30);
  assert.ok(p.x > x0 + .1);
});

test('a hard slide smokes more and wider than a held drift', () => {
  assert.equal(smokeHardness({ speed: 20, lateral: Math.tan(.4) * 20 }), 0);
  assert.ok(smokeHardness({ speed: 20, lateral: Math.tan(.68) * 20 }) > .8);
  assert.ok(smokeHardness({ speed: 20, lateral: Math.tan(.4) * 20 }, 3) > 0);
  const count = (slip) => {
    const sim = createSmoke(5);
    for (let i = 0; i < 40; i++) emitTyres(sim, 'player', { x: 0, z: -i * .7, heading: 0, speed: 20, lateral: Math.tan(slip) * 20 }, { smoking: true, dt: 1 / 30 });
    return sim.list.filter((q) => q.kind === 'smoke' && q.s1 > 0).length;
  };
  assert.ok(count(.68) > count(.45) * 1.15);
});

test('street lamps light the smoke under them and not between far lamps', () => {
  const grid = new Map([['0,0', [[5, 7.5, 5]]]]);
  const under = lampLight(grid, 5, 1, 5), beside = lampLight(grid, 10, 1, 5), far = lampLight(grid, 5 + SMOKE_VIEW.lamps.cut, 1, 5);
  assert.ok(under > beside && beside > 0, `${under} ${beside}`);
  assert.equal(far, 0);
  assert.equal(lampLight(new Map(), 0, 0, 0), 0);
});

test('the smoke finds every lamp of the city in its square, though a square is made only when smoke comes near', () => {
  const roads = JSON.parse(readFileSync(new URL('../../public/tiles/sf/roads.json', import.meta.url), 'utf8')), lamps = lampPlan(roads);
  const C = SMOKE_VIEW.lamps.cell, key = (x, z) => Math.floor(x / C) + ',' + Math.floor(z / C), squares = new Map(), grid = lampGrid(roads);
  for (const { x, y, z } of lamps) squares.set(key(x, z), [...squares.get(key(x, z)) ?? [], [x, y + 7.5, z]]);
  assert.ok(lamps.length > 40000 && grid.size === lamps.length, `${lamps.length} ${grid.size}`);
  for (const [at, own] of squares) assert.deepEqual(grid.get(at), own, at);
  assert.deepEqual(grid.get('4000,4000'), []);
  for (const { x, y, z } of lamps.filter((_, n) => n % 500 === 0)) assert.equal(lampLight(grid, x + 2, y + 1, z - 3), lampLight(squares, x + 2, y + 1, z - 3));
  assert.equal(lampGrid(null).size, 0);
});
