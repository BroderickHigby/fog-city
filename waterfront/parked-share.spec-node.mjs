import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { prepareWorld } from './world.mjs';
import { createParked } from './parked.mjs';
import { planKerb, kerbSides, lineDistance } from './street-life/plan.mjs';
import { REAL_CAR_MODELS } from './street-life/kerb-cars.mjs';
import { streetVehicles, sportsVehicles } from './street-vehicles.mjs';
import { carLook, curbShare, OPEN_GAP_M, OPEN_ROW, OPEN_STREETS } from './parked-share.mjs';

const tile = (name) => fs.readFileSync(new URL('../public/tiles/sf/' + name, import.meta.url)), file = (name) => JSON.parse(tile(name + '.json'));
const { roads, world, route } = prepareWorld(tile('world.colliders.bin'), file('roads'), file('boundary'));
const parking = file('parking'), mapped = createParked(world, roads, route, parking);
const rules = new Map(), degree = new Map(), edges = new Map(roads.edges.map((e) => [e.id, e]));
for (const r of parking.rules) { const k = r.edge + '/' + r.side; if (!rules.has(k)) rules.set(k, new Set()); rules.get(k).add(r.kind); }
for (const e of roads.edges) for (const n of [e.a, e.b]) degree.set(n, (degree.get(n) ?? 0) + 1);
const plan = (box, extra = {}) => planKerb(box, { roads, rules, degree, ground: () => 0, buildings: [], cameras: [],
  occupied: (x, z) => !mapped.open(x, z, 5), looks: mapped.looks, ...extra }).cars;
const MARINA = [-4500, -1300, -3300, -500], MISSION = [-3000, 3500, -2000, 5000];
const edgeOf = (car) => car.id.slice(0, car.id.lastIndexOf(':') - 1), sideOf = (car) => car.id.slice(0, car.id.lastIndexOf(':'));

test('the shares: under half on Marina Boulevard, about half on the main drive, a third fewer elsewhere', () => {
  assert.ok(curbShare('Marina Blvd') <= 0.5);
  assert.equal(curbShare('Valencia St'), 0.67);
  assert.equal(curbShare(undefined), 0.67);
});

test('rows leave gaps: well under half of the curb places are taken', () => {
  for (const box of [MARINA, MISSION]) {
    const cars = plan(box), taken = new Map();
    for (const c of cars) taken.set(sideOf(c), (taken.get(sideOf(c)) ?? 0) + c.half * 2);
    let used = 0, curb = 0;
    for (const e of roads.edges) {
      const [x, z] = e.points[0], [x1, z1] = e.points.at(-1);
      if (![[x, z], [x1, z1]].every(([a, b]) => a > box[0] && a < box[2] && b > box[1] && b < box[3])) continue;
      let length = 0;
      for (let i = 1; i < e.points.length; i++) length += Math.hypot(e.points[i][0] - e.points[i - 1][0], e.points[i][1] - e.points[i - 1][1]);
      for (const { side } of kerbSides(e, rules)) { curb += length; used += taken.get(e.id + side) ?? 0; }
    }
    assert.ok(cars.length > 1000, `a living street still has cars: ${cars.length}`);
    assert.ok(used / curb > 0.12 && used / curb < 0.4, `share of the curb under cars ${(used / curb).toFixed(2)}`);
  }
});

test('Marina Boulevard has the emptiest rows', () => {
  const cars = plan(MARINA).filter((c) => edges.get(edgeOf(c))?.name === 'Marina Blvd');
  assert.ok(cars.length > 35 && cars.length < 125, `cars ${cars.length}`);
});

test('two cars with one look never stand side by side', () => {
  for (const box of [MARINA, MISSION]) {
    const cars = plan(box);
    for (let i = 1; i < cars.length; i++) {
      if (sideOf(cars[i]) === sideOf(cars[i - 1])) assert.notEqual(carLook(cars[i].type), carLook(cars[i - 1].type), cars[i].id);
    }
    for (const c of cars) assert.ok(!mapped.looks(c.x, c.z, 6).has(carLook(c.type)), `${c.id} beside a mapped car with its look`);
  }
  const last = new Map();
  for (const v of mapped.cars) {
    const row = v.id.slice(0, v.id.lastIndexOf(':'));
    assert.notEqual(carLook(v.model.id), last.get(row), v.id);
    last.set(row, carLook(v.model.id));
  }
});

test('the look of a curb car type is the look of the model that stands for it', () => {
  for (const [type, model] of Object.entries(REAL_CAR_MODELS)) assert.equal(carLook(type), carLook(model), type);
  for (const m of streetVehicles) assert.notEqual(carLook(m.id), undefined);
  for (const m of sportsVehicles) assert.equal(carLook(m.id), m.id);
});

test('a row is planned the same twice, also after a mapped car was shoved away', () => {
  const before = plan(MISSION).map((c) => c.id + c.type);
  const v = mapped.cars.find((c) => plan(MISSION).length && c.state), at = v.state;
  v.state = { ...at, x: at.x + 1 };
  assert.deepEqual(plan(MISSION).map((c) => c.id + c.type), before);
  v.state = at;
});

test('the main drive: at most two cars bumper to bumper, then room to get back on the road', () => {
  // (the route's own streets, so a new route cannot leave the list behind)
  for (let s = 0; s < route.length; s += 40) {
    const at = route.at(s), near = roads.edges.filter((e) => lineDistance(e.points, at.x, at.z) < 1);
    if (near.length) assert.ok(near.some((e) => OPEN_STREETS.has(e.name)), `${near[0].name} at ${s} m`);
  }
  const rows = new Map();
  for (const c of plan(MARINA)) if (edges.get(edgeOf(c))?.name === 'Marina Blvd') { const k = sideOf(c); if (!rows.has(k)) rows.set(k, []); rows.get(k).push(c); }
  for (const cars of rows.values()) {
    let row = 1;
    for (let i = 1; i < cars.length; i++) {
      const gap = Math.hypot(cars[i].x - cars[i - 1].x, cars[i].z - cars[i - 1].z) - cars[i].half - cars[i - 1].half;
      if (row === OPEN_ROW) assert.ok(gap > OPEN_GAP_M - 2, `${cars[i].id}: ${gap.toFixed(1)} m after a pair`);
      row = gap < 4 ? row + 1 : 1;
    }
  }
});
