import * as T from 'three';
import { glazing } from './glass.js';
import { shadeLamp } from './fittings.js';
import { scriptSign } from './signs.js';
import { buildWalkway } from './walkway.js';

// The leaf green ironwork, brown purlins and red woodwork of the 1896 view.
const iron=0x74896a, sage=0x637a5c, purlin=0x3a2f25, trim=0xd9cba8, gold=0xa9793c, wood=0x7d4a35, dark=0x37251d, stone=0x8f8573;
const bays=[[-37,-13],[-13,12],[12,37]];

// Built-up square posts: four angles laced round a plate core, on a stone foot.
function column({box,beam,taper,stud},x,z) {
  taper(stone,x,.2,z,.92,.42,.92,8,1);
  taper(iron,x,.55,z,.8,.32,.8,8,.72);
  box(sage,x,7.2,z,.3,13.2,.3);
  for (const s of [-1,1]) for (const t of [-1,1]) box(iron,x+s*.17,7.2,z+t*.17,.09,13.2,.09);
  for (const [h,w,d,col] of [[.8,.5,.12,iron],[4.2,.46,.16,iron],[8.4,.46,.16,iron],[11.3,.5,.16,iron],[13.6,.56,.55,sage],[13.93,.74,.12,iron]])
    box(col,x,h,z,w,d,w);
  // Rivets up to where the eye can still tell them apart.
  if (x<30) for (let h=1.05;h<4;h+=.3) for (const s of [-1,1]) for (const t of [-1,1]) {
    stud(iron,x+s*.17,h,z+t*.222,.032,.032,.02); stud(iron,x+t*.222,h,z+s*.17,.02,.032,.032);
  }
  for(const s of [-1,1]) if (Math.abs(z+s*4)<55) {
    // Curved knee braces along the nave.
    let last=[x,11.4,z+s*.2];
    for(let i=1;i<=4;i++) {
      const a=i*Math.PI/8, p=[x,11.4+2.55*Math.sin(a),z+s*(.2+2.9*(1-Math.cos(a)))];
      beam(iron,last,p,.12,.12); last=p;
    }
  }
}

// Bowstring rib of the photographs: an arch springs from the posts, touches
// the rafters at their middle and hangs a thin tie on slender verticals.
const arch=u=>11.2+8*(1-u*u);
function truss(k,a,b,z) {
  const {beam,box,pipe,stud}=k, m=(a+b)/2, half=(b-a)/2;
  box(iron,m,14,z,b-a,.1,.12);
  for(const x of [a,b]) beam(iron,[x,14,z],[m,21,z],.2,.24);
  for(let i=-9;i<9;i++) {
    const p=[m+half*i/9,arch(i/9),z], q=[m+half*(i+1)/9,arch((i+1)/9),z];
    beam(iron,p,q,.15,.24);
    if (i>-9) stud(sage,p[0],p[1],z,.05,.3,.2);
  }
  for(const u of [-.75,-.6,-.45,-.3,-.15,0,.15,.3,.45,.6,.75])
    pipe(sage,[m+half*u,14,z],[m+half*u,21-7*Math.abs(u),z],.026);
  for(const s of [-1,1]) for(const [u,w] of [[.75,.6],[.45,.6],[.45,.3],[.15,.3]])
    pipe(sage,[m+s*half*u,14,z],[m+s*half*w,arch(w),z],.018);
  if (Math.abs(z)<55) shadeLamp(k,m,10.25,z,arch(0));
}

function cupola(root,k,x,z) {
  const {box,rod,globe,beam}=k;
  box(sage,x,21.58,z,5,1.86,5);
  for(const s of [-1,1]) {
    box(iron,x+s*2.4,20.7,z,.16,.47,5);
    beam(iron,[x+s*5.2,18.14,z],[x+s*2.38,20.62,z],.19);
  }
  box(trim,x,22.6,z,5.5,.38,5.5);
  for (const dx of [-1.82,1.82]) for (const dz of [-1.82,1.82]) {
    rod(trim,x+dx,24.25,z+dz,.26,3.25);
    beam(gold,[x+dx,24.9,z+dz],[x,26,z+dz],.19);
  }
  rod(iron,x,26,z,3,.5);
  const cap=new T.Mesh(new T.SphereGeometry(2.82,20,10,0,Math.PI*2,0,Math.PI/2),
    new T.MeshStandardMaterial({color:0x436e6b,metalness:.55,roughness:.42}));
  cap.position.set(x,26,z);cap.scale.y=1.3;root.add(cap);
  rod(gold,x,30.1,z,.08,1.55);globe(gold,x,30,z,.29);
}

function envelope(root,k,day) {
  const {box,beam}=k, glass=glazing(root,day);
  for(const x of [-37,-13,12,37]) {
    box(iron,x,14,0,.28,.46,110);
    for(let z=-45;z<=45;z+=10) column(k,x,z);
  }
  for(const [a,b] of bays) {
    const m=(a+b)/2;
    for(let z=-55;z<=55;z+=10) truss(k,a,b,z);
    for(const x of [a,b]) {
      glass.panel([x,14,-55],[x,14,55],[m,21,55],[m,21,-55],176,7);
      for(let j=1;j<5;j++) box(purlin,x+(m-x)*j/5,14+7*j/5,0,.125,.17,110);
      for(let z=-52.5;z<55;z+=2.5)
        if (z%10!==5 && z%10!==-5) beam(purlin,[x,14,z],[m,21,z],.08,.08);
    }
    box(sage,m,21,0,.125,.17,110);
    box(sage,m,21.45,0,2.5,.18,110);
    for(const s of [-1,1]) box(iron,m+s,21.16,0,.12,.53,110);
    for(const z of [-55,55]) {
      glass.gable([a,14,z],[b,14,z],[m,21,z],30,9);
      for(let j=-3;j<=3;j++) box(sage,m+j*3,14+3.5-.84*Math.abs(j),z,.16,7-1.68*Math.abs(j),.16);
    }
  }
  for(const s of [-1,1]) {
    const x=s*37;
    box(sage,x,1,0,.42,2,110);
    glass.panel([x,2,-55],[x,2,55],[x,14,55],[x,14,-55],132,16);
    for(let z=-55;z<=55;z+=5) box(iron,x,7,z,.25,14,.23);
    for(const y of [1.95,7.96,13.94]) box(sage,x,y,0,.41,.25,110);
  }
  for(const z of [-55,55]) {
      const spans=z<0?[[-37,37]]:[[-37,17],[23,37]];
      for(const [a,b] of spans) {
        const m=(a+b)/2;
        box(sage,m,1,z,b-a,2,.36);
        glass.panel([a,2,z],[b,2,z],[b,14,z],[a,14,z],6*Math.round((b-a)/5),16);
        for(let i=a;i<b;i+=4) box(iron,i,7,z,.2,14,.2);
        for(const y of [2,8]) box(sage,m,y,z,b-a,.25,.4);
      }
  }
  box(sage,20,9.45,55,6,9.1,.36);
  for(const x of [-25,24.5]) cupola(root,k,x,37);
  for(const z of [-54.6,54.6]) {
    const angle=z>0?Math.PI:0;
    box(iron,-.5,9,z,15.8,2.85,.36);
    scriptSign(root,'Sutro Baths',-.5,9,z-Math.sign(z)*.2,15.25,2.45,angle);
  }
  glass.finish();
}

function gallery(root,k) {
  const {box,rod,beam,globe}=k;
  box(0x2a2a21,31,4,0,11.8,8,109.8);
  for(const y of [0,4.1,8.2]) {
    box(wood,29.5,y-.131,0,15,.26,110);
    box(trim,22,y-.07,0,.41,.47,110);
    box(sage,22,y-.15,0,.46,.16,110);
    if (y!==0) {
      box(wood,22,y+1.18,0,.17,.14,110);
      for(let n=0;n<440;n++) box(trim,22,y+.62,-55+n*.25,.07,1.1,.07);
    }
    for(let z=-55;z<=55;z+=5) {
      rod(trim,22,y+1.95,z,.15,4.1);
      for(const dy of [.38,3.8]) rod(sage,22,y+dy,z,.238,.25);
      for(const s of [-1,1]) if(Math.abs(z+s)<55)
        beam(trim,[22,y+3.1,z],[22,y+4,z+s*1.35],.15);
      if (z>=55 || y>8) continue;
      box(0x805838,25.04,y+1.75,z+2.5,.23,3.5,4.65);
      for(const dz of [1.4,3.6]) {
        box(0x324f49,24.86,y+1.28,z+dz,.14,2.54,1.68);
        box(0x182e2b,24.77,y+1.7,z+dz,.08,1.36,1.31);
        for(const dy of [1.45,1.9])box(gold,24.7,y+dy,z+dz,.05,.04,1.35);
      }
      rod(gold,23.2,y+3.48,z+2.5,.033,.86);
      globe(null,23.2,y+3.04,z+2.5,.19);
    }
  }
  // Raked spectator benches, with breaks for the gallery steps.
  for(let i=0;i<11;i++) {
    box(0x985a32,25.1+i,8.15+i*.44,0,1.01,.5,109);
    for(let z=-50;z<=50;z+=10) {
      box(wood,25+i,8.85+i*.44,z,.48,.12,8.4);
      box(wood,25.24+i,9.15+i*.44,z,.08,.41,8.4);
    }
  }
  for(const z of [-36,0,36]) scriptSign(root,'Gallery',21.76,7.86,z,3.6,.95,-Math.PI/2);
}

function door(root) {
  scriptSign(root,'Point Lobos Avenue',20,6,54.72,5.4,1.15,Math.PI);
  scriptSign(root,'Sutro Baths',20,6,55.28,5.4,1.15);
}

export function buildHall(root,k,day,low) {
  k.box(0x625850,0,-8,0,74,14,110);
  for (const s of [-1,1]) {
    for (let z=-55;z<55;z+=5) k.box(dark,37*s,-4.3,z,.55,8.6,.58);
    for (const y of [-.35,-1.3,-2.3]) k.box(iron,37*s,y,0,.3,.31,110);
  }
  envelope(root,k,day);
  gallery(root,k);
  door(root);
  buildWalkway(root,k,low);
}
