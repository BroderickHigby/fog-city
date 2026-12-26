import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MEDIAN_PALMS, registerMedianPalms } from './median-palms.mjs';

const read = (name) => JSON.parse(readFileSync(new URL('../../public/tiles/sf/' + name, import.meta.url)));

test('the median palms stand clear of every street', () => {
  const edges = read('roads.json').edges.filter((e) => !e.gradeSeparated);
  for (const [x, z] of MEDIAN_PALMS) for (const e of edges) for (let i = 1; i < e.points.length; i++) {
    const [ax, az] = e.points[i - 1], [bx, bz] = e.points[i], dx = bx - ax, dz = bz - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    assert.ok(Math.hypot(ax + dx * t - x, az + dz * t - z) > e.widthM / 2 + 0.9, `${x}, ${z} by ${e.id}`);
  }
});

test('the palms join the inventory once, under numbers of their own', () => {
  const trees = read('street-trees.json'), once = registerMedianPalms(trees), twice = registerMedianPalms(once);
  assert.equal(once.trees.length, trees.trees.length + MEDIAN_PALMS.length);
  assert.equal(twice.trees.length, once.trees.length);
  assert.equal(new Set(once.trees.map(([id]) => id)).size, once.trees.length);
});
