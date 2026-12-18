// Compare the bounded scan to grading the same geometry without path metadata.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildWorld } from '../../src/sim/world.ts';
import { makeRoute } from '../route.mjs';
import { courseGradeAt, gradeCourse, ungradeCourse } from './course-grade.mjs';

function surface() {
  return buildWorld([-240, 0].map(x0 => {
    const heights = Array.from({ length: 49 * 97 }, (_, i) =>
      2 + 0.19 * Math.sin((x0 + i % 49 * 5) * 0.4) + 0.08 * Math.floor(i / 49));
    return { tileId: String(x0), buildings: [], ground: {
      x0, z0: -240, cellSizeM: 5, nx: 49, nz: 97, heights, water: heights.map(() => 0),
    } };
  }));
}

function scan(points, widths, withPath) {
  const world = surface();
  const route = makeRoute({ districts: [], edges: widths.map((width, i) =>
    ({ width, points: [points[i], points[i + 1]] })) });
  const grids = world.tiles.map(t => t.ground);
  const original = grids.map(g => g.heights.slice());
  let queries = 0;
  const result = gradeCourse(world, {
    ...route, path: withPath ? route.path : undefined,
    nearest(x, z) { queries++; return route.nearest(x, z); },
  }, { from: 0, to: route.length, keep: [], kerb: 10, kerbSpan: [180, 370] });
  const projection = grids.map(g => g.heights.map((_, i) => courseGradeAt(
    g.x0 + i % g.nx * g.cellSizeM, g.z0 + Math.floor(i / g.nx) * g.cellSizeM, null)));
  const grade = { surface: grids.map(g => g.heights.slice()), projection,
    writes: result.undo.map(([g, i, before]) => [grids.indexOf(g), i, before]) };
  assert.ok(grade.writes.length > 0);
  assert.equal(ungradeCourse(result), grade.writes.length);
  assert.deepEqual(grids.map(g => g.heights), original);
  return { grade, queries };
}

test('skip distant samples without changing the shared border, widths or corner grades', () => {
  const points = [[-215, -210], [0, -210], [0, 0], [210, 0], [210, 210]];
  const widths = [5, 44, 8, 15];
  const reference = scan(points, widths, false);
  const bounded = scan(points, widths, true);
  assert.deepEqual(bounded.grade, reference.grade);
  assert.ok(bounded.queries < reference.queries / 2);
});
