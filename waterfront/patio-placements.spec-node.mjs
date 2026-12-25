// node --test waterfront/patio-placements.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { junctionsOf, planPatios, planTownPatios, TOWN_STREETS, PATIO_CAP, PATIO_SKIP, PATIO_BY_CATEGORY } from './patio-placements.mjs';
import { patioPlan, townPlan, PATIO_PLAN, TOWN_PLAN } from './patio-plan.mjs';

const json = (path) => JSON.parse(readFileSync(new URL('../public/' + path, import.meta.url)));
const storefronts = json('tiles/sf/storefronts.json').storefronts;
const roads = json('tiles/sf/roads.json');
const kit = json('models/patio/patio.json');
const stops = json('tiles/sf/muni.json').stops;
const plan = planPatios({ storefronts, roads, kit, stops });
const shops = new Map(storefronts.map((s) => [s.id, s]));

test('places a capped, deterministic set on the played streets', () => {
  assert.ok(plan.length >= 12 && plan.length <= PATIO_CAP, 'count ' + plan.length);
  assert.deepEqual(planPatios({ storefronts, roads, kit, stops }), plan);
  for (const street of ['Chestnut St', 'The Embarcadero', '3rd St']) assert.ok(plan.some((p) => p.street === street), street);
});

test('the plan in the game\'s code is made from today\'s shops, stops, roads and kit', () => {
  const made = JSON.parse(readFileSync(PATIO_PLAN, 'utf8'));
  assert.deepEqual(made, patioPlan(), 'run: node waterfront/patio-plan.mjs');
  const others = JSON.parse(readFileSync(TOWN_PLAN, 'utf8'));
  assert.deepEqual(others, townPlan(), 'run: node waterfront/patio-plan.mjs');
  assert.ok(made.length > plan.length, 'and the tables of the terrace');
  const models = new Set([...kit.items, ...kit.groups].map((entry) => entry.id));
  for (const p of [...made, ...others]) assert.ok(models.has(p.kind) && p.key && (p.lane || p.floorY !== undefined || p.probes.length === 6), p.key);
});

test('never uses the weak items', () => {
  for (const p of plan) assert.ok(!PATIO_SKIP.includes(p.kind), p.kind);
});

test('main groups follow the shop category', () => {
  for (const p of plan.filter((q) => q.kind.startsWith('group-') && q.kind !== 'group-parklet-umbrellas')) {
    assert.ok(PATIO_BY_CATEGORY[p.category].includes(p.kind), p.category + ' got ' + p.kind);
  }
  assert.ok(plan.some((p) => p.kind === 'group-parklet-umbrellas'));
  assert.ok(plan.some((p) => p.kind === 'ai-barista-kiosk'));
});

test('sidewalk pieces stand against the wall, beside the door, facing along the front', () => {
  for (const p of plan.filter((q) => !q.lane)) {
    const s = shops.get(p.shop), ox = Math.sin(s.heading), oz = -Math.cos(s.heading);
    const out = (p.x - s.x) * ox + (p.z - s.z) * oz, along = (p.x - s.x) * Math.cos(s.heading) + (p.z - s.z) * Math.sin(s.heading);
    assert.ok(Math.abs(out - (-0.3 + 0.1 + p.depth / 2)) < 1e-6, 'against the wall');
    assert.ok(Math.abs(along) >= p.width / 2 + 1.4 - 1e-6, 'door stays clear');
    assert.ok(Math.abs(p.yaw + s.heading) < 1e-9, 'yaw = -heading');
    // The street-side probes sit past the patio by the 1.5 m clear path plus the 0.6 m kerb zone.
    const far = Math.max(...p.probes.map((q) => (q.x - s.x) * ox + (q.z - s.z) * oz));
    assert.ok(far - out >= p.depth / 2 + 1.5 + 0.6 - 0.11);
  }
});

test('patios keep apart from each other', () => {
  const main = plan.filter((p) => !p.lane && !['ai-barista-kiosk', 'flamingo-shades', 'chess-table'].includes(p.kind));
  for (let i = 0; i < main.length; i++) for (let j = i + 1; j < main.length; j++) {
    assert.ok(Math.hypot(main[i].x - main[j].x, main[i].z - main[j].z) >= 24);
  }
});

const town = planTownPatios({ storefronts, roads, kit, stops, before: plan });
test('the shopping streets of the other districts have sets too, from Columbus Avenue to the avenues', () => {
  const streets = new Set(town.filter((p) => p.kind.startsWith('group-')).map((p) => p.street));
  assert.ok(streets.size >= 25, streets.size + ' streets');
  for (const s of streets) assert.ok(TOWN_STREETS.includes(s), s);
  for (const s of ['Columbus Ave', 'Valencia St', 'Clement St', 'Haight St']) assert.ok(town.filter((p) => p.street === s && p.kind.startsWith('group-')).length >= 7, s);
  assert.deepEqual(planTownPatios({ storefronts, roads, kit, stops, before: plan }), town);
  assert.equal(new Set([...plan, ...town].map((p) => p.key)).size, plan.length + town.length);
});

test('a set of theirs is off every corner, stop and door, and clear of the older sets', () => {
  const corners = junctionsOf(roads), doors = storefronts.filter((s) => PATIO_BY_CATEGORY[s.category]);
  for (const p of town) {
    const s = shops.get(p.shop), dist = (q) => Math.hypot(q.x - p.x, q.z - p.z);
    assert.ok(!p.lane && !PATIO_SKIP.includes(p.kind));
    assert.ok(corners.every((j) => dist(j) >= 9 + 3 + p.width / 2), 'corner ' + p.key);
    assert.ok(stops.every((q) => dist(q) >= 12), 'stop ' + p.key);
    const tx = Math.cos(s.heading), tz = Math.sin(s.heading);
    for (const d of doors) if (dist(d) < 5 && Math.abs((d.x - p.x) * tz - (d.z - p.z) * tx) < 1.5)
      assert.ok(Math.abs((d.x - p.x) * tx + (d.z - p.z) * tz) >= p.width / 2 + 1.4 - 1e-6, 'door ' + p.key);
    if (p.kind.startsWith('group-')) assert.ok(plan.every((q) => q.kind === 'group-parklet-umbrellas' || dist(q) >= 24 || !q.kind.startsWith('group-')), 'older set ' + p.key);
  }
});

test('a long row of tables carries a small set beside the same door, for where the next house stands proud', () => {
  const rows = planTownPatios({ storefronts, roads, kit, stops, before: plan }).filter((p) => p.kind === 'group-restaurant-row');
  assert.ok(rows.length > 100);
  for (const p of rows) {
    assert.equal(p.or.kind, 'bistro-set');
    assert.equal(p.or.shop, p.shop);
    assert.ok(Math.hypot(p.or.x - p.x, p.or.z - p.z) < p.width / 2, 'inside the ground the row was given');
  }
});
