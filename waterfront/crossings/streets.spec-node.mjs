import { exitSpot, canEnterCar } from '../../src/sim/foot.ts';
import { makeCar, carBox } from '../../src/sim/car.ts';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as THREE from 'three';
import { circleHitsWall } from '../../src/sim/boundary.ts';
import { groundWater, meshGroundHeight, surfaceHeight } from '../../src/sim/world.ts';
import { createCityDispatch } from '../city-dispatch.mjs';
import { advanceCab, spawnCab, tourInput } from '../journey.mjs';
import { prepareWorld } from '../world.mjs';
import { correctStreetBoundary, crossingStart, deckXZ, ODOUL_HEIGHT, onOdoulDeck, roadGround } from './streets.mjs';
import { createStreetCrossings } from './view.js';

const file = name => readFileSync(new URL('../../public/tiles/sf/' + name,import.meta.url));
const sourceBoundary = JSON.parse(file('boundary.json'));
const {world,roads,boundary} = prepareWorld(file('world.colliders.bin'),JSON.parse(file('roads.json')),sourceBoundary);

test('Third Street carries tyres and pedestrians over the channel, while the water and banks remain separate', () => {
  for(let s=22;s<80;s+=1) for(const d of [-9.94,-5.8,-1.7,1.7,5.8,9.94]) {
    const [x,z] = deckXZ(s,d);
    assert.ok(surfaceHeight(world,x,z,ODOUL_HEIGHT) >= ODOUL_HEIGHT-.001);
    assert.equal(circleHitsWall(world.walls,x,z,.45),false);
  }
  const [x,z] = deckXZ(55);
  assert.ok(meshGroundHeight(world,x,z)<.1);
  assert.ok(surfaceHeight(world,x,z,0)<.1);
  for(const d of [-22,22]) {
    const [cx,cz] = deckXZ(55,d);
    assert.ok(meshGroundHeight(world,cx,cz)<.15);
    assert.ok(roadGround(world,cx,cz)<.15);
  }
});

test('the driver can exit a parked cab and re-enter at midspan', () => {
  const [x,z] = deckXZ(52,1.7), car = makeCar(x,z,0,ODOUL_HEIGHT);
  const foot = exitSpot(world, car, [carBox(car)], [], null, (px, pz, feet) => surfaceHeight(world, px, pz, feet));
  assert.ok(foot && Math.abs(foot.y - ODOUL_HEIGHT) < .001);
  assert.ok(canEnterCar(world, car, foot.x, foot.z, foot.y));
  assert.equal(canEnterCar(world, car, foot.x, foot.z, 0), false);
});

test('Rincon restores the inland median, preserves the real Bay and leaves source data intact', () => {
  const inland = [[250,390],[260,390],[250,400],[260,400],[250,410],[260,410],[260,420]];
  for(const [x,z] of inland) {
    assert.equal(groundWater(world,x,z),false);
    assert.ok(meshGroundHeight(world,x,z)>=3.05);
    assert.equal(circleHitsWall(world.walls,x,z,1),false);
  }
  assert.equal(correctStreetBoundary(sourceBoundary).shore.length + 1, sourceBoundary.shore.length);
  assert.equal(groundWater(world,430,380),true);
  assert.ok(meshGroundHeight(world,430,380)<.1);
});

for(const id of ['third-street-north','third-street-south','rincon-road-north','rincon-road-south']) {
  test('drives through ' + id + ' continuously from its mapped approach', () => {
    const {route,s} = crossingStart(roads,id);
    let car = spawnCab(world,route,s), dist = s;
    const min = id.startsWith('third') ? 3.30 : 2.75;
    for(let tick=0;tick<1100 && dist<s+132;tick++) {
      const pos=route.nearest(car.x,car.z);
      car=advanceCab(world,car,tourInput(route,car,pos,null,12,route.lane(pos.s)));
      dist=pos.s;
      assert.ok(car.y>=min, 'road height '+car.y+' at '+dist);
      assert.ok(car.grounded, 'unexpected loss of tyre contact at '+dist);
      assert.equal(car.hits,0);
    }
    assert.ok(dist>=s+132);
  });
}

test('the bridge drawing provides a raised roadway, a textured steel grid and visible deck above the creek', () => {
  const scene = new THREE.Scene(), ground=(x,z)=>roadGround(world,x,z);
  createStreetCrossings(scene, ground, false);
  const mesh=scene.getObjectByName('Lefty O’Doul Bridge · deck, lane stripes and plank walks');
  const grate=scene.getObjectByName('Lefty O’Doul Bridge · grated southbound lane');
  const truss=scene.getObjectByName('Lefty O’Doul Bridge · Strauss bascule trusses');
  assert.ok(mesh.geometry.attributes.position.count>500);
  assert.equal(grate.geometry.attributes.uv.count,grate.geometry.attributes.position.count);
  truss.geometry.computeBoundingBox();
  assert.ok(truss.geometry.boundingBox.max.y>20);
  mesh.geometry.computeBoundingBox();
  assert.ok(mesh.geometry.boundingBox.min.y>=ODOUL_HEIGHT+.19);
});

test('a Ride Along can dispatch across the bridge and boards and unloads on shore', () => {
  const dispatch=createCityDispatch(roads,world);
  for(const id of ['third-street-south','third-street-north']) {
    const start=crossingStart(roads,id), car=spawnCab(world,start.route,start.s);
    const trip=dispatch.booking(car,1,()=>true,null,false);
    assert.ok(trip,'no guided trip from '+id);
    assert.ok(trip.route.streets.some(street=>street.id==='c182000'));
    assert.ok(trip.route.streets.some(street=>street.id==='c183000'));
    for(const stop of [trip.fare.pickup,trip.fare.drop]) assert.equal(onOdoulDeck(stop.x,stop.z),false);
  }
});
