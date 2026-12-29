import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { makeCar } from '../../src/sim/car.ts';
import { circleBlockedBand, groundWater, meshGroundHeight } from '../../src/sim/world.ts';
import { advanceCab, DT } from '../journey.mjs';
import { streetVehicles, overlapsVehicleHeight } from '../street-vehicles.mjs';
import { prepareWorld } from '../world.mjs';
import { createJumpControl, createStuntCourse, deckProfile, DECK, rampContact, rampCoordinates, rampPoint } from './course.mjs';

const source = name => readFileSync(new URL('../../public/tiles/sf/'+name,import.meta.url));
const { world,route } = prepareWorld(source('world.colliders.bin'),JSON.parse(source('roads.json')),JSON.parse(source('boundary.json')));
const ground = (x,z) => meshGroundHeight(world,x,z), course = createStuntCourse(ground);
const input = { throttle:1,steer:0,brake:0,actions:0 };

for (const truck of course.trucks) test(truck.name+' climbs continuously, leaves its lip and lands along the clear parking aisle', () => {
  const sample = (...args) => course.surface(truck,...args);
  const start = course.start(truck.id);
  for (let along=-28; along<36; along+=2) {
    const { x,z } = rampPoint(truck,along), y=ground(x,z);
    assert.ok(!groundWater(world,x,z) && !circleBlockedBand(world,x,z,.99,y+.20,y+1.90));
    assert.ok(route.nearest(x,z).dist>20,'outside the guided road');
  }
  let car=start, apex=0, lipSpeed=0, deckTicks=0, airTicks=0, landed=false;
  for(let t=0;t<480;t++){
    const before=car;
    car=advanceCab(world,car,input,course.obstacles(truck,car),[],1,undefined,{arcadeCab:true,capacity:[4,4,4,4],halfTrack:.82,yawK2:2.1},sample);
    const {along,across}=rampCoordinates(truck,car.x,car.z);
    const lift=car.y-ground(car.x,car.z);
    if(along>2 && along<8){
      assert.ok(Math.abs(across)<.5 && car.grounded && Math.abs(car.y-truck.y-deckProfile(along,truck.groundGrade).height)<.05);
      deckTicks++;
    }
    if(before.grounded&&!car.grounded){ lipSpeed=car.vy; assert.ok(along>=DECK.length); }
    if(!car.grounded){ apex=Math.max(apex,lift); airTicks++; }
    if(airTicks && car.grounded){ landed=true; assert.ok(car.landingSpeed>2 && along<44); break; }
  }
  assert.ok(deckTicks>=8 && lipSpeed>2 && apex>3.1 && airTicks>40 && landed && car.hits===0);
});

test('a car at ground level beside the truck cannot teleport onto the raised deck or pass through the cab',()=>{
  const base={h:0,slopeF:0,slopeR:0}, truck=course.trucks[0], p=rampPoint(truck,7);
  const h=ground(p.x,p.z);
  assert.equal(course.surface(truck,base,p.x,p.z,truck.heading,h),base);
  assert.ok(course.obstacles(truck,makeCar(p.x,p.z,truck.heading,h)).length);
  const above=truck.y+deckProfile(7,truck.groundGrade).height;
  assert.equal(course.obstacles(truck,makeCar(p.x,p.z,truck.heading,above)).length,0);
});

test('jump requires a grounded press, consumes holds or airborne presses, and rearms after touchdown',()=>{
  const truck=course.trucks[0], {x,z}=rampPoint(truck,-20), jump=createJumpControl();
  let car=makeCar(x,z,truck.heading,ground(x,z)), max=car.y, air=0, landed=false;
  const idle={...input,throttle:0};
  jump.request(); assert.equal(jump.apply(car,false),car);
  jump.request();jump.cancel();assert.equal(jump.apply(car,true),car);
  jump.request();
  const launched=jump.apply(car,true);
  assert.equal(launched.vy,5.25);
  jump.request();assert.equal(jump.apply(launched,true),launched);
  car=launched;
  for(let t=0;t<140;t++){
    car=advanceCab(world,car,idle);
    max=Math.max(max,car.y);
    if(!car.grounded){
      air++;jump.request();assert.equal(jump.apply(car,true),car);
    } else if(air && car.vy<.2){landed=true;break;}
  }
  assert.ok(landed && air>45 && max-ground(x,z)>1.25 && max-ground(x,z)<1.6);
  // A second landing on an uphill deck rearms the jump despite its positive vertical speed.
  jump.request();assert.ok(jump.apply({...car,vy:1.7},true).vy>6.8);
});

test('fleet roofs block a low jump and leave a high ramp jump clear',()=>{
  for(const model of streetVehicles){
    const v={state:{y:3.5},model};
    assert.ok(overlapsVehicleHeight(v,{y:3.5+model.heightM-.15}));
    assert.ok(!overlapsVehicleHeight(v,{y:3.5+model.heightM+.2}));
  }
});

// (playthrough 2026-12-14: main.js used the course for the start only, so a car drove through both trucks)
test('the game\'s contact (rampContact): a car from each stunt start climbs the deck and flies; far away the sim keeps its plane',()=>{
  const contact=rampContact(course);
  const far=makeCar(0,0,0,ground(0,0));
  assert.equal(contact.rideSurface(far),undefined);
  assert.deepEqual(contact.obstacles(far),[]);
  for(const truck of course.trucks){
    let car=course.start(truck.id), apex=0, air=0;
    for(let t=0;t<420;t++){
      car=advanceCab(world,car,input,contact.obstacles(car),[],1,undefined,{arcadeCab:true,capacity:[4,4,4,4],halfTrack:.82,yawK2:2.1},contact.rideSurface(car));
      if(!car.grounded){air++;apex=Math.max(apex,car.y-ground(car.x,car.z));}
      else if(air>20)break;
    }
    assert.ok(air>40 && apex>3.1, truck.id+': '+air+' ticks in the air, apex '+apex.toFixed(2)+' m');
  }
});
