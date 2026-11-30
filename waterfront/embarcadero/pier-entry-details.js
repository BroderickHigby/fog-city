import { rgb } from '../marina-landmarks/geometry.js';
import { entry } from './pier-wing-site.mjs';

const blackIron=0x383630, enamel=0xd6cab2, brass=0xb49755;
const canopy={left:12.30,right:21.25,head:12.10,front:8.18,drop:.24,throw:1.12};

function rod(kit,a,b,r,tone){
  kit.builders.get('hardware').rod(a,b,r,rgb(tone),8);
}

export function addEntryCanopy(kit){
  const {left,right,head,front,drop}=canopy;
  const depth=(u,t)=>-.052-(canopy.throw-.052)*t-.036*Math.sin(Math.PI*t)*(1+.5*Math.cos((u-left)*Math.PI*2));
  const point=(u,t)=>[u,head+(front-head)*t,depth(u,t)];
  const dark=0x252627;
  // Stitched canvas gores span the arms. The slight billow reaches a maximum
  // midway down the pitch; the valance and wall attachments are tensioned.
  const count=10;
  for(let i=0;i<count;i++){
    const a=left+(right-left)*i/count,b=left+(right-left)*(i+1)/count;
    const c=[0x272829,0x252627,0x28292a,0x262728][i%4];
    for(let j=0;j<6;j++){
      const t=j/6,t1=(j+1)/6;
      kit.face('cloth',c,[point(a,t),point(b,t),point(b,t1),point(a,t1)]);
      if(i>0){
        const seam=(x,v)=>{const p=point(x,v);p[2]-=.007;return p;};
        kit.face('cloth',0x303030,[seam(a,t),seam(a+.012,t),seam(a+.012,t1),seam(a,t1)]);
      }
    }
  }
  kit.box('cloth',dark,left,right,front-drop,front,-canopy.throw-.011,-canopy.throw+.019);
  for(const u of [left,right]){
    kit.face('cloth',0x1f2020,[point(u,0),point(u,1),[u,front-drop,-canopy.throw],[u,front-drop,-.042]]);
    rod(kit,[u,front-.15,-.06],[u,front-.15,-canopy.throw+.035],.026,blackIron);
  }
  rod(kit,[left,front-.11,-canopy.throw+.047],[right,front-.11,-canopy.throw+.047],.036,blackIron);
  for(let i=0;i<=3;i++){
    const u=left+.09+(right-left-.18)*i/3;
    rod(kit,[u,head-.03,-.027],[u,front-.05,-canopy.throw+.036],.031,blackIron);
    rod(kit,[u,front-.14,-.06],[u,front+.38,-canopy.throw+.16],.024,blackIron);
  }
  // An original lighthouse emblem is painted directly on the sloping sheet.
  // The tall cutout, flared lantern roof and two navigational beams read from
  // the street without reproducing the historical tenant's monogram or name.
  const center=(left+right)/2,paint=(tint,outline,lift=.018)=>kit.face('cloth',tint,outline.map(([x,y])=>
    [center+x,y,depth(center+x,(head-y)/(head-front))-lift]));
  const gold=0xe2c38b, patina=0xd3b481;
  paint(gold,[[-.26,9.04],[.27,9.04],[.137,10.14],[-.137,10.14]]);
  paint(gold,[[-.24,10.15],[.24,10.15],[.24,10.20],[-.24,10.20]]);
  paint(patina,[[-.143,10.205],[-.103,10.205],[-.103,10.43],[-.143,10.43]]);
  paint(patina,[[.103,10.205],[.143,10.205],[.143,10.43],[.103,10.43]]);
  paint(0xeed7a2,[[-.044,10.26],[.044,10.26],[.044,10.38],[-.044,10.38]]);
  paint(gold,[[-.22,10.43],[.22,10.43],[0,10.65]]);
  paint(gold,[[-.69,10.34],[-.25,10.315],[-.69,10.28]]);
  paint(gold,[[.25,10.315],[.69,10.34],[.69,10.28]]);
  // A short dark slit breaks the front of the tapering tower.
  paint(0x383832,[[-.04,9.58],[.03,9.58],[.03,9.76],[-.04,9.76]],.025);
  paint(patina,[[-.38,8.99],[.38,8.99],[.29,9.045],[-.29,9.045]]);
  // The lower ornament is a pair of overlapping harbour swells, spaced
  // beyond the complete emblem. The cream edge retains a hint of salt wear.
  for(const [offset,width,color] of [[0,2.20,0xd1bd9b],[-.105,1.82,0xab9d86]]){
    const at=x=>8.56+offset+.044*Math.sin(x*2.82+.52);
    for(let j=0;j<32;j++){
      const a=-width+2*width*j/32,b=-width+2*width*(j+1)/32;
      const thickness=x=>.019+.038*(1-Math.abs(x)/width);
      paint(color,[[a,at(a)],[b,at(b)],[b,at(b)+thickness(b)],[a,at(a)+thickness(a)]]);
    }
  }
}

function lantern(kit,u){
  const y=6.25,out=-.332;
  kit.box('hardware',blackIron,u-.081,u+.081,y-.43,y-.17,-.11,.018);
  rod(kit,[u,y-.32,-.085],[u,y-.22,out],.029,blackIron);
  rod(kit,[u,y-.22,out],[u,y-.08,out],.030,blackIron);
  const ring=(j,r,h)=>[u+Math.cos(j*Math.PI*.5+.785)*r,h,out+Math.sin(j*Math.PI*.5+.785)*r];
  for(let j=0;j<4;j++){
    const face=(mat,col,r0,h0,r1,h1)=>kit.face(mat,col,[ring(j,r0,h0),ring(j+1,r0,h0),ring(j+1,r1,h1),ring(j,r1,h1)]);
    face('hardware',blackIron,.053,y-.21,.182,y-.058);
    face('lamp',0xd8ccae,.173,y-.060,.228,y+.287);
    face('hardware',0x4b493e,.257,y+.296,.256,y+.34);
    face('hardware',blackIron,.254,y+.34,.053,y+.526);
    rod(kit,ring(j,.181,y-.062),ring(j,.23,y+.30),.014,blackIron);
  }
  rod(kit,[u,y+.50,out],[u,y+.605,out],.022,0x46443b);
}

export function addEntryFixtures(kit){
  for(const u of [12.69,20.10])lantern(kit,u);
  const u=20.1,l=u-.29,r=u+.29,b=4.20,t=5.00;
  kit.box('hardware',0x4b443c,l-.04,r+.04,b-.035,t+.045,-.105,-.004);
  kit.panel('paper',0xbeb6a0,l,r,b,t,-.111);
  kit.panel('paper',0xf5ebd6,l+.072,r-.062,b+.061,t-.045,-.116);
  for(let i=0;i<7;i++){
    const y=t-.16-i*.068;
    kit.panel('paper',i%3===0?0x817968:0xa09682,l+.099,r-.125-(i%3)*.042,y,y+.012,-.118);
  }
  // Brass plaque sits on the central pier, between the two separate portals.
  kit.box('hardware',brass,15.82,16.19,4.28,4.48,-.057,.012);
}

export function addEntryPortals(kit){
  const low=entry.landingY,high=7.54,d=entry.portDepth;
  for(const [i,[l,r]] of entry.portals.entries()){
    for(const [a,b] of [[l-.16,l],[r,r+.16]])kit.box('plaster',enamel,a,b,low-.03,high+.13,-.044,d+.06);
    kit.box('plaster',0xb8aa92,l,r,high,high+.13,-.044,d+.14);
    kit.box('hardware',blackIron,l,r,low,low+.046,-.035,d+.03);
    kit.box('hardware',0x2e2e2b,l,r,high-.46,high,d-.038,d+.041);
    if(i===0){
      kit.box('wood',0x292a28,l,r,low+.035,high-.37,d,d+.08);
      for(const [a,b] of [[l+.05,l+.105],[r-.11,r-.05]])
        kit.box('wood',0x383831,a,b,low+.16,high-.52,d-.025,d+.01);
      kit.box('hardware',0x9b8a65,r-.19,r-.15,low+1.02,low+1.22,d-.066,d);
    }else{
      // The southern opening is glazed, with a dark back wall and a folded
      // interior sidewall. Paper notices are placed behind its protective glass.
      kit.panel('vestibule',0x9c8e74,l-.012,r+.012,low,high-.34,1.77);
      // Trim to a second, oblique inner opening. Its jamb shades the rear
      // lining and its thin bronze kick rail changes parallax behind the notices.
      const inner=l+(r-l)*.69;
      kit.box('room',0x252a29,inner,inner+.074,low+.04,high-.42,1.23,1.72);
      kit.box('room',0x323632,inner-.59,inner+.07,high-.97,high-.88,1.29,1.73);
      kit.box('hardware',0x665d4b,inner+.09,r-.09,low+1.01,low+1.043,1.63,1.73);
      kit.face('vestibule',0x797061,[[l,low,d],[l,high-.34,d],[l+.25,high-.34,1.77],[l+.25,low,1.77]]);
      kit.box('room',0x534e45,l-.035,l+.017,low-.016,high-.35,d,1.79);
      kit.box('room',0x534e45,r-.018,r+.035,low-.016,high-.35,d,1.79);
      kit.box('room',0x5f5b50,l,r,low-.04,low+.016,d,1.82);
      kit.box('room',0x5f5b50,l,r,high-.37,high-.31,d,1.82);
      kit.box('hardware',blackIron,l,l+.079,low,high,d-.055,d+.04);
      kit.box('hardware',blackIron,r-.078,r,low,high,d-.055,d+.04);
      kit.box('hardware',blackIron,l+.065,r-.06,low+.49,low+.54,d-.044,d+.036);
      kit.box('hardware',blackIron,l+.065,r-.06,high-.43,high-.35,d-.048,d+.035);
      kit.panel('entryGlass',0xffffff,l+.064,r-.062,low+.051,high-.37,d);
      kit.box('hardware',0xa49b79,l+.13,l+.161,low+1.02,low+1.27,d-.095,d-.016);
      for(const [x,y,w,h] of [[l+.32,low+1.43,.23,.31],[l+.61,low+1.36,.12,.19]]){
        kit.panel('paper',0xe8dfca,x,x+w,y,y+h,d+.029);
        for(let j=0;j<3;j++)kit.panel('paper',0x938e7e,x+.019,x+w-(j%2*.035+.020),y+h-.067-j*.043,y+h-.061-j*.043,d+.026);
      }
    }
  }
  const [l,r]=entry.landing;
  kit.box('plaster',0xb4a993,l,r,2.28,low-.14,-entry.stepOut,.01);
  kit.box('plaster',0xc9bea6,l+.08,r-.08,low-.147,low,-entry.landingOut,.015);
}
