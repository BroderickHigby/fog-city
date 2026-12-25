import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Raycaster, Vector3 } from 'three';
import { createTileLoader } from '../../src/render/gltf-loader.ts';
import { drapePavement } from '../../src/render/pavement-drape.ts';
import { makeCar, sampleGround } from '../../src/sim/car.ts';
import { groundWater, heightOnField } from '../../src/sim/world.ts';
import { createCityDispatch } from '../city-dispatch.mjs';
import { CURB_BASE_LIFT, CURB_HEIGHT, CURB_WIDTH } from '../curbs.mjs';
import { advanceCab, tourInput, DT } from '../journey.mjs';
import { arcLengths, pointAt } from '../marine-drive/corridor.mjs';
import { createNeighborhoodCurbs, CHUNK_M } from '../neighborhood-curbs.mjs';
import { loadRaceCity } from '../race/field-table.mjs';
import { planFurniture } from '../street-furniture-plan.mjs';
import { planKerb } from '../street-life/plan.mjs';
import { CLIFF, PORCH, STEPS, X, Z, cliffPoint } from '../sutro-baths/site.mjs';
import { restingSuspension, stepCurb, wheelSupports } from '../suspension.mjs';
import { FLEET_DRAW_LIFT_M } from '../vehicle-ground.mjs';
import { prepareStreetDetail } from '../world.mjs';
import { gradeBenchTile } from './road-bench.mjs';
import { prepareTelegraphMesh } from './telegraph-render.js';
import { findFolds } from './road-folds.mjs';
import known from './road-folds.json' with { type: 'json' };

const read = name => readFileSync(new URL('../../public/tiles/sf/' + name, import.meta.url));
const { world, roads, ground } = await loadRaceCity();
const lobos = roads.edges.find(e => e.id === 'c10544000'), cum = arcLengths(lobos.points);
const at = (s, d) => { const p = pointAt(lobos.points, cum, s); return [p.x + p.dz * d, p.z - p.dx * d]; };
const WAY = ['c10543000', 'c10544000', 'c6431101', 'c6431201']; // Point Lobos Avenue to the Great Highway
const survey = new Map();
const tile = id => {
  if (!survey.has(id)) { const raw = JSON.parse(read(id + '.collider.json')); survey.set(id, { raw, bench: gradeBenchTile(raw) }); }
  return survey.get(id);
};
const idAt = (x, z) => 't' + Math.floor(x / 500) + '_' + Math.floor(z / 500);

test('no street in the city folds more than the list of streets still to repair', () => {
  const worse = findFolds(roads, ground).filter(f => f.metres > (known[f.id] ?? 0) + 4);
  assert.deepEqual(worse, []);
  // The way past the Cliff House to the beach is repaired: never on the list again.
  for (const id of WAY) assert.ok(!(id in known), id);
});

test('Point Lobos Avenue runs downhill past the Cliff House with level lanes and sidewalks', () => {
  for (let s = 0; s < cum.at(-1); s += 1) {
    const mid = ground(...at(s, 0));
    // (at the beach the walk opens into the Great Highway)
    const edge = lobos.widthM / 2 + (s < cum.at(-1) - 25 ? CURB_WIDTH : 0);
    for (let d = -edge; d < edge; d += .5) {
      const step = Math.abs(ground(...at(s, d + .5)) - ground(...at(s, d))) / .5;
      assert.ok(step < .2, `crossfall ${step.toFixed(2)} at ${s} m, ${d} m from the middle`);
    }
    if (s + 5 < cum.at(-1)) {
      const fall = (mid - ground(...at(s + 5, 0))) / 5;
      assert.ok(fall > -.02 && fall < .19, `grade ${fall.toFixed(2)} at ${s} m`);
    }
  }
  // The survey carried the bluff over the inner lane.
  const [x, z] = at(330, 8.5), { raw } = tile(idAt(x, z));
  assert.ok(heightOnField(raw.ground, x, z) - ground(x, z) > 2);
});

test('the stairs to the Baths and the front steps of the Cliff House still meet the ground', () => {
  const was = (x, z) => heightOnField(tile(idAt(x, z)).raw.ground, x, z);
  const [a, b] = STEPS.at(-1), toe = CLIFF.halfWidth + PORCH.count * PORCH.tread;
  for (const [x, z] of [[X + 20, Z + b], [X + 20, Z + a], cliffPoint(toe, 0), cliffPoint(toe, 2.5), cliffPoint(toe, -2.5)]) {
    assert.ok(Math.abs(ground(x, z) - was(x, z)) < .175, // one riser of the stairs
      `${(ground(x, z) - was(x, z)).toFixed(2)} m at ${x}, ${z}`);
  }
});

test('the drawn road lies on the driven ground, over tile borders too', async () => {
  const down = new Raycaster(new Vector3(), new Vector3(0, -1, 0)), meshes = { road: [], ground: [] };
  for (const id of ['t-22_3', 't-21_3', 't-21_4']) {
    const bytes = read(id + '.glb');
    const { scene } = await createTileLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length), '');
    prepareTelegraphMesh(scene, tile(id).bench.ground, (x, z) => tile(idAt(x, z)).bench.ground);
    scene.updateMatrixWorld(true);
    scene.traverse(m => {
      if (!m.isMesh || !(m.material.name in meshes)) return;
      if (m.material.name === 'road') m.geometry = drapePavement(m.geometry, m.matrixWorld, ['t-22_3', 't-21_3', 't-21_4', 't-22_4'].map(id => tile(id).bench.ground)) ?? m.geometry;
      m.material.side = 2;
      meshes[m.material.name].push(m);
    });
  }
  const top = (kind, x, z) => { down.ray.origin.set(x, 200, z); return down.intersectObjects(meshes[kind], false)[0]?.point.y; };
  for (let s = 1; s < cum.at(-1) - 8; s += 3) for (const d of [-8, -4, 0, 4, 8]) {
    const [x, z] = at(s, d), road = top('road', x, z), land = top('ground', x, z);
    assert.ok(Math.abs(land - heightOnField(tile(idAt(x, z)).bench.ground, x, z)) < .03, `drawn ground at ${s} m, ${d} m`);
    // (the pavement is drawn 15 cm up, and so are the cars on it: FLEET_DRAW_LIFT_M)
    assert.ok(Math.abs(road - land - FLEET_DRAW_LIFT_M) < .05, `road ${(road - land).toFixed(2)} m over the ground at ${s} m, ${d} m`);
  }
});

test('every lane on the way to the beach is smooth: no bump over 3 cm between points 1 m apart', () => {
  for (const id of WAY) {
    const { points, widthM } = roads.edges.find(e => e.id === id), sum = arcLengths(points);
    for (const f of [-.8, -.5, -.2, .2, .5, .8]) for (let s = 1; s < sum.at(-1) - 1; s += .5) {
      const p = pointAt(points, sum, s), d = f * widthM / 2, x = p.x + p.dz * d, z = p.z - p.dx * d;
      const bump = Math.abs(ground(x, z) - (ground(x + p.dx, z + p.dz) + ground(x - p.dx, z - p.dz)) / 2);
      assert.ok(bump < .03, `${(100 * bump).toFixed(1)} cm on ${id} at ${s} m, ${d.toFixed(1)} m from the middle`);
    }
  }
});

// The streets beside it: 48th Avenue, Balboa Street, the rest of the Great Highway, 17th Street, El Camino Del Mar. (The rows of
// parked-share.mjs are thinner, and with these streets the test looks at more cars than before.)
const BESIDE = ['c2060000', 'c2061000', 'c2693000', 'c2694000', 'c6432101', 'c6432201', 'c792000', 'c19092000'];
test('curb cars, hydrants and bins stand on the street, and the sidewalks lie on the hill', () => {
  const box = [-10620, 1700, -10180, 2420], file = n => JSON.parse(read(n + '.json')), degree = new Map();
  for (const e of roads.edges) for (const n of [e.a, e.b]) degree.set(n, (degree.get(n) ?? 0) + 1);
  const buildings = world.tiles.flatMap(t => t.buildings).map(({ footprint: pts }) => {
    const xs = pts.map(p => p[0]), zs = pts.map(p => p[1]);
    return { pts, box: [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)] };
  }).filter(({ box: b }) => b[1] > box[0] && b[0] < box[2] && b[3] > box[1] && b[2] < box[3]);
  const cars = planKerb(box, { roads, rules: new Map(), degree, ground, buildings, water: (x, z) => groundWater(world, x, z) })
    .cars.filter(c => [...WAY, ...BESIDE].some(id => c.id.startsWith(id)));
  // (67 cars: more than 80 stood here before every street got fewer parked cars; each one of them is still checked)
  assert.ok(cars.length > 60, cars.length + ' cars');
  for (const c of cars) for (const end of [-1, 1]) for (const side of [-.8, .8]) {
    const fx = Math.sin(c.angle), fz = Math.cos(c.angle), k = c.half * .6 * end;
    const gap = c.y - Math.tan(c.pitch) * k - ground(c.x + fx * k - fz * side, c.z + fz * k + fx * side);
    assert.ok(Math.abs(gap) < .05, `a wheel of ${c.id} is ${(100 * gap).toFixed(1)} cm off the road`);
  }
  // Walkers and street furniture stand on these strips (promenade/neighborhood-walks.mjs, stoneTopIn).
  const { markings } = prepareStreetDetail({ markings: file('street-markings'), furniture: file('street-furniture'), signs: file('street-signs') });
  const curbs = createNeighborhoodCurbs(roads, world, { markings }), strips = [];
  for (let cx = Math.floor(box[0] / CHUNK_M); cx * CHUNK_M < box[2]; cx++) for (let cz = Math.floor(box[1] / CHUNK_M); cz * CHUNK_M < box[3]; cz++) {
    strips.push(...curbs.inspectChunk(cx, cz).segments.filter(s => WAY.includes(s.edge)));
  }
  const { items } = planFurniture(strips);
  assert.ok(strips.length > 500 && items.length > 10);
  for (const i of items) {
    const gap = i.y - CURB_BASE_LIFT - CURB_HEIGHT - ground(i.x, i.z);
    assert.ok(Math.abs(gap) < .055, `${i.kind} ${(100 * gap).toFixed(1)} cm off its sidewalk at ${i.x.toFixed()}, ${i.z.toFixed()}`);
  }
});

test('a computer driver goes the whole way at 40 mph both ways and never leaves the ground', () => {
  const dispatch = createCityDispatch(roads, world), speed = 40 * .44704;
  const top = { x: -10238.9, z: 1740.1, heading: -1.64 }, beach = { x: -10345.2, z: 2399.6, heading: .064 };
  for (const [from, to] of [[top, beach], [beach, top]]) {
    const { route, stop, error } = dispatch.routeTo({ ...makeCar(from.x, from.z, from.heading), speed: 0 }, to);
    assert.ok(!error, error);
    const s0 = route.nearest(from.x, from.z).s + 3, p = route.at(s0, route.lane(s0));
    let car = { ...makeCar(p.x, p.z, p.heading, ground(p.x, p.z)), speed }, springs = restingSuspension(wheelSupports(car, () => 0));
    let pos = route.nearest(car.x, car.z), t = 0;
    for (; pos.s < stop.s - 90 && t < 90 / DT; t++) {
      const input = { ...tourInput(route, car, pos, undefined, speed), brake: 0, throttle: Math.max(0, Math.min(1, (speed - car.speed) * .55)) };
      ({ car, suspension: springs } = stepCurb(advanceCab(world, car, input, [], [], .88 * springs.traction), springs, () => 0, DT, car));
      pos = route.nearest(car.x, car.z);
      if (t < 30) continue; // (it is put on the hill level, and settles)
      const where = `at ${pos.s.toFixed()} m of ${route.streets[0].name}`;
      assert.ok(car.grounded && car.y - sampleGround(world, car.x, car.z, car.heading).h < .05, 'in the air ' + where);
      assert.ok(car.speed > .9 * speed && !car.hits, 'slowed or hit ' + where);
    }
    assert.ok(pos.s >= stop.s - 90, `stopped at ${pos.s.toFixed()} m`);
  }
});
