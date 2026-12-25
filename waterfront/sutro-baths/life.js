import { visitors, visitorCount, visitorReach } from './visitors.js';
import * as T from 'three';
import { Figures, lookFor } from '../park-life/figures.js';
import { bodyDims, solvePose } from '../park-life/rig.mjs';
import { sitBench, stand } from '../park-life/moves.mjs';
import { createNearBodies, parkPrint } from '../park-life/near-bodies.js';
import { batherDress, batherLook } from './bathers.js';
import { nearest, prepare, standsIn } from './near.mjs';
import { POOLS } from './site.mjs';
import { TOWER } from './fittings.mjs';

// Out and back in the plunge tanks, longer lengths in the western bath.
// Round the turn over a body length instead of flipping the swimmer.
export function lane(i,seconds,position) {
  const long=i<12;
  const tank=POOLS[long ? 0 : i-11];
  const len=long ? 30 : 6.8;
  const t=seconds*(.88+i%4*.092)+i*13.36+3;
  const q=t%(len*4), run=len-Math.abs(q-len*2);
  const turn=Math.min(1,Math.abs(q-2*len)/1.2,Math.min(q,4*len-q)/1.2);
  const heading=(long ? Math.PI : Math.PI/2) + (q>2*len?Math.PI:0)
    + Math.sign(q-2*len)*(1-turn)*(run>0?-1:1)*Math.PI/2;
  if(long) position.set(-32.5+i*1.51,-.34,10+run);
  else position.set(.5+run,-.34,tank[1]+(i===12?3:6.9));
  return heading;
}

export function crawl(t) {
  const roll=.33*Math.sin(t), kick=.10*Math.sin(3*t);
  // A bent elbow clears the water on recovery. The opposite hand pulls
  // beneath the surface while the face rolls toward the recovering arm.
  const p={ground:true,hipY:-.17,pBend:1.36,cTurn:roll,hNod:-.22,hTurn:1.0*Math.max(0,Math.sin(t)),
    footL:[-.11,-.31+kick,.84],footR:[.11,-.31-kick,.84],toeL:Math.PI,toeR:Math.PI,
    kneeL:[0,-1,.4],kneeR:[0,-1,.4]};
  for(const s of [-1,1]) {
    const side=s<0?'L':'R', reach=s*Math.cos(t),lift=s*Math.sin(t);
    p['hand'+side]=[s*(.23+.11*Math.max(0,lift)),-.11+.30*lift,-.55-.56*reach];
    p['elbow'+side]=[s*.45,.15+lift,.16];
  }
  return p;
}

// Head and shoulders above the water, hands sculling at the surface.
export function treading(i,seconds,d) {
  const side=i<6?-1:1, t=seconds*2.1+i*1.9;
  const position=[-5.9+side*.62,-.13+.035*Math.sin(t)-(d.H-d.headR),POOLS[1+i%6][3]-3.4+.05*Math.sin(.7*t)];
  const water=-.34-position[1], sweep=.16*Math.sin(t);
  const pose=stand(d,{cBend:.10,cTurn:.12*Math.sin(.5*t),hNod:-.06+.07*Math.sin(1.3*t),hTurn:side*.35+.3*Math.sin(.31*seconds+i),
    ground:true,
    footL:[-.17-.05*Math.cos(t),.20+.07*Math.sin(t),-.10+.15*Math.cos(t)],footR:[.17-.05*Math.cos(t),.20-.07*Math.sin(t),-.10-.15*Math.cos(t)],pointL:.6,pointR:.6,
    handL:[-.50-sweep,water-.05+.05*Math.cos(t),-.26],handR:[.50+sweep,water-.05+.05*Math.cos(t+.5),-.26]});
  // Turned to each other, and a little to the walkway behind the rim.
  return {position,heading:Math.PI+side*1.05,pose};
}

export const WATER_RANGE=350;
const LANES=18, PAIRED=12;

// A bather far away: the same skin, hair and suit as the real body near by.
export function swimLook(i) {
  const {skin,hair,suit,woman}=batherLook(i);
  const look=lookFor({kind:'adult',seed:309+i*1107});
  look.skirt=woman;look.shorts=look.shortSleeve=true;
  look.torso=look.pants=look.sleeve=suit.wool;
  look.style=0;look.skin=look.shoes=skin;look.hair=hair;
  return look;
}
// Waiting their turn on the tower and at the head of the chutes. [x, y, z, heading]
const south=Math.PI;
const DIVERS=[
  ...TOWER.floors.flatMap((y,i)=>[[TOWER.x-.7+i,y,TOWER.z+.9,south+.3*i],[TOWER.x+.9-i*1.5,y,TOWER.z-.2,south-.5]]),
  [TOWER.x+.6,TOWER.floors[1]+.05,TOWER.z+2.9,south],
  [-30.6,5.34,-31,-Math.PI/2],[7.6,5.34,34,Math.PI/2],[7.6,5.34,-44,Math.PI/2],
];

export function bathers(root,low,ground, startEye) {
  // The seaward veranda can still be seen just beyond the water update
  // radius. Keep the entire moving batch, skinned bodies and shadows together.
  const reach=Math.max(WATER_RANGE,visitorReach(low));
  const moving=new T.Group();
  moving.name='Sutro visitors and swimmers';
  moving.visible=false;
  const visit=visitors(moving,ground,low, startEye);
  // Guests on the galleries hardly move. They are one still batch, less those near enough to be real bodies.
  const gallery=new Figures(54), guests=[];
  for(let i=0;i<(low?24:54);i++) {
    const m={kind:'adult',role:'guest',seed:8179*i+666};
    const d=bodyDims({height:1.61+.055*(i%5),build:Math.sin(6*i)});
    const look=lookFor(m,parkPrint(m));
    look.shortSleeve=look.shorts=false;
    const tier=i%3===1, row=i%5, z=-50+((7*i+3)%11)*10+(i%5-2)*.96;
    const pose=tier?{...sitBench(d,{seat:.49}),ground:true}:stand(d,{hTurn:Math.sin(i)*.47,hNod:.25});
    const [wx,wy,wz]=tier?[25+row,8.42+.44*row,z]:[22.68,i%3?8.2:4.1,z];
    guests.push({m:{...m,d,look},pose,turn:pose.hTurn??0,wx,wy,wz,wh:-Math.PI/2});
  }
  let shown='none';
  function seatGuests(real) {
    const key=guests.map((e,i)=>real.has(e)?i:'').join('');
    if(key===shown) return;
    shown=key;
    gallery.begin();
    for(const e of guests) if(!real.has(e)) gallery.person([e.wx,e.wy,e.wz],e.wh,solvePose(e.m.d,e.pose),e.m.d,e.m.look);
    gallery.end();
  }
  seatGuests(new Set());
  const people=new Figures(LANES+PAIRED+DIVERS.length+visitorCount);
  moving.add(people.group);
  root.add(moving,gallery.group);
  const swimmers=Array.from({length:LANES},()=>new T.Vector3());
  const cast=Array.from({length:LANES+PAIRED+DIVERS.length},(_,i)=>{
    const bather=batherLook(i);
    return {kind:'adult',role:'bather',seed:bather.seed,bather,look:swimLook(i),
      d:bodyDims({height:(bather.woman?1.58:1.69)+.03*(i*3%5),build:Math.sin(i)})};
  });
  const most=low?4:14, near=createNearBodies(moving,most,{dress:batherDress()});
  let last=0;
  return (seconds,camera,distance)=>{
    moving.visible=distance<=reach;
    if(!moving.visible) return;
    people.begin();near.begin();
    const all=cast.map((m,i)=>{
      let at,heading,pose;
      if(i<LANES) {
        heading=lane(i,seconds,swimmers[i]);
        at=swimmers[i].toArray();pose=crawl(seconds*(3.02+.21*(i%4))+i*2.3);
      } else if(i<LANES+PAIRED) ({position:at,heading,pose}=treading(i-LANES,seconds,m.d));
      else {
        const [x,y,z,h]=DIVERS[i-LANES-PAIRED], t=seconds*.6+i*2.1;
        at=[x,y,z];heading=h;
        pose=stand(m.d,{hTurn:.4*Math.sin(t),hNod:.22,cBend:.05+.05*Math.sin(1.7*t),cTurn:.1*Math.sin(.7*t)});
      }
      return {m,pose,wx:at[0],wy:at[1],wz:at[2],wh:heading};
    });
    const dt=Math.max(0,seconds-last);
    prepare(near,all,camera);
    const real=near.choose(nearest(all,camera,low?22:32,10));
    for(const e of all) {
      const j=solvePose(e.m.d,e.pose);
      if(real.has(e)) near.draw(e,j);
      else if(low || standsIn(e,real,most,dt)) people.person([e.wx,e.wy,e.wz],e.wh,j,e.m.d,e.m.look);
    }
    near.end(dt);
    last=seconds;
    for(const e of guests) e.pose.hTurn=e.turn+.25*Math.sin(.5*seconds+e.wz);
    seatGuests(visit(people,seconds,camera,guests));
    people.end();
    return swimmers;
  };
}
