import * as T from 'three';
import { openingRigFiles } from '../load-time/opening-rigs.mjs';
import { createNearBodies, outfitOf, parkPrint } from '../park-life/near-bodies.js';
import { lookFor } from '../park-life/figures.js';
import { bodyDims, solvePose } from '../park-life/rig.mjs';
import { walk, stand, side } from '../park-life/moves.mjs';
import { X,Y,Z,CLIFF,cliffPoint,cliffFloor,sutroFloor } from './site.mjs';
import { painted } from './craft.js';
import { nearest, prepare, standsIn } from './near.mjs';

// Pairs of endpoints in local metres. Separate passing lanes stay off the
// ironwork, the lips of the plunge tanks and the player's starting line.
const terrace=(u,v)=>{const [x,z]=cliffPoint(u,v);return [x-X,z-Z];};
const walks=[
  [[-10.36,45],[-10.36,6]], [[-12.06,-39],[-12.06,-2]],
  [[-28,47],[4,47]], [[16,49],[-8,49]],
  [[15,40],[15,-13]], [[18.7,-43],[18.7,20]],
  // Both feet share one support plane. Leave the flights and the shallow
  // terraces to the player and turn before either end of the upper landing.
  [[19.1,102],[19.1,118]], [[21.33,118],[21.33,102]],
  [[-8,52.25],[16,52.25]], [[-29,-52.5],[4,-52.5]],
  [[18.5,133],[11,151]], [[10,149],[17,133]],
  [[11.9,154],[11.9,176]], [[9.64,177],[9.64,156]],
  [terrace(15.25,-20),terrace(15.25,-5)],
  [terrace(15.25,20),terrace(15.25,5)],
  [terrace(-11,-23.64),terrace(11,-23.64)],
  [terrace(-15,20),terrace(-15,-18)],
  [terrace(-10,23.6),terrace(9,23.6)],
];
const watchers=[
  [[-14.8,45.24],0], [[-15.73,45.28],.65],
  [[13.95,8],-1.49], [[14.11,9.1],-2.15],
  [[17.97,114.6],-1.38], [[17.97,115.8],-1.79],
  [terrace(-15.98,-12),-Math.PI/2-CLIFF.yaw],
  [terrace(-15.99,6),-Math.PI/2-CLIFF.yaw],
  [terrace(1,-24.34),-CLIFF.yaw],
  [terrace(2,-24.34),-CLIFF.yaw-.85],
  [terrace(15.88,9),Math.PI/2-CLIFF.yaw],
  [terrace(15.87,-11),Math.PI/2-CLIFF.yaw],
];
export const visitorPaths=[...walks,...watchers];
export const visitorCount=visitorPaths.length;
// On straight paths, the farthest point from the Baths is an endpoint.
const extent=Math.max(...visitorPaths.flat().filter(Array.isArray).map(([x,z])=>Math.hypot(x,z)));
const sightRange=low=>low?85:145;
export const visitorReach=low=>extent+sightRange(low);

// One second for each acceleration ramp. The area under the speed curve
// gives both the position and the gait phase. Ease the turn during the stop.
export function stroll(t,length,speed,pause) {
  const travel=length/speed+1, leg=travel+pause, n=Math.floor(t/leg);
  const q=t-n*leg, r=Math.max(0,travel-q);
  const k=Math.min(1,q,r);
  const d=q<1 ? .5*q*q*speed : r<1 ? length-.5*r*r*speed : (q-.5)*speed;
  const f=Math.max(0,Math.min(1,(q-travel)/pause));
  return {distance:n%2?length-d:d, metres:n*length+d, k, turn:(n%2+f*f*(3-2*f))*Math.PI};
}

// Who walks where. Each takes the first seed whose body is not yet worn close
// by, so a group on the stairs never looks like copies. A printed 1970s look
// appears once at most.
const ends=([a,b])=>Array.isArray(b)?[a,b]:[a];
export function visitorCast() {
  const cast=[], prints=new Set();
  for(const [i,path] of visitorPaths.entries()) {
    const taken=cast.filter((_,j)=>ends(path).some(p=>ends(visitorPaths[j]).some(q=>Math.hypot(p[0]-q[0],p[1]-q[1])<14)))
      .map(outfitOf);
    let seed=2388+i*1379, m, print;
    do {
      m={kind:'adult',role:'visitor',seed};
      print=parkPrint(m)?.name;
      seed+=8;
    } while(taken.includes(outfitOf(m)) || prints.has(print));
    if(print) prints.add(print);
    cast.push(m);
  }
  return cast;
}

export function visitors(root,ground,low, startEye) {
  const rangeSquared=sightRange(low)**2;
  const people=visitorCast();
  const cast=visitorPaths.map(([a,b],i)=>{
    const d=bodyDims({height:1.56+((i*11)%14)*.023,build:Math.sin(i*4.15)});
    const m=people[i];
    const look=lookFor(m,parkPrint(m));
    look.shortSleeve=look.shorts=false;
    if(typeof b==='number') return {...m,a,heading:b,d,look};
    const dx=b[0]-a[0],dz=b[1]-a[1];
    return {...m,a,d,look,dx,dz,length:Math.hypot(dx,dz),heading:Math.atan2(dx,-dz)};
  });
  const shadow=painted(64,64,c=>{
    const fill=c.createRadialGradient(32,32,2,32,32,32);
    fill.addColorStop(0,'#1b130eba');fill.addColorStop(1,'#1b130e00');
    c.fillStyle=fill;c.fillRect(0,0,64,64);
  });
  const shade=new T.InstancedMesh(new T.PlaneGeometry(.91,.64).rotateX(-Math.PI/2),
    new T.MeshBasicMaterial({map:shadow,transparent:true,depthWrite:false}),cast.length);
  shade.frustumCulled=false;
  root.add(shade);
  const m=new T.Matrix4();
  const most=low?4:20, near=createNearBodies(root,most,{ shoeContact:true });
  // On direct visits begin decoding the two foreground walkers while the
  // scene is still being assembled. Never wait for a model to start play.
  if(startEye) {
    const [x,,z]=startEye;
    const ahead=walks.map(([a,b],i)=>({
      m:cast[i], dist:Math.hypot(X+(a[0]+b[0])/2-x,Z+(a[1]+b[1])/2-z),
    })).filter((e,i)=>e.dist<20 && !(low && i%3===2)).sort((a,b)=>a.dist-b.dist).slice(0,2);
    for(const e of ahead) openingRigFiles.add(outfitOf(e.m));
    near.choose(ahead);
  }
  let last=0;
  // `guests` stand still elsewhere in the hall. Returns those not to be drawn as simple figures now.
  return (people,t,camera,guests)=>{
    const eye=camera.position;
    shade.count=0;
    near.begin();
    const visible=[];
    for(const [i,p] of cast.entries()){
      if(low && i%3===2) continue;
      let [x,z]=p.a, heading=p.heading, pose;
      const time=t+i*23.7, d=p.d;
      if(p.length){
        const {distance,k,metres,turn}=stroll(time,p.length,.91+(i%5)*.107,2.3+(i%4)*.55);
        x+=p.dx*distance/p.length;z+=p.dz*distance/p.length;
        heading+=turn;
        const stride=.62*d.H/1.72;
        pose=walk(d,metres/(stride*2),{stride:stride*k,lift:.09*k,lean:.04*k});
      }else{
        const wave=.5+.5*Math.sin(time*.79);
        pose=stand(d,{cTurn:Math.sin(time*.83)*.15,cBend:.04,hNod:.09*Math.sin(time*2),
          handR:side(1,.09,-.46+.29*wave,-.15-.23*wave)});
      }
      const wx=X+x,wz=Z+z;
      if((wx-eye.x)**2+(wz-eye.z)**2>rangeSquared) continue;
      const deck=cliffFloor(wx,wz)??sutroFloor(wx,wz);
      const y=(deck??ground(wx,wz))-Y;
      pose.hTurn=.38*Math.sin(time*.81);
      visible.push({m:p,pose,wx:x,wy:y,wz:z,wh:heading});
      // The promenade slopes toward the hotel. Fit both axes of the
      // contact patch to it so the uphill half doesn't disappear.
      m.makeTranslation(x,y+.024,z);
      if (deck==null) {
        m.elements[1]=ground(wx+.5,wz)-ground(wx-.5,wz);
        m.elements[9]=ground(wx,wz+.5)-ground(wx,wz-.5);
      }
      shade.setMatrixAt(shade.count++,m);
    }
    const all=[...visible,...guests], dt=Math.max(0,t-last);
    prepare(near,all,camera);
    const chosen=near.choose(nearest(all,camera,low?26:40,12));
    for(const e of guests) if(chosen.has(e)) near.draw(e,solvePose(e.m.d,e.pose));
    for (const e of visible) {
      const j=solvePose(e.m.d,e.pose);
      if(chosen.has(e)) near.draw(e,j);
      else if(low || standsIn(e,chosen,most,dt)) people.person([e.wx,e.wy,e.wz],e.wh,j,e.m.d,e.m.look);
    }
    near.end(dt);
    last=t;
    shade.instanceMatrix.needsUpdate=true;
    return low ? chosen : new Set(guests.filter(e=>!standsIn(e,chosen,most,dt)));
  };
}
