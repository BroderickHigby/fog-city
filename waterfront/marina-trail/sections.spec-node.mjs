// The shore path is open from end to end, never steep, and people stand on its paving.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { meshGroundHeight } from '../../src/sim/world.ts';
import { prepareWorld } from '../world.mjs';
import { buildGradeModel, railingCircles, harborSurfaces } from '../harbor-grade/grade.mjs';
import { railingGeometry } from '../harbor-grade/geometry.mjs';
import { makeMarinaTrail, TRAIL_WIDTH } from './alignment.mjs';
import { crossingCircles, onTrailCrossing, trailCurbCut, TRAIL_CROSSINGS } from './crossings.mjs';
import { makeSections } from './sections.mjs';

const data = (name) => readFileSync(new URL('../../public/tiles/sf/' + name, import.meta.url));
const { route, roads, world } = prepareWorld(
  data('world.colliders.bin'),
  JSON.parse(data('roads.json')),
  JSON.parse(data('boundary.json')),
);
const trail = makeMarinaTrail(route, roads);
const HALF = TRAIL_WIDTH / 2;

test('no harbor railing stands on the path or within half a meter of it', () => {
  const ground = (x, z) => meshGroundHeight(world, x, z),
    model = buildGradeModel({ roads, ground });
  const centers = [];
  for (let s = 0; s <= trail.length; s += 0.5) centers.push(trail.at(s));
  const gap = (x, z) => Math.min(...centers.map((p) => Math.hypot(p.x - x, p.z - z))) - HALF;
  const circles = railingCircles(model);
  assert.ok(circles.length > 500);
  for (const c of circles) assert.ok(gap(c.x, c.z) > 0.5, `a railing post stands on the path at ${c.x}, ${c.z}`);
  const { positions } = railingGeometry(model, harborSurfaces(model, world, ground), ground);
  for (let i = 0; i < positions.length; i += 24)
    assert.ok(gap(positions[i], positions[i + 2]) > 0.4, 'the drawn railing keeps clear of the path');
});

test('every street the path crosses has an open curb and nothing parked on the crossing', () => {
  const roadGap = (x, z) => {
    let gap = Infinity;
    for (const e of roads.edges)
      for (let i = 1; i < e.points.length; i++) {
        const [ax, az] = e.points[i - 1],
          dx = e.points[i][0] - ax,
          dz = e.points[i][1] - az;
        const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
        gap = Math.min(gap, Math.hypot(x - ax - dx * t, z - az - dz * t) - e.widthM / 2);
      }
    return gap;
  };
  let crossed = 0,
    wasOn = false;
  for (let s = 0; s <= trail.length; s += 1) {
    const p = trail.at(s),
      on = roadGap(p.x, p.z) < -0.2;
    if (on) assert.ok(onTrailCrossing(p.x, p.z, 0.5), `the path is on a street at ${p.x}, ${p.z}`);
    if (on && !wasOn) crossed++;
    wasOn = on;
  }
  assert.equal(crossed, TRAIL_CROSSINGS.length);
  const cars = crossingCircles(2.4);
  for (const { a, b } of TRAIL_CROSSINGS) {
    assert.ok(trailCurbCut(...a) && trailCurbCut(...b), 'the curb strip stops at the path');
    assert.ok(cars.some((c) => Math.hypot(c.x - a[0], c.z - a[1]) < 1), 'no car parks on it');
  }
  assert.ok(!trailCurbCut(-3850, -1226), 'the curb stays beside the path');
});

const steps = makeSections(
  trail,
  // Drops of 0.5 m, 0.4 m from side to side and a flat stretch.
  (x) => (x < -5200 ? 3 : x < -4700 ? 3.5 : 3),
  (x, z) => (x < -4000 && x > -4100 && z < -1200 ? 3.6 : null),
  { drawnGround: () => 2.5 },
);

test('the paving ramps over steps in the ground, at most 8 percent either way', () => {
  let ramped = 0;
  for (let i = 0; i <= steps.count; i++) {
    const s = i * steps.step;
    const a = steps.height(s, -HALF),
      b = steps.height(s, HALF);
    assert.ok(Math.abs(a - b) <= 0.08 * TRAIL_WIDTH + 1e-6, `side slope at ${s}`);
    if (i === steps.count) break;
    for (const [o, y] of [[-HALF, a], [HALF, b]]) {
      const rise = Math.abs(steps.height(s + steps.step, o) - y);
      assert.ok(rise <= 0.08 * steps.step + 1e-6, `slope along the path at ${s}`);
      if (rise > 0.1) ramped++;
    }
  }
  assert.ok(ramped > 4, 'the steps in this ground are ramps');
});

test('shoes find the drawn paving across the path and nothing beside it', () => {
  for (let s = 3; s < trail.length - 3; s += 7.3)
    for (const offset of [-1.6, -0.6, 0.7, 1.6]) {
      const p = trail.at(s, offset),
        y = steps.top(p.x, p.z);
      assert.ok(y !== null && Math.abs(y - steps.height(s, offset)) < 0.05, `station ${s}, offset ${offset}: ${y} for ${steps.height(s, offset)}`);
    }
  const beside = trail.at(900, HALF + 1);
  assert.equal(steps.top(beside.x, beside.z), null);
});
