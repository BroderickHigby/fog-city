// Owner, 2026-12-25: "And getting rid of all the cars that are parked." No parked car in the whole city, from one number
// (parked-share.mjs PARKED_LEVEL); ?parked=1 brings the rows back for one page. The rows themselves: parked-share.spec-node.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PARKED_LEVEL, parkedLevel, keepsParked, thinParked } from './parked-share.mjs';
import { createParked } from './parked.mjs';
import { createParkedView } from './parked-view.js';
import { districtLookup, planKerb, pointGrid } from './street-life/plan.mjs';
import { placeShowCars, sportsNear } from './sports-cars.mjs';
import { sportsVehicles } from './street-vehicles.mjs';
import { prepareWorld } from './world.mjs';

const tile = (name) => fs.readFileSync(new URL('../public/tiles/sf/' + name, import.meta.url)), file = (name) => JSON.parse(tile(name + '.json'));
const { roads, world, route } = prepareWorld(tile('world.colliders.bin'), file('roads'), file('boundary')), parking = file('parking');
const rules = new Map(), degree = new Map();
for (const r of parking.rules) { const k = r.edge + '/' + r.side; if (!rules.has(k)) rules.set(k, new Set()); rules.get(k).add(r.kind); }
for (const e of roads.edges) for (const n of [e.a, e.b]) degree.set(n, (degree.get(n) ?? 0) + 1);
const district = districtLookup(file('districts'));
const plan = (box, level) => planKerb(box, { roads, rules, degree, ground: () => 0, buildings: [], cameras: [], trees: pointGrid([]), district, level });

test('the game asks for no parked cars, and a page can ask for some', () => {
  assert.equal(PARKED_LEVEL, 0);
  assert.equal(parkedLevel(''), 0);
  assert.equal(parkedLevel('?view=ferry'), 0);
  assert.equal(parkedLevel('?parked=1'), 1);
  assert.equal(parkedLevel('?parked=.4'), .4);
  assert.equal(parkedLevel('?parked=9'), 1);
  for (const bad of ['?parked=', '?parked=x', '?parked=-1']) assert.equal(parkedLevel(bad), 0, bad);
});

test('no street of the city has a parked car: 0 at the curbs of every tile, 0 of the cars the player can shove', () => {
  const xs = roads.edges.flatMap((e) => e.points.map((p) => p[0])), zs = roads.edges.flatMap((e) => e.points.map((p) => p[1]));
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (const x of xs) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); }
  for (const z of zs) { z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
  assert.equal(plan([x0 - 1, z0 - 1, x1 + 1, z1 + 1], parkedLevel()).cars.length, 0);
  assert.equal(createParked(world, roads, route, parking, parkedLevel()).cars.length, 0);
});

test('the street trees stay as they were', () => {
  const box = [-4000, 2000, -3500, 2500], bare = plan(box, 0), full = plan(box, 1);
  assert.ok(full.cars.length > 40 && bare.trees.length > 50);
  assert.deepEqual(bare.trees, full.trees);
});

test('with no parked car the rest of the game goes on: a free curb everywhere, no show car, nothing to draw', async () => {
  const parked = createParked(world, roads, route, parking, 0), at = route.at(1000);
  assert.equal(parked.open(at.x, at.z), true);
  assert.deepEqual(parked.nearby({ x: at.x, z: at.z, y: 0 }), []);
  assert.equal(parked.looks(at.x, at.z).size, 0);
  parked.keepOut([{ x: at.x, z: at.z, r: 50 }]); parked.update([]); parked.reset(); parked.retire(() => false);
  assert.deepEqual(placeShowCars(parked.cars, [{ x: at.x, z: at.z, heading: 0 }], sportsVehicles), []);
  assert.equal(sportsNear(parked.cars, { x: at.x, z: at.z }, 30), null);
  const added = [];
  const draw = await createParkedView({ add: (o) => added.push(o) }, parked, null);
  draw({ x: 0, z: 0 }, true);
  assert.equal(added.length, 0);
});

test('a level between brings back a part, always the same cars, and a higher level only adds', () => {
  const cars = Array.from({ length: 4000 }, (_, i) => ({ id: 'parked:c' + i }));
  assert.equal(thinParked(cars, 0).length, 0);
  assert.equal(thinParked(cars, 1).length, 4000);
  const half = thinParked(cars, .5), more = new Set(thinParked(cars, .7));
  assert.ok(half.length > 1850 && half.length < 2150, String(half.length));
  assert.ok(half.every((v) => more.has(v)));
  assert.equal(keepsParked('parked:c7', .5), keepsParked('parked:c7', .5));
  const some = createParked(world, roads, route, parking, .5).cars.length, all = createParked(world, roads, route, parking).cars.length;
  assert.ok(some > 0 && some < all, `${some} of ${all}`);
});

test('every source of parked cars in the game reads the level', () => {
  const main = fs.readFileSync(new URL('main.js', import.meta.url), 'utf8'), city = fs.readFileSync(new URL('city.js', import.meta.url), 'utf8');
  for (const call of main.match(/createParked\(world[^;]*/g)) assert.match(call, /parkedLevel\(\)/);
  // (the player's own second car, startRide, is no parked car of the city)
  const added = main.match(/parked\.cars\.push\([^\n]*/g).filter((line) => !line.includes('startRide'));
  assert.ok(added.length > 0 && added.every((line) => line.includes('thinParked(')), added.join('\n'));
  assert.match(city, /createStreetLife\(root, \{ parkedLevel: parkedLevel\(\)/);
  assert.match(main, /addCoitPlaza\(scene, ground, \{\s*cars: parkedLevel\(\),/);
  assert.match(main, /marinaLandmarksSteps\(scene, \{ cars: parkedLevel\(\),/);
  // The three sites take the number itself, so ?parked=.5 gives a part there too.
  const site = (name) => fs.readFileSync(new URL(name, import.meta.url), 'utf8');
  assert.match(site('pier39-garage/index.js'), /parkedPlacements\(extras\)\.filter\(\(c, i\) => keepsParked\(/);
  assert.match(site('coit-park/plaza.js'), /parkedInStalls\(bays\)\.filter\(\(c\) => keepsParked\('coit-' \+ c\.index, carLevel\)\)/);
  assert.match(site('marina-landmarks/index.js'), /\.filter\(\(c, i\) => keepsParked\(`grocery-\$\{i\}`, Number\(options\.cars \?\? 1\)\)\)/);
});
