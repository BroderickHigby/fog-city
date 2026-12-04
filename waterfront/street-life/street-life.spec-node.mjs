// LC_ALL=C node --test waterfront/street-life/street-life.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildKit, CAR_TYPES } from './kit.mjs';
import { planBuilding, planKerb, roadIndex, districtLookup, pointGrid, styleOf, kerbSides } from './plan.mjs';
import { EXCLUDED_IDS } from './excluded-ids.mjs';

const tiles = new URL('../../public/tiles/sf/', import.meta.url);
const json = (f) => JSON.parse(readFileSync(new URL(f, tiles), 'utf8'));
const roads = json('roads.json');
const index = roadIndex(roads);
const district = districtLookup(json('districts.json'));
const flat = () => 50;

test('every kit piece is a closed set of finite triangles with all attributes', () => {
  const kit = buildKit();
  assert.ok(Object.keys(kit).length >= 30);
  for (const [name, g] of Object.entries(kit)) {
    const n = g.vertexCount;
    assert.ok(n > 0, name);
    for (const a of [g.pos, g.nrm, g.col]) assert.equal(a.length, n * 3, name);
    assert.equal(g.paint.length, n, name);
    assert.equal(g.glow.length, n, name);
    assert.ok(g.pos.every(Number.isFinite) && g.nrm.every(Number.isFinite), name);
    assert.ok(g.idx.every((i) => i >= 0 && i < n), name);
  }
  // Budgets: a near car about 150 triangles, a far car under 40, a two-storey bay under 260.
  for (const t of CAR_TYPES) {
    assert.ok(kit['car-' + t.id].triangles < 200, t.id + ' ' + kit['car-' + t.id].triangles);
    assert.ok(kit['carfar-' + t.id].triangles < 40, t.id);
  }
  assert.ok(kit['bay-a2'].triangles < 260, String(kit['bay-a2'].triangles));
  assert.ok(kit['bayfar-a2'].triangles < 60);
});

test('styles follow the year and the district', () => {
  const b = (year, use = 'Single Family Residential') => ({ meta: { year, use } });
  assert.equal(styleOf(b(1890), 'Marina'), 'victorian');
  assert.equal(styleOf(b(1912), 'Mission'), 'edwardian');
  assert.equal(styleOf(b(1931), 'Marina'), 'marina');
  assert.equal(styleOf(b(1931), 'Russian Hill'), 'stucco');
  assert.equal(styleOf(b(1975), 'Mission'), 'modern');
  assert.equal(styleOf(b(1900, 'Commercial Office'), 'Mission'), 'commercial');
  assert.equal(district(-3500, 2150), 'Hayes Valley');
});

test('a Western Addition tile gets bays, cornices, garages and stairs on its street faces only', () => {
  const tile = json('t-8_4.collider.json');
  const counts = {};
  let garages = 0, faces = 0;
  for (const b of tile.buildings) {
    if (EXCLUDED_IDS.has(b.id)) continue;
    const { pieces, garages: g } = planBuilding(b, { index, ground: (x, z) => b.baseY, district, shops: new Map() });
    garages += g.length;
    for (const p of pieces) {
      counts[p.piece.replace(/\d$/, '')] = (counts[p.piece.replace(/\d$/, '')] ?? 0) + 1;
      assert.ok([p.x, p.y, p.z, p.angle, p.sx, p.sy, p.sz].every(Number.isFinite), JSON.stringify(p));
      assert.ok(p.sx > 0.2 && p.sx < 3 && p.sy > 0.2 && p.sy < 3, JSON.stringify(p));
    }
    if (pieces.length) faces++;
  }
  console.log('t-8_4', faces, 'buildings', counts, 'garages', garages);
  assert.ok((counts['bay-a'] ?? 0) + (counts['bay-s'] ?? 0) > 100);
  assert.ok(counts.cornice > 100);
  assert.ok(counts.stairs > 30 && counts.door > 50 && garages > 20);
});

test('kerb plan: cars keep off hydrants, driveways and corners; trees keep off buildings', () => {
  const box = [-4000, 2000, -3500, 2500];
  const rules = new Map();
  for (const r of json('parking.json').rules) { const k = r.edge + '/' + r.side; if (!rules.has(k)) rules.set(k, new Set()); rules.get(k).add(r.kind); }
  const degree = new Map();
  for (const e of roads.edges) for (const n of [e.a, e.b]) degree.set(n, (degree.get(n) ?? 0) + 1);
  const hydrantPts = json('hydrants.json').hydrants.map((h) => [h.x, h.z]);
  const garagePts = [[-3700, 2200, 2.2]];
  const { cars, trees } = planKerb(box, { roads, rules, degree, ground: flat, hydrants: pointGrid(hydrantPts), garages: pointGrid(garagePts), trees: pointGrid([]), district, buildings: [] });
  console.log('cars', cars.length, 'trees', trees.length);
  assert.ok(cars.length > 500, String(cars.length));
  for (const c of cars) {
    assert.ok(c.x >= box[0] && c.x < box[2] && c.z >= box[1] && c.z < box[3]);
    for (const h of hydrantPts) assert.ok(Math.hypot(h[0] - c.x, h[1] - c.z) >= c.half + 2.2 - 1e-6);
  }
  // No two cars overlap.
  const sorted = [...cars];
  for (let i = 0; i < sorted.length; i++) for (let j = i + 1; j < sorted.length; j++) {
    const a = sorted[i], b = sorted[j];
    assert.ok(Math.hypot(a.x - b.x, a.z - b.z) > 2.2, a.id + ' ' + b.id);
  }
  assert.ok(trees.length > 50);
  // Narrow one-lane streets with no room for a parking lane get no cars.
  assert.deepEqual(kerbSides({ kind: 'residential', widthM: 7.8, lanes: 2 }, new Map()), []);
});

test('no parked car within 6 m of any postcard camera (scripts/qa/waterfront/postcards.json)', async () => {
  const { POSTCARD_CAMERAS } = await import('./postcard-cameras.mjs');
  const { postcardEyes } = await import('./make-cameras.mjs');
  const { POSTCARD_CLEAR_M } = await import('./plan.mjs');
  const views = JSON.parse(readFileSync(new URL('../../scripts/qa/waterfront/postcards.json', import.meta.url), 'utf8'));
  // The game's camera list is the postcards file's (regenerate with make-cameras.mjs).
  assert.deepEqual(POSTCARD_CAMERAS, postcardEyes(views));
  const rules = new Map();
  for (const r of json('parking.json').rules) { const k = r.edge + '/' + r.side; if (!rules.has(k)) rules.set(k, new Set()); rules.get(k).add(r.kind); }
  const degree = new Map();
  for (const e of roads.edges) for (const n of [e.a, e.b]) degree.set(n, (degree.get(n) ?? 0) + 1);
  let checked = 0;
  for (const v of views) {
    const [x, y, z] = v.pose;
    const ground = () => y - 2; // every camera counts as a street camera here (the strictest case)
    const box = [x - 60, z - 60, x + 60, z + 60];
    const { cars } = planKerb(box, { roads, rules, degree, ground, district, buildings: [] });
    for (const c of cars) {
      const end = Math.max(0, Math.hypot(c.x - x, c.z - z) - c.half);
      assert.ok(end > POSTCARD_CLEAR_M, `${v.id}: car ${c.id} ${end.toFixed(2)} m from the camera`);
    }
    checked += cars.length;
  }
  console.log('cars near postcard cameras checked', checked);
  // Without the rule, some camera has a car closer than that (the rule does something).
  const near = views.some((v) => {
    const [x, y, z] = v.pose;
    const { cars } = planKerb([x - 60, z - 60, x + 60, z + 60], { roads, rules, degree, ground: () => y - 2, district, buildings: [], cameras: [] });
    return cars.some((c) => Math.hypot(c.x - x, c.z - z) - c.half <= POSTCARD_CLEAR_M);
  });
  assert.ok(near);
});

test('every kerb car names its type and its contact patch piece', () => {
  const kit = buildKit();
  const { cars } = planKerb([-4000, 2000, -3800, 2200], { roads, rules: new Map(), degree: new Map(), ground: flat, district, buildings: [] });
  assert.ok(cars.length > 20);
  for (const c of cars) { assert.ok(kit[c.patch], c.patch); assert.ok(CAR_TYPES.some((t) => t.id === c.type)); assert.ok(kit[c.patch].triangles <= 2); }
});

test('a kerb car is a vehicle the player can use: its heading, model and body follow the plan', async () => {
  const { kerbCar, kerbHeading, withoutTaken, REAL_CAR_MODELS } = await import('./kerb-cars.mjs');
  const { vehicleBody, vehicleCircles } = await import('../street-vehicles.mjs');
  // The kit's nose is +z turned by `angle`; the game's forward is (sin h, -cos h).
  for (const angle of [0, 0.7, Math.PI / 2, -2.2, Math.PI]) {
    const h = kerbHeading(angle);
    assert.ok(Math.abs(Math.sin(h) - Math.sin(angle)) < 1e-9 && Math.abs(-Math.cos(h) - Math.cos(angle)) < 1e-9);
  }
  for (const t of CAR_TYPES) assert.ok(REAL_CAR_MODELS[t.id], 'every kit car has a fleet model: ' + t.id);
  const box = [-1500, 500, -1000, 1000];
  const { cars } = planKerb(box, { roads, rules: new Map(), degree: new Map(), ground: flat });
  assert.ok(cars.length > 20);
  for (const c of cars.slice(0, 40)) {
    const k = kerbCar(c);
    assert.equal(kerbCar(c), k, 'made once per car');
    assert.equal(k.key, 'kerb:' + c.id);
    assert.equal(k.model.id, REAL_CAR_MODELS[c.type]);
    assert.deepEqual([k.x, k.z, k.state.x, k.state.z, k.state.heading], [c.x, c.z, c.x, c.z, k.heading]);
    // The driven car stands where the kerb's own obstacle circles are: the same line, nose first.
    const fx = Math.sin(c.angle), fz = Math.cos(c.angle);
    const [tail, , nose] = vehicleCircles({ state: k.state, model: k.model });
    assert.ok((nose.x - tail.x) * fx + (nose.z - tail.z) * fz > 0);
    assert.ok(Math.abs((nose.x - tail.x) * fz - (nose.z - tail.z) * fx) < 1e-6);
    // The walker's body is the shape a parked car gives (vehicleBody), on the kerb car's own length.
    const like = vehicleBody({ id: k.key, state: { ...k.state, speed: 0, lateral: 0 }, model: k.model });
    assert.equal(k.body.kind, like.kind);
    assert.equal(k.body.height, like.height);
    assert.equal(k.body.box.heading, like.box.heading);
    assert.equal(k.body.box.hw, like.box.hw);
    assert.equal(k.body.box.hl, c.half);
  }
  const taken = new Set([cars[3].id]);
  assert.equal(withoutTaken(cars, new Set()), cars);
  const left = withoutTaken(cars, taken);
  assert.equal(left.length, cars.length - 1);
  assert.ok(!left.includes(cars[3]));
});

test('no kerb car anywhere in the city stands in another road: not in a junction, not in the far carriageway', async () => {
  // (owner, 2026-12-04: "random cars sitting in the middle of the road ... traffic in the middle of every
  // intersection". About 9,000 of the city's 308,000 kerb cars were planned inside a cross street's lanes.)
  const { insideAnotherRoad, KERB_INTRUDE_M } = await import('./plan.mjs');
  const rules = new Map();
  for (const r of json('parking.json').rules) { const k = r.edge + '/' + r.side; if (!rules.has(k)) rules.set(k, new Set()); rules.get(k).add(r.kind); }
  const degree = new Map();
  for (const e of roads.edges) for (const n of [e.a, e.b]) degree.set(n, (degree.get(n) ?? 0) + 1);
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const e of roads.edges) for (const [x, z] of e.points) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
  const { cars } = planKerb([x0 - 1, z0 - 1, x1 + 1, z1 + 1], { roads, rules, degree, ground: flat, buildings: [], cameras: [] });
  assert.ok(cars.length > 250000, String(cars.length));
  const index = roadIndex(roads), own = new Map(roads.edges.map((e, i) => [String(e.id), i]));
  for (const c of cars) {
    const mine = own.get(c.id.replace(/[RL]:\d+$/, ''));
    assert.ok(!insideAnotherRoad(index, mine, c.x, c.z, KERB_INTRUDE_M + 0.01), `${c.id} at ${c.x.toFixed(0)}, ${c.z.toFixed(0)} stands in another road`);
  }
  // Bryant St at The Embarcadero: three cars stood in The Embarcadero's lanes (the owner's screenshot).
  assert.ok(!cars.some((c) => Math.hypot(c.x - 508, c.z - 932) < 14), 'the mouth of Bryant St is clear');
  // The median side of a divided road has no cars (The Embarcadero, where its two carriageways meet at Bryant St).
  assert.ok(!cars.some((c) => /^c1254[89][12]01L:/.test(c.id)), 'no cars along The Embarcadero median');
});

// First-race polish (owner, 2026-12-03: "get the other cars to render properly"): past 80 m a kerb car was its far
// form, a plain dark box, in the open lots along The Embarcadero that the first race drives by.
test('a kerb car keeps its detailed form to 150 m and more; the far form is the box it was', async () => {
  const { RANGES } = await import('./index.js');
  assert.ok(RANGES.carNear >= 150, 'detailed to ' + RANGES.carNear + ' m');
  assert.ok(RANGES.carNear < RANGES.carFar, 'then the far form, to ' + RANGES.carFar + ' m');
  const kit = buildKit();
  for (const t of CAR_TYPES) {
    const near = kit[`car-${t.id}`].idx.length / 3, far = kit[`carfar-${t.id}`].idx.length / 3;
    assert.ok(far <= 40, `${t.id}: the far form is a box (${far} triangles)`);
    assert.ok(near >= 4 * far, `${t.id}: the detailed car is a car (${near} triangles)`);
    // (the cost of holding it further: a detailed car stays a few hundred triangles)
    assert.ok(near <= 400, `${t.id}: ${near} triangles`);
  }
});
