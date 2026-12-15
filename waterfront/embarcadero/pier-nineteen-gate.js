import * as T from 'three';
import { roleAnisotropy } from '../look/texture-roles.mjs';
import {agricultureKit} from './agriculture-materials.js';
import {applyPierNineStoneCoating,pierNineStoneMaps} from './pier-nine-south.js';
import {pier19,P19,local19} from './pier-nineteen-south-site.mjs';
import {arch19 as s,facadeDepth,gateDepth,archRoof,aisleY,archCrest,isTower,archTopStations,archGrade} from './pier-nineteen-gate-site.mjs';

const C=s.centre,R=s.radius,A=C-R,B=C+R,H=s.spring;
const ivory=0xe2e1d7,light=0xe9e7dc,shadow=0xb9bcb3,iron=0x535957;
const pt=(u,y,q=0)=>[u,y,facadeDepth(u)+q];
function folded(kit){
  const face=(m,c,points)=>kit.face(m,c,points.map(p=>pt(...p)));
  function flat(m,c,a,b,y,h,q){if(a<b&&y<h)face(m,c,[[a,y,q],[a,h,q],[b,h,q],[b,y,q]]);}
  function block(m,c,a,b,y,h,q,k){
    if(b<=a||h<=y)return;
    flat(m,c,a,b,y,h,q);flat(m,c,a,b,y,h,k);
    for(const u of [a,b])face(m,c,[[u,y,q],[u,h,q],[u,h,k],[u,y,k]]);
    for(const v of [y,h])face(m,c,[[a,v,q],[b,v,q],[b,v,k],[a,v,k]]);
  }
  return {face,flat,block};
}
function plinth(kit,l,r,tower){
  const k=folded(kit),front=tower?-.10:0;
  // The broad battered skirting and three bevels terminate at the opening.
  const drawing=[[0,2.15],[-.18,2.15],[-.18,4.58],[-.15,4.69],[-.07,4.73],[-.07,4.80],[-.20,4.86],[-.20,5.03],[-.11,5.13],[-.11,5.36],[-.18,5.42],[-.18,5.52],[-.06,5.58],[-.06,5.68],[0,5.71]];
  for(let i=1;i<drawing.length;i++){
    const [q,y]=drawing[i-1],[b,h]=drawing[i];
    k.face('stone',i%4===2?0xc8c9bf:i%4===0?0xd6d7cc:ivory,[[l,y,q+front],[r,y,q+front],[r,h,b+front],[l,h,b+front]]);
  }
  for(const u of [l,r])k.face('stone',shadow,drawing.map(([q,y])=>[u,y,q+front]));
}
function pediment(kit){
  const k=folded(kit),opening=R+1.11;
  k.flat('stone',ivory,s.left,C-opening,2.13,H,0);k.flat('stone',ivory,C+opening,s.right,2.13,H,0);
  const ts=[...new Set([...archTopStations,...Array.from({length:65},(_,i)=>C+opening*Math.cos(Math.PI*i/64))])].sort((a,b)=>a-b);
  const lower=u=>Math.abs(u-C)>=opening?H:H+Math.sqrt(Math.max(0,opening*opening-(u-C)**2));
  for(let i=1;i<ts.length;i++){
    const l=ts[i-1],r=ts[i];if(r-l<.0006)continue;
    k.face('stone',ivory,[[l,lower(l),0],[r,lower(r),0],[r,archCrest(r)-.55,0],[l,archCrest(l)-.55,0]]);
  }
  // Concentric ogee and stepped surrounds continue down both jambs. The
  // warm, darker innermost vault swells gently out of its sunk opening.
  const rings=[[opening,0],[opening-.085,-.15],[opening-.155,-.155],[opening-.20,-.066],
    [R+.63,-.075],[R+.55,-.13],[R+.43,-.15],[R+.38,-.081],[R+.275,-.099],[R+.195,-.151],[R+.09,-.105],[R,-.015],[R,.25],[R-.10,1.04],[R-.11,1.94]];
  for(let j=1;j<rings.length;j++){
    const [a,q]=rings[j-1],[b,e]=rings[j],col=j<11?[ivory,light,shadow,ivory][j%4]:[0xbfc0b7,0xb0afa4,0x8a8c83,0x5e625c][j-11];
    for(let i=1;i<=64;i++){
      const t=Math.PI*(i-1)/64,v=Math.PI*i/64;
      const arc=(angle,r,d)=>[C+Math.cos(angle)*r,H+Math.sin(angle)*r,d];
      k.face('stone',col,[arc(t,a,q),arc(v,a,q),arc(v,b,e),arc(t,b,e)]);
    }
    for(const sign of [-1,1])k.face('stone',col,[[C+sign*a,2.5,q],[C+sign*b,2.5,e],[C+sign*b,H,e],[C+sign*a,H,q]]);
  }
  for(const [l,r] of [[s.left,A],[B,s.right]]){
    const split=l===s.left?s.towerNorth:s.towerSouth;
    plinth(kit,l,split,l===s.left);plinth(kit,split,r,r===s.right);
  }
  for(const [l,r] of [[s.left,s.towerNorth],[s.towerSouth,s.right]]){
    k.block('stone',0xb7b9ae,l,r,5.68,14.39,-.051,.027);
    const middle=(l+r)/2;
    // Slender recessed strip divides two alternating series of ashlar blocks.
    k.block('stone',0xd1d3c8,middle-.20,middle+.20,5.69,14.11,-.076,-.044);
    for(let lo=5.71;lo<14.06;lo+=.641){
      for(const [a,b] of [[l,middle-.20],[middle+.20,r]])k.block('stone',ivory,a,b,lo,Math.min(lo+.598,14.08),-.119,-.049);
    }
  }
  // A low-crowned, projecting keystone with stepped abacus, not a painted insignia.
  const key=[[C-.43,H+R+.94],[C+.43,H+R+.94],[C+.29,H+R-.018],[C-.28,H+R-.018]];
  k.face('stone',light,key.map(([u,y])=>[u,y,-.34]));
  for(let i=0;i<4;i++){const a=key[i],b=key[(i+1)%4];k.face('stone',i===0?light:shadow,[[...a,-.34],[...b,-.34],[...b,-.035],[...a,-.035]]);}
  k.block('stone',0xe1e1d6,C-.46,C+.46,H+R+.93,H+R+1.03,-.36,-.034);
  for(let i=1;i<archTopStations.length;i++){
    const l=archTopStations[i-1],r=archTopStations[i];if(r-l<.0005)continue;
    const tower=isTower((l+r)/2),skin=tower?-.10:0,back=u=>tower?2.40:.80-.025*(u-C);
    const profiles=[[.06,-1.12],[-.04,-1.12],[-.09,-1.03],[-.09,-.94],[-.22,-.90],[-.22,-.84],[-.37,-.77],[-.47,-.75],[-.47,-.68],[-.24,-.68],[-.24,-.48],[-.12,-.48],[-.12,-.028],[-.09,0]];
    for(let j=1;j<profiles.length;j++){
      const [q,y]=profiles[j-1],[p,z]=profiles[j];
      k.face('stone',j%3===0?shadow:j%3===1?light:ivory,[[l,archCrest(l)+y,skin+q],[r,archCrest(r)+y,skin+q],[r,archCrest(r)+z,skin+p],[l,archCrest(l)+z,skin+p]]);
    }
    kit.face('stone',0xd3d6ca,[pt(l,archCrest(l),skin-.09),pt(r,archCrest(r),skin-.09),[r,archCrest(r),back(r)],[l,archCrest(l),back(l)]]);
    kit.face('stone',0xb7b9ac,[[l,archRoof(back(l))-.03,back(l)],[r,archRoof(back(r))-.03,back(r)],[r,archCrest(r),back(r)],[l,archCrest(l),back(l)]]);
  }
  // Fully backed side returns and terminal tower caps. Keep the north wing's
  // stock backing beyond its survey vertex and the opposite restored room.
  for(const [u,other] of [[s.left,2.4],[s.towerNorth,2.4],[s.towerSouth,2.4],[s.right,2.4]]){
    const y=15.20,d=facadeDepth(u)-.10,lo=(u===s.left||u===s.right)?2.1:archRoof(0);
    kit.face('stone',0xcdcfc4,[[u,lo,d],[u,y,d],[u,y,other],[u,lo,other]]);
    kit.face('stone',0xcfcec4,[[u,y-.76,d-.47],[u,y-.68,d-.47],[u,y,d-.09],[u,y,d],[u,y-.84,d]]);
  }
  kit.panel('stone',0xd1d3c8,s.stockMin,s.left,2.05,s.roof,-.05);
  kit.face('stone',0xbec3b6,[[s.stockMin,s.roof,-.05],[s.left,s.roof,-.05],[s.left,s.roof,.24],[s.stockMin,s.roof,.24]]);
  kit.panel('stone',0xb3b9ac,s.stockMin,s.left,archRoof(.24),s.roof,.24);
}
function roof(kit){
  const {face}=kit;
  for(const [l,r] of [[s.stockMin,s.aisleLeft],[s.aisleRight,0]]){
    for(const [a,b] of [[0,2.40],[2.40,s.rear]])face('roof',0x8c938a,[[l,archRoof(a),a],[r,archRoof(a),a],[r,archRoof(b),b],[l,archRoof(b),b]]);
    kit.panel('roof',0x8c8e82,l,r,archRoof(s.rear),s.roof,s.rear);
  }
  face('roof',0x9aa08e,[[s.stockMin,archRoof(0),0],[s.stockMin,s.roof,0],[s.stockMin,s.roof,s.rear],[s.stockMin,archRoof(s.rear),s.rear]]);
  for(const [l,r] of [[s.aisleLeft,C],[C,s.aisleRight]]){
    face('roof',0x9a9e95,[[l,aisleY(l,.43),.43],[r,aisleY(r,.43),.43],[r,aisleY(r,s.rear),s.rear],[l,aisleY(l,s.rear),s.rear]]);
    face('roof',0x80877c,[[l,s.roof,s.rear],[r,s.roof,s.rear],[r,aisleY(r,s.rear),s.rear],[l,aisleY(l,s.rear),s.rear]]);
  }
  for(const u of [s.aisleLeft,s.aisleRight]){
    face('roof',0x768078,[[u,archRoof(.43),.43],[u,aisleY(u,.43),.43],[u,aisleY(u,s.rear),s.rear],[u,archRoof(s.rear),s.rear]]);
  }
}
function pen(kit,mat,col,a,b,width){
  const dir=new T.Vector3(b[0]-a[0],b[1]-a[1],b[2]-a[2]).normalize(),side=new T.Vector3().crossVectors(dir,Math.abs(dir.y)>.95?new T.Vector3(1,0,0):new T.Vector3(0,1,0)).normalize();
  const up=new T.Vector3().crossVectors(dir,side);
  function p(v,i){const angle=i*Math.PI/3;return v.map((n,j)=>n+width*(side.getComponent(j)*Math.cos(angle)+up.getComponent(j)*Math.sin(angle)));}
  for(let i=0;i<6;i++)kit.face(mat,col,[p(a,i),p(a,i+1),p(b,i+1),p(b,i)]);
}
function ironwork(kit){
  const {box,face,panel}=kit;const q=(u,y,dd=0)=>[u,y,gateDepth(u)+dd];
  const left=A+.10,right=B-.10;
  for(let i=0;i<4;i++){
    const l=left+(right-left)*i/4,r=left+(right-left)*(i+1)/4;
    face('screen',i%2===0?0x384041:0x33393c,[q(l,s.grade+.018),q(r,s.grade+.018),q(r,s.gateTop-.025),q(l,s.gateTop-.025)]);
    // Narrow galvanized outer frame, midrails and an overlapping mesh latch.
    for(const h of [s.grade+.05,4.77,s.gateTop-.05])pen(kit,'steel',0x737974,q(l,h,-.042),q(r,h,-.042),.025);
    for(const u of [l,r])pen(kit,'steel',i===2?0x707a79:iron,q(u,s.grade,-.04),q(u,s.gateTop+.018,-.04),.029);
    if(i!==2){
      const x=l+(r-l)*.61,y=i===0?5.05:i===1?5.42:5.22;
      face('notice',i===1?0xa8a99b:0xc9c7b7,[q(x-.095,y,-.055),q(x+.095,y,-.055),q(x+.095,y+.16,-.055),q(x-.095,y+.16,-.055)]);
      for(let j=0;j<3;j++)face('notice',0x60675e,[q(x-.066,y+.035*j+.026,-.058),q(x+.055,y+.035*j+.026,-.058),q(x+.055,y+.035*j+.033,-.058),q(x-.066,y+.035*j+.033,-.058)]);
    }
  }
  pen(kit,'steel',0x969b8b,q(C,3.59,-.05),q(C,6.52,-.05),.043);
  box('steel',0x636863,C-.16,C+.10,4.71,4.83,gateDepth(C)-.10,gateDepth(C)-.05);
  box('steel',0x777b6d,C-.09,C-.05,4.58,4.72,gateDepth(C)-.12,gateDepth(C)-.06);
  // Half-raised corrugated shutter, fitted behind the arched soffit. The
  // bottom rail crosses the opening; warehouse framing can be seen beneath.
  const d=1.14;
  for(let y=s.shutterLow;y<12.45;y+=.092){
    const h=Math.min(y+.092,12.45),w=R+.36;
    face('shutter',0x666c68,[[C-w,y,d],[C+w,y,d],[C+w,h-.012,d+.025],[C-w,h-.012,d+.025]]);
    face('shutter',0x525953,[[C-w,h-.012,d+.025],[C+w,h-.012,d+.025],[C+w,h,d],[C-w,h,d]]);
  }
  const sw=R+.36;box('steel',0x6e746e,C-sw,C+sw,s.shutterLow-.081,s.shutterLow+.016,d-.057,d+.06);
  // Shielded work lights are fixed behind the arch on short steel brackets.
  // The slatted door and side masonry shadow most of the gate and the aisle.
  for(const sign of [-1,1]){
    const u=C+sign*(R-.24),h=sign<0?8.14:7.83,b=gateDepth(u)+.13;
    box('steel',0x4e554e,u-.076,u+.076,h+.04,h+.29,b,b+.12);
    box('steel',0x4c514a,u-.19,u+.19,h-.10,h+.075,b-.24,b+.075);
    face('lamp',0xe8d6ab,[[u-.145,h-.092,b-.244],[u+.145,h-.092,b-.244],[u+.145,h-.12,b-.09],[u-.145,h-.12,b-.09]]);
  }
  // A small shielded fixture at the pediment lights the historic pier number.
  const fixture=pt(C+.12,15.38,-.23);
  pen(kit,'steel',0x54584e,pt(C+.12,15.48,-.016),fixture,.027);
  box('steel',0x55594c,fixture[0]-.096,fixture[0]+.096,fixture[1]-.042,fixture[1]+.040,fixture[2]-.09,fixture[2]+.013);
  box('lamp',0xe6d6af,fixture[0]-.065,fixture[0]+.065,fixture[1]-.055,fixture[1]-.043,fixture[2]-.07,fixture[2]+.009);
  // The cast iron wheel guards are fixed to the two stone jambs, with a
  // broad flared foot and rounded shoulder, clear of the arch's center.
  for(const sign of [-1,1]){
    const x=C+sign*(R+.17),z=facadeDepth(x)-.28;
    const rings=[[.025,.24],[.12,.27],[.24,.23],[.43,.145],[.57,.073],[.61,.039]];
    for(let j=1;j<rings.length;j++)for(let i=0;i<12;i++){
      const p=([h,r],k)=>[x+r*Math.cos(k*Math.PI/6),s.grade+h,z+r*Math.sin(k*Math.PI/6)];
      face('steel',j===1?0x555b52:0x85897e,[p(rings[j-1],i),p(rings[j-1],i+1),p(rings[j],i+1),p(rings[j],i)]);
    }
  }
}
function interior(kit){
  // Clip and fit the inward-facing roof lining under the retained roof of
  // the long warehouse after the first bulkhead bay. Every longitudinal
  // surface is broken on both transition planes, including its ceiling.
  function clip(points,depth,keep){
    const result=[];let p=points.at(-1);
    for(const q of points){
      const a=(p[2]-depth)*keep,b=(q[2]-depth)*keep;
      if((a>=0)!==(b>=0)){const t=a/(a-b);result.push(p.map((v,i)=>v+(q[i]-v)*t));}
      if(b>=0)result.push(q);p=q;
    }
    return result;
  }
  const lining=Object.create(kit);
  lining.face=(m,c,points)=>{
    const along=points.map(p=>p[2]);
    let patches=[points];
    for(const d of [6.50,s.rear])if(Math.min(...along)<d&&Math.max(...along)>d){
      patches=patches.flatMap(poly=>[clip(poly,d,-1),clip(poly,d,1)].filter(q=>q.length>=3));
    }
    for(const polygon of patches)kit.face(m,c,polygon.map(([x,y,d])=>{
      const t=Math.max(0,Math.min(1,(d-6.50)/(s.rear-6.50)));
      return [x,y-.38*t*Math.max(0,y-10.20),d];
    }));
  };
  const face=lining.face;
  function box(m,c,l,r,y,h,a,b){
    for(const z of [a,b])face(m,c,[[l,y,z],[r,y,z],[r,h,z],[l,h,z]]);
    for(const x of [l,r])face(m,c,[[x,y,a],[x,h,a],[x,h,b],[x,y,b]]);
    for(const v of [y,h])face(m,c,[[l,v,a],[r,v,a],[r,v,b],[l,v,b]]);
  }
  const l=s.aisleLeft+.11,r=s.aisleRight-.11,run=34;
  face('interior',0x2f3634,[[l,3.63,1.14],[r,3.63,1.14],[r,3.67,run],[l,3.67,run]]);
  // The dark, distant interior backing reaches the pitched lining. Overlap
  // the underside and returns, so a low viewing angle cannot see the sky.
  box('interior',0x232925,l-.14,r+.14,3.55,13.245,run-.22,run+.09);
  // Retained shed beyond the bulkhead, with an actual receding series of
  // closed high windows and a lower clerestory visible over the screen.
  for(const [i,x] of [[0,l],[1,r]]){
    const sign=i===0?1:-1,xi=x+sign*.018;
    for(const [lo,hi] of [[3.60,7.49],[8.61,11.21],[12.40,12.83]])face('interior',0x393e3a,[[x,lo,1.10],[x,hi,1.10],[x,hi,run],[x,lo,run]]);
    for(let bay=0;bay<10;bay++){
      const a=1.10+bay*3.29,b=Math.min(run,a+3.29);
      for(const [row,lo,hi] of [[0,7.49,8.61],[1,11.21,12.40]]){
        for(let k=0;k<4;k++){
          const d=a+(b-a)*k/4,e=a+(b-a)*(k+1)/4;
          const color=[0xb8c5ba,0x879d96,0xc4d1c3,0x9baea4][(bay+k+i+row)%4];
          face('clerestory',color,[[x,lo,d],[x,hi,d],[x,hi,e],[x,lo,e]]);
          const w=k===0?.052:.018;
          box('steel',0x343e38,xi-.018,xi+.018,lo,hi,d,d+w);
        }
        for(const y of [lo,lo+.47,hi-.050])box('steel',0x414b44,xi-.018,xi+.018,y,y+.045,a,b);
      }
      box('interior',0x2d3530,x-.045,x+.045,3.62,12.8,b-.080,b+.076);
    }
  }
  for(let d=3.52,i=0;d<run;d+=4.75,i++){
    const near=[l,10.18,d],far=[r,10.18,d],ridge=[C,12.25,d];
    pen(lining,'interior',0x4a5149,near,far,.064);
    pen(lining,'interior',0x424b44,near,ridge,.084);pen(lining,'interior',0x424b44,ridge,far,.084);
    for(let j=1;j<6;j++){
      const x=l+(r-l)*j/6,h=12.25-Math.abs(x-C)*.34;
      pen(lining,'interior',0x414a42,[x,10.18,d],[x,h,d],.041);
      pen(lining,'interior',0x364038,[x,10.18,d],[x+(r-l)/6,12.25-Math.abs(x+(r-l)/6-C)*.34,d],.037);
    }
    const x=C+(i%2?1.61:-.92);
    pen(lining,'steel',0x3c4541,[x,9.85,d],[x,10.2,d],.013);
    box('steel',0x343b38,x-.15,x+.15,9.82,9.87,d-.10,d+.10);
    box('lamp',0xe5d5af,x-.12,x+.12,9.801,9.824,d-.078,d+.078);
  }
  face('interior',0x343c35,[[l,12.82,.79],[C,13.24,.79],[C,13.24,run],[l,12.82,run]]);
  face('interior',0x343c35,[[C,13.24,.79],[r,12.82,.79],[r,12.82,run],[C,13.24,run]]);
}
function apron(kit,ground){
  const stations=[s.stockMin,s.stockMin+.64,s.left,s.towerNorth,A,C-2.4,C,C+2.4,B,s.towerSouth,s.right-.68,s.right];
  const depths=[-4.7,-3.95,-3.11,-2.42,-1.9,-1.6,-1.35,-1.05,-.65,0,.74];
  for(let i=1;i<stations.length;i++)for(let j=1;j<depths.length;j++){
    const l=stations[i-1],r=stations[i],a=depths[j-1],b=depths[j];
    const p=(u,d)=>[u,archGrade(u,d,ground),d];
    kit.face('paving',0xc5c4b6,[p(l,a),p(r,a),p(r,b),p(l,b)]);
  }
}

// Outlines of the six cast Roman characters, normalized to cap height.
const lettering={
  'P':'M 496,0 L 67,0 L 67,46 Q 126,46 155,56 Q 184,67 193,98 Q 202,129 202,193 L 202,848 Q 202,915 174,935 Q 146,954 73,954 L 73,1000 L 452,1000 Q 525,1000 593,989 Q 661,977 713,950 Q 766,922 797,873 Q 828,823 828,747 Q 828,659 795,599 Q 761,539 704,502 Q 647,466 575,451 Q 504,435 429,435 Q 406,435 381,438 Q 355,441 342,447 L 342,187 Q 342,125 355,94 Q 368,64 402,55 Q 435,46 496,46 Z M 425,498 Q 507,498 563,518 Q 619,539 648,588 Q 677,638 677,726 Q 677,830 617,885 Q 557,941 434,941 Q 411,941 389,939 Q 367,938 342,935 L 342,504 Q 355,502 378,500 Q 402,498 425,498 Z',
  'I':'M 490,0 L 52,0 L 52,46 Q 120,46 152,57 Q 184,68 193,101 Q 202,134 202,199 L 202,799 Q 202,858 195,893 Q 187,927 156,941 Q 125,954 52,954 L 52,1000 L 490,1000 L 490,954 Q 419,954 387,941 Q 355,927 348,893 Q 341,858 341,799 L 341,199 Q 341,134 350,101 Q 359,68 391,57 Q 423,46 490,46 Z',
  'E':'M 868,0 L 55,0 L 55,46 Q 117,46 148,54 Q 180,62 191,91 Q 202,120 202,180 L 202,814 Q 202,872 191,903 Q 180,933 148,944 Q 117,954 55,954 L 55,1000 L 854,1000 L 863,750 L 814,750 Q 804,826 782,865 Q 760,904 710,918 Q 661,932 566,932 L 342,932 L 342,545 L 521,545 Q 591,545 627,557 Q 664,569 677,603 Q 691,636 691,697 L 740,697 L 740,344 L 691,344 Q 691,406 677,437 Q 664,467 627,476 Q 591,486 521,486 L 342,486 L 342,67 L 539,67 Q 627,67 681,75 Q 735,84 766,107 Q 798,129 818,172 Q 839,215 861,283 L 910,283 Z',
  'R':'M 493,0 L 65,0 L 65,46 Q 123,46 152,55 Q 181,64 191,94 Q 201,125 201,189 L 201,842 Q 201,884 193,909 Q 184,933 155,944 Q 126,954 65,954 L 65,1000 L 440,1000 Q 554,1000 643,978 Q 732,956 782,902 Q 833,848 833,750 Q 833,665 794,612 Q 755,559 696,529 Q 638,499 575,484 L 575,478 Q 601,463 634,425 Q 667,388 718,316 Q 770,244 854,123 Q 890,73 925,59 Q 959,46 1011,46 L 1011,0 L 760,0 Q 697,94 655,158 Q 613,221 584,264 Q 556,307 533,341 Q 510,374 487,408 Q 464,443 445,451 Q 426,458 385,458 L 342,458 L 342,189 Q 342,126 353,95 Q 364,64 396,55 Q 428,46 493,46 Z M 342,518 L 400,516 Q 484,521 546,543 Q 609,566 644,615 Q 679,664 679,744 Q 679,836 623,888 Q 566,941 443,941 Q 419,941 393,940 Q 367,939 342,936 Z',
  '1':'M 648,0 L 122,0 L 122,43 Q 230,43 274,65 Q 318,88 318,145 L 318,788 Q 318,828 307,846 Q 297,863 268,863 Q 253,863 225,860 Q 198,857 167,852 Q 137,846 113,839 L 113,889 L 408,973 L 452,973 L 452,145 Q 452,88 498,65 Q 543,43 648,43 Z',
  '9':'M 129,-20 L 126,24 Q 231,37 320,86 Q 408,135 467,221 Q 525,307 542,431 L 533,432 Q 481,385 436,361 Q 391,338 333,338 Q 209,338 134,422 Q 59,507 59,658 Q 59,811 141,897 Q 222,983 365,983 Q 479,983 549,927 Q 619,871 652,776 Q 685,682 685,569 Q 685,422 645,312 Q 606,202 533,129 Q 460,55 358,18 Q 256,-18 129,-20 Z M 379,428 Q 446,428 497,468 Q 548,508 548,606 Q 548,702 529,775 Q 510,848 468,890 Q 426,932 359,932 Q 285,932 238,872 Q 192,813 192,667 Q 192,560 238,494 Q 285,428 379,428 Z',
};
function inscription(kit){
  const glyphs='PIER19',origins=[-1.88,-1.29,-.97,-.45,.66,1.18],size=.67;
  for(let i=0;i<glyphs.length;i++){
    const tokens=lettering[glyphs[i]].split(' '),shape=new T.ShapePath();
    let ix=0;
    const p=()=>tokens[ix++].split(',').map(n=>Number(n)/1000);
    while(ix<tokens.length){
      const op=tokens[ix++];
      if(op==='M')shape.moveTo(...p());else if(op==='L')shape.lineTo(...p());else if(op==='Q')shape.quadraticCurveTo(...p(),...p());
      else if(op==='C')shape.bezierCurveTo(...p(),...p(),...p());else shape.currentPath.closePath();
    }
    const geo=new T.ExtrudeGeometry(shape.toShapes(false),{depth:.038,bevelEnabled:true,bevelThickness:.008,bevelSize:.006,bevelSegments:1,curveSegments:4});
    const pos=geo.attributes.position,u=C+origins[i];
    const point=k=>{
      const x=u+size*pos.getX(k),y=14.23+size*pos.getY(k)-.054*(x-C)**2;
      return pt(x,y,-.046-pos.getZ(k)*size);
    };
    for(let j=0;j<pos.count;j+=3)kit.face('cast',0x494c43,[point(j),point(j+1),point(j+2)]);
    geo.dispose();
  }
  for(const dx of [-2.06,.35,1.85]){
    const u=C+dx,y=14.47-.054*dx*dx;
    const a=Array.from({length:8},(_,i)=>pt(u+.060*Math.cos(Math.PI*i/4),y+.060*Math.sin(Math.PI*i/4),-.070));
    kit.face('cast',0x535549,a);
  }
  const mast=[C,17.54,-.10],tip=[C,21.55,-.10];pen(kit,'steel',0xc2c4b9,mast,tip,.035);
  const rows=7,cols=12;const flag=(i,j)=>{
    const a=i/cols,b=j/rows;return [C-.026-1.12*a,21.44-.54*b-.25*a+.092*Math.sin(a*4.6+b*.81),-.10+.116*Math.sin(a*7.2+b*1.3)];
  };
  for(let i=0;i<cols;i++)for(let j=0;j<rows;j++)kit.face('cloth',0xd3d8cb,[flag(i,j),flag(i+1,j),flag(i+1,j+1),flag(i,j+1)]);
}
function finishes(){
  const mat=(name,params={})=>new T.MeshStandardMaterial({name:'Pier 19 gateway '+name,vertexColors:true,side:T.DoubleSide,roughness:.86,...params});
  const m={stone:mat('stucco and dressed arch',{color:0xf0f3ef}),cast:mat('cast PIER 19 inscription',{metalness:.31,roughness:.59}),
    roof:mat('bulkhead roof membrane'),paving:mat('concrete approach'),steel:mat('galvanized steel',{metalness:.37,roughness:.53}),
    cloth:mat('woven flag'),screen:mat('closed metal screen',{roughness:.87}),notice:mat('small posted notices'),
    shutter:mat('partly raised slatted shutter',{metalness:.29,roughness:.67}),interior:mat('recess and shed trusses'),
    clerestory:mat('receding clerestory glazing',{roughness:.32,metalness:.11,emissive:0xc7d9cf,emissiveIntensity:.38}),
    lamp:mat('shed work lights',{emissive:0xffdcaa,emissiveIntensity:0})},textures=[],night={value:0};
  applyPierNineStoneCoating(m.stone);
  function local(material,key,fragment,marker,common=''){
    const before=material.onBeforeCompile.bind(material);
    material.onBeforeCompile=shader=>{
      before(shader);shader.uniforms.uGateNight=night;
      shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nvarying vec3 vArcLocal;')
        .replace('#include <begin_vertex>','#include <begin_vertex>\nvArcLocal=position;');
      shader.fragmentShader=shader.fragmentShader.replace('#include <common>','#include <common>\nvarying vec3 vArcLocal; uniform float uGateNight;\n'+common)
        .replace(marker,marker+'\n'+fragment);
    };
    material.customProgramCacheKey=()=>key;
  }
  local(m.stone,'pier19-gateway-stone',`
    float toe=1.-smoothstep(3.57,3.83+.064*cos(3.13*vArcLocal.x),vArcLocal.y);
    diffuseColor.rgb*=1.-toe*vec3(.19,.21,.22);
    float z=vArcLocal.z+1.19+.020*(vArcLocal.x+8.7);
    diffuseColor.rgb*=1.-.30*smoothstep(.18,1.64,z);
  `,'#include <color_fragment>');
  const stoneCompile=m.stone.onBeforeCompile;
  m.stone.onBeforeCompile=shader=>{
    stoneCompile(shader);
    shader.fragmentShader=shader.fragmentShader.replace('#include <emissivemap_fragment>',`#include <emissivemap_fragment>
      vec3 p=vArcLocal;
      float q=p.z+1.19+.020*(p.x+8.70);
      // The low bracket lights illuminate the curved return, roll partly
      // onto its pale arris and die out across the broad unlit tower faces.
      vec2 la=(p.xy-vec2(-13.11,7.03))*vec2(1.21,.49);
      vec2 rb=(p.xy-vec2(-4.31,6.84))*vec2(1.37,.62);
      float wrap=.40+.58*smoothstep(-.16,.26,q);
      float side=(1.42*exp(-dot(la,la))+.94*exp(-dot(rb,rb)))*wrap;
      float intoShed=1.-smoothstep(.79,1.95,q);
      // A small shielded lamp above the cast number also catches the forward
      // keystone. Its pool widens with distance beneath the fixture.
      float h=15.43-p.y,beamWidth=.40+.84*max(0.,h);
      float hcut=smoothstep(-.06,.16,h)*(1.-smoothstep(2.13,2.98,h));
      float letter=exp(-pow((p.x+8.58)/beamWidth,2.))*.72*hcut/(.64+.27*max(h,0.));
      float light=intoShed*(side+letter);
      totalEmissiveRadiance+=uGateNight*light*vec3(1.63,1.26,.85);
    `);
  };
  m.stone.customProgramCacheKey=()=>'pier19-gateway-stucco-and-guarded-practicals';
  local(m.shutter,'pier19-gateway-rolled-shutter',`
    float h=vArcLocal.y;
    float dirt=.72+.28*smoothstep(9.52,10.49,h);
    diffuseColor.rgb*=vec3(.81,.85,.83)*dirt*(.90+.10*smoothstep(0.,1.,sin(vArcLocal.x*6.01)));
  `,'#include <color_fragment>');
  local(m.paving,'pier19-worklight-apron-spill',`
    vec2 p=vArcLocal.xz;
    vec2 a=(p-vec2(-12.46,-.72))*vec2(.79,.65),b=(p-vec2(-4.81,-.64))*vec2(.99,.71);
    float spill=.105*exp(-dot(a,a))+.065*exp(-dot(b,b));
    totalEmissiveRadiance+=uGateNight*vec3(1.,.79,.51)*spill;
  `,'#include <emissivemap_fragment>');
  local(m.screen,'pier19-gateway-screen-mesh',`
    vec2 uv=vec2(vArcLocal.x+vArcLocal.y,vArcLocal.x-vArcLocal.y)*30.;
    vec2 w=fwidth(uv);
    vec2 fil=min(fract(uv),1.-fract(uv));
    vec2 wire=1.-smoothstep(vec2(.060)-min(w,.16),vec2(.125)+min(w,.16),fil);
    float detail=1.-smoothstep(.30,1.35,max(w.x,w.y));
    diffuseColor.rgb*=.73+detail*.38*max(wire.x,wire.y);
    diffuseColor.rgb*=.83+.15*smoothstep(3.7,6.11,vArcLocal.y)+.035*cos(2.8*vArcLocal.x+.3*vArcLocal.y);
  `,'#include <color_fragment>');
  local(m.clerestory,'pier19-shed-side-lights',`
    float bay=floor(max(0.,vArcLocal.z-1.10)/3.29);
    float windowX=fract((vArcLocal.z-1.10)/3.29);
    float upper=step(10.,vArcLocal.y),north=step(vArcLocal.x,-8.7);
    float grouped=fract(.368*bay+.31*north+.216*upper);
    float occupied=.12+.87*smoothstep(.23,.44,grouped);
    float falloff=.64+.34*sin(3.14159*windowX);
    vec3 cool=vec3(.65,.86,.94),warm=vec3(1.,.73,.41);
    vec3 lamp=mix(cool,warm,smoothstep(.34,.68,grouped));
    vec3 day=vColor.rgb*vec3(.77,.88,.92)*(.36+.23*upper);
    vec3 lit=lamp*occupied*falloff*(3.04+1.16*upper);
    lit*=mix(1.,.48,smoothstep(18.,33.,vArcLocal.z));
    totalEmissiveRadiance=mix(day,lit,uGateNight);
  `,'#include <emissivemap_fragment>');
  local(m.interior,'pier19-receiving-aisle-light',`
    float deep=smoothstep(1.5,4.4,vArcLocal.z);
    diffuseColor.rgb*=.6-.28*deep;
  `,'#include <color_fragment>');
  if(typeof document!=='undefined'&&document.createElementNS){
    const loader=new T.TextureLoader();
    const maps={stone:pierNineStoneMaps,paving:[new URL('../deck-surfaces/marine-concrete_albedo.webp',import.meta.url),new URL('../deck-surfaces/marine-concrete_normal.webp',import.meta.url)],
      steel:[new URL('../marina-houses/textures/steel-painted_albedo.webp',import.meta.url),new URL('../marina-houses/textures/steel-painted_normal.webp',import.meta.url)],
      cloth:[new URL('../marina-houses/textures/canvas-plain_albedo.webp',import.meta.url),new URL('../marina-houses/textures/canvas-plain_normal.webp',import.meta.url)]};
    for(const [k,pair] of Object.entries(maps)){
      const [map,normal]=pair.map(u=>loader.load(u.href));map.colorSpace=T.SRGBColorSpace;
      for(const t of [map,normal]){t.wrapS=t.wrapT=T.RepeatWrapping;t.anisotropy=roleAnisotropy(k==='paving'?'ground':'facade',8);textures.push(t);}
      m[k].map=map;m[k].normalMap=normal;m[k].normalScale.setScalar(k==='stone'?.18:.21);
    }
  }
  return {m,textures,night};
}
export function createPierNineteenGate(ground=()=>s.grade){
  const kit=agricultureKit();pediment(kit);roof(kit);ironwork(kit);interior(kit);inscription(kit);apron(kit,ground);
  const group=new T.Group(),{m,textures,night}=finishes();
  group.name='Pier 19 monumental street gateway';group.position.set(pier19.north[0],0,pier19.north[1]);group.rotation.y=-Math.atan2(pier19.axis[1],pier19.axis[0]);group.scale.z=-1;
  for(const [key,builder] of kit.builders){
    const geo=builder.geometry(),p=geo.attributes.position,n=geo.attributes.normal,uv=[];
    if(['stone','paving','steel','cloth'].includes(key)){
      for(let i=0;i<p.count;i++){
        const x=p.getX(i),y=p.getY(i),d=p.getZ(i),nx=n.getX(i),nz=n.getZ(i),len=Math.hypot(nx,nz),flat=Math.abs(n.getY(i))>.61;
        uv.push((flat?x:(x*nz-d*nx)/Math.max(.012,len))*.91,(flat?d:y)*.91);
      }
      geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
    }
    geo.computeBoundingSphere();const mesh=new T.Mesh(geo,m[key]);mesh.name=m[key].name;
    mesh.castShadow=key!=='clerestory'&&key!=='lamp';mesh.receiveShadow=true;group.add(mesh);
  }
  group.userData.setNight=v=>{night.value=T.MathUtils.clamp(v,0,1);m.lamp.emissiveIntensity=.23+4.8*night.value;m.clerestory.emissiveIntensity=.38+1.82*night.value;};
  group.userData.dispose=()=>{for(const o of group.children)o.geometry.dispose();for(const material of Object.values(m))material.dispose();for(const t of textures)t.dispose();};
  return group;
}
