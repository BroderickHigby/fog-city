// LC_ALL=C node --test waterfront/street-repairs/street-repairs.spec-node.mjs
// Street repairs on the shipped SF files: the northbound Embarcadero bike lane, the Don Chee bike pocket,
// the Pier 35 crosswalk, the flush rails and the hedge opposite Pier 5.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { prepareWorld } from '../world.mjs';
import { makeCurbs } from '../curbs.mjs';
import { trimJunctionCurbs } from '../embarcadero/curbs.mjs';
import { NB_EMBARCADERO, SB_BIKE_LANE, DON_CHEE_POCKET, BIKE_LANE, PIER35_CROSSWALK, RAILS, JEFFERSON_SETTS, ROAD_WEAR, PIER5_HEDGE, PIER5_TREES, CASTRO_RAINBOW } from './sites.mjs';
import { solidAt } from '../promenade/places.mjs';
import { edgeFrame, northboundBikeLane, plazaBikeLane, donCheePocket, pier35Crosswalk, flushRails, pier5Hedge, jeffersonPaving, hedgeRuns, pier35StopLine, roadWear, redKerbs, castroCrosswalks } from './paint.mjs';

const dir = new URL('../../public/tiles/sf/', import.meta.url);
const read = (f) => fs.readFileSync(new URL(f, dir));
const json = (f) => JSON.parse(read(f));
const { world, roads, route } = prepareWorld(read('world.colliders.bin'), json('roads.json'), json('boundary.json'));
const routeCurbs = trimJunctionCurbs(makeCurbs(route, roads, world), { roads, world });
const crosswalk = pier35Crosswalk(roads);
const bike = northboundBikeLane(routeCurbs.segments, { skip: crosswalk.band });
const edge = (id) => roads.edges.find((e) => e.id === id);

test('the bike lane runs on the waterfront side of every northbound block, Mission to North Point', () => {
  assert.ok(bike.strips > 600, `strips ${bike.strips}`);
  const green = bike.stripes.filter((s) => s.kind === 'bike');
  assert.ok(green.length > 600);
  for (const id of NB_EMBARCADERO) {
    const F = edgeFrame(edge(id).points), half = edge(id).widthM / 2;
    const mine = green.filter((s) => { const p = F.project(...s.a); return p.d < half + 0.5; });
    assert.ok(mine.length > 10, `${id}: ${mine.length}`);
    for (const s of mine) {
      const p = F.project(...s.a);
      // Right of travel (waterfront), inside the carriageway, next to the kerb.
      assert.ok(p.lateral > half - BIKE_LANE.gutter - BIKE_LANE.green - 0.05 && p.lateral < half, `${id} lateral ${p.lateral}`);
    }
  }
  assert.ok(bike.posts.length >= 120 && bike.posts.length <= 320, `posts ${bike.posts.length}`);
  assert.ok(bike.polys.length > 20, 'stencils and arrows');
});

test('the southbound bike lane by the plaza lies at the city curb, breaks at the crossing and ends before the pocket', () => {
  const { stripes, posts, polys } = plazaBikeLane(roads), e = edge(SB_BIKE_LANE.edge), F = edgeFrame(e.points), half = e.widthM / 2;
  const green = stripes.filter((s) => s.kind === 'bike'), cross = F.project(...SB_BIKE_LANE.crossing.at).s;
  assert.ok(green.length > 100 && posts.length > 20 && polys.length > 0);
  for (const s of green) {
    const p = F.project((s.a[0] + s.b[0]) / 2, (s.a[1] + s.b[1]) / 2);
    assert.ok(Math.abs(p.lateral - (half - BIKE_LANE.gutter - BIKE_LANE.edge - BIKE_LANE.green / 2)) < 0.1, `lateral ${p.lateral}`);
    assert.ok(Math.abs(p.s - cross) > 5, `green on the crossing at ${p.s}`);
  }
  // Drivers keep to 3.5 m lanes, so a car in the outer lane (its side 4.5 m out) clears the posts.
  for (const p of posts) assert.ok(F.project(p.x, p.z).lateral > 4.9);
  assert.equal(edge(DON_CHEE_POCKET.edge).a, e.b, 'the pocket is on the next piece of the same road');
});

test('the Pier 35 crosswalk bars span the northbound carriageway and the bike paint stays off them', () => {
  const e = edge(PIER35_CROSSWALK.edge), F = edgeFrame(e.points);
  assert.ok(crosswalk.stripes.length >= 8, `bars ${crosswalk.stripes.length}`);
  for (const bar of crosswalk.stripes) {
    const a = F.project(...bar.a), b = F.project(...bar.b);
    assert.ok(Math.abs(a.lateral) + PIER35_CROSSWALK.bar / 2 <= e.widthM / 2 + 1e-6);
    assert.ok(Math.abs(Math.abs(b.s - a.s) - PIER35_CROSSWALK.length) < 0.05);
  }
  // The survey camera stands on the crossing.
  const cam = F.project(...PIER35_CROSSWALK.at);
  assert.ok(Math.abs(cam.s - crosswalk.station) < 1e-6);
  for (const s of bike.stripes.filter((q) => q.kind === 'bike')) {
    const m = [(s.a[0] + s.b[0]) / 2, (s.a[1] + s.b[1]) / 2];
    assert.equal(crosswalk.band(...m), false);
  }
});

test('the Don Chee bike pocket sits between the through lanes and the right-turn lane', () => {
  const { stripes, polys } = donCheePocket(roads), e = edge('c12553102'), F = edgeFrame(e.points);
  assert.ok(stripes.length > 40 && polys.length >= 10);
  for (const s of stripes.filter((q) => q.kind === 'bike')) {
    const p = F.project(...s.a);
    assert.ok(p.lateral > 2 && p.lateral < 4, `lateral ${p.lateral}`);
  }
});

test('flush rails: two heads at standard gauge, inside their carriageways', () => {
  const rails = flushRails(roads);
  for (const run of RAILS.runs) {
    const e = edge(run.edge), F = edgeFrame(e.points);
    const heads = rails.filter((r) => r.run === run.id && r.kind === 'rail');
    assert.ok(heads.length > 40, run.id);
    const lats = [...new Set(heads.map((h) => F.project(...h.a).lateral.toFixed(2)))].map(Number).sort((a, b) => a - b);
    assert.equal(lats.length, 2, `${run.id} ${lats}`);
    assert.ok(Math.abs(lats[1] - lats[0] - RAILS.gauge) < 0.02);
    assert.ok(Math.max(...lats.map(Math.abs)) < e.widthM / 2 - 0.5);
  }
});

test('the Pier 5 hedge stands landward of the southbound kerb, off the carriageways', () => {
  const hedge = pier5Hedge(roads), e = edge('c12554101'), F = edgeFrame(e.points);
  assert.ok(hedge.length > 120, `hedge ${hedge.length}`);
  for (const h of hedge) {
    const p = F.project(h.x, h.z);
    assert.ok(p.lateral > e.widthM / 2 + 2.35, `lateral ${p.lateral}`);
    for (const id of NB_EMBARCADERO) assert.ok(edgeFrame(edge(id).points).project(h.x, h.z).d > 9);
  }
});

test('Jefferson setts: both kerbs, Powell to Jones, clear of the crosswalks and the travel lanes', () => {
  const { quads, stripes } = jeffersonPaving(roads);
  assert.ok(quads.length > 120 && stripes.length === quads.length * 2);
  for (const id of JEFFERSON_SETTS.edges) {
    const e = edge(id), F = edgeFrame(e.points), half = e.widthM / 2;
    const mine = quads.filter((q) => F.project(...q.corners[0]).d < half);
    assert.ok(mine.some((q) => F.project(...q.corners[0]).lateral > 0) && mine.some((q) => F.project(...q.corners[0]).lateral < 0), id);
    for (const q of mine) for (const c of q.corners) {
      const p = F.project(...c);
      assert.ok(p.s >= JEFFERSON_SETTS.endClear - 1e-6 && p.s <= F.len - JEFFERSON_SETTS.endClear + 1e-6);
      assert.ok(Math.abs(p.lateral) >= half - JEFFERSON_SETTS.setts - 1e-6, 'two lanes of asphalt stay clear');
    }
  }
});

test('street-repairs-2: edge line, buffer hatch and posts sit on the traffic side of the green', () => {
  const kinds = new Set(bike.stripes.map((q) => q.kind));
  for (const k of ['bike', 'bike-edge', 'bike-line', 'buffer-line', 'hatch']) assert.ok(kinds.has(k), k);
  for (const id of NB_EMBARCADERO) {
    const e = edge(id), F = edgeFrame(e.points), half = e.widthM / 2;
    const at = (q) => Math.abs(F.project(...q.a).lateral);
    const g = bike.stripes.filter((q) => q.kind === 'bike' && F.project(...q.a).d < half + 1);
    const o = bike.stripes.filter((q) => q.kind === 'buffer-line' && F.project(...q.a).d < half + 1);
    if (!g.length) continue;
    // The buffer line is farther from the kerb (closer to the centreline) than the green.
    assert.ok(Math.min(...o.map(at)) < Math.min(...g.map(at)), id);
  }
});

test('street-repairs-2: each flush rail sits in a concrete strip with a groove and a patched seam', () => {
  const rails = flushRails(roads);
  for (const k of ['rail', 'rail-groove', 'rail-strip']) assert.ok(rails.filter((r) => r.kind === k).length > 80, k);
  // The patched seam runs on about 60% of the panels only.
  assert.ok(rails.filter((r) => r.kind === 'rail-seam').length > 40, 'rail-seam');
  const strip = rails.find((r) => r.kind === 'rail-strip'), head = rails.find((r) => r.kind === 'rail');
  assert.equal(strip.width, RAILS.strip);
  assert.ok(head.lift > strip.lift && head.color === 'rust');
});

test('street-repairs-2: the hedge breaks into runs with path gaps', () => {
  const runs = hedgeRuns(pier5Hedge(roads));
  assert.ok(runs.length >= 5, `runs ${runs.length}`);
  assert.ok(runs.every((r) => r.length >= 2));
});

test('street-repairs-2: road wear keeps off the bike lane and the setts; stop line before the Pier 35 bars', () => {
  const wear = roadWear(roads);
  for (const shape of [0, 1, 3, 4]) assert.ok(wear.some((d) => d.shape === shape), `shape ${shape}`);
  const guarded = new Set([...NB_EMBARCADERO, ...JEFFERSON_SETTS.edges]);
  for (const d of wear.filter((q) => guarded.has(q.edge) && q.shape !== 4)) {
    const e = edge(d.edge), p = edgeFrame(e.points).project(...d.c);
    assert.ok(Math.abs(p.lateral) + Math.min(...d.half) <= e.widthM / 2 - 3.2 + Math.max(...d.half) + 1e-6, `${d.edge} ${p.lateral}`);
  }
  const [stop] = pier35StopLine(roads), e = edge(PIER35_CROSSWALK.edge), F = edgeFrame(e.points);
  const s = F.project(...stop.a).s, bar = F.project(...PIER35_CROSSWALK.at).s;
  assert.ok(bar - s > PIER35_CROSSWALK.length / 2 + ROAD_WEAR.stopGap - 0.01 && bar - s < PIER35_CROSSWALK.length / 2 + 2.5);
  assert.ok(redKerbs(routeCurbs.segments).length > 20);
});

test('the hedge opposite Pier 5 wears real leaves over a dark core, and sheds them past 60 m', async () => {
  const { hedgePatches, hedgeSprays, PATCH, LEAF_REACH } = await import('./hedge-leaves.js');
  const runs = hedgeRuns(pier5Hedge(roads)), patches = hedgePatches(runs, () => 0), length = runs.reduce((n, r) => n + Math.hypot(r.at(-1).x - r[0].x, r.at(-1).z - r[0].z), 0);
  assert.ok(patches.length * PATCH > length * 0.93 && patches.length * PATCH < length * 1.03, `${patches.length} patches on ${length} m`);
  const sprays = hedgeSprays(), n = sprays.position.length / 9;
  assert.ok(n > 300 && n < 520, `${n} triangles in a patch`);
  // The nearest 60 m each way: what a car beside the hedge ever sees.
  assert.ok(LEAF_REACH <= 60 && (2 * LEAF_REACH / PATCH) * n < 45000);
  // Leaves grow out of the hedge on both faces and the top, never into the sidewalk.
  for (let i = 0; i < sprays.position.length; i += 3) {
    const [x, y, z] = sprays.position.slice(i, i + 3);
    assert.ok(Math.abs(z) < PIER5_HEDGE.scale[2] / 2 + 0.3 && y > -0.05 && y < 1.12 && Math.abs(x) < PATCH / 2 + 0.3, `${x} ${y} ${z}`);
  }
});

test('a row of trees stands behind the hedge opposite Pier 5, clear of walls and roads', () => {
  const hedge = pier5Hedge(roads), e = edge('c12554101'), F = edgeFrame(e.points);
  assert.ok(PIER5_TREES.length >= 14 && new Set(PIER5_TREES.map((t) => t[0])).size === PIER5_TREES.length);
  for (const [id, x, z, , height, width] of PIER5_TREES) {
    const behind = F.project(x, z).lateral - (e.widthM / 2 + PIER5_HEDGE.setback);
    assert.ok(behind > 2.5 && behind < 6, `${id} stands ${behind} m behind`);
    assert.ok(hedge.some((h) => Math.hypot(h.x - x, h.z - z) < 8), `${id} is beside the hedge`);
    assert.ok(height >= 7 && height <= 12 && width >= 5 && width <= 9);
    for (let a = 0; a < 6.28; a += 0.4) assert.ok(!solidAt(world, x + Math.cos(a) * width * 0.4, z + Math.sin(a) * width * 0.4, 0.2), `${id} touches a wall`);
  }
});

test('the four crosswalks of Castro and 18th Streets are rainbows from curb to curb, on the road', () => {
  const bars = castroCrosswalks(roads);
  assert.equal(bars.length, 4 * 18 * 2);
  assert.equal(new Set(bars.map((b) => b.color)).size, 6);
  for (const { a, b, width } of bars) {
    const [x, z] = CASTRO_RAINBOW.at, r = [a, b].map((p) => Math.hypot(p[0] - x, p[1] - z));
    assert.ok(width > 0.5 && width < 0.65 && Math.min(...r) > 6.2 && Math.max(...r) < 11.5);
  }
});
