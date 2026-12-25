import { visitors, visitorCount, visitorReach } from './visitors.js';
import * as T from 'three';
import { Figures, lookFor } from '../park-life/figures.js';
import { bodyDims, solvePose } from '../park-life/rig.mjs';
import { sitBench, stand } from '../park-life/moves.mjs';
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
  else position.set(.5+run,-.34,tank[1]+(i===12?3:9.8));
  return heading;
}

export function crawl(t) {
  const roll=.33*Math.sin(t), kick=.11*Math.sin(3*t);
  // A bent elbow clears the water on recovery. The opposite hand pulls
  // beneath the surface while the face rolls toward the recovering arm.
  const p={hipY:-.085,pBend:1.40,cTurn:roll,hNod:-.44,hTurn:.76*Math.max(0,Math.sin(t)),
    footL:[-.12,-.18+kick,.84],footR:[.12,-.18-kick,.84],
    kneeL:[0,-1,.4],kneeR:[0,-1,.4]};
  for(const s of [-1,1]) {
    const side=s<0?'L':'R', reach=s*Math.cos(t),lift=s*Math.sin(t);
    p['hand'+side]=[s*(.23+.11*Math.max(0,lift)),-.11+.30*lift,-.55-.56*reach];
    p['elbow'+side]=[s*.45,.15+lift,.16];
  }
  return p;
}

export const WATER_RANGE=350;

// Wool suits hired from the baths in 1896: navy, black or dark red, knee
// length, and a rubber cap over the hair.
const WOOL=[[.016,.024,.05],[.02,.02,.024],[.105,.017,.013],[.018,.03,.034]];
const CAPS=[[.05,.06,.1],[.13,.028,.02],[.42,.38,.29],[.03,.03,.035]];
export function swimLook(i) {
  const look=lookFor({kind:'adult',seed:309+i*1107});
  look.skirt=false;look.shorts=look.shortSleeve=true;
  look.torso=look.pants=look.sleeve=WOOL[(i*5+(i>>2))%4];
  look.style=0;
  look.hair=CAPS[(i*3+1)%4];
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
  const gallery=new Figures(54+DIVERS.length);
  gallery.begin();
  for(let i=0;i<(low?24:54);i++) {
    const d=bodyDims({height:1.61+.055*(i%5),build:Math.sin(6*i)});
    const look=lookFor({kind:'adult',seed:8179*i+666});
    look.shortSleeve=look.shorts=false;
    const tier=i%3===1, row=i%5;
    const z=-50+((7*i+3)%11)*10+(i%5-2)*.96;
    const pose=tier?sitBench(d,{seat:.49}):stand(d,{hTurn:Math.sin(i)*.47,hNod:.25});
    gallery.person(tier?[25+row,8.42+.44*row,z]:[22.68,i%3?8.2:4.1,z],-Math.PI/2,solvePose(d,pose),d,look);
  }
  for(const [i,[x,y,z,heading]] of DIVERS.entries()) {
    const d=bodyDims({height:1.62+.05*(i%4),build:Math.cos(2*i)});
    const pose=stand(d,{hTurn:.4*Math.sin(3*i),hNod:.22,cBend:.08*(i%2)});
    gallery.person([x,y,z],heading,solvePose(d,pose),d,swimLook(i+3));
  }
  gallery.end();
  const people=new Figures(30+visitorCount);
  moving.add(people.group);
  root.add(moving,gallery.group);
  const swimmers=Array.from({length:18},()=>new T.Vector3());
  const bodies=swimmers.map((_,i)=>{
    const look=swimLook(i);
    return {d:bodyDims({height:1.60+.045*(i%6),build:Math.sin(i)}),look};
  });
  return (seconds,eye,distance)=>{
    moving.visible=distance<=reach;
    if(!moving.visible) return;
    people.begin();
    for(const [i,p] of swimmers.entries()) {
      const {d,look}=bodies[i], heading=lane(i,seconds,p);
      people.person(p.toArray(),heading,solvePose(d,crawl(seconds*(3.02+.21*(i%4))+i*2.3)),d,look);
    }
    // Resting bathers face the hall from the water side of the handrail.
    for(let i=0;i<12;i++) {
      const {d,look}=bodies[i];
      const z=POOLS[1+i%6][3]-.38;
      const p=stand(d,{cBend:.13,hTurn:.47*Math.sin(seconds*.8+i),hNod:-.1,
        handL:[-.35,1.54,-.33],handR:[.35,1.54,-.33]});
      people.person([i<6?-6:5,-1.57+.035*Math.sin(2*seconds+i),z],Math.PI,solvePose(d,p),d,look);
    }
    visit(people,seconds,eye);
    people.end();
    return swimmers;
  };
}
