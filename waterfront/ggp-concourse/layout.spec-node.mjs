import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { toLocal } from '../../src/geo/project.ts';
import { toWorld, toConcourse, concourseTrees, benchRows, lamps, onWalk, FOUNTAINS, BOWL, AXIS_ROTATION } from './layout.mjs';

const landmarks = JSON.parse(readFileSync(new URL('../../content/landmarks.json', import.meta.url))).landmarks;
const at = (id) => { const l = landmarks.find((e) => e.id === id); return l && toConcourse(...Object.values(toLocal(l.lat, l.lon))); };

test('the Concourse frame round-trips and its axis runs from the bandshell toward the north-east', () => {
  const [x, z] = toWorld(31, -12);
  const [u, v] = toConcourse(x, z);
  assert.ok(Math.abs(u - 31) < 1e-9 && Math.abs(v + 12) < 1e-9);
  const band = at('spreckels-temple-of-music');
  assert.ok(band, 'the bandshell is a landmark');
  assert.ok(band[0] < BOWL.u0 && Math.abs(band[1]) < 4, `bandshell on the axis beyond the benches: ${band}`);
  // the two museums face each other across the bowl
  const dy = at('de-young'), aca = at('california-academy-of-sciences');
  assert.ok(dy[1] < -BOWL.half_width - 40 && aca[1] > BOWL.half_width + 40, `${dy} ${aca}`);
});

test('pollards stand in the bowl, never on a walk, a plaza or a fountain, and not too close together', () => {
  const trees = concourseTrees();
  assert.ok(trees.length > 150 && trees.length < 320, `${trees.length} trees`);
  for (const [x, z, yaw, s, u, v] of trees) {
    assert.ok(Math.abs(v) < BOWL.half_width && u > BOWL.u0 && u < BOWL.u1);
    assert.equal(onWalk(u, v, 1.0), false, `tree on a walk at ${u},${v}`);
    for (const [fu, , plaza] of FOUNTAINS) assert.ok(Math.hypot(u - fu, v) > plaza);
    assert.ok(s > 0.8 && s < 1.2 && Number.isFinite(yaw) && Number.isFinite(x + z));
  }
  const pts = trees.map(([x, z]) => [x, z]);
  for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) {
    assert.ok(Math.hypot(pts[i][0] - pts[j][0], pts[i][1] - pts[j][1]) > 5.5, 'trees closer than 5.5 m');
  }
});

test('bench rows face the bandshell and keep the centre aisle clear; lamps line the axis walk', () => {
  const rows = benchRows();
  assert.ok(rows.length > 300, `${rows.length} benches`);
  const facing = rows.filter(([, , yaw]) => Math.abs(Math.cos(yaw - AXIS_ROTATION - Math.PI)) > 0.999);
  assert.ok(facing.length > 300);
  for (const [x, z] of facing) {
    const [u, v] = toConcourse(x, z);
    assert.ok(Math.abs(v) > 5, 'a bench in the centre aisle');
    // a bench's front (its -z, turned by yaw) points along -u, toward the stage
    assert.ok(u > BOWL.bench_u[0] && u < BOWL.bench_u[1]);
  }
  const l = lamps();
  assert.ok(l.length >= 24);
  for (const [x, z] of l) {
    const [u, v] = toConcourse(x, z);
    assert.ok(Math.abs(v) < BOWL.half_width && u > BOWL.u0 - 1 && u < BOWL.u1 + 1);
  }
});
