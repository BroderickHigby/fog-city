import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as T from 'three';
import {createFootPavement} from './foot-pavement.js';
import {createOnFoot} from './on-foot.js';
import {createParked} from './parked.mjs';
import {streetVehicles} from './street-vehicles.mjs';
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
import {boardingPose, restingSuspension, wheelSupports} from './suspension.mjs';
import {CURB_BASE_LIFT} from './curbs.mjs';
import {pointInPolygon} from './south-waterfront/plan.mjs';
import {FERRY} from './south-waterfront/sites.mjs';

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

test('at the Ferry south basin each tyre has a different offset but all four share the paving', () => {
  const car = Object.freeze(makeCar(78.389, 113.301, -.706, 2.089));
  const basin = FERRY.decks.find(d => d.id === 'ferry-south-basin');
  const deck = (x, z) => pointInPolygon(x, z, basin.polygon) ? 3.28 : null;
  const springs = restingSuspension(wheelSupports(car, (x, z) => deck(x, z) - ground(x, z) - CURB_BASE_LIFT));
  assert.ok(Math.max(...springs.supports) - Math.min(...springs.supports) > .4);
  assert.deepEqual(boardingPose(car, springs, ground, deck), { ...car, y: 3.28 });
  assert.equal(boardingPose(car, restingSuspension(), ground, deck), car, 'beneath a deck');
  assert.equal(boardingPose(car, springs, ground, (x, z) => z <= car.z ? 3.28 : null), car, 'edge');
  assert.equal(boardingPose(car, springs, ground, (x, z) => 3.28 + .01 * (z - car.z)), car, 'ramp');
  assert.equal(boardingPose(car, springs, ground, () => car.y + .16), car, 'curb');
  const air = { ...car, grounded: false };
  assert.equal(boardingPose(air, springs, ground, deck), air);
});

// The wheels rest on a raised plaza, but the simulated chassis still references the terrain below.
function plazaTaxi(t, edge = 2) {
  t.mock.method(PlayerBodies, 'load', async () => ({ group: new T.Group(), setSupportHeight() {} }));
  const deck = 1, car = Object.freeze(makeCar(0, 0, 0, 0));
  const floorAt = (x, z, feet) => x <= edge && feet >= deck - .5 ? deck : 0;
  const walking = createOnFoot(new T.Scene(), buildWorld([]), false,
    () => [{ x: -1.75, z: 0, r: .4 }], { prepare() {} }, floorAt, null, c => ({ ...c, y: deck }));
  return { walking, car, deck };
}

test('door checks use the wheel deck while respecting obstacles and the plaza edge', t => {
  const { walking, car, deck } = plazaTaxi(t);
  assert.equal(walking.standAt(car, 1.75, 0, 0)?.y, deck);
  assert.equal(walking.clearAt(car, 1.75, 0, .2), true);
  assert.equal(walking.clearAt(car, 2.5, 0, .2), false, 'only the lower street is here');
  assert.equal(walking.standAt(car, -1.75, 0, 0), null, 'blocked driver side');
  assert.equal(walking.standAt(car, 0, 0, 0), null, 'inside the cab');
});

test('fallback exit and walking stay on the deck, with no boarding from below', t => {
  const { walking, car, deck } = plazaTaxi(t);
  assert.equal(walking.leave(car), true);
  assert.ok(walking.player.x > 0, 'exit on the clear side');
  assert.equal(walking.player.y, deck);
  walking.step(drive, car);
  assert.ok(walking.player.z < 0 && walking.player.grounded);
  assert.equal(walking.player.y, deck);
  assert.equal(walking.canEnter(car), true);
  walking.begin(makeFoot(1.75, 0, 0, 0));
  assert.equal(walking.canEnter(car), false);
});

test('both exit paths see parked cars on the pier but not the street underneath', t => {
  t.mock.method(PlayerBodies, 'load', async () => ({ group: new T.Group(), setSupportHeight() {} }));
  const deck = 3.46, car = makeCar(0, 0, 0, 0), world = buildWorld([]);
  const parked = createParked(world, { edges: [] }, { length: 0, at: () => car }, { rules: [] });
  const model = streetVehicles.find(v => v.id === 'sedan');
  parked.cars.push(
    { id: 'left-on-deck', model, state: makeCar(-2.2, 0, 0, deck) },
    { id: 'right-below', model, state: makeCar(2.2, 0, 0, 0) },
  );
  const walking = createOnFoot(new T.Scene(), world, false, parked.nearby, { prepare() {} },
    () => deck, null, c => ({ ...c, y: deck }));
  assert.ok(walking.leave(car));
  assert.ok(walking.player.x > 0, 'fallback chooses the clear passenger side');
  assert.equal(walking.player.y, deck);
  assert.equal(walking.standAt(car, -1.75, 0, 0), null);
  assert.equal(walking.clearAt(car, 1.75, 0, .2), true, 'car below does not block the door');
});

test('fallback exit skips a drop beside the passenger door and tries the rear', t => {
  const { walking, car, deck } = plazaTaxi(t, 1);
  assert.ok(walking.leave(car));
  assert.ok(walking.player.z > 0);
  assert.equal(walking.player.y, deck);
});

test('a walker on the taxi stands on its raised top', t => {
  const { walking, car, deck } = plazaTaxi(t);
  walking.begin(makeFoot(0, deck + 1.02, 0, 0));
  walking.step({ ...drive, throttle: 0 }, car);
  assert.equal(walking.move.mount, 'taxi');
  assert.equal(walking.player.y, deck + 1.02);
});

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
