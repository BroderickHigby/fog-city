import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as T from 'three';
import {decodeColliderPack} from '../../src/sim/pack.ts';
import {buildWorld, meshGroundHeight, pointInPolygon, circleBlockedBand} from '../../src/sim/world.ts';
import decks from '../fishermans-wharf/decks.json' with {type: 'json'};
import {BERTHS, hullRing, shipPoint} from './berths.mjs';
import {addShips, FAR_M} from './ships.js';
import {streetPoint, CRAB_STANDS, PYLONS, PLANTERS, BOLLARDS, LANES, STREET} from './jefferson-site.mjs';
import {crowdPlan} from './crowd.js';
import {addWharfWest} from './index.js';
import {createKnocks} from '../knockables/knocks.mjs';

const tiles = decodeColliderPack(readFileSync(new URL('../../public/tiles/sf/world.colliders.bin', import.meta.url))).tiles
  .filter((t) => /^t-(4|5|6)_-/.test(t.tileId));
const world = buildWorld(tiles);
const ground = (x, z) => meshGroundHeight(world, x, z);
const pier = decks.find((d) => d.name === 'Hyde Street Pier');

test('each ship lies in open water clear of the Hyde Street Pier deck', () => {
  for (const b of BERTHS) {
    for (const [x, z] of hullRing(b, 36)) {
      assert.ok(!pointInPolygon(x, z, pier.ring), `${b.name} hull crosses the pier at ${x.toFixed(1)}, ${z.toFixed(1)}`);
    }
    assert.ok(Math.abs(ground(b.x, b.z)) < .05, `${b.name} centre is on water`);
  }
  // Bows as photographed: Balclutha and Thayer point to the shore (south-east), Hercules to the bay.
  const shoreward = (b) => shipPoint(b, 10)[1] > b.z;
  assert.ok(shoreward(BERTHS.find((b) => b.id === 'balclutha')));
  assert.ok(shoreward(BERTHS.find((b) => b.id === 'thayer')));
  assert.ok(!shoreward(BERTHS.find((b) => b.id === 'hercules')));
});

test('ships build finite near and far tiers; the far tier stays cheap for the air view', () => {
  const scene = new T.Scene();
  const {group, counts} = addShips(scene);
  assert.equal(group.children.length, 1, 'one fleet LOD');
  assert.ok(counts.far < 3000, 'far tier ' + counts.far);
  assert.ok(counts.near > counts.far * 2);
  group.traverse((o) => { if (o.geometry) assert.ok(o.geometry.attributes.position.array.every(Number.isFinite), o.name); });
  // Standing rigging on every ship, and masts above 32 m at Balclutha and Thayer.
  const lod = group.children[0], near = lod.levels[0].object;
  const rig = near.children.find((c) => c.isLineSegments).geometry.attributes.position;
  const pos = near.children[0].geometry.attributes.position;
  for (const b of BERTHS) {
    let segs = 0, top = 0;
    for (let i = 0; i < rig.count; i++) if (Math.hypot(rig.getX(i) - b.x, rig.getZ(i) - b.z) < b.length / 2 + 18) segs++;
    for (let i = 0; i < pos.count; i++) if (Math.hypot(pos.getX(i) - b.x, pos.getZ(i) - b.z) < 6) top = Math.max(top, pos.getY(i));
    assert.ok(segs >= 8, b.name + ' rigging');
    if (['balclutha', 'thayer'].includes(b.id)) assert.ok(top > 32, b.name + ' mast height ' + top);
  }
  const cam = new T.PerspectiveCamera();
  cam.position.copy(lod.position); cam.position.x += FAR_M + 30; cam.updateMatrixWorld(true); lod.update(cam);
  assert.equal(lod.levels[1].object.visible, true);
});

test('Jefferson props sit on the sidewalks, off the roadway and out of the water', () => {
  for (const [x, z] of [[-2381.86, -1341.91], [-1946.69, -1411.17], [-1657.92, -1456.76]]) {
    const [px, pz] = streetPoint(x, 0);
    assert.ok(Math.hypot(px - x, pz - z) < .01);
  }
  const north = streetPoint(-2000, 10);
  assert.ok(north[1] < streetPoint(-2000, 0)[1], 'positive offset is north');
  for (const s of [...CRAB_STANDS, ...PYLONS, ...PLANTERS, ...BOLLARDS]) {
    assert.ok(Math.abs(s.off) > STREET.half + .6, 'clear of the roadway at ' + s.x);
    const [x, z] = streetPoint(s.x, s.off);
    const g = ground(x, z);
    assert.ok(g > 2.8, 'on dry sidewalk at ' + [x.toFixed(1), z.toFixed(1)]);
    assert.ok(!circleBlockedBand(world, x, z, .3, g + .3, g + 2), 'clear of buildings at ' + [x.toFixed(1), z.toFixed(1)]);
  }
  for (const [off] of LANES) assert.ok(Math.abs(off) > 6.2 && Math.abs(off) < 8.5);
  for (const p of crowdPlan()) if (p.kind === 'walk') assert.ok(p.x0 > STREET.west && p.x0 < STREET.east);
});

test('the hook joins the street props to the pier contact list without a second main.js line', async () => {
  const pierSite = {nearby: () => [{x: 0, z: 0, r: 1}]};
  const site = addWharfWest(new T.Scene(), world, pierSite);
  const s = CRAB_STANDS[0], [x, z] = streetPoint(s.x, s.off);
  const found = pierSite.nearby({x, z});
  assert.ok(found.length >= 2, 'pier entries and the crab stand');
  assert.ok(found.some((o) => Math.hypot(o.x - x, o.z - z) < .5 && o.r > .4));
  assert.ok(site.street.crowd.count() > 20);
  // The per-frame hook (camera, crowd, night lights) runs without error and lights the signs at night.
  const cam = new T.PerspectiveCamera();
  cam.position.set(x, 5, z + 10); cam.updateMatrixWorld(true);
  const {fcUniforms} = await import('../../src/render/materials.ts');
  fcUniforms.fcNight.value = 1;
  site.update(cam);
  fcUniforms.fcNight.value = 0;
  assert.ok(site.street.crowd.count() > 10);
});

test('the Jefferson walkers follow the game clock, not page time, once main.js hands it over', () => {
  const site = addWharfWest(new T.Scene(), world, null), crowd = site.street.crowd;
  const cam = new T.PerspectiveCamera();
  const [x, z] = streetPoint((STREET.west + STREET.east) / 2, 0);
  cam.position.set(x, 5, z); cam.updateMatrixWorld(true);
  const shot = () => {
    site.update(cam);
    return Array.from(crowd.figures.m.head.mesh.instanceMatrix.array.slice(0, 16 * crowd.count()));
  };
  let game = 12.5;
  crowd.clock = () => game;
  const realNow = performance.now;
  try {
    performance.now = () => 1000;
    const first = shot();
    performance.now = () => 987654;  // a later page time: the walkers must not move
    assert.deepEqual(shot(), first);
    game = 13.5;                     // a second of game time: they walk on
    assert.notDeepEqual(shot(), first);
  } finally { performance.now = realNow; }
});

test('drawing a picture does not change the crowd: heads, hair and bodies come from the same step', () => {
  const site = addWharfWest(new T.Scene(), world, null), {crowd} = site.street, meshes = [];
  crowd.figures.group.traverse((o) => { if (o.isInstancedMesh) meshes.push(o); });
  const cam = new T.PerspectiveCamera(), [x, z] = streetPoint((STREET.west + STREET.east) / 2, 0);
  let game = 3; crowd.clock = () => game;
  cam.position.set(x, 5, z); cam.updateMatrixWorld(true);
  site.update(cam);
  const parts = () => meshes.map((o) => [o.name, o.count, o.instanceMatrix.version]), before = parts();
  assert.ok(crowd.count() > 20 && before.length > 5);
  game = 4; cam.position.x += 60; cam.updateMatrixWorld(true);
  meshes.forEach((o, i) => o.onBeforeRender({info: {render: {frame: 50 + i}}}, null, cam, o.geometry, o.material, null));
  assert.deepEqual(parts(), before);
  site.update(cam);
  assert.notDeepEqual(parts(), before, 'the next step moves them');
});

test('a crab stand moves when a car hits it: it leaves the street mesh and is drawn where it lies', () => {
  const scene = new T.Scene(), knocks = createKnocks({floor: ground});
  const {street} = addWharfWest(scene, world);
  street.loosen(knocks);
  const [x, z, h] = streetPoint(CRAB_STANDS[0].x, CRAB_STANDS[0].off);
  const near = street.nearby({x, z}).filter((o) => o.knock === 'crab-stand:0');
  assert.ok(near.length > 1, 'the stand is a row of circles');
  for (const o of near) assert.ok(Math.hypot(o.x - x, o.z - z) < 1.8);
  const mesh = scene.getObjectByName('Jefferson Street crab stands, pylons, planters and banners');
  const total = mesh.geometry.attributes.position.count;
  // Along the street into the end of the counter, 25 mph.
  let car = {x: x - Math.sin(h) * 5, z: z + Math.cos(h) * 5, y: ground(x, z), heading: h, speed: 11, lateral: 0};
  for (let i = 0; i < 120; i++) {
    car = {...car, x: car.x + Math.sin(car.heading) * car.speed / 60, z: car.z - Math.cos(car.heading) * car.speed / 60};
    car = knocks.step(car, 1 / 60);
    street.update();
  }
  assert.ok(knocks.knocked('crab-stand:0'));
  assert.ok(car.speed < 10 && car.speed > 3, 'the car keeps ' + car.speed);
  const drawn = mesh.geometry.groups.reduce((n, g) => n + g.count, 0);
  assert.ok(drawn < total && drawn > total * .6, `${drawn} of ${total}`);
  const loose = scene.getObjectByName('Jefferson Street loose stands'), box = new T.Box3().setFromObject(loose.children[0]);
  const at = box.getCenter(new T.Vector3()), pose = knocks.pose('crab-stand:0');
  assert.ok(Math.hypot(pose.x - x, pose.z - z) > 1.5, 'it slid');
  assert.ok(Math.hypot(at.x - pose.x, at.z - pose.z) < 1.2, 'it is drawn where it lies');
  assert.ok(box.min.y > ground(at.x, at.z) - .3);
  assert.ok(!street.nearby({x, z}).some((o) => o.knock === 'crab-stand:0'));
  knocks.reset(); street.update();
  assert.equal(mesh.geometry.groups.length, 0, 'Restart puts it back');
});
