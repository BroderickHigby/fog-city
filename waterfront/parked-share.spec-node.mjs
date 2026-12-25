// (The city has no parked cars today, no-parked-cars.spec-node.mjs: these are the rows of ?parked=1, level 1.)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { prepareWorld } from './world.mjs';
import { createParked } from './parked.mjs';
import { planKerb, kerbSides, lineDistance } from './street-life/plan.mjs';
import { REAL_CAR_MODELS } from './street-life/kerb-cars.mjs';
import { streetVehicles, sportsVehicles } from './street-vehicles.mjs';
import { CAR_FREE_EDGES, carFree } from './car-free.mjs';
import { carLook, OPEN_GAP_M, OPEN_STREETS } from './parked-share.mjs';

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

test('rows leave gaps: under a third of the curb is taken', () => {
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
    assert.ok(cars.length > 800, `a living street still has cars: ${cars.length}`);
    assert.ok(used / curb > 0.08 && used / curb < 0.3, `share of the curb under cars ${(used / curb).toFixed(2)}`);
  }
});

test('Marina Boulevard has the emptiest rows', () => {
  const cars = plan(MARINA).filter((c) => edges.get(edgeOf(c))?.name === 'Marina Blvd');
  assert.ok(cars.length > 12 && cars.length < 80, `cars ${cars.length}`);
});

// A mapped car in the row between two planned ones: those two are not side by side.
const between = (a, b) => mapped.cars.some((v) => {
  const { x, z } = v.state ?? v, dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz), t = ((x - a.x) * dx + (z - a.z) * dz) / l;
  return t > 2 && t < l - 2 && Math.abs((x - a.x) * dz - (z - a.z) * dx) / l < 3;
});

test('two cars with one look never stand side by side', () => {
  for (const box of [MARINA, MISSION]) {
    const cars = plan(box);
    for (let i = 1; i < cars.length; i++) {
      // (a street can leave the box and come back: those two are not neighbors)
      if (sideOf(cars[i]) === sideOf(cars[i - 1]) && Math.hypot(cars[i].x - cars[i - 1].x, cars[i].z - cars[i - 1].z) < 60
        && !(carLook(cars[i].type) === carLook(cars[i - 1].type) && between(cars[i - 1], cars[i]))) assert.notEqual(carLook(cars[i].type), carLook(cars[i - 1].type), cars[i].id);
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

test('a car that stands in a place of the row takes only that place: the others keep their model and spot', () => {
  const free = plan(MISSION), gone = new Set(free.filter((_, i) => i % 7 === 3).map((c) => c.id)), spots = free.filter((c) => gone.has(c.id));
  const blocked = (x, z) => !mapped.open(x, z, 5) || spots.some((c) => Math.hypot(c.x - x, c.z - z) < .01);
  const say = (c) => `${c.id} ${c.type} ${c.x} ${c.z}`;
  assert.ok(gone.size > 50);
  assert.deepEqual(plan(MISSION, { occupied: blocked }).map(say), free.filter((c) => !gone.has(c.id)).map(say));
});

test('the main drive: every car stands alone, with room before and after it to get back on the road', () => {
  // (the route's own streets, so a new route cannot leave the list behind)
  for (let s = 0; s < route.length; s += 40) {
    const at = route.at(s), near = roads.edges.filter((e) => lineDistance(e.points, at.x, at.z) < 1);
    if (near.length) assert.ok(near.some((e) => OPEN_STREETS.has(e.name)), `${near[0].name} at ${s} m`);
  }
  for (const name of ['Marine Dr', 'Mason St', 'Marina Green Dr']) assert.ok(roads.edges.some((e) => e.name === name), name);
  let last = null, seen = 0;
  for (const c of plan([-7400, -2600, -3300, -500])) {
    if (!OPEN_STREETS.has(edges.get(edgeOf(c))?.name)) continue;
    seen++;
    assert.equal(mapped.looks(c.x, c.z, OPEN_GAP_M).size, 0, `${c.id} beside a mapped car`);
    if (last && sideOf(last) === sideOf(c)) {
      const gap = Math.hypot(c.x - last.x, c.z - last.z) - c.half - last.half;
      assert.ok(gap > OPEN_GAP_M * 0.8, `${c.id}: ${gap.toFixed(1)} m after ${last.id}`); // (a bend shortens the inside of a row)
    }
    last = c;
  }
  assert.ok(seen > 60, String(seen));
});

test('a place beside a full lot, where every look stands already, still gets a car', () => {
  const all = new Set(['suv', 'sedan', 'hatch', 'pickup', 'van']);
  assert.ok(plan(MISSION, { looks: () => all }).length > 800);
});

test('no car stands on the streets of Golden Gate Park that are closed to cars, and few on its other roads', () => {
  for (const id of CAR_FREE_EDGES) assert.ok(edges.has(id), id + ' is a street edge');
  // JFK Promenade in one piece, from Kezar Drive to Transverse Drive
  const promenade = [...CAR_FREE_EDGES].map((id) => edges.get(id)).filter((e) => e.name === 'John F Kennedy Dr');
  for (let i = 1; i < promenade.length; i++) assert.equal(promenade[i].a, promenade[i - 1].b);
  const meets = (node) => roads.edges.filter((e) => e.a === node || e.b === node).map((e) => e.name);
  assert.ok(meets(promenade[0].a).includes('Kezar Dr') && meets(promenade.at(-1).b).includes('Transverse Dr'));
  const cars = plan([-10350, 2400, -5400, 3520]);
  assert.ok(!cars.some((c) => carFree(edgeOf(c))));
  assert.ok(!mapped.cars.some((v) => carFree(v.id.split(':')[1])));
  const west = cars.filter((c) => edges.get(edgeOf(c)).name === 'John F Kennedy Dr').length;
  assert.ok(west > 10 && west < 220, String(west));
});

test('the main drive: at least 65 feet of free curb after each parked car, mapped or planned', () => {
  const FEET_65 = 19.8, names = new Set(['Marina Blvd', 'Mason St', 'Old Mason St', 'Crissy Field Ave', 'Long Ave', 'Marine Dr']);
  const all = [...plan([-7000, -2600, -3300, -400]).map((c) => ({ id: c.id, name: edges.get(edgeOf(c))?.name, x: c.x, z: c.z, h: Math.PI - c.angle, half: c.half })),
    ...mapped.cars.map((v) => ({ id: v.id, name: edges.get(v.id.split(':')[1])?.name, x: v.state.x, z: v.state.z, h: v.state.heading, half: v.model.lengthM / 2 }))].filter((c) => names.has(c.name) && c.x < -3300 && c.x > -7000);
  assert.ok(all.length > 40 && all.every((c) => Number.isFinite(c.h + c.half)), String(all.length));
  const short = [];
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
    const a = all[i], b = all[j], dx = b.x - a.x, dz = b.z - a.z, along = Math.abs(dx * Math.sin(a.h) - dz * Math.cos(a.h)), across = Math.abs(dx * Math.cos(a.h) + dz * Math.sin(a.h));
    if (a.name === b.name && across < 3 && along - a.half - b.half < FEET_65) short.push(`${a.id} ${b.id} ${(along - a.half - b.half).toFixed(1)}`);
  }
  assert.deepEqual(short, []);
});

test('the looks of a row agree where two planned tiles meet', () => { // (full rows: in the game few cars stand that close)
  const [x0, z0, x1, z1] = MISSION, step = 100, tile = (c) => Math.floor((c.z - z0) / step), rows = new Map();
  for (let z = z0; z < z1; z += step) for (const c of plan([x0, z, x1, z + step], { packed: true })) rows.set(sideOf(c), [...(rows.get(sideOf(c)) ?? []), c]);
  let met = 0;
  const same = [];
  for (const row of rows.values()) for (const a of row) for (const b of row) {
    if (tile(b) !== tile(a) + 1 || Math.hypot(a.x - b.x, a.z - b.z) - a.half - b.half > 3) continue;
    met++;
    if (carLook(a.type) === carLook(b.type)) same.push(a.id + ' ' + b.id);
  }
  assert.ok(met > 20, String(met));
  assert.deepEqual(same, []);
});
