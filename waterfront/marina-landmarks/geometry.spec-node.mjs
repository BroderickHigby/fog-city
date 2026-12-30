// The builder's quick shapes (ball, rod, cylinder cap, drape) give the corners of the plain way, number by number, and a
// builder with a triangle function of its own still gets every triangle through it.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { Builder, ringArea, triangulate } from './geometry.js';

/** The plain way: each corner a list of its own, three.js's own ball and vectors. */
class Plain extends Builder {
  ball(x, y, z, r, col, sy = 1, detail = 1) {
    const p = new T.IcosahedronGeometry(r, detail).attributes.position, v = (k) => [x + p.getX(k), y + p.getY(k) * sy, z + p.getZ(k)];
    for (let i = 0; i < p.count; i += 3) this.tri(v(i), v(i + 1), v(i + 2), col);
  }
  rod(a, b, r, col, sides = 6) {
    const d = new T.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), len = d.length();
    if (len < 1e-6) return;
    d.divideScalar(len);
    const u = new T.Vector3().crossVectors(d, Math.abs(d.y) < 0.9 ? new T.Vector3(0, 1, 0) : new T.Vector3(1, 0, 0)).normalize(), v = new T.Vector3().crossVectors(d, u);
    const ring = (p) => Array.from({ length: sides }, (_, i) => {
      const t = (i / sides) * Math.PI * 2, cu = Math.cos(t) * r, sv = Math.sin(t) * r;
      return [p[0] + u.x * cu + v.x * sv, p[1] + u.y * cu + v.y * sv, p[2] + u.z * cu + v.z * sv];
    });
    const ra = ring(a), rb = ring(b);
    for (let i = 0; i < sides; i++) { const j = (i + 1) % sides; this.quad(ra[i], ra[j], rb[j], rb[i], col); }
  }
  cylinder(x, y0, z, r, h, col, sides = 8, cap = true) {
    this.rod([x, y0, z], [x, y0 + h, z], r, col, sides);
    if (!cap) return;
    const top = Array.from({ length: sides }, (_, i) => { const t = (i / sides) * Math.PI * 2; return [x + Math.cos(t) * r, y0 + h, z + Math.sin(t) * r]; });
    for (let i = 1; i < sides - 1; i++) this.tri(top[0], top[i + 1], top[i], col);
  }
  drape(ring, ground, lift, col, step = 3, holes = []) {
    const r = ringArea(ring) > 0 ? ring : [...ring].reverse(), hs = holes.map((h) => (ringArea(h) > 0 ? [...h].reverse() : h));
    const half = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]), h = (p) => [p[0], ground(p[0], p[1]) + lift, p[1]];
    const split = (a, b, c, depth) => {
      const ab = far(a, b), bc = far(b, c), ca = far(c, a), m = Math.max(ab, bc, ca);
      if (m <= step || depth > 14) return this.tri(h(a), h(b), h(c), col);
      const p = m === ab ? half(a, b) : m === bc ? half(b, c) : half(c, a);
      if (m === ab) { split(a, p, c, depth + 1); split(p, b, c, depth + 1); } else if (m === bc) { split(a, b, p, depth + 1); split(a, p, c, depth + 1); } else { split(a, b, p, depth + 1); split(p, b, c, depth + 1); }
    };
    for (const [a, b, c] of triangulate(r, hs)) split(a, b, c, 0);
  }
}
/** A builder that notes each triangle it is given (as the builders with texture places do). */
const noting = (Kind) => class extends Kind { seen = []; tri(...given) { this.seen.push(given); super.tri(...given); } };

let seed = 7;
const rnd = (lo, hi) => { seed = (seed * 16807) % 2147483647; return lo + (seed / 2147483647) * (hi - lo); };
const spot = () => [rnd(-7000, 7000), rnd(-3, 120), rnd(-3000, 9000)], tint = () => [rnd(0, 1), rnd(0, 1), rnd(0, 1)];
const ground = (x, z) => Math.sin(x * .031) * 4 + Math.cos(z * .017) * 6;

function shapes(kits) {
  const all = (name, ...given) => kits.forEach((k) => k[name](...given));
  for (const detail of [0, 1, 2]) for (let i = 0; i < 40; i++) all('ball', ...spot(), rnd(.02, 6), tint(), rnd(.2, 1.6), detail);
  for (const sides of [3, 4, 5, 6, 8, 12, 65]) for (let i = 0; i < 40; i++) {
    const a = spot(), [ex, ey, ez] = [[0, 1, 0], [1, 0, 0], [0, 0, -1], [rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)], [0, 0, 0]][i % 5], len = rnd(.05, 40);
    all('rod', a, [a[0] + ex * len, a[1] + ey * len, a[2] + ez * len], rnd(.005, 1), tint(), sides);
    all('cylinder', ...a, rnd(.01, 2), rnd(-2, 9), tint(), sides, i % 3 > 0);
  }
  for (let i = 0; i < 24; i++) {
    const [x, , z] = spot(), n = 3 + i % 5, size = rnd(2, 60), turn = i % 2 ? 1 : -1, round = (r) => Array.from({ length: n }, (_, k) => [x + Math.cos(turn * k / n * 6.283) * r, z + Math.sin(turn * k / n * 6.283) * r * .7]);
    all('drape', round(size), ground, .04, tint(), rnd(1, 9), i % 4 ? [] : [round(size * .3)]);
  }
}

test('the quick shapes have the corners and colors of the plain way, number by number', () => {
  const quick = new Builder(), plain = new Plain();
  shapes([quick, plain]);
  assert.ok(plain.p.length > 300000, 'the shapes are there');
  assert.equal(quick.p.length, plain.p.length);
  assert.equal(quick.p.findIndex((v, i) => !Object.is(v, plain.p[i])), -1);
  assert.equal(quick.c.length, plain.c.length);
  assert.equal(quick.c.findIndex((v, i) => !Object.is(v, plain.c[i])), -1);
});

test('a builder with a triangle function of its own gets every triangle through it, in the same order', () => {
  const quick = new (noting(Builder))(), plain = new (noting(Plain))();
  shapes([quick, plain]);
  assert.equal(quick.seen.length, quick.triangles);
  assert.deepEqual(quick.seen, plain.seen);
  assert.deepEqual(quick.p, plain.p);
});

test('a function put on one builder later counts too', () => {
  const kit = new Builder(), given = [], tri = kit.tri.bind(kit);
  kit.tri = (...t) => { given.push(t); tri(...t); };
  kit.rod([0, 0, 0], [0, 2, 0], .1, [1, 1, 1], 5); kit.ball(0, 3, 0, 1, [1, 0, 0]);
  assert.equal(given.length, kit.triangles);
});
