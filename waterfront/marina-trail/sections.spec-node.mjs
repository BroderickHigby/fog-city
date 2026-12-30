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
import { trailEdge } from './edge.mjs';
import { patchTop } from '../landscape/patch.mjs';
import { roadGround } from '../crossings/streets.mjs';
import { stoneTop } from '../streetcar/riders/platforms.mjs';
import { waterfrontCurbs } from '../world.mjs';
import { CURB_HEIGHT } from '../curbs.mjs';
import { createSidewalkBacks, openGround } from '../street-fixes/sidewalk-back.mjs';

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

// The path as the game lays it: on the real ground, beside the real sidewalks, over the photographed grass.
const real = (() => {
  const ground = (x, z) => roadGround(world, x, z), harbor = harborSurfaces(world.harborGrade?.model ?? buildGradeModel({ roads, ground: (x, z) => meshGroundHeight(world, x, z) }), world, (x, z) => meshGroundHeight(world, x, z));
  const sites = JSON.parse(readFileSync(new URL('../landscape/surfaces.json', import.meta.url))), grass = patchTop(sites, ground), { routeCurbs } = waterfrontCurbs(route, roads, world, route);
  const sections = makeSections(trail, ground, stoneTop(routeCurbs.segments), harbor, grass);
  return { ground, harbor, grass, routeCurbs, sections, drawn: (x, z) => Math.max(ground(x, z), harbor.drawnGround(x, z), grass(x, z)) };
})();

test('no ground and no grass comes through the paving, anywhere on the path (issue 488, test 6)', () => {
  const through = [];
  for (let s = 0; s <= trail.length; s += 0.5) for (let o = -HALF + 0.05; o < HALF; o += 0.35) {
    const p = trail.at(s, o), over = real.drawn(p.x, p.z) - real.sections.height(s, o);
    if (over > -0.004) through.push([Math.round(s), +o.toFixed(1), +over.toFixed(3)]);
  }
  assert.deepEqual(through.slice(0, 5), [], `${through.length} places, the highest ${Math.max(...through.map((t) => t[2]))} m over the path`);
});

test('the paving stays flat for a rider: at most 8 percent, along it and from side to side', () => {
  const { sections } = real;
  for (let i = 0; i < sections.count; i++) {
    const s = i * sections.step, a = sections.height(s, -HALF), b = sections.height(s, HALF);
    assert.ok(Math.abs(a - b) <= 0.08 * TRAIL_WIDTH + 1e-6, `side slope at ${s.toFixed(0)}`);
    for (const o of [-HALF, HALF]) assert.ok(Math.abs(sections.height(s + sections.step, o) - sections.height(s, o)) <= 0.08 * sections.step + 1e-6, `slope at ${s.toFixed(0)}`);
  }
});

test('the sidewalk beside the path ends in a straight line: its paving runs up to the edge of the path (issue 488, test 6)', () => {
  const edge = trailEdge(trail, real.sections), { backs } = createSidewalkBacks(world, openGround(roads), edge).add(real.routeCurbs.segments);
  let met = 0;
  for (const { seg, a, b } of backs) for (const [p, back] of [[seg.a, a], [seg.b, b]]) {
    const x = p.x + p.nx * p.width, z = p.z + p.nz * p.width, l = Math.hypot(p.nx, p.nz), at = edge(x, z, p.nx / l, p.nz / l);
    if (seg.drop || !at || back.wall) continue;
    met++;
    assert.ok(Math.abs(back.m - at.m) < 0.08, `it ends ${(back.m - at.m).toFixed(2)} m from the edge at ${x.toFixed(0)}, ${z.toFixed(0)}`);
    assert.ok(back.y < at.y && back.y > at.y - 0.04, `${(at.y - back.y).toFixed(3)} m under the path at ${x.toFixed(0)}, ${z.toFixed(0)}`);
    // (and no grass comes through it on the way; at a few places of Marina Boulevard the raised strip itself lies 2 cm low in it)
    const top = p.outerY + CURB_HEIGHT;
    for (const f of [0.25, 0.5, 0.75]) { const m = back.m * f, gx = x + p.nx / l * m, gz = z + p.nz / l * m; assert.ok(real.drawn(gx, gz) < top + (back.y - top) * f + 0.025, `ground over the sidewalk at ${gx.toFixed(0)}, ${gz.toFixed(0)}`); }
  }
  assert.ok(met > 400, `${met} ends beside the path`);
});
