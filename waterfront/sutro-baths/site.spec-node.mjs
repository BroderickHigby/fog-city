import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { DoubleSide, Raycaster, Vector3 } from 'three';
import { createTileLoader } from '../../src/render/gltf-loader.ts';
import { drapePavement } from '../../src/render/pavement-drape.ts';
import { circleHitsWall, onWater } from '../../src/sim/boundary.ts';
import { carBox } from '../../src/sim/car.ts';
import { canEnterCar, FOOT, makeFoot, stepFoot } from '../../src/sim/foot.ts';
import { circleBlocked, circleBlockedBand, groundWater, meshGroundHeight, ROOF_STEP_M, surfaceHeight } from '../../src/sim/world.ts';
import { spawnCab } from '../journey.mjs';
import { createNeighborhoodCurbs } from '../neighborhood-curbs.mjs';
import { artStreetStart } from '../public-art/loop-views.mjs';
import { loadRaceCity } from '../race/field-table.mjs';
import { POOLS, STEPS, SUTRO_VIEW, X, Y, Z, sutroExterior, sutroFloor, sutroWorld } from './site.mjs';

const { world: cars, roads } = await loadRaceCity();
const feet = sutroWorld(cars);
const input = { steer: 0, throttle: 1, brake: 0, actions: 0 };
const { route, s } = artStreetStart(roads, SUTRO_VIEW);
const car = spawnCab(cars, route, s);

test('the street approach starts in a clear Point Lobos lane and keeps cars outside the hall and stairs', () => {
  assert.equal(route.street(s).name, 'Point Lobos Ave');
  assert.ok(Math.hypot(car.x - X - 20, car.z - Z - 132) < 20);
  assert.ok(!circleBlocked(cars, car.x, car.z, 2.5));
  assert.equal(sutroFloor(car.x, car.z), null);
  for (const [u,v] of [[-11.5, 51], [20, 55], [20, 131]]) {
    assert.ok(circleBlocked(cars, X+u, Z+v, 1));
    assert.ok(!circleBlocked(feet, X+u, Z+v, FOOT.radius));
  }
  assert.equal(cars.walls, feet.walls);
  assert.equal(sutroExterior(cars), cars);
  const prior = sutroWorld({ ...cars, walkableGround: () => 41 });
  assert.equal(prior.walkableGround(0, 0), 41);
  assert.equal(prior.walkableGround(X-11.5, Z+51), Y);
});

test('the deck and the full width of each tread clear the SF mesh and stay inside the shoreline', () => {
  function dry(u, v, h) {
    const x = X+u, z = Z+v;
    assert.ok(meshGroundHeight(cars, x, z) < h, 'terrain at ' + [u,v]);
    assert.ok(!groundWater(cars, x, z) && !onWater(cars.walls.shore, x, z));
    assert.ok(!circleHitsWall(cars.walls, x, z, FOOT.radius));
  }
  // The heightfield triangles meet at global ten-metre grid lines.
  for (let u=-37; u<=37; u++) for (let v=-55; v<=55; v++) dry(u, v, Y);
  let end = 55;
  for (const [a,b,h] of STEPS) {
    assert.ok(Math.abs(a-end)<1e-6 && b>a);
    for (let u=17; u<=23; u++) {
      dry(u,a,h);
      dry(u,b,h);
      assert.ok(Math.abs(sutroFloor(X+u,Z+(a+b)/2) - h) < .05);
    }
    end = b;
  }
  assert.equal(end, 132);
});

test('the landing clears the drawn bluff and meets Point Lobos within a single step', async () => {
  const tile = cars.tiles.find(t => t.tileId === 't-22_3');
  const bytes = readFileSync(new URL('../../public/tiles/sf/t-22_3.glb', import.meta.url));
  const { scene } = await createTileLoader().parseAsync(new Uint8Array(bytes).buffer, '');
  scene.updateMatrixWorld(true);
  const road = scene.getObjectByName('roads');
  road.geometry = drapePavement(road.geometry, road.matrixWorld, [tile.ground]) ?? road.geometry;
  road.material.side = scene.getObjectByName('ground').material.side = DoubleSide;
  const curb = createNeighborhoodCurbs(roads, cars, { onAdd: () => true });
  curb.prime(car);
  const ray = new Raycaster(new Vector3(), new Vector3(0,-1,0));
  function drawn(u,v) {
    ray.ray.origin.set(X+u, 50, Z+v);
    return Math.max(ray.intersectObject(scene)[0].point.y, curb.stoneTop(X+u,Z+v) ?? -Infinity);
  }
  for (let u=17; u<=23; u++) {
    for (const [a,b,h] of STEPS) {
      if (a<101) continue;
      for (let v=a; v<=b; v++) assert.ok(h-drawn(u,v) > .12, 'landing clearance at ' + [u,v]);
    }
    assert.ok(Math.abs(STEPS.at(-1)[2]-drawn(u,132)) < ROOF_STEP_M);
  }
  curb.dispose();
});

test('walk down from the bluff, cross both main aisles and return through the open south doorway', () => {
  const boxes = [carBox(car)];
  let p = makeFoot(X+20, meshGroundHeight(cars,X+20,Z+134), Z+134, 0);
  for (const [u,v] of [[20,51], [-11.5,51], [-11.5,-53], [20,-53], [20,51], [20,134], [27,139]]) {
    p.heading = Math.atan2(X+u-p.x, p.z-Z-v);
    for (let tick=0; tick<5000 && Math.hypot(X+u-p.x,Z+v-p.z)>.06; tick++) {
      p = stepFoot(feet, p, input, boxes, [], sutroFloor);
      if (p.z <= Z+132) assert.ok(p.grounded, 'drop on stairs or deck at ' + (p.z-Z));
    }
    assert.ok(Math.hypot(X+u-p.x,Z+v-p.z)<.07, 'cannot reach ' + [u,v]);
    assert.equal(p.y, surfaceHeight(feet, p.x, p.z, p.y));
  }
  assert.ok(canEnterCar(feet, car, p.x, p.z, p.y));
});

test('pool rails, columns, enclosed gallery, outer walls and stair rails block the player', () => {
  assert.equal(POOLS.length, 7);
  function blocked(u,v,h=Y) {
    return circleBlockedBand(feet, X+u, Z+v, FOOT.radius, h+ROOF_STEP_M, h+FOOT.height);
  }
  for (const [a,b,c,d] of POOLS) {
    for (const [u,v] of [[a,(b+d)/2],[c,(b+d)/2],[(a+c)/2,b],[(a+c)/2,d]]) assert.ok(blocked(u,v));
  }
  for (const x of [-13,12]) for (let z=-45; z<=45; z+=10) {
    assert.ok(blocked(x,z));
    assert.ok(blocked(x+.75,z) && !blocked(x+.85,z));
  }
  for (const [u,v] of [[-37,1],[17,-55],[24,1],[16,55],[23.6,55]]) assert.ok(blocked(u,v));
  assert.ok(blocked(22, 15) && !blocked(22, 17.5), 'gallery posts leave the arcade open');
  assert.ok(blocked(16.35, 110, 29.8) && blocked(23.65, 110, 29.8), 'entry pillars');
  for (const v of [62,84,101,120,131]) {
    const h = sutroFloor(X+20,Z+v);
    assert.ok(blocked(17,v,h) && blocked(23,v,h) && !blocked(20,v,h));
  }
});

test('a running jump cannot find a walkable roof above the water', () => {
  for (const [a,b,c,d] of POOLS) {
    const x=X+(a+c)/2, z=Z+(b+d)/2;
    const apex=Y+.90;
    assert.ok(circleBlockedBand(feet,x,z,FOOT.radius,apex+ROOF_STEP_M,apex+FOOT.height));
    assert.equal(surfaceHeight(feet,x,z,apex),Y);
  }
});
