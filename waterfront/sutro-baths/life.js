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
  else position.set(.5+run,-.34,tank[1]+(i===12?3:6.9));
  return heading;
}

export function crawl(t) {
  const roll=.33*Math.sin(t), kick=.10*Math.sin(3*t);
  // A bent elbow clears the water on recovery. The opposite hand pulls
  // beneath the surface while the face rolls toward the recovering arm.
  const p={hipY:-.055,pBend:1.50,cTurn:roll,hNod:-.22,hTurn:1.0*Math.max(0,Math.sin(t)),
    footL:[-.11,-.14+kick,.88],footR:[.11,-.14-kick,.88],toeL:Math.PI,toeR:Math.PI,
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
  const position=[-5.9+side*.62,-.03+.035*Math.sin(t)-(d.H-d.headR),POOLS[1+i%6][3]-3.4+.05*Math.sin(.7*t)];
  const water=-.34-position[1], sweep=.16*Math.sin(t);
  const pose=stand(d,{cBend:.10,cTurn:.12*Math.sin(.5*t),hNod:-.06+.07*Math.sin(1.3*t),hTurn:side*.35+.3*Math.sin(.31*seconds+i),
    handL:[-.50-sweep,water-.05+.05*Math.cos(t),-.26],handR:[.50+sweep,water-.05+.05*Math.cos(t+.5),-.26]});
  // Turned to each other, and a little to the walkway behind the rim.
  return {position,heading:Math.PI+side*1.05,pose};
}

export const WATER_RANGE=350;

// Wool suits hired from the baths in 1896: navy, black or dark red, knee
// length. Hair is dark and wet, one head in a cap.
const WOOL=[[.016,.024,.05],[.02,.02,.024],[.105,.017,.013],[.018,.03,.034]];
const HAIR=[[.022,.014,.010],[.035,.05,.085],[.05,.028,.015],[.012,.011,.012],[.09,.02,.016],[.035,.02,.012]];
export function swimLook(i) {
  const look=lookFor({kind:'adult',seed:309+i*1107});
  look.skirt=false;look.shorts=look.shortSleeve=true;
  look.torso=look.pants=look.sleeve=WOOL[(i*5+(i>>2))%4];
  look.style=0;look.shoes=look.skin;
  look.hair=HAIR[i%6];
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
    // Pairs tread water and talk, far enough out that the rim hides no shoulder.
    for(let i=0;i<12;i++) {
      const {d,look}=bodies[i], {position,heading,pose}=treading(i,seconds,d);
      people.person(position,heading,solvePose(d,pose),d,look);
    }
    visit(people,seconds,eye);
    people.end();
    return swimmers;
  };
}
