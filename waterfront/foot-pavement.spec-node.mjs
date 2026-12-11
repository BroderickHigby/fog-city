import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as T from 'three';
import {createFootPavement} from './foot-pavement.js';
import {createOnFoot} from './on-foot.js';
import {PlayerBodies} from '../src/render/player-body.ts';
import {buildWorld,meshGroundHeight} from '../src/sim/world.ts';
import {makeCar} from '../src/sim/car.ts';
import {makeFoot,stepFoot} from '../src/sim/foot.ts';
import {advanceCab} from './journey.mjs';
import {prepareWorld} from './world.mjs';
import {addLagoonWalk} from './fishermans-wharf/lagoon-walk.js';
import {beachCarBarrier,beachRescuePose,beachWalkingGround} from './aquatic-park/beach-access.mjs';
import {shoreAt} from './aquatic-park/site.mjs';
import {segmentCrossesWall} from '../src/sim/boundary.ts';

function floor(y) {
  const tile=new T.Group();tile.name='tile:t0_0';
  const mat=new T.MeshBasicMaterial();mat.name='fc:road-uv';
  const mesh=new T.Mesh(new T.PlaneGeometry(12,12).rotateX(-Math.PI/2),mat);
  mesh.position.set(3,y,3);tile.add(mesh);return tile;
}

test('shoe support streams a local drawn street, rejects overhead decks and evicts the old tile',()=>{
  const p=createFootPavement(),street=floor(.17),deck=floor(7),scene=new T.Scene();
  street.add(deck.children[0]);scene.add(street);p.register(street);
  p.prepare(3020,3020);assert.equal(p.height(4,4,0),undefined);
  p.prepare(4,4);assert.ok(Math.abs(p.height(4,4,0)-.17)<1e-5);assert.equal(p.height(4,4,7),7);
  scene.remove(street);assert.equal(p.height(4,4,0),undefined);
});

test('egress, planted avatar and jump use the drawn surface without adding universal curb height',async t=>{
  const seen=[],surface=()=>.17,world=buildWorld([]);
  t.mock.method(PlayerBodies,'load',async()=>({group:new T.Group(),setSupportHeight(){},begin(){},end(){},add(id,x,y){seen.push(y);}}));
  const walking=createOnFoot(new T.Scene(),world,false,()=>[],{prepare(){}},surface);
  const car=makeCar(0,0,0,0),idle={throttle:0,steer:0,brake:0,actions:0};
  assert.ok(walking.leave(car));await new Promise(resolve=>setImmediate(resolve));
  walking.draw(.02);assert.equal(walking.player.y,.17);assert.equal(seen.at(-1),.17);
  // (the jump with the car parked away: beside a car Space now jumps on it, foot-moves/vault.spec-node.mjs)
  const away=makeCar(40,40,0,0);
  walking.jump();let max=0;
  for(let i=0;i<70;i++){walking.step(idle,away);max=Math.max(max,walking.player.y);if(i===5){const vy=walking.player.vy;walking.jump();assert.equal(walking.player.vy,vy);}}
  // A standing jump rises about 0.5 m above the drawn surface after its crouch (waterfront/foot-moves).
  assert.ok(max>.62 && max<.69);assert.equal(walking.player.grounded,true);assert.equal(walking.player.y,.17);
});

const get=f=>readFileSync(new URL('../public/tiles/sf/'+f,import.meta.url));
const json=f=>JSON.parse(get(f));
const {world,roads}=prepareWorld(get('world.colliders.bin'),json('roads.json'),json('boundary.json'));
const drive={steer:0,brake:0,throttle:1,actions:0};
const ground=(x,z)=>meshGroundHeight(world,x,z);

test('the actual Aquatic Park sand is walkable down to the water, the cab stops above the stairs and a stranded cab has a street exit',()=>{
  const walkWorld={...world,walkableGround:beachWalkingGround},x=-2750,s=shoreAt(x);
  assert.equal(segmentCrossesWall(world.walls,x,s.z,x,s.z-15),false);
  assert.equal(segmentCrossesWall(world.walls,x,s.z-15,x,s.z-22),true);
  let h=makeFoot(x,beachWalkingGround(x,s.z+1),s.z+1,0);
  for(let i=0;i<440;i++)h=stepFoot(walkWorld,h,drive,[],[]);
  assert.ok(h.z<s.z-14);assert.ok(h.z>s.z-20);assert.ok(Math.abs(h.y-beachWalkingGround(h.x,h.z))<.015);
  let car=makeCar(x,s.z+5,0,ground(x,s.z+5));
  for(let i=0;i<240;i++)car=advanceCab(world,car,drive,beachCarBarrier(car));
  assert.ok(car.z>s.z+1);
  assert.equal(beachRescuePose(car,roads,ground,world,()=>[]),null);
  const rescued=beachRescuePose({...car,z:s.z-9},roads,ground,world,()=>[]);
  assert.ok(rescued);assert.equal(beachWalkingGround(rescued.x,rescued.z),undefined);
  assert.equal(beachRescuePose({...car,z:s.z-9},roads,ground,world,p=>[{...p,r:1}]),null);
});

test('the Jefferson overlook railing blocks both walker and taxi, and visitors stay landward of it',()=>{
  const lagoon=addLagoonWalk(new T.Scene(),()=>0),empty=buildWorld([]);
  let p=makeFoot(-2045,0,-1405.5,0), c=makeCar(-2045,-1403,0,0);
  for(let frame=0;frame<360;frame++){
    p=stepFoot(empty,p,drive,[],lagoon.nearby(p).filter(o=>!o.person));
    c=advanceCab(empty,c,drive,lagoon.nearby(c).filter(o=>!o.person));
  }
  assert.ok(p.z>-1409.1 && p.z<-1407.8);assert.ok(c.z>-1408&&c.z<-1404);
  for(let i=0;i<3600;i++){
    for(const person of lagoon.tick({x:-2045,z:-1405},c,p,1/60)){
      const rail=lagoon.nearby(person).filter(o=>!o.person);
      assert.ok(rail.every(o=>Math.hypot(person.x-o.x,person.z-o.z)>.35+o.r));
    }
  }
  assert.ok(lagoon.people.some(p=>p.v>0));
});

test('a streamed crosswalk supports shoes and drops its paint when the cell is retired',()=>{
  const p=createFootPavement(),tile=floor(.014),overlay=floor(.047).children[0];
  overlay.material.name='fc:road-paint';
  p.register(tile);p.prepare(4,4);
  p.surfaces.add('street-detail:1',[overlay]);
  assert.ok(Math.abs(p.height(4,4,0)-.014)<1e-5);
  p.prepare(4,4);assert.ok(Math.abs(p.height(4,4,0)-.047)<1e-5);
  p.surfaces.remove('street-detail:1');assert.ok(Math.abs(p.height(4,4,0)-.014)<1e-5);
});

test('returning from first person uphill plants the avatar at the new height immediately', async t => {
  const heights = [];
  t.mock.method(PlayerBodies, 'load', async () => ({
    group: new T.Group(), setSupportHeight() {}, begin() {}, end() {},
    add(id, x, y) { heights.push(y); },
  }));
  const walking = createOnFoot(new T.Scene(), buildWorld([]), false, () => [], { prepare() {} }, () => 0);
  walking.begin(makeFoot(0, 0, 0, 0));
  await new Promise(resolve => setImmediate(resolve));
  walking.draw(.02);
  walking.player.y = 3;
  walking.draw(.02, true);
  walking.draw(.02);
  assert.deepEqual(heights, [0, 3]);
});
