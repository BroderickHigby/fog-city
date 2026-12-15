import test from 'node:test';
import assert from 'node:assert/strict';
import { SKID, markAlpha, markStrength, markWidth, createSkids, layMarks, demoDrift } from './skid-marks.mjs';
import { DRIFT_CAMERA, createDriftCamera, stepDriftCamera } from './camera.mjs';
import { squealCents } from './squeal.mjs';
import { windAt, smokeHardness, TYRE_SMOKE, createSmoke, emitTyres, stepSmoke } from '../race/tyre-smoke.mjs';
import { lampLight, SMOKE_VIEW } from '../race/tyre-smoke-view.js';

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
  // (past a line's first SKID.onset m, where it darkens in: x from 0, 22 m/s)
  for (const m of road) { assert.ok(m.len >= SKID.min && m.len <= SKID.max + SKID.overlap + .05); assert.ok(m.strength > (m.x > SKID.onset + 1 ? .25 : .1)); assert.equal(m.born >= 0, true); }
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

// (vehicle-effects, 2026-12-15) The joints: each mark's ends fade in its optical depth over SKID.overlap, the
// length by which it overlaps the next mark, so two marks that meet add up to the darkness of one.
/** The alpha the shader draws at `d` m from a mark's nearer end (skid-marks-view.js, the same formula). */
const endAlpha = (a, d) => { const t = Math.min(1, Math.max(0, d / SKID.overlap)), w = t * t * (3 - 2 * t); return 1 - Math.pow(Math.max(1 - a, 1e-4), w); };

test('consecutive marks overlap by SKID.overlap and their joint is as dark as the mark: no seam, no gap', () => {
  const sk = createSkids();
  // (under SKID.strength.frontSlip only the rears mark: z < 0 is the left rear wheel's line)
  const marks = drive(sk, 'p', 90, { slip: .4 }).filter((m) => m.z < 0);
  marks.sort((a, b) => a.x - b.x);
  for (let i = 1; i < marks.length; i++) {
    const a = marks[i - 1], b = marks[i];
    const overlap = (a.x + a.len / 2) - (b.x - b.len / 2);
    assert.ok(Math.abs(overlap - SKID.overlap) < 1e-6, `overlap ${overlap}`);
  }
  // (across the overlap: A's tail and B's head blend to the alpha of one mark, for any darkness)
  for (const a of [.1, .3, .5, .72, .9, .99]) {
    for (let x = 0; x <= SKID.overlap + 1e-9; x += SKID.overlap / 20) {
      const tail = endAlpha(a, SKID.overlap - x), head = endAlpha(a, x), both = 1 - (1 - tail) * (1 - head);
      assert.ok(Math.abs(both - a) < 1e-3, `a ${a} at ${x.toFixed(3)}: ${both}`);
    }
  }
  // (the plain overlap it replaces drew the joint up to 40 % darker than the mark)
  assert.ok(1 - (1 - .6) ** 2 > .6 * 1.39);
  assert.ok(SKID.overlap >= .1 && SKID.overlap * 2 < SKID.min, 'both fades fit in the shortest mark');
});

test('a fresh line darkens over its first metre and a half, then holds; a broken line starts afresh', () => {
  const sk = createSkids();
  const line = drive(sk, 'p', 60, { slip: .4 }).filter((m) => m.z < 0).sort((a, b) => a.x - b.x);
  assert.ok(line[0].strength < .6 * line.at(-1).strength, `${line[0].strength} vs ${line.at(-1).strength}`);
  const settled = line.filter((m) => m.x > SKID.onset + 1).map((m) => m.strength);
  assert.ok(Math.min(...settled) > .75 * Math.max(...settled), 'only the +-12 % patchiness past the onset');
  // (deterministic: the same drive lays the same marks)
  assert.deepEqual(drive(createSkids(), 'p', 60, { slip: .55 }), drive(createSkids(), 'p', 60, { slip: .55 }));
});

test('the skid review hook lays a left-hand drift only with ?perf and skidDemo, on a sloped road', () => {
  assert.deepEqual(demoDrift(''), []);
  assert.deepEqual(demoDrift('?skidDemo=0,3,0,0'), []);
  assert.deepEqual(demoDrift('?perf=1&skidDemo=0,3,nope,0'), []);
  const marks = demoDrift('?perf=1&skidDemo=10,3,20,0,.1,0');
  assert.ok(marks.length > 60, `${marks.length}`);
  for (const m of marks) assert.ok(Math.abs(m.y - (3 + .1 * (m.x - 10) + SKID.lift)) < .02);
  // (heading north, turning left: it ends up west of where it started)
  assert.ok(Math.min(...marks.map((m) => m.x)) < 0);
});
