import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {grassShapes} from '../../src/render/grass.ts';
import {CAR, makeCar} from '../../src/sim/car.ts';
import {restingSuspension} from '../suspension.mjs';
import {prepareWorld} from '../world.mjs';
import {tireFeedback} from '../tire-feedback.mjs';
import {createDrivingSurface,rollingResistance} from './driving-surface.mjs';
import coastal from './surfaces.json' with {type:'json'};
import canopy from './canopy.json' with {type:'json'};

const file=name=>fs.readFileSync(new URL('../../public/tiles/sf/'+name,import.meta.url));
const json=name=>JSON.parse(file(name+'.json'));
const {roads,route}=prepareWorld(file('world.colliders.bin'),json('roads'),json('boundary'));
const lawns=json('street-grass');
const surface=createDrivingSurface(roads,lawns),rest=restingSuspension();
const flat=()=>0;
test('both wheel tracks of the mapped drive stay paved at Marina Green and Crissy Field',()=>{
  for(let s=0;s<route.length;s+=2.5)for(const lateral of [-.82,.82]){
    const at=route.at(s,route.lane(s)+lateral);
    assert.equal(surface.kind(at.x,at.z),'pavement','wheel at '+s+' m');
  }
});
test('the same mapped meadow lowers grip and rolling speed under a loaded tyre',()=>{
  const field=coastal[1].areas[0].ring;
  const x=field.reduce((n,p)=>n+p[0],0)/field.length,z=field.reduce((n,p)=>n+p[1],0)/field.length;
  const car={...makeCar(x,z,0,0),speed:15};
  const road=surface.sample(car,rest,()=>.16),turf=surface.sample(car,rest,flat);
  assert.equal(surface.kind(x,z),'meadow');
  assert.equal(road.grip,1);
  assert(turf.grip<.75&&turf.soft===1);
  assert(rollingResistance(car,turf,1/60).speed<car.speed);
  assert(tireFeedback({...car,lateral:5},rest,1,1,turf.wheels).every(t=>t.rubber===0&&t.spray===0));
  assert.equal(surface.sample({...car,grounded:false},rest,flat).drag,0);
});
test('the surveyed lawns retain their holes and tree canopy records have unique identities',()=>{
  assert(grassShapes(lawns).length>1000);
  const hole={grass:[{id:'sample',kind:'lawn',rings:[[0,0,25,0,25,25,0,25],[8,8,15,8,15,15,8,15]]}]};
  const sample=createDrivingSurface({edges:[]},hole);
  assert.equal(sample.kind(5,5),'meadow');assert.equal(sample.kind(11,11),'pavement');
  assert.equal(new Set(canopy.map(t=>t[0])).size,canopy.length);
  assert(canopy.length>100&&canopy.every(t=>t[3]===0&&t[4]>=4&&t[4]<=15));
});

test('drag at two right tires on a soft shoulder yaws the cab toward that shoulder',()=>{
  const local=createDrivingSurface({edges:[]},{grass:[{id:'shoulder',kind:'lawn',rings:[
    [10000,9990,10010,9990,10010,10010,10000,10010]]}]});
  const car={...makeCar(10000,10000,0),speed:15};
  const edge=local.sample(car,rest,flat);
  assert.deepEqual(edge.wheels,['pavement','meadow','pavement','meadow']);
  const after=rollingResistance(car,edge,1/60);
  assert(after.speed<car.speed&&after.yawRate>0);
  const unloaded=local.sample(car,{...rest,normalLoad:[2,0,2,0]},flat);
  assert.deepEqual(rollingResistance(car,unloaded,1/60),car);
  const backing=rollingResistance({...car,speed:-5},edge,1/60);
  assert(backing.speed> -5&&backing.yawRate<0);
});

test('soft ground damps a spin even when the centre of the car is stationary', () => {
  const lawn = createDrivingSurface({ edges: [] }, { grass: [{ id: 'test', kind: 'lawn',
    rings: [[9990,9990,10010,9990,10010,10010,9990,10010]] }] });
  const car = makeCar(10000, 10000, 0, 0);
  const turf = lawn.sample(car, rest, flat);
  for (const yawRate of [-2, -.0001, .0001, 2]) {
    const after = rollingResistance({ ...car, yawRate }, turf, 1 / 60);
    assert(Math.abs(after.yawRate) < Math.abs(yawRate));
    assert(after.yawRate * yawRate >= 0);
    assert(Math.hypot(after.speed, after.lateral) < 1e-10);
  }
  const unloaded = lawn.sample(car, { ...rest, normalLoad: [.25, .25, .25, .25] }, flat);
  assert(unloaded.drag < turf.drag);
  assert.equal(rollingResistance({ ...car, speed: 8, grounded: false }, turf, 1 / 60).speed, 8);
});

test('drag on an uneven shoulder dissipates energy through a slide and spin', () => {
  const road = createDrivingSurface({ edges: [] }, { grass: [{ id: 'test', kind: 'lawn',
    rings: [[10000,9990,10010,9990,10010,10010,10000,10010]] }] });
  const car = makeCar(10000, 10000, 0, 0);
  const edge = road.sample(car, { ...rest, normalLoad: [1.5, .5, .2, 1.8] }, flat);
  const energy = c => c.speed ** 2 + c.lateral ** 2 + CAR.yawK2 * c.yawRate ** 2;
  for (const speed of [-12, -.0001, .0001, 12]) {
    const sliding = { ...car, speed, lateral: speed * .4, yawRate: speed * -.3 };
    assert(energy(rollingResistance(sliding, edge, 1 / 60)) < energy(sliding));
  }
});
