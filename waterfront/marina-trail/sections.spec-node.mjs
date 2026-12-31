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
import { pavingPiece } from './paving.mjs';
import { trailEdge } from './edge.mjs';
import { patchTop } from '../landscape/patch.mjs';
import { roadGround } from '../crossings/streets.mjs';
import { stoneTop } from '../streetcar/riders/platforms.mjs';
import { waterfrontCurbs } from '../world.mjs';
import { CURB_HEIGHT } from '../curbs.mjs';
import { createSidewalkBacks, openGround } from '../street-fixes/sidewalk-back.mjs';
import { CHUNK_M, createNeighborhoodCurbs } from '../neighborhood-curbs.mjs';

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
  for (let s = 0; s <= trail.length; s += 0.25) for (let o = -HALF; o <= HALF; o += 0.15) {
    const p = trail.at(s, o), y = real.sections.height(s, o), lawn = Math.max(real.ground(p.x, p.z), real.grass(p.x, p.z)) - y, over = real.harbor.drawnGround(p.x, p.z) - y;
    if (lawn > -0.015 || over > -0.004) through.push([Math.round(s), +o.toFixed(1), +Math.max(lawn, over).toFixed(3)]);
  }
  assert.deepEqual(through.slice(0, 5), [], `${through.length} places, the highest ${Math.max(...through.map((t) => t[2]))} m over the path`);
});

test('the height that is asked for is the one that is drawn: two flat triangles between two cross sections', () => {
  const { sections } = real, { vertices, indices } = pavingPiece(trail, sections, 0, sections.count), W = [[0.1, 0.3, 0.6], [0.8, 0.1, 0.1], [0.34, 0.33, 0.33]];
  assert.equal(indices.length, sections.count * 18);
  let bent = 0;
  for (let i = 0; i < sections.count; i++) {
    // (of the six triangles of a piece the third and fourth are the top; the others are its two sides)
    const top = indices.slice(i * 18 + 6, i * 18 + 12);
    for (const triangle of [top.slice(0, 3), top.slice(3)]) for (const w of W) {
      // (a corner's station and side: each cross section has four points, the second and third are at the top)
      const [s, offset, y] = [0, 1, 2].map((k) => triangle.reduce((sum, n, c) => sum + w[c] * [Math.floor(n / 4) * sections.step, n % 4 === 1 ? -HALF : HALF, vertices[n * 3 + 1]][k], 0));
      assert.ok(Math.abs(sections.height(s, offset) - y) < 1e-6, `station ${s.toFixed(1)}`);
    }
    const [a, b, c, d] = [1, 2, 5, 6].map((k) => vertices[(i * 4 + k) * 3 + 1]);
    if (Math.abs(a + d - b - c) > 0.08) bent++;
  }
  assert.ok(bent > 5, `${bent} pieces in which a height between four corners is not the drawn one`);
});

test('the asphalt goes on down the two sides of the path: no stone is drawn out to a stripe there', () => {
  const { sections } = real, { vertices, uv } = pavingPiece(trail, sections, 0, sections.count);
  let high = 0;
  for (let i = 0; i <= sections.count; i++) for (const [top, base] of [[1, 0], [2, 3]]) {
    const at = (k) => ({ y: vertices[(i * 4 + k) * 3 + 1], across: uv[(i * 4 + k) * 2] * TRAIL_WIDTH, along: uv[(i * 4 + k) * 2 + 1] }), a = at(top), b = at(base), tall = a.y - b.y;
    assert.ok(tall > 0.02, `side of ${tall.toFixed(3)} m at ${i}`);
    assert.ok(Math.abs(Math.abs(b.across - a.across) - tall) < 1e-6 && a.along === b.along, `${tall.toFixed(2)} m of side show ${Math.abs(b.across - a.across).toFixed(2)} m of asphalt at station ${i}`);
    // (outward: the yellow line in the middle never comes on a side)
    assert.ok(Math.abs(b.across - TRAIL_WIDTH / 2) > HALF);
    if (tall > 0.1) high++;
  }
  assert.ok(high > 500, `${high} sides of more than 10 cm`);
});

test('the paving stays flat for a rider: at most 8 percent, along it and from side to side', () => {
  const { sections } = real;
  for (let i = 0; i < sections.count; i++) {
    const s = i * sections.step, a = sections.height(s, -HALF), b = sections.height(s, HALF);
    assert.ok(Math.abs(a - b) <= 0.08 * TRAIL_WIDTH + 1e-6, `side slope at ${s.toFixed(0)}`);
    for (const o of [-HALF, HALF]) assert.ok(Math.abs(sections.height(s + sections.step, o) - sections.height(s, o)) <= 0.08 * sections.step + 1e-6, `slope at ${s.toFixed(0)}`);
  }
});

// Every sidewalk beside the path: the route's own (Marina Boulevard) and those of the streets around it (Mason Street).
const walks = (() => {
  const seen = new Map(), hood = createNeighborhoodCurbs(roads, world, { route, markings: JSON.parse(data('street-markings.json')) });
  for (let s = 0; s <= trail.length; s += 8) for (const o of [-12, 0]) { const p = trail.at(s, o), at = [Math.floor(p.x / CHUNK_M), Math.floor(p.z / CHUNK_M)]; if (!seen.has(at.join())) seen.set(at.join(), hood.inspectChunk(...at).segments); }
  const deck = (x, z) => real.harbor.drawnGround(x, z) > real.ground(x, z) + 0.1, edge = trailEdge(trail, real.sections, deck);
  return { deck, edge, backs: createSidewalkBacks(world, openGround(roads), edge).add([...real.routeCurbs.segments, ...[...seen.values()].flat()]).backs.filter(({ seg }) => !seg.drop) };
})();
const outer = (p) => { const l = Math.hypot(p.nx, p.nz); return [p.x + p.nx * p.width, p.z + p.nz * p.width, p.nx / l, p.nz / l]; };

// How far a point is from the path, measured from its center line and not with the code under test: 0 at its edge, less than 0 on it.
const centers = Array.from({ length: Math.floor(trail.length * 4) + 1 }, (_, i) => trail.at(i / 4));
const beside = (x, z) => { let near = 0, d = Infinity; centers.forEach((p, i) => { const q = (p.x - x) ** 2 + (p.z - z) ** 2; if (q < d) { d = q; near = i; } }); return { m: Math.sqrt(d) - HALF, s: near / 4 }; };

test('the sidewalk beside the path ends in a straight line: its paving runs up to the edge of the path (issue 488, test 6)', () => {
  let met = 0, mason = 0, decks = 0, corner = 0; const short = [];
  for (const { seg, a, b } of walks.backs) for (const [p, back] of [[seg.a, a], [seg.b, b]]) {
    const [x, z, nx, nz] = outer(p), from = beside(x, z);
    // (up to 3 m beside the path, and looking at it)
    if (from.m < 0.02 || from.m > 2.9 || beside(x + nx * from.m, z + nz * from.m).m > 0.1) continue;
    if (walks.deck(x + nx * from.m / 2, z + nz * from.m / 2)) { decks++; continue; }
    const end = beside(x + nx * back.m, z + nz * back.m), under = (real.sections.top(x + nx * back.m, z + nz * back.m) ?? real.sections.height(end.s, -HALF)) - back.y;
    if (back.wall || end.m >= 0.08) { short.push([Math.round(x), Math.round(z), back.wall ? 'wall' : +end.m.toFixed(2)]); continue; }
    met++; if (x < -5000) mason++;
    // (one corner alone, where the path begins: `beside` measures round its first point, and the paving runs on to the line where the path is drawn from)
    if (end.m < -0.16 && Math.hypot(x + 3391, z + 1115) < 1.5) {
      const first = [-HALF, HALF].map((o) => trail.at(0, o)), ex = first[1].x - first[0].x, ez = first[1].z - first[0].z, px = x + nx * back.m, pz = z + nz * back.m;
      const past = Math.abs((px - first[0].x) * ez - (pz - first[0].z) * ex) / Math.hypot(ex, ez);
      corner++; assert.ok(past < 0.08 && under > 0 && under < 0.04, `the corner: ${past.toFixed(2)} m from the path's first line, ${under.toFixed(3)} m under it`); continue;
    }
    assert.ok(end.m > -0.16, `it goes on ${(-end.m).toFixed(2)} m under the path at ${x.toFixed(0)}, ${z.toFixed(0)}`);
    assert.ok(under > 0 && under < 0.04, `${under.toFixed(3)} m under the path at ${x.toFixed(0)}, ${z.toFixed(0)}`);
  }
  assert.ok(met > 1000 && mason > 500, `${met} ends beside the path, ${mason} of them on Mason Street`);
  assert.equal(corner, 2, 'the two ends that meet at the corner');
  assert.deepEqual(short, [], `${short.length} ends do not reach the path (${decks} have the harbor's deck between them and it)`);
});

test('no grass and no ground comes through the sidewalk beside the path, from the curb to its paving', () => {
  const through = [];
  let n = 0;
  for (const { seg, a, b } of walks.backs) {
    if (a.wall || b.wall || !walks.edge(...outer(seg.a)) || !walks.edge(...outer(seg.b))) continue;
    // (the corners of the strip and of its back at both ends)
    const [A, B] = [[seg.a, a], [seg.b, b]].map(([p, back]) => { const [x, z, nx, nz] = outer(p); return [[p.x, p.y + CURB_HEIGHT, p.z], [x, p.outerY + CURB_HEIGHT, z], [x + nx * back.m, back.y, z + nz * back.m]]; });
    for (let t = 0; t <= 1; t += 0.2) for (const part of [0, 1]) for (let f = 0.1; f < 1; f += 0.2) {
      const [x, y, z] = [0, 1, 2].map((k) => (A[part][k] * (1 - f) + A[part + 1][k] * f) * (1 - t) + (B[part][k] * (1 - f) + B[part + 1][k] * f) * t), over = real.drawn(x, z) - y;
      n++; if (over > 0 && !walks.deck(x, z)) through.push([Math.round(x), Math.round(z), +over.toFixed(3)]);
    }
  }
  assert.ok(n > 30000, `${n} points`);
  assert.deepEqual(through.slice(0, 5), [], `${through.length} of ${n} points, the highest ${Math.max(...through.map((p) => p[2]))} m`);
});
