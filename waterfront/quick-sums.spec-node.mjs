// Sums that the game does before its first picture, each written so that it does the same work once.
// Here each one is held against the plain way, on the city's own streets: the answers must be equal to the last bit,
// because the ground, the race courses and the saved games are made from them.
// Run: node --test waterfront/quick-sums.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildItinerary } from './route.mjs';
import { otherStreets } from './city-surfaces/course-grade.mjs';
import { refineStreetField, refineStreetFieldSteps } from './marine-drive/field.mjs';
import { heightOnField } from '../src/sim/world.ts';
import { DATA, PATH_WIDTH, curbClearance, pathClearance, polylineDistance } from './panhandle/site.mjs';
import { deadExits, streetExits } from './traffic.mjs';

const roads = JSON.parse(fs.readFileSync(new URL('../public/tiles/sf/roads.json', import.meta.url)));
/** The same numbers on every run. */
function dice(seed) {
  return () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
}

test('a route is the same whether the streets were worked out before for other bounds or not', () => {
  const [from, to] = [[-3000, 0], [-600, -300]].map(([x, z]) => roads.nodes.reduce((a, b) => (Math.hypot(b.x - x, b.z - z) < Math.hypot(a.x - x, a.z - z) ? b : a)));
  const ways = [[from.id, 'start'], [to.id, 'end']];
  const wide = [-6200, 450, -1750, 420], other = [-4000, 1200, -1400, 1400];
  const key = (r) => r.edges.map((e) => [e.id, e.points[0], e.points.at(-1)]);
  const fresh = (bounds) => key(buildItinerary({ ...roads, edges: roads.edges.slice() }, ways, bounds));
  const first = [fresh(wide), fresh(other)];
  assert.ok(first[0].length > 5);
  // (one list of streets, asked in turn)
  assert.deepEqual([wide, other, wide, other].map((b) => key(buildItinerary(roads, ways, b))), [...first, ...first]);
  // Bounds that leave out the far end: no way there, however the streets were asked for before.
  assert.throws(() => buildItinerary(roads, ways, [from.x - 50, from.x + 50, from.z - 50, from.z + 50]), /Disconnected/);
});

test('streets that are added or taken away count for the next route', () => {
  const street = (id, a, b, points) => ({ id, a, b, name: 'Test St', kind: 'residential', widthM: 10, lanes: 2, oneway: false, points });
  const graph = { edges: [street('long-1', 'a', 'c', [[0, 0], [0, 100]]), street('long-2', 'c', 'b', [[0, 100], [100, 100], [100, 0]])] };
  const bounds = [-500, 500, -500, 500], ways = [['a', ''], ['b', '']], ids = () => buildItinerary(graph, ways, bounds).edges.map((e) => e.id);
  assert.deepEqual(ids(), ['long-1', 'long-2']);
  graph.edges.push(street('short', 'a', 'b', [[0, 0], [100, 0]]));
  assert.deepEqual(ids(), ['short']);
  graph.edges = graph.edges.slice(0, 2);
  assert.deepEqual(ids(), ['long-1', 'long-2']);
});

test('the other streets beside a course: the same places as when every street is measured', () => {
  const near = roads.edges.filter((e) => e.points.some(([x, z]) => Math.hypot(x + 3300, z - 1200) < 900));
  const own = near.filter((e) => e.name === near[0].name), route = { streets: own }, margin = 1.5;
  const quick = otherStreets(roads, route, margin), ids = new Set(own.map((e) => e.id));
  const measured = roads.edges.filter((e) => !ids.has(e.id) && !e.pedestrian && !e.tunnel && !e.bridge
    && e.points.some(([x, z], i) => i && Math.hypot((x + e.points[i - 1][0]) / 2 + 3300, (z + e.points[i - 1][1]) / 2 - 1200) < 1500 + Math.hypot(x - e.points[i - 1][0], z - e.points[i - 1][1])));
  const plain = (x, z) => measured.some((e) => e.points.some(([bx, bz], i) => {
    if (!i) return false;
    const [ax, az] = e.points[i - 1], dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    return Math.hypot(x - ax - dx * t, z - az - dz * t) < e.widthM / 2 + margin;
  }));
  const roll = dice(5);
  let yes = 0;
  for (let i = 0; i < 6000; i++) {
    const x = -3300 + (roll() - .5) * 1200, z = 1200 + (roll() - .5) * 1200, answer = plain(x, z);
    assert.equal(quick(x, z), answer, `${x}, ${z}`);
    yes += answer;
  }
  assert.ok(yes > 600 && yes < 5000, `${yes} of 6000 places are on a street`);
});

test('a finer ground has the surveyed height at each node, also on the far borders, and names the cells that changed', () => {
  const roll = dice(9), nx = 14, nz = 11;
  const field = { x0: -1280, z0: 2560, nx, nz, cellSizeM: 10, heights: Array.from({ length: nx * nz }, () => Math.round(roll() * 4000) / 100), water: Array.from({ length: nx * nz }, () => roll() < .3) };
  for (const spacing of [1, 2, 2.5, 5]) {
    const seen = [];
    const same = refineStreetField(field, (x, z, y, i, k) => { seen.push([x, z, i, k]); return { y }; }, spacing);
    const fine = same.field;
    assert.equal(same.changed.size, 0);
    assert.equal(fine.nx, (nx - 1) * 10 / spacing + 1);
    for (const [x, z, i, k] of seen) {
      assert.deepEqual([x, z], [field.x0 + i * spacing, field.z0 + k * spacing]);
      assert.equal(fine.heights[k * fine.nx + i], heightOnField(field, x, z), `${spacing} m, column ${i}, row ${k}`);
    }
    assert.equal(seen.length, fine.nx * fine.nz);
    // Some rows at a time, for a tile that comes while one drives (air-perf/steps.mjs): the same ground.
    let asked = 0, most = 0, step;
    const steps = refineStreetFieldSteps(field, (x, z, y) => { asked++; return { y }; }, spacing);
    do { step = steps.next(); most = Math.max(most, asked); asked = 0; } while (!step.done);
    assert.deepEqual(step.value.field.heights, fine.heights);
    assert.ok(most < 8200, `${most} of ${seen.length} nodes in one step`);
    // One node on the corner of four cells, one inside a cell.
    const at = 10 / spacing, changed = refineStreetField(field, (x, z, y, i, k) => ({ y: (i === 3 * at && k === 4 * at) || (i === 6 * at + 1 && k === 2 * at + 1) ? y + 1 : y }), spacing).changed;
    const cell = (column, row) => row * (nx - 1) + column;
    assert.deepEqual([...changed].sort((a, b) => a - b), [cell(6, 2), cell(2, 3), cell(3, 3), cell(2, 4), cell(3, 4)]);
  }
});

test('the way to the nearest curb and path of the Panhandle is the same as when each is measured', () => {
  const [x0, z0, x1, z1] = DATA.outline.reduce(([a, b, c, d], [x, z]) => [Math.min(a, x), Math.min(b, z), Math.max(c, x), Math.max(d, z)], [Infinity, Infinity, -Infinity, -Infinity]);
  const roll = dice(3);
  for (let i = 0; i < 4000; i++) {
    const x = x0 - 60 + roll() * (x1 - x0 + 120), z = z0 - 60 + roll() * (z1 - z0 + 120);
    assert.equal(curbClearance(x, z), Math.min(...DATA.roads.map((r) => polylineDistance(x, z, r.points) - r.half - r.walk)));
    assert.equal(pathClearance(x, z), Math.min(...DATA.paths.map((p) => polylineDistance(x, z, p.points) - PATH_WIDTH[p.kind] / 2)));
  }
});

test('the ways that lead nowhere are the same as when all are asked again until nothing changes', () => {
  const { exits } = streetExits(roads);
  const plain = (blocked) => {
    const dead = new Set();
    for (let changed = true; changed;) {
      changed = false;
      for (const list of exits.values()) for (const exit of list) {
        if (dead.has(exit) || (!blocked.has(exit.edge.id) && (exits.get(exit.to) ?? []).some((on) => on.edge !== exit.edge && !dead.has(on)))) continue;
        dead.add(exit);
        changed = true;
      }
    }
    return dead;
  };
  const roll = dice(7), some = new Set(roads.edges.filter(() => roll() < .02).map((e) => e.id));
  for (const blocked of [new Set(), some]) {
    const quick = deadExits(exits, blocked), all = plain(blocked);
    assert.ok(all.size > 200);
    assert.equal(quick.size, all.size);
    for (const exit of all) assert.ok(quick.has(exit), exit.edge.id);
  }
});
