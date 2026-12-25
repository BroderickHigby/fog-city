// The divers of the tower (EVALS.md 21 to 23).
import assert from 'node:assert/strict';
import test from 'node:test';
import { bodyDims } from '../park-life/rig.mjs';
import { EVERY, KINDS, TEAM, diver, flight, splash } from './dive.mjs';
import { TOWER } from './fittings.mjs';
import { POOLS } from './site.mjs';
import { heard } from './splash.js';

const bodies = Array.from({ length: TEAM }, (_, k) => bodyDims({ height: 1.58 + .04 * k, build: Math.sin(k) }));
const JOINTS = ['P', 'head', 'wrL', 'wrR', 'elL', 'elR', 'knL', 'knR', 'anL', 'anR'];
const place = (o, key) => {
  const c = Math.cos(o.heading), s = Math.sin(o.heading), v = o.joints[key];
  return [o.position[0] + v[0] * c - v[2] * s, o.position[1] + v[1], o.position[2] + v[0] * s + v[2] * c];
};
const apart = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));
const ROUND = TEAM * EVERY * KINDS.length;

test('somebody dives every 11 seconds, in at least three kinds, with a belly flop now and then', () => {
  assert.ok(EVERY >= 10 && EVERY <= 15);
  assert.ok(new Set(KINDS).size >= 4);
  const flops = KINDS.filter(k => k === 'flop').length / KINDS.length;
  assert.ok(flops > 0 && flops < .25);
  for (let t = 0; t < ROUND; t += .5) {
    const s = splash(t, k => bodies[k]);
    assert.ok(s.age >= 0 && s.age < EVERY + 1);
    const [x0, z0, x1, z1] = POOLS[0];
    assert.ok(s.x > x0 + 1 && s.x < x1 - 1 && s.z > z0 + 1 && s.z < z1 - 1);
  }
});

test('a dive falls as things fall, and hands meet the water first', () => {
  for (let n = 0; n < KINDS.length; n++) {
    const d = bodies[n % TEAM], f = flight(n, d);
    const hip = t => place(diver(n % TEAM, f.start + t, d), 'P')[1];
    const h = .05, mid = f.air / 2;
    assert.ok(Math.abs((hip(mid + h) - 2 * hip(mid) + hip(mid - h)) / h / h + 9.81) < .1, f.kind);
    const last = diver(n % TEAM, f.start + f.air - .001, d), low = Math.min(...JOINTS.map(k => place(last, k)[1]));
    if (['swan', 'jack', 'tuck'].includes(f.kind)) assert.ok(Math.abs(place(last, 'wrL')[1] - low) < .1 && place(last, 'anL')[1] > .9, f.kind);
    if (f.kind === 'flop') assert.ok(Math.abs(place(last, 'head')[1] - place(last, 'anL')[1]) < .35, 'flat on the belly');
  }
});

test('the round has no jump: water, ladder, platform and board follow each other', () => {
  const seen = new Set();
  for (let k = 0; k < TEAM; k++) {
    let before = null;
    for (let t = 0; t < ROUND; t += 1 / 30) {
      const o = diver(k, t, bodies[k]), now = JOINTS.map(j => place(o, j));
      seen.add(o.stage);
      const most = { air: 18, under: 13, poise: 8, swim: 8 }[o.stage] ?? 4;
      if (before) now.forEach((p, i) => assert.ok(apart(p, before[i]) * 30 < most, `${o.stage} ${JOINTS[i]} at ${t.toFixed(2)}: ${(apart(p, before[i]) * 30).toFixed(1)} m/s`));
      before = now;
    }
  }
  assert.deepEqual([...seen].sort(), ['air', 'board', 'ladder', 'poise', 'step', 'swim', 'under', 'wait', 'walk']);
});

test('divers keep clear of the posts and of each other', () => {
  const posts = [-1.5, 1.5].flatMap(x => [-1.1, 1.1].map(z => [TOWER.x + x, TOWER.z + z]));
  for (let t = 0; t < ROUND; t += .1) {
    const hips = bodies.map((d, k) => place(diver(k, t, d), 'P'));
    hips.forEach((a, k) => {
      for (const [x, z] of posts) assert.ok(Math.hypot(a[0] - x, a[2] - z) > .4, `post at ${t.toFixed(1)}, diver ${k}`);
      for (const b of hips.slice(0, k)) assert.ok(Math.abs(a[1] - b[1]) > 1.4 || Math.hypot(a[0] - b[0], a[2] - b[2]) > .8, `two divers at ${t.toFixed(1)}`);
      const [x0, z0, x1, z1] = POOLS[0];
      assert.ok(a[0] > x0 + .4 && a[0] < x1 && a[2] > z0 + .3 && a[2] < z1);
    });
  }
});

test('a splash is louder close by, from its own side, and a belly flop is louder still', () => {
  const camera = (x, z) => ({ position: { x, z }, matrixWorld: { elements: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] } });
  const at = { x: 0, z: 0, size: 1.1 };
  const close = heard(at, camera(-8, 0)), far = heard(at, camera(40, 0));
  assert.ok(close.level > 2 * far.level);
  assert.ok(close.pan > 0 && far.pan < 0);
  assert.ok(heard({ ...at, size: 2 }, camera(-8, 0)).level > close.level);
  assert.equal(heard(at, camera(200, 0)), null);
});
