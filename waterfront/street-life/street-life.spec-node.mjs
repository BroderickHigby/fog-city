// LC_ALL=C node --test waterfront/street-life/street-life.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildKit, CAR_TYPES } from './kit.mjs';
import { planBuilding, planKerb, roadIndex, sharedRoadIndex, districtLookup, pointGrid, styleOf, kerbSides } from './plan.mjs';
import { EXCLUDED_IDS } from './excluded-ids.mjs';
import { decodeColliderPack } from '../../src/sim/pack.ts';

const tiles = new URL('../../public/tiles/sf/', import.meta.url);
const json = (f) => JSON.parse(readFileSync(new URL(f, tiles), 'utf8'));
const roads = json('roads.json');
const index = roadIndex(roads);
const district = districtLookup(json('districts.json'));
const flat = () => 50;

test('parking and building fronts reuse the default grid only for the same street graph', () => {
  const block = {edges: roads.edges.slice(0, 16)};
  const cached = sharedRoadIndex(block);
  assert.ok(cached.grid.size > 0);
  assert.deepEqual(cached, roadIndex(block));
  assert.equal(sharedRoadIndex(block), cached);
  assert.notEqual(sharedRoadIndex({...block}), cached);
  assert.equal(roadIndex(block, 20).cell, 20);
  assert.equal(sharedRoadIndex(block).cell, 40);
});

test('every kit piece is a closed set of finite triangles with all attributes', () => {
  const kit = buildKit();
  assert.ok(Object.keys(kit).length >= 30);
  for (const [name, g] of Object.entries(kit)) {
    const n = g.vertexCount;
    assert.ok(n > 0, name);
    for (const a of [g.pos, g.nrm, g.col]) assert.equal(a.length, n * 3, name);
    assert.equal(g.paint.length, n, name);
    assert.equal(g.glow.length, n, name);
    assert.equal(g.pane.length, n * 4, name);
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

test('doors, garages and shopfronts stand in front of the wall, which has no hole behind them', () => {
  const kit = buildKit();
  for (const name of ['door', 'garage', 'shopfront']) {
    const { pos, nrm } = kit[name];
    for (let i = 0; i < pos.length; i += 3) {
      // A panel that faces the street must not lie in or behind the plane of the wall (z = 0).
      if (nrm[i + 2] > .9) assert.ok(pos[i + 2] > .01, `${name} vertex ${i / 3} z ${pos[i + 2]}`);
    }
  }
  const panes = (name) => kit[name].pane.filter((_, i) => i % 4 === 2).some((v) => v > 0);
  assert.ok(panes('shopfront') && panes('bay-a2'));
  assert.ok(!panes('garage'));
});

test('every kerb-car tier meets the same road at both axles without shifting the roof', () => {
  const kit = buildKit();
  for (const t of CAR_TYPES) for (const prefix of ['car-', 'carfar-']) {
    const name = prefix + t.id, { pos } = kit[name];
    const y = pos.filter((_, i) => i % 3 === 1);
    assert.equal(Math.max(...y), t.roof, name);
    for (const side of [-1, 1]) for (const end of [-1, 1]) {
      const wheel = y.filter((_, i) => pos[3*i] * side > .6 && pos[3*i+2] * end > 1);
      assert.equal(Math.min(...wheel), 0, name);
    }
  }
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
  const { cars, trees } = planKerb(box, { roads, rules, degree, ground: flat, hydrants: pointGrid(hydrantPts), garages: pointGrid(garagePts), trees: pointGrid([]), district, buildings: [], packed: true });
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
    const { cars } = planKerb(box, { roads, rules, degree, ground, district, buildings: [], packed: true });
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
  const { cars } = planKerb([-4000, 2000, -3800, 2200], { roads, rules: new Map(), degree: new Map(), ground: flat, district, buildings: [], packed: true });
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
  const { cars } = planKerb([x0 - 1, z0 - 1, x1 + 1, z1 + 1], { roads, rules, degree, ground: flat, buildings: [], cameras: [], packed: true });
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

test('no curb car anywhere in the city stands in the lanes of a divided street that goes straight over a crossing', () => {
  // (Van Ness Ave at Broadway, 2026-12-25: the mission's driver kept to his lane at 77 mph and hit a parked sedan in the middle of the crossing)
  const box = roads.edges.reduce((b, e) => { for (const [x, z] of e.points) { b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], z); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], z); } return b; }, [Infinity, Infinity, -Infinity, -Infinity]);
  const degree = new Map();
  for (const e of roads.edges) for (const n of [e.a, e.b]) degree.set(n, (degree.get(n) ?? 0) + 1);
  const { cars } = planKerb([box[0] - 1, box[1] - 1, box[2] + 1, box[3] + 1], { roads, rules: new Map(), degree, ground: flat, buildings: [], cameras: [], packed: true });
  assert.ok(cars.length > 250000, String(cars.length));
  const cells = new Map(), cell = (x, z) => Math.floor(x / 20) + ',' + Math.floor(z / 20);
  for (const c of cars) { const k = cell(c.x, c.z); if (!cells.has(k)) cells.set(k, []); cells.get(k).push(c); }
  // One carriageway goes on as the next: the same name, one way, and the other carriageway goes the same way back.
  const oneWay = roads.edges.filter((e) => e.oneway && e.name && e.points.length > 2), pairs = new Set(oneWay.map((e) => e.name + e.a + '>' + e.b));
  const divided = oneWay.filter((e) => pairs.has(e.name + e.b + '>' + e.a));
  let crossings = 0;
  const bad = [];
  for (const e of divided) for (const before of divided) {
    if (before.b !== e.a || before.name !== e.name || before.a === e.b) continue;
    const [ax, az] = before.points.at(-2), [bx, bz] = e.points[1], l = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / l, uz = (bz - az) / l;
    const [px, pz] = before.points.at(-3), [nx, nz] = e.points[2];
    if ((ax - px) * ux + (az - pz) * uz < 0.88 * Math.hypot(ax - px, az - pz) || (nx - bx) * ux + (nz - bz) * uz < 0.88 * Math.hypot(nx - bx, nz - bz)) continue; // (it turns here)
    crossings++;
    // (the middle of each of its lanes, and a car's half width beside it)
    const lanes = Math.max(1, e.lanes ?? 1), w = Math.min(3.5, Math.min(before.widthM, e.widthM) / lanes);
    for (let lane = 0; lane < lanes; lane++) for (let s = 0; s <= l; s += 1) {
      const d = (lane + 0.5 - lanes / 2) * w, x = ax + ux * s - uz * d, z = az + uz * s + ux * d;
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const c of cells.get(cell(x + i * 20, z + j * 20)) ?? []) {
        const fx = Math.sin(c.angle), fz = Math.cos(c.angle), dx = x - c.x, dz = z - c.z;
        if (Math.abs(dx * fx + dz * fz) < c.half && Math.abs(dx * fz - dz * fx) < c.r + 0.4) bad.push(`${c.id} (${c.x.toFixed(0)}, ${c.z.toFixed(0)}) ${e.name}`);
      }
    }
  }
  assert.ok(crossings > 800, String(crossings));
  assert.deepEqual([...new Set(bad)], []);
  assert.ok(!cars.some((c) => Math.hypot(c.x + 2628.3, c.z + 19.9) < 3), 'Van Ness Ave at Broadway');
});

test('no kerb car anywhere in the city stands across its own street\'s lane on the inside of a bend', async () => {
  // (2026-12-04: Ride Along's driver, turning off Marina Blvd down Avila St on its first fare from the Marina
  // start, met a parked hatch end on. Avila St's line swings 43 degrees 17 m short of the junction, and
  // the car at the inside of the turn stood at the old angle, a metre from the next piece's centre line:
  // about 1,600 of the city's 291,000 kerb cars stood so, most on hill roads (Twin Peaks Blvd).)
  const { lineDistance, sharpBends, KERB_BEND_M, KERB_CUT_M } = await import('./plan.mjs');
  const degree = new Map();
  for (const e of roads.edges) for (const n of [e.a, e.b]) degree.set(n, (degree.get(n) ?? 0) + 1);
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const e of roads.edges) for (const [x, z] of e.points) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
  const { cars } = planKerb([x0 - 1, z0 - 1, x1 + 1, z1 + 1], { roads, rules: new Map(), degree, ground: flat, buildings: [], cameras: [], packed: true });
  assert.ok(cars.length > 250000, String(cars.length));
  const edges = new Map(roads.edges.map((e) => [String(e.id), e])), widths = new Map(CAR_TYPES.map((t) => [t.id, t.W]));
  const astray = [];
  for (const c of cars) {
    const e = edges.get(c.id.replace(/[RL]:\d+$/, ''));
    // The kerb row's own distance from the street's line (planKerb: 0.3 m in from the kerb), and the car's middle and two ends.
    const row = e.widthM / 2 - widths.get(c.type) / 2 - 0.3, fx = Math.sin(c.angle), fz = Math.cos(c.angle);
    const least = Math.min(...[0, c.half, -c.half].map((a) => lineDistance(e.points, c.x + fx * a, c.z + fz * a)));
    if (least < row - KERB_BEND_M - 0.1) astray.push(`${c.id} at ${c.x.toFixed(1)}, ${c.z.toFixed(1)}: ${least.toFixed(2)} m from the line, its row ${row.toFixed(2)} m`);
  }
  assert.equal(astray.length, 0, `${astray.length} kerb cars stand in their own street's lane: ${astray.slice(0, 5).join('; ')}`);
  // Avila St at Marina Blvd: the hatch the cab met.
  assert.ok(!cars.some((c) => Math.hypot(c.x + 4078.7, c.z + 1159.0) < 2.5), 'no car across the lane at the top of Avila St');
  // A street bent 40 degrees in the middle: the inside of the turn is left open, the outside and the straights keep their cars.
  const bend = [[0, 0], [0, -120], [120 * Math.sin(0.7), -120 - 120 * Math.cos(0.7)]];
  const one = { nodes: [], edges: [{ id: 'bent', a: 'n1', b: 'n2', name: 'Bent St', kind: 'residential', widthM: 11, lanes: 2, oneway: false, points: bend }] };
  const planned = planKerb([-400, -400, 400, 400], { roads: one, rules: new Map(), degree: new Map([['n1', 1], ['n2', 1]]), ground: flat, cameras: [], packed: true }).cars;
  assert.ok(planned.length > 45, String(planned.length));
  for (const c of planned) {
    const fx = Math.sin(c.angle), fz = Math.cos(c.angle);
    for (const a of [0, c.half, -c.half]) assert.ok(lineDistance(bend, c.x + fx * a, c.z + fz * a) > 3.6, `${c.id} reaches ${lineDistance(bend, c.x + fx * a, c.z + fz * a).toFixed(2)} m from the line`);
  }
  assert.ok(planned.some((c) => Math.hypot(c.x, c.z + 120) < 9), 'the outside of the turn keeps a car');
  // (nor a tail at the bend itself on its inside: the cab cuts it by half a metre and brushed one on Avila St, 2026-12-24)
  assert.deepEqual(sharpBends(bend), [{ s: 120, side: 'R' }]);
  for (let i = 0; i < 40; i++) { // (each id has a row of its own)
    const roads = { nodes: [], edges: [{ ...one.edges[0], id: 'bent' + i }] };
    const { cars } = planKerb([-400, -400, 400, 400], { roads, rules: new Map(), degree: new Map([['n1', 1], ['n2', 1]]), ground: flat, cameras: [], packed: true });
    for (const c of cars) if (/R:/.test(c.id)) assert.ok(Math.hypot(c.x, c.z + 120) - c.half > KERB_CUT_M - 1, `${c.id} stands beside the bend`);
  }
  // (and in the thinner rows the game plans: the spot the cab brushes at the top of Avila St is open)
  const today = planKerb([-4140, -1200, -4040, -1090], { roads, rules: new Map(), degree, ground: flat, buildings: [], cameras: [] }).cars;
  assert.ok(!today.some((c) => Math.hypot(c.x + 4078.7, c.z + 1159.0) < 4), 'the top of Avila St is open in the row as the game plans it');
});

test('no kerb car anywhere in the city stands in a building or over open water', () => {
  // (2026-12-04: about 5,900 of the city's 291,000 kerb cars were planned with part of the car inside a
  // building footprint, most in alleys the road graph lists 11 m wide (Quane St, Garden Walk, Taber Pl) and
  // on the outer kerb of a divided road's carriageways (Divisadero St, Guerrero St); 115 stood at water
  // level under a bridge deck or a wharf (3rd St, 4th St, Illinois St, Al Scoma Way).)
  const pack = decodeColliderPack(new Uint8Array(readFileSync(new URL('world.colliders.bin', tiles))));
  // The game's own footprints: the records of the tile colliders the buildings are drawn from.
  const buildings = [];
  for (const t of pack.tiles) for (const b of t.buildings) {
    let bx0 = Infinity, bx1 = -Infinity, bz0 = Infinity, bz1 = -Infinity;
    for (const [x, z] of b.footprint) { bx0 = Math.min(bx0, x); bx1 = Math.max(bx1, x); bz0 = Math.min(bz0, z); bz1 = Math.max(bz1, z); }
    buildings.push({ id: b.id, pts: b.footprint, box: [bx0, bx1, bz0, bz1] });
  }
  assert.ok(buildings.length > 150000, String(buildings.length));
  const fields = new Map(pack.tiles.map((t) => [t.ix + ',' + t.iz, t.ground]));
  const water = (x, z) => {
    const g = fields.get(Math.floor(x / pack.tileSizeM) + ',' + Math.floor(z / pack.tileSizeM));
    if (!g) return false;
    const i = Math.min(g.nx - 1, Math.max(0, Math.round((x - g.x0) / g.cellSizeM))), k = Math.min(g.nz - 1, Math.max(0, Math.round((z - g.z0) / g.cellSizeM)));
    return g.water[k * g.nx + i] === 1;
  };
  const rules = new Map();
  for (const r of json('parking.json').rules) { const k = r.edge + '/' + r.side; if (!rules.has(k)) rules.set(k, new Set()); rules.get(k).add(r.kind); }
  const degree = new Map();
  for (const e of roads.edges) for (const n of [e.a, e.b]) degree.set(n, (degree.get(n) ?? 0) + 1);
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const e of roads.edges) for (const [x, z] of e.points) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
  const { cars } = planKerb([x0 - 1, z0 - 1, x1 + 1, z1 + 1], { roads, rules, degree, ground: flat, buildings, water, cameras: [], packed: true });
  assert.ok(cars.length > 250000, String(cars.length));
  // The check is this test's own: a 50 m grid of the footprints and an even-odd point test.
  const cell = 50, grid = new Map();
  for (const b of buildings) for (let i = Math.floor(b.box[0] / cell); i <= Math.floor(b.box[1] / cell); i++) for (let k = Math.floor(b.box[2] / cell); k <= Math.floor(b.box[3] / cell); k++) {
    const key = i + ',' + k;
    if (!grid.has(key)) grid.set(key, []);
    grid.get(key).push(b);
  }
  const within = (pts, x, z) => {
    let odd = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const a = pts[i], b = pts[j];
      if ((a[1] > z) !== (b[1] > z) && x < (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]) + a[0]) odd = !odd;
    }
    return odd;
  };
  const building = (x, z) => (grid.get(Math.floor(x / cell) + ',' + Math.floor(z / cell)) ?? []).find((b) => x > b.box[0] && x < b.box[1] && z > b.box[2] && z < b.box[3] && within(b.pts, x, z));
  const inBuilding = [], onWater = [];
  for (const c of cars) {
    // (its width as drawn: the car type's, scaled with its length)
    const fx = Math.sin(c.angle), fz = Math.cos(c.angle), w = c.r * c.sx, sx = fz * w, sz = -fx * w;
    // Its middle, its two ends and its four corners.
    const spots = [[c.x, c.z], [c.x + fx * c.half, c.z + fz * c.half], [c.x - fx * c.half, c.z - fz * c.half]];
    for (const along of [c.half, -c.half]) for (const side of [1, -1]) spots.push([c.x + fx * along + sx * side, c.z + fz * along + sz * side]);
    const corners = spots.slice(3, 7);
    // (and a narrow footprint that crosses the car between those points: a footprint edge across a car edge,
    // or a footprint corner inside the car)
    const crosses = (b) => {
      const rect = [corners[0], corners[1], corners[3], corners[2]];
      const inRect = ([x, z]) => Math.abs((x - c.x) * fx + (z - c.z) * fz) < c.half && Math.abs((x - c.x) * sx + (z - c.z) * sz) < w * w;
      if (b.pts.some(inRect)) return true;
      const cut = (p, q, a, d) => { const o = (u, v, w) => Math.sign((v[0] - u[0]) * (w[1] - u[1]) - (v[1] - u[1]) * (w[0] - u[0])); return o(p, q, a) * o(p, q, d) < 0 && o(a, d, p) * o(a, d, q) < 0; };
      for (let i = 0; i < 4; i++) for (let k = 0, j = b.pts.length - 1; k < b.pts.length; j = k++) if (cut(rect[i], rect[(i + 1) % 4], b.pts[j], b.pts[k])) return true;
      return false;
    };
    const near = new Set();
    for (const [x, z] of corners) for (const b of grid.get(Math.floor(x / cell) + ',' + Math.floor(z / cell)) ?? []) near.add(b);
    const hit = spots.map(([x, z]) => building(x, z)).find(Boolean)
      ?? [...near].find((b) => !(c.x + c.half + w < b.box[0] || c.x - c.half - w > b.box[1] || c.z + c.half + w < b.box[2] || c.z - c.half - w > b.box[3]) && crosses(b));
    if (hit) inBuilding.push(`${c.id} at ${c.x.toFixed(1)}, ${c.z.toFixed(1)} in ${hit.id}`);
    if (spots.some(([x, z]) => water(x, z))) onWater.push(`${c.id} at ${c.x.toFixed(1)}, ${c.z.toFixed(1)}`);
  }
  assert.equal(inBuilding.length, 0, `${inBuilding.length} kerb cars stand in a building: ${inBuilding.slice(0, 5).join('; ')}`);
  assert.equal(onWater.length, 0, `${onWater.length} kerb cars stand on open water: ${onWater.slice(0, 5).join('; ')}`);
  // Quane St: a car stood inside the house at the street's north end (footprint 201006.0016508).
  assert.ok(!cars.some((c) => Math.hypot(c.x + 2758.2, c.z - 4320.4) < 2), 'no car in the house on Quane St');
  // The streets keep their cars.
  assert.ok(cars.length > 278000, String(cars.length)); // (none on the park's car-free streets: car-free.mjs)
});

test('the houses beside a tile are the same from a packed neighbour, and none is made for the question', async () => {
  const { footprintsNear, housesNear } = await import('./plan.mjs');
  const { decodeColliderPack, housesMade, houseAt, openColliderPack } = await import('../../src/sim/pack.ts');
  const { cutColliderPack } = await import('../load-time/start-area.mjs');
  const pack = readFileSync(new URL('../../public/tiles/sf/world.colliders.bin', import.meta.url));
  const [some] = cutColliderPack(pack, (ix, iz) => ix >= -7 && ix <= -5 && iz >= 7 && iz <= 9); // (round t-6_8)
  const own = decodeColliderPack(some).tiles, packed = openColliderPack(some).tiles, box = [-3000, 4000, -2500, 4500];
  let beside = 0;
  own.forEach((tile, i) => {
    const near = housesNear(box, packed[i]);
    assert.deepEqual(near, footprintsNear(box, tile.buildings), tile.tileId);
    assert.deepEqual(housesNear(box, tile), near, tile.tileId); // (a tile that is not packed)
    beside += tile.ix === -6 && tile.iz === 8 ? 0 : near.length;
  });
  assert.ok(beside > 20, String(beside));
  assert.equal(packed.reduce((n, tile) => n + housesMade(tile), 0), 0);
  assert.deepEqual(housesNear(box, undefined), []);
  // One that somebody has made already is taken as it is.
  const tile = packed.find(t => t.tileId === 't-6_8');
  assert.equal(housesNear(box, tile)[0].pts.length > 2 && houseAt(tile, 0).footprint.length > 2, true);
  assert.deepEqual(housesNear(box, tile), footprintsNear(box, own.find(t => t.tileId === 't-6_8').buildings));
});

test('a tile planned as the game plans it (its own footprints and its neighbours\') parks no car in a building', async () => {
  const { footprintsNear, rectTouchesRing } = await import('./plan.mjs');
  // A footprint well clear of the box is left out; one that reaches it is kept with its bounding box.
  const square = (x, z) => ({ footprint: [[x, z], [x + 10, z], [x + 10, z + 10], [x, z + 10]] });
  const kept = footprintsNear([0, 0, 500, 500], [square(-15, 100), square(-30, 100), square(505, 495), {}]);
  assert.deepEqual(kept.map((b) => b.box), [[-15, -5, 100, 110], [505, 515, 495, 505]]);
  // A car's rectangle against a wall: clear beside it, touching when a corner crosses it or the ring holds its middle.
  const ring = square(0, 0).footprint;
  assert.ok(!rectTouchesRing(ring, -1.2, 5, 0, 1, 2.4, 0.9));
  assert.ok(rectTouchesRing(ring, -0.8, 5, 0, 1, 2.4, 0.9));
  assert.ok(rectTouchesRing(ring, 5, 5, 0, 1, 2.4, 0.9));
  assert.ok(rectTouchesRing(ring, -1.5, -1.5, Math.SQRT1_2, Math.SQRT1_2, 2.4, 0.9));
  assert.ok(!rectTouchesRing(ring, -3, -3, Math.SQRT1_2, -Math.SQRT1_2, 2.4, 0.9));
  // Quane St (tile t-6_8) and Osgood Pl (t-2_-1): alleys the road graph lists 11 m wide.
  const rules = new Map(), degree = new Map();
  for (const e of roads.edges) for (const n of [e.a, e.b]) degree.set(n, (degree.get(n) ?? 0) + 1);
  for (const [ix, iz] of [[-6, 8], [-2, -1]]) {
    const box = [ix * 500, iz * 500, ix * 500 + 500, iz * 500 + 500];
    const buildings = [];
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      let tile = null;
      try { tile = json(`t${ix + dx}_${iz + dz}.collider.json`); } catch { /* No such tile: the bay. */ }
      buildings.push(...footprintsNear(box, tile?.buildings, dx || dz ? 8 : Infinity));
    }
    assert.ok(buildings.length > 300, String(buildings.length));
    const { cars } = planKerb(box, { roads, rules, degree, ground: flat, district, buildings, cameras: [], packed: true });
    assert.ok(cars.length > 150, String(cars.length));
    for (const c of cars) {
      const fx = Math.sin(c.angle), fz = Math.cos(c.angle);
      for (const b of buildings) {
        if (c.x < b.box[0] - 4 || c.x > b.box[1] + 4 || c.z < b.box[2] - 4 || c.z > b.box[3] + 4) continue;
        assert.ok(!rectTouchesRing(b.pts, c.x, c.z, fx, fz, c.half, c.r), `${c.id} at ${c.x.toFixed(1)}, ${c.z.toFixed(1)} stands in a building`);
      }
    }
  }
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

test('behind the loading poster the pieces are chosen from where the game opens, not from 10 m beside it', async t => {
  const T = await import('three');
  const { createStreetLife, RANGES } = await import('./index.js');
  const { phase } = await import('../air-perf/ready.js');
  t.after(() => { phase.settling = false; });
  const scene = new T.Scene(), life = createStreetLife(scene, { roads, ground: () => 0, distanceBodies: Promise.resolve(null) });
  t.after(() => life.dispose());
  await life.loaded;
  const geometry = new T.BufferGeometry();
  geometry.userData.fcBuildings = [];
  life.prepare('t-8_4', geometry, new T.Matrix4(), scene, new Map());
  const camera = { position: new T.Vector3(-3750, 5, 2250), getWorldDirection: (v) => v.set(0, 0, -1) };
  life.update(camera);
  const cars = life.standingCars([-4000, 2000, -3500, 2500]);
  const at = (x) => cars.filter((c) => Math.hypot(c.x - x, c.y - 5, c.z - 2250) < RANGES.carFar).length;
  // Two places 2 m apart from which another number of the block's cars is near enough to be drawn.
  let x = -3750;
  while (at(x) === at(x + 2) && x < -2500) x++;
  assert.notEqual(at(x), at(x + 2));
  const drawnAfter = (settling) => {
    phase.settling = false;
    camera.position.x = x - 50; life.update(camera);
    camera.position.x = x; life.update(camera);
    assert.equal(life.info().shown.cars, at(x));
    phase.settling = settling;
    camera.position.x = x + 2; life.update(camera);
    return life.info().shown.cars;
  };
  assert.equal(drawnAfter(true), at(x + 2), 'the poster waits: chosen again');
  assert.equal(drawnAfter(false), at(x), 'on the road: every 10 m is enough');
});

test('a walker stays on a wagon roof while its detailed model loads', async t => {
  const T = await import('three');
  const { createStreetLife } = await import('./index.js');
  const { createOnFoot } = await import('../on-foot.js');
  const { PlayerBodies } = await import('../../src/render/player-body.ts');
  const { makeFoot } = await import('../../src/sim/foot.ts');
  const { buildWorld } = await import('../../src/sim/world.ts');
  const { makeCar } = await import('../../src/sim/car.ts');
  const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
  const { REAL_CAR_MODELS, kerbCar } = await import('./kerb-cars.mjs');
  const { vehicleFamilyTiers } = await import('../family-models.js');
  t.mock.method(PlayerBodies, 'load', async () => ({ group: new T.Group(), setSupportHeight() {} }));
  // Load the actual fleet geometry from disk, stubbing only the browser's image decoder.
  for (const name of ['self', 'createImageBitmap']) {
    const before = Object.getOwnPropertyDescriptor(globalThis, name);
    t.after(() => { if (before) Object.defineProperty(globalThis, name, before); else delete globalThis[name]; });
  }
  globalThis.self ??= globalThis;
  globalThis.createImageBitmap ??= async () => ({ width: 1, height: 1, close() {} });
  t.mock.method(GLTFLoader.prototype, 'loadAsync', function (path) {
    const bytes = readFileSync(new URL('../../public/models/waterfront-fleet/' + path.split('/').pop(), import.meta.url));
    return this.parseAsync(new Uint8Array(bytes).buffer, '');
  });
  const scene = new T.Scene(), life = createStreetLife(scene, { roads, ground: () => 0 });
  t.after(() => life.dispose());
  await life.loaded;
  const geometry = new T.BufferGeometry();
  geometry.userData.fcBuildings = [];
  life.prepare('t-8_4', geometry, new T.Matrix4(), scene, new Map());
  const camera = { position: new T.Vector3(-3750, 90, 2250) };
  life.update(camera);
  const cars = life.standingCars([-4000, 2000, -3500, 2500]).filter(c => c.slot);
  const wagon = cars.find(c => c.type === 'wagon');
  camera.position.set(wagon.x, 4, wagon.z);
  life.update(camera);
  const nearby = p => life.nearby(p, { onFoot: true });
  const walking = createOnFoot(scene, buildWorld([]), false, nearby, { prepare() {} }, () => .16);
  const away = makeCar(45, 45, 0, 0);
  const tick = () => walking.step({ throttle: 0, steer: 0, brake: 0, actions: 0 }, away);
  const roof = wagon.y + .155 + CAR_TYPES.find(t => t.id === 'wagon').roof;
  walking.begin(makeFoot(wagon.x, roof, wagon.z, 0));
  tick();
  assert.equal(walking.move.mount, 'kerb:' + wagon.id);
  assert.equal(wagon.realSlot, undefined);
  await Promise.all(Object.values(REAL_CAR_MODELS).map(vehicleFamilyTiers));
  life.update(camera);
  assert.ok(wagon.realSlot);
  tick();
  assert.equal(walking.move.mount, 'kerb:' + wagon.id);
  assert.deepEqual([walking.player.x, walking.player.y, walking.player.z], [wagon.x, roof, wagon.z]);

  // Longer parking slots must not stretch the vertical axis of the detailed mesh.
  for (const t of CAR_TYPES) {
    const c = cars.find(c => c.type === t.id);
    camera.position.set(c.x, 4, c.z);
    life.update(camera);
    await Promise.resolve();
    life.update(camera);
    const { rec, i } = c.realSlot;
    const bounds = new T.Box3(), matrix = new T.Matrix4();
    for (const mesh of rec.meshes) {
      mesh.getMatrixAt(i, matrix);
      bounds.union(mesh.geometry.boundingBox.clone().applyMatrix4(matrix));
    }
    const { body } = kerbCar(c);
    assert.equal(body.height, t.roof, t.id);
    assert.ok(Math.abs(bounds.max.y - body.y - body.height) < .002, t.id);
  }
});

/** Pairs of triangles of one piece that lie in the same plane, less than `gap` apart, and overlap: they blink. */
function fightingArea(g, gap = 0.009) {
  const T = [];
  for (let i = 0; i < g.idx.length; i += 3) {
    const p = [0, 1, 2].map((k) => g.pos.slice(g.idx[i + k] * 3, g.idx[i + k] * 3 + 3));
    const e = p[1].map((v, a) => v - p[0][a]), f = p[2].map((v, a) => v - p[0][a]);
    const n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]], l = Math.hypot(...n);
    if (l > 1e-6) T.push({ p, n: n.map((v) => v / l) });
  }
  const area = (q) => q.reduce((s, v, i) => { const w = q[(i + 1) % q.length]; return s + v[0] * w[1] - v[1] * w[0]; }, 0) / 2;
  const shared = (A, B, n) => {
    const ax = [0, 1, 2].sort((a, b) => Math.abs(n[a]) - Math.abs(n[b])).slice(0, 2);
    const flat2 = (t) => t.map((q) => [q[ax[0]], q[ax[1]]]);
    let S = flat2(A); const c = flat2(B);
    if (area(c) < 0) c.reverse();
    for (let i = 0; i < 3 && S.length; i++) {
      const a = c[i], b = c[(i + 1) % 3], d = (q) => (b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0]), out = [];
      S.forEach((q, j) => {
        const r = S[(j + 1) % S.length], x = d(q), y = d(r);
        if (x >= 0) out.push(q);
        if (x * y < 0) { const t = x / (x - y); out.push([q[0] + (r[0] - q[0]) * t, q[1] + (r[1] - q[1]) * t]); }
      });
      S = out;
    }
    return S.length > 2 ? Math.abs(area(S)) : 0;
  };
  let total = 0;
  for (let i = 0; i < T.length; i++) for (let j = i + 1; j < T.length; j++) {
    const a = T[i], b = T[j];
    // (two faces back to back never fight: only one of them faces the camera)
    if (a.n[0] * b.n[0] + a.n[1] * b.n[1] + a.n[2] * b.n[2] < 0.9995) continue;
    if (b.p.some((q) => Math.abs(q.reduce((s, v, k) => s + (v - a.p[0][k]) * a.n[k], 0)) > gap)) continue;
    total += shared(a.p, b.p, a.n);
  }
  return total;
}

test('no kit piece draws two surfaces in the same place (they blink as the camera moves)', () => {
  // (2026-12-24: the owner saw doors blink. The door drew the inside of its frame twice, 1.2 square meters.)
  for (const [name, g] of Object.entries(buildKit())) {
    const a = fightingArea(g);
    assert.ok(a < 0.04, `${name}: ${a.toFixed(3)} square meters drawn twice`);
  }
});

test('no two doors or garages of the city stand in the same place', () => {
  // (2026-12-24: 28,801 of the 110,591 garages shared their place with the front door of the same lot.)
  const kit = buildKit(), half = (n) => { let m = 0; for (let i = 0; i < kit[n].pos.length; i += 3) m = Math.max(m, Math.abs(kit[n].pos[i])); return m; };
  const HALF = { door: half('door'), garage: half('garage') };
  const pack = decodeColliderPack(new Uint8Array(readFileSync(new URL('world.colliders.bin', tiles))));
  const cells = new Map(), all = [];
  for (const t of pack.tiles) for (const b of t.buildings) {
    if (EXCLUDED_IDS.has(b.id)) continue;
    for (const p of planBuilding(b, { index, ground: () => b.baseY, district, shops: new Map() }).pieces) {
      if (!HALF[p.piece]) continue;
      const k = Math.floor(p.x / 8) + ',' + Math.floor(p.z / 8);
      if (!cells.has(k)) cells.set(k, []);
      p.n = all.push(p); cells.get(k).push(p);
    }
  }
  assert.ok(all.length > 200000, String(all.length));
  const bad = [];
  for (const p of all) {
    const i = Math.floor(p.x / 8), j = Math.floor(p.z / 8), c = Math.cos(p.angle), s = Math.sin(p.angle);
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) for (const q of cells.get((i + di) + ',' + (j + dj)) ?? []) {
      if (q.n <= p.n || Math.cos(p.angle - q.angle) < 0.97) continue;
      const dx = q.x - p.x, dz = q.z - p.z;
      if (Math.abs(dx * s + dz * c) < 0.35 && Math.abs(dx * c - dz * s) < HALF[p.piece] * p.sx + HALF[q.piece] * q.sx - 0.02) bad.push(`${p.id} ${p.piece} / ${q.id} ${q.piece}`);
    }
  }
  // (a handful of the survey's own footprints lie on top of each other)
  assert.ok(bad.length <= 6, bad.length + ': ' + bad.slice(0, 5).join('; '));
});

test('commercial blocks get shopfronts at street level, not where a surveyed shop stands, and none at Low', () => {
  const tile = json('t-2_0.collider.json'), kinds = new Set(['shopfront', 'awning', 'garage', 'door']);
  const plan = (b, more) => planBuilding(b, { index, ground: () => b.baseY, district, shops: new Map(), ...more }).pieces.filter((p) => kinds.has(p.piece));
  const commercial = tile.buildings.filter((b) => !EXCLUDED_IDS.has(b.id) && styleOf(b, 'Mission') === 'commercial');
  assert.ok(commercial.length > 5, String(commercial.length));
  let made = 0, checked = 0;
  for (const b of commercial) {
    assert.equal(plan(b, {}).length, 0, 'none at Low');
    const pieces = plan(b, { groundFloors: true });
    made += pieces.length;
    for (const p of pieces) assert.ok(p.sx > 0.3 && p.sx < 1.8 && p.sy > 0.5 && p.sy <= 1.2, JSON.stringify(p));
    const first = pieces.find((p) => p.piece === 'shopfront');
    if (!first) continue;
    checked++;
    const shops = new Map([[String(b.id), [{ id: 's', name: 'x', x: first.x, z: first.z, heading: 0 }]]]);
    assert.ok(!plan(b, { groundFloors: true, shops }).some((p) => p.piece === 'shopfront' && Math.hypot(p.x - first.x, p.z - first.z) < 2.8), b.id);
  }
  assert.ok(made > 10 && checked > 2, `${made} ${checked}`);
});

test('Grant Avenue from the Dragon Gate to Broadway is shop beside shop under deep awnings, and stays as it was at Low', () => {
  const pieces = [], low = [];
  for (const tile of ['t-3_-1', 't-3_0']) for (const b of json(`${tile}.collider.json`).buildings) {
    if (EXCLUDED_IDS.has(b.id)) continue;
    const ctx = { index, ground: () => b.baseY, district, shops: new Map() };
    pieces.push(...planBuilding(b, { ...ctx, groundFloors: true }).pieces); low.push(...planBuilding(b, ctx).pieces);
  }
  // (the street is one straight line there)
  const near = (p) => p.z > -258 && p.z < 535 && Math.abs(p.x + 1050 + (540 - p.z) * 0.155) < 16;
  const count = (list, piece) => list.filter((p) => p.piece === piece && near(p)).length;
  assert.ok(count(pieces, 'shopfront') > 100, `${count(pieces, 'shopfront')} shops`);
  assert.ok(count(pieces, 'awning') > count(pieces, 'shopfront') * 0.7);
  const deep = pieces.filter((p) => p.piece === 'awning' && p.sz > 1);
  assert.ok(deep.length > 60 && deep.every((p) => p.sz * 1.25 <= 1.951));
  assert.equal(low.filter((p) => p.piece === 'awning').length, 0);
});

test('no home door, stairs, garage or low bay window stands over a surveyed shop or its name board', () => {
  const byBuilding = new Map();
  for (const s of json('storefronts.json').storefronts) byBuilding.set(String(s.buildingId), [...(byBuilding.get(String(s.buildingId)) ?? []), s]);
  const HALF = { door: 0.6, stairs: 0.75, garage: 1.3 }, bad = [];
  let shops = 0, bays = 0, doors = 0;
  for (const tile of ['t-6_0', 't-5_-1', 't-6_5', 't-8_4', 't-3_-1', 't-3_0']) for (const b of json(`${tile}.collider.json`).buildings) {
    const own = byBuilding.get(String(b.id));
    if (!own || EXCLUDED_IDS.has(b.id)) continue;
    shops += own.length;
    const { pieces } = planBuilding(b, { index, ground: () => b.baseY, district, shops: byBuilding, groundFloors: true });
    for (const s of own) for (const p of pieces) {
      const bay = p.piece.startsWith('bay-'), half = bay ? 1.2 : HALF[p.piece];
      if (!half) continue;
      if (p.piece === 'door') doors++;
      const fx = Math.sin(s.heading), fz = -Math.cos(s.heading), dx = p.x - s.x, dz = p.z - s.z;
      if (Math.abs(dx * fx + dz * fz) > 2 || Math.abs(dz * fx - dx * fz) > half + 1.9) continue;
      if (bay) { bays++; if (p.y > b.baseY + 4) continue; }
      bad.push(`${s.id} ${p.piece}`);
    }
  }
  assert.ok(shops > 100 && bays > 10 && doors > 10, `${shops} ${bays} ${doors}`);
  assert.deepEqual(bad.slice(0, 5), [], `${bad.length} pieces over ${shops} shops`);
});

test('downtown, offices and hotels meet the sidewalk with shops and lobbies in most bays', () => {
  const uses = /^commercial (office|hotel)$/i;
  let downtown = 0, other = 0;
  for (const tile of ['t-3_-1', 't-3_0', 't-2_0']) for (const b of json(`${tile}.collider.json`).buildings) {
    if (EXCLUDED_IDS.has(b.id) || !uses.test(b.meta?.use ?? '')) continue;
    const fronts = (where) => planBuilding(b, { index, ground: () => b.baseY, district: () => where, shops: new Map(), groundFloors: true }).pieces.filter((p) => p.piece === 'shopfront').length;
    downtown += fronts('Financial District/South Beach'); other += fronts('Mission');
  }
  assert.ok(other > 20, `${other} fronts`);
  assert.ok(downtown > other * 1.5, `${downtown} downtown, ${other} elsewhere`);
});
