// The wharf as one far district: every place stands there, at its own spot, also when it is built in steps between two
// frames; it keeps its things for cars and feet; and only a start near it waits for it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as T from 'three';
import { meshGroundHeight } from '../../src/sim/world.ts';
import { isSteps } from '../air-perf/steps.mjs';
import { HERE_M, LATE_SITES, NEAR_M, createStartQueue } from '../air-perf/start-queue.js';
import { platformTop } from '../pier39/site.js';
import { OPENING_STARTS } from '../sticky/opening-starts.mjs';
import { prepareWorld } from '../world.mjs';
import { createWharf, wharfSteps } from './index.js';

const read = (name) => readFileSync(new URL('../../public/tiles/sf/' + name, import.meta.url));
const json = (name) => JSON.parse(read(name + '.json'));
const { world } = prepareWorld(read('world.colliders.bin'), json('roads'), json('boundary'));
const ground = (x, z) => meshGroundHeight(world, x, z);
const wharfOf = (scene) => [scene, { world, ground, waterY: -1.2, groundCover: { addPlantedBed() {} }, assetRoot: '/' }];

/** Name, number of corners and box of every mesh of a scene, and the sum of its corners. */
function drawn(scene) {
  const out = [];
  scene.updateMatrixWorld(true);
  scene.traverse((o) => {
    const at = o.geometry?.attributes.position;
    if (!at) return;
    let sum = 0;
    for (let i = 0; i < at.array.length; i++) sum += at.array[i] * (1 + i % 7);
    out.push([o.name, o.parent?.name, at.count, o.count ?? 1, sum, o.castShadow, o.receiveShadow, ...o.matrixWorld.elements]);
  });
  return out;
}

const steps = wharfSteps(...wharfOf(new T.Scene()));
const scene = new T.Scene(), wharf = createWharf(...wharfOf(scene));

test('every place from Pier 35 to the Hyde Street Pier stands there', () => {
  scene.updateMatrixWorld(true);
  const places = {
    'Pier 35 timber transit shed': [-1117, -1456], 'pier-43-ferry-arch': [-1720, -1524], 'Pier 41 moored excursion ferries': [-1645, -1544],
    'USS Pampanito museum': [-2060, -1650], 'Pier 45 transit sheds A, B and D': [-2148, -1647], 'Franciscan Crab Restaurant and Red & White Fleet box office': [-1857, -1508],
    'Boudin Bakery at the Wharf': [-1866, -1446], 'Hyde and Beach turnaround and Victorian Park': [-2487, -1271], 'Hyde Street Pier and closed historic ferry slip': [-2475, -1503],
    'Haslett Warehouse, Argonaut Hotel and National Park visitor center': [-2338, -1297], 'Dolphin Club and South End Rowing Club': [-2433, -1398],
    'Boudin Bakery parking court': [-1861, -1467], 'SkyStar boarding platform and grounds': [-1734, -1465], 'Fisherman’s Wharf public promenade': [-1744, -1493],
    'Pier 41 Marine Terminal and West Marina tickets': [-1584, -1498], 'Pier 39 entrance buildings': [-1423, -1515], 'Pier 39 Embarcadero plaza': [-1501, -1434],
  };
  for (const [name, [x, z]] of Object.entries(places)) {
    const place = scene.getObjectByName(name);
    assert.ok(place, `${name} is missing`);
    const box = new T.Box3().setFromObject(place);
    assert.ok(x > box.min.x && x < box.max.x && z > box.min.z && z < box.max.z, `${name} stands somewhere else: ${[box.min.x, box.max.x, box.min.z, box.max.z].map(Math.round)}`);
    assert.ok(Math.hypot(box.min.x - LATE_SITES.wharf[0], box.min.z - LATE_SITES.wharf[1]) < HERE_M, `a jump to ${name} waits for the wharf`);
    assert.ok(Math.hypot(box.max.x - LATE_SITES.wharf[0], box.max.z - LATE_SITES.wharf[1]) < HERE_M, `a jump to ${name} waits for the wharf`);
  }
  assert.ok(scene.getObjectByName('pier39-night'), 'the lamps over the shops of Pier 39');
  assert.equal(scene.children.length, 34, 'a place was added or lost: name it above');
});

test('built in steps between two frames, it is the same, and no step holds more than one place', () => {
  assert.ok(isSteps(steps));
  const slow = new T.Scene(), it = wharfSteps(...wharfOf(slow));
  const camera = new T.PerspectiveCamera();
  camera.position.set(-1800, 8, -1480);
  camera.updateMatrixWorld();
  let n = 0, most = 0, had = 0;
  for (let r = it.next(); ; r = it.next()) {
    n++; most = Math.max(most, slow.children.length - had); had = slow.children.length;
    if (r.done) { r.value.update(camera, .4, 12); break; }
  }
  wharf.update(camera, .4, 12);
  assert.ok(n > 200, `${n} steps`);
  assert.ok(most <= 9, `${most} things in one step`);
  assert.deepEqual(drawn(slow), drawn(scene));
});

test('the generic buildings on its places are named once, each with its outline', () => {
  const ids = wharf.replacedBuildings.map((b) => b.id);
  assert.equal(ids.length, 31);
  assert.equal(new Set(ids).size, ids.length);
  for (const b of wharf.replacedBuildings) assert.ok(b.footprint.length > 2 && b.topY > b.baseY, b.id);
});

test('posts, benches and rails are in the way of cars and feet, and the boarding platform carries them', () => {
  const spots = { 'the turnaround': [-2456, -1290], 'the bakery court': [-1868, -1461], 'the wheel': [-1741, -1472], 'the promenade': [-1744, -1494], 'the plaza at Pier 41': [-1622, -1476], 'the Hyde Street Pier': [-2392, -1385] };
  const near = ([x, z]) => { for (let r = 0; r <= 24; r += 4) for (let a = 0; a < 8; a++) { const got = wharf.nearby({ x: x + r * Math.cos(a * .785), z: z + r * Math.sin(a * .785), y: 3 }); if (got.length) return got; } return []; };
  for (const [name, at] of Object.entries(spots)) assert.ok(near(at).length > 0, name);
  assert.deepEqual(wharf.nearby({ x: 106, z: 192, y: 3 }), [], 'nothing of it at the Ferry Building');
  assert.ok(wharf.footHeight(-1752, -1472) > ground(-1752, -1472) + .3);
  assert.equal(wharf.footHeight(106, 192), null);
  assert.deepEqual(wharf.shopDoors.nearby({ x: 106, z: 192 }), []);
});

test('tires and feet stand on the streetcar stop at Pier 39 before the plaza is built', () => {
  const top = platformTop(ground);
  assert.ok(top(-1465, -1428) > ground(-1465, -1428) + .3);
  assert.equal(top(-1465, -1400), null);
});

test('only a start near the wharf builds it at once: North Beach, of the ten', () => {
  const at = { ferry: [106, 192], 'golden-gate': [-5720, -722], divisadero: [-4032, 1353], 'golden-gate-park': [-5425, 2727], california: [-3535, 732], market: [-4361, 4185], 'twin-peaks': [-4690, 4323], chinatown: [-1015, 755], fillmore: [-3369, 1769], 'north-beach': [-2279, -1252] };
  assert.deepEqual(Object.keys(OPENING_STARTS).filter((id) => !OPENING_STARTS[id].resting).sort(), Object.keys(at).sort(), 'a new start: write its place here');
  const atOnce = Object.entries(at).filter(([, [x, z]]) => {
    const queue = createStartQueue({ at: { x, z }, enabled: true });
    let built = false;
    queue.later('wharf', LATE_SITES.wharf, () => ({}), () => { built = true; });
    assert.equal(built, Math.hypot(x - LATE_SITES.wharf[0], z - LATE_SITES.wharf[1]) < NEAR_M);
    return built;
  }).map(([id]) => id);
  assert.deepEqual(atOnce, ['north-beach']);
});

test('the main file gives the wharf to the queue and keeps its view code out of the start', () => {
  const main = readFileSync(new URL('../main.js', import.meta.url), 'utf8'), own = readFileSync(new URL('./index.js', import.meta.url), 'utf8');
  assert.match(main, /wharf: \[LATE_SITES\.wharf, \(\) => import\('\.\/wharf\/index\.js'\)\]/);
  const files = [...own.matchAll(/from '\.\.\/((?!air-perf)[^']+)'/g)].map((m) => m[1]);
  assert.ok(files.length > 18);
  const still = files.filter((f) => main.includes(`from './${f}'`));
  assert.deepEqual(still, ['pier39/site.js', 'pier45/museum.js', 'pier45/bakery-court.js'], 'only what tires, feet and parked cars ask for');
});
