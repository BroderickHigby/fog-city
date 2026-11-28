// Ordinary node checks for the streetcar cabin: node --test waterfront/streetcar/cabin/cabin.spec-node.mjs
// The seat layout, the furnishings against the body shell, and the riders' hand-over between
// the platform walkers (riders/) and the bodies inside the car (aboard.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {RIDER_FILES as cabinFiles,kindOf} from './index.js';
import {RIDER_FILES as roster} from '../../occupants/roster.mjs';
import {characterFor} from '../../../src/render/crowd-humans.ts';
import {SPEC} from '../layout.mjs';
import {DOORS,HW,HL,buildCarParts} from '../model.js';
import {SEATS,SEAT,DOOR_Z,FLOOR,PLACE_X,OPERATOR_Z,PITCH,chooseSeat,doorOf} from './layout.mjs';
import {buildCabin,WELL_IN,floorHalf} from './furnish.js';
import {createAboard,queueSpot,toLocal,BOARD_DONE_INSET,ALIGHT_START_INSET,STANDING_LINE} from './aboard.mjs';
import {DOOR_TABLE,PLATFORMS,HIDE_INSET} from '../riders/platforms.mjs';

test('the cabin reads the same doors as the body and the riders', () => {
  assert.deepEqual(DOOR_Z.map(d=>d.map(v=>+v.toFixed(6))),DOORS.map(d=>d.map(v=>+v.toFixed(6))));
  // riders/platforms.mjs DOOR_TABLE: the right-hand doors, front and centre.
  assert.ok(Math.abs(doorOf(0).z-DOOR_TABLE[0].lz)<1e-6&&Math.abs(doorOf(1).z-DOOR_TABLE[1].lz)<1e-6);
  assert.equal(FLOOR,SPEC.car.floor);
  // The aboard hand-over points are riders.mjs's own numbers.
  assert.ok(Math.abs(BOARD_DONE_INSET-(HIDE_INSET+.25))<1e-9);
});

test('thirty-six seats inside the walls, clear of the doorways, the aisle and the operator ends', () => {
  assert.equal(SEATS.length,36);
  for(const s of SEATS){
    const half=SEAT.width/2,zFront=s.z,zBack=s.z-s.facing*(SEAT.depth+SEAT.backThick+.08);
    // Inside the wall (with the taper at the ends) and out of the aisle.
    assert.ok(Math.abs(s.x)+half<=floorHalf(Math.max(Math.abs(zFront),Math.abs(zBack)))-.04,'seat '+s.i+' in the wall');
    assert.ok(Math.abs(s.x)-half>=.37,'seat '+s.i+' in the aisle');
    // No seat, and no sitter's knees (0.30 m ahead of the cushion), in a doorway or the step well.
    const z0=Math.min(zFront+s.facing*.30,zBack),z1=Math.max(zFront+s.facing*.30,zBack);
    for(const [a,b,side] of DOOR_Z)if(side===Math.sign(s.x))assert.ok(z1<a||z0>b,'seat '+s.i+' in a doorway');
    assert.ok(Math.max(Math.abs(z0),Math.abs(z1))<OPERATOR_Z,'seat '+s.i+' in the operator end');
  }
  // The row ahead's seat back is behind the sitter's knee room.
  const pitch=Math.abs(SEATS[2].z-SEATS[0].z);
  assert.ok(pitch-SEAT.depth-SEAT.backThick>=.30);
});

test('chooseSeat is stable for an id and never doubles up', () => {
  const taken=new Set();
  for(let id=810000;id<810000+SEATS.length;id++){
    const a=chooseSeat(id,taken,1),b=chooseSeat(id,taken,1);
    assert.equal(a.i,b.i);
    assert.ok(!taken.has(a.i));taken.add(a.i);
  }
  assert.equal(chooseSeat(1,taken,1),null);
});

test('furnishings stay inside the body and the lining never shares a face with the skin', () => {
  const cabin=buildCabin(),car=buildCarParts();
  const p=cabin.p;
  for(let i=0;i<p.length;i+=3){
    assert.ok(Number.isFinite(p[i])&&Number.isFinite(p[i+1])&&Number.isFinite(p[i+2]));
    assert.ok(Math.abs(p[i])<=HW+.01,'x '+p[i]);
    assert.ok(Math.abs(p[i+2])<=HL+.02,'z '+p[i+2]);
    assert.ok(p[i+1]>=.37&&p[i+1]<=3.075,'y '+p[i+1]);
  }
  // z-fighting: a cabin triangle whose centre lies on a skin triangle (same plane, inside it)
  // must face the other way, so only one of the two is ever drawn from one side.
  const tri=(m,i)=>[0,1,2].map(k=>[m.p[i*9+k*3],m.p[i*9+k*3+1],m.p[i*9+k*3+2]]);
  const sub=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]],dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
  const crs=(u,v)=>[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]];
  const bins=new Map(),bin=z=>Math.floor(z/.5);
  for(const m of [car.paint,car.glass,car.metal])for(let i=0;i<m.triangles;i++){
    const t=tri(m,i),n=crs(sub(t[1],t[0]),sub(t[2],t[0])),l=Math.hypot(...n);if(l<1e-9)continue;
    const e={t,n:n.map(v=>v/l)},z0=Math.min(t[0][2],t[1][2],t[2][2]),z1=Math.max(t[0][2],t[1][2],t[2][2]);
    for(let k=bin(z0);k<=bin(z1);k++){if(!bins.has(k))bins.set(k,[]);bins.get(k).push(e);}
  }
  let shared=0,same=0;
  for(let i=0;i<cabin.triangles;i++){
    const t=tri(cabin,i),c=[0,1,2].map(k=>(t[0][k]+t[1][k]+t[2][k])/3),m=crs(sub(t[1],t[0]),sub(t[2],t[0]));
    if(Math.hypot(...m)<1e-10)continue;   // zero area (the end wall's apex): never rasterised
    for(const e of bins.get(bin(c[2]))??[]){
      if(Math.abs(dot(e.n,sub(c,e.t[0])))>2e-4)continue;
      // inside the skin triangle (barycentric)
      const v0=sub(e.t[1],e.t[0]),v1=sub(e.t[2],e.t[0]),v2=sub(c,e.t[0]);
      const d00=dot(v0,v0),d01=dot(v0,v1),d11=dot(v1,v1),d20=dot(v2,v0),d21=dot(v2,v1),den=d00*d11-d01*d01;
      const v=(d11*d20-d01*d21)/den,w=(d00*d21-d01*d20)/den;
      if(v<-1e-6||w<-1e-6||v+w>1+1e-6)continue;
      shared++;if(dot(e.n,m)>=0)same++;
    }
  }
  assert.equal(same,0,'cabin triangles coplanar with the skin and facing the same way');
  assert.ok(shared>500,'the lining follows the skin ('+shared+' shared triangles)');
  // The doorways are open: no skin triangle inside a door opening.
  for(const m of [car.paint,car.glass])for(let i=0;i<m.triangles;i++){
    const t=tri(m,i),c=[0,1,2].map(k=>(t[0][k]+t[1][k]+t[2][k])/3);
    for(const [a,b,side] of DOORS)if(Math.sign(c[0])===side&&Math.abs(c[0])>HW-.05&&c[2]>a+.01&&c[2]<b-.01&&c[1]>.45&&c[1]<2.2)assert.fail('skin across a doorway at '+c.map(v=>v.toFixed(2)));
  }
  // The step well is only in the doorway: the floor runs whole under every seat.
  for(const s of SEATS)assert.ok(Math.abs(s.x)+SEAT.width/2<=HW||!DOOR_Z.some(([a,b,side])=>side===Math.sign(s.x)&&s.z>a&&s.z<b));
  assert.ok(WELL_IN>.75&&WELL_IN<HW);
});

// A minimal stand-in for carPose(): car 0 at the origin heading north (forward -z).
const pose={x:0,y:0,z:0,heading:0,pitch:0};
const world=(lx,lz)=>({x:lx,z:lz});

test('a boarding rider is drawn once, at the door, then walks to its seat', () => {
  const a=createAboard(),cars=[{id:'pcc-1',leg:'nb',mode:'dwell'}],door=doorOf(PLATFORMS.south.boardDoor);
  // Visible on the platform: the promenade draws it, the cabin does not.
  let out=a.update([{id:7,visible:true,activity:'boarding',...world(HW+.2,door.z),y:.4,heading:-Math.PI/2}],cars,[pose],.016);
  assert.equal(out.length,0);
  // Hidden in the doorway: drawn standing where riders.mjs puts it.
  out=a.update([{id:7,visible:false,activity:'boarding',...world(HW-.45,door.z),y:.7,heading:-Math.PI/2,car:null}],cars,[pose],.016);
  assert.equal(out.length,1);assert.equal(out[0].pose,'standing');assert.equal(out[0].car,null);
  // Aboard: starts exactly at riders.mjs's last boarding point, then reaches its seat.
  out=a.update([{id:7,visible:false,activity:'aboard',car:'pcc-1',x:0,z:0,y:FLOOR}],cars,[pose],.016);
  assert.equal(out[0].pose,'standing');
  assert.ok(Math.abs(out[0].x-(HW-BOARD_DONE_INSET))<.03&&Math.abs(out[0].z-door.z)<.03,'starts at the threshold');
  let seat=null;
  for(let i=0;i<900&&!seat;i++){out=a.update([{id:7,visible:false,activity:'aboard',car:'pcc-1'}],cars,[pose],.016);if(out[0].pose==='seated')seat=out[0];}
  assert.ok(seat,'seated within 15 s');
  // The same seat every frame after.
  for(let i=0;i<10;i++){out=a.update([{id:7,visible:false,activity:'aboard',car:'pcc-1'}],cars,[pose],.016);assert.equal(out[0].seat,seat.seat);}
});

test('on arrival everyone aboard queues for the exit door; at most two stand; the first stands where riders.mjs starts', () => {
  const a=createAboard();
  const ids=[11,12,13,14];
  const people=ids.map(id=>({id,visible:false,activity:'aboard',car:'pcc-1'}));
  let cars=[{id:'pcc-1',leg:'nb',mode:'run'}];
  let out=a.update(people,cars,[pose],.016);
  assert.ok(out.every(o=>o.pose==='seated'));
  // Arrives at the Ferry Building ('nb' departs from there): exit by the south platform's alight door.
  cars=[{id:'pcc-1',leg:'nb',mode:'dwell'}];
  for(let i=0;i<1500;i++)out=a.update(people,cars,[pose],.016);
  const standing=out.filter(o=>o.pose==='standing');
  assert.equal(standing.length,STANDING_LINE);
  const k=PLATFORMS.south.alightDoor,spot=queueSpot(k,0),first=out.find(o=>o.id===11);
  assert.ok(Math.hypot(first.x-spot.x,first.z-spot.z)<.03,'first in line at the threshold');
  assert.ok(Math.abs(Math.abs(spot.x)-(HW-ALIGHT_START_INSET))<1e-9);
  // riders.mjs takes the first one out: it is drawn at its published spot, and the next moves up.
  people[0]={id:11,visible:false,activity:'alighting',x:HW-.55,z:doorOf(k).z,y:FLOOR,heading:Math.PI/2};
  out=a.update(people,cars,[pose],.016);
  assert.equal(out.filter(o=>o.id===11).length,1,'no twin');
  // While it is still in the doorway, the next one does not step into its place.
  for(let i=0;i<120;i++)out=a.update(people,cars,[pose],.016);
  const waiting=out.find(o=>o.id===12);
  assert.ok(Math.hypot(waiting.x-spot.x,waiting.z-spot.z)>.5,'the next one waits a place back');
  people.shift();
  for(let i=0;i<1500;i++)out=a.update(people,cars,[pose],.016);
  const next=out.find(o=>o.id===12);
  assert.ok(Math.hypot(next.x-spot.x,next.z-spot.z)<.03,'the next one moved up');
  assert.equal(out.filter(o=>o.pose==='standing').length,STANDING_LINE);
});

test('the cabin wears the promenade near-tier list', () => {
  const view=fs.readFileSync(new URL('../../promenade/view.js',import.meta.url),'utf8');
  assert.match(view,/import \{RIDER_FILES\} from '\.\.\/occupants\/roster\.mjs'/);
  assert.match(view,/new CrowdHumans\(bytes,!low,RIDER_FILES,\{activities:true\}\)/);
  assert.strictEqual(cabinFiles,roster);
  for(const id of [1,17,810451])assert.equal(kindOf(id),characterFor(id,roster.length));
});

test('toLocal inverts the car pose', () => {
  const p={x:10,z:-4,heading:.7};
  const lx=.8,lz=-3.1,x=p.x+Math.cos(p.heading)*lx-Math.sin(p.heading)*lz,z=p.z+Math.sin(p.heading)*lx+Math.cos(p.heading)*lz;
  const l=toLocal(p,x,z);
  assert.ok(Math.abs(l.x-lx)<1e-9&&Math.abs(l.z-lz)<1e-9);
});

test('the largest sitter fits every seat: inside the wall, under the roof, clear of the row ahead', async () => {
  const {bodyPoint,PROFILE}=await import('../model.js');
  // pose.spec-node.mjs measures (all near-tier characters): the extremes.
  const HALF_W=.256,FRONT=.297,HEAD=1.458;
  // The lining's x at height y (car frame) on the straight part of the body.
  const wallAt=y=>{for(let j=0;j<PROFILE.length-1;j++)if(y<=PROFILE[j+1][1]){const a=bodyPoint(0,j,1),b=bodyPoint(0,j+1,1),t=(y-a[1])/(b[1]-a[1]);return a[0]+(b[0]-a[0])*t;}return 0;};
  for(const s of SEATS){
    // Shoulders and elbows (y up to the head) stay inside the wall.
    for(const y of [FLOOR+.5,FLOOR+1.0,FLOOR+HEAD-.15])assert.ok(Math.abs(s.x)+HALF_W<wallAt(y)-.02,'seat '+s.i+' at y '+y.toFixed(2));
    // The hair is under the roof lining above the seat.
    let roof=3.07;for(let y=2.2;y<3.07;y+=.005)if(wallAt(y)<Math.abs(s.x)+.12){roof=y;break;}
    assert.ok(FLOOR+HEAD<roof-.10,'seat '+s.i+' head room');
    // The knees stop short of the seat back of the row ahead (or the vestibule).
    const ahead=SEATS.find(o=>o.x===s.x&&o.facing===s.facing&&Math.abs(o.z-(s.z+s.facing*PITCH))<.01);
    // The row ahead's seat back: its rear face, leaning toward these knees by the recline.
    if(ahead){const rear=ahead.z-ahead.facing*(SEAT.depth+SEAT.backThick+.15*Math.tan(SEAT.backRecline));
      assert.ok((s.z+s.facing*FRONT-rear)*s.facing<-.03,'seat '+s.i+' knees');}
  }
});
