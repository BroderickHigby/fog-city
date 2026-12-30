import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadRaceCity } from '../race/field-table.mjs';
import { CELL, lawnLattice } from './lawn-lattice.mjs';
import coastal from './surfaces.json' with { type: 'json' };
import meadow from './fort-mason/surfaces.json' with { type: 'json' };
import upper from './fort-mason/upper-surfaces.json' with { type: 'json' };

const all = (steps) => { for (;;) { const { value, done } = steps.next(); if (done) return value; } };
/** How far the lawn stands over the ground, at most, looked at on every metre or so of its triangles: [m, x, z]. */
function over({ points, heights, indices }, ground) {
  let top = [0];
  for (let i = 0; i < indices.length; i += 3) {
    const t = indices.slice(i, i + 3), P = t.map(j => points[j]), long = Math.abs(P[0][0] - P[1][0]) + Math.abs(P[1][0] - P[2][0]) > 6 ? 8 : 2;
    for (let u = 0; u <= long; u++) for (let v = 0; u + v <= long; v++) {
      const w = [1 - (u + v) / long, u / long, v / long], sum = f => w[0] * f(0) + w[1] * f(1) + w[2] * f(2);
      const x = sum(j => P[j][0]), z = sum(j => P[j][1]), h = sum(j => heights[t[j]]) - ground(x, z);
      if (h > top[0]) top = [h, Math.round(x), Math.round(z)];
    }
  }
  return top;
}

test('flat ground and an even slope keep their squares of 10 m', () => {
  const lawn = all(lawnLattice([0, 0, 40, 30], (x, z) => 3 + x * .1 - z * .2));
  assert.equal(lawn.points.length, 5 * 4);
  assert.equal(lawn.indices.length, 4 * 3 * 6);
  assert.equal(CELL, 10);
});

test('a lawn on a hillside does not reach over the level street below it', () => {
  const street = (x) => x < 12.5 ? 0 : (x - 12.5) * .8, lawn = all(lawnLattice([0, 0, 40, 20], street));
  assert.ok(over(lawn, street)[0] < .01, 'over the street: ' + over(lawn, street));
});

// (the whole sheet, also where the photograph's outline leaves it clear)
test('no lawn of the game stands over a road beside it', async () => {
  const city = await loadRaceCity(), faults = [];
  city.ground(0, 0);
  for (const spec of [coastal, meadow, upper].flat()) {
    const [x0, z0, x1, z1] = spec.bounds, { points, heights, indices } = all(lawnLattice(spec.bounds, city.ground)), squares = new Map();
    for (let i = 0; i < indices.length; i += 3) {
      const P = [0, 1, 2].map(j => [...points[indices[i + j]], heights[indices[i + j]]]), key = P => Math.floor(P[0] / CELL) + ',' + Math.floor(P[1] / CELL);
      const k = key([(P[0][0] + P[1][0] + P[2][0]) / 3, (P[0][1] + P[1][1] + P[2][1]) / 3]);
      squares.set(k, [...squares.get(k) ?? [], P]);
    }
    const lawn = (x, z) => {
      for (const [a, b, c] of squares.get(Math.floor(x / CELL) + ',' + Math.floor(z / CELL)) ?? []) {
        const all = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]), u = ((x - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (z - a[1])) / all, v = ((b[0] - a[0]) * (z - a[1]) - (x - a[0]) * (b[1] - a[1])) / all;
        if (u >= -1e-6 && v >= -1e-6 && u + v <= 1 + 1e-6) return a[2] + (b[2] - a[2]) * u + (c[2] - a[2]) * v;
      }
      return -Infinity;
    };
    let most = [0];
    for (const e of city.roads.edges) for (let i = 1; i < e.points.length; i++) {
      const [ax, az] = e.points[i - 1], dx = e.points[i][0] - ax, dz = e.points[i][1] - az, long = Math.hypot(dx, dz);
      if (e.kind === 'freeway' || e.kind === 'ramp' || Math.max(ax, ax + dx) < x0 || Math.min(ax, ax + dx) > x1 || Math.max(az, az + dz) < z0 || Math.min(az, az + dz) > z1) continue;
      for (let s = 0; s < long; s += 2) for (const d of [-.9, -.5, 0, .5, .9]) {
        const x = ax + dx * s / long - dz / long * d * e.widthM / 2, z = az + dz * s / long + dx / long * d * e.widthM / 2, m = lawn(x, z) - city.ground(x, z);
        if (m > most[0]) most = [m, e.name, Math.round(x), Math.round(z)];
      }
    }
    if (most[0] > .1) faults.push([spec.id, ...most]);
  }
  assert.deepEqual(faults, []);
});
