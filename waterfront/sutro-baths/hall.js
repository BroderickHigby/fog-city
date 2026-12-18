import * as T from 'three';
import { glazing } from './glass.js';
import { sign } from './craft.js';
import { STEPS, Y } from './site.mjs';

const iron=0x213634, sage=0x4b7069, trim=0xefe2c0, gold=0xc1924e, wood=0x764122, dark=0x37251d;
const bays=[[-37,-13],[-13,12],[12,37]];

function column({rod,beam,globe},x,z) {
  rod(iron,x,7,z,.205,14);
  for (const [h,r,d,col] of [[.5,.43,1,sage],[1,.47,.1,iron],[1.2,.32,.32,sage],[1.4,.36,.08,gold],
    [11.65,.29,.15,sage],[11.84,.34,.09,gold],[13.5,.38,.8,sage],[13.97,.48,.13,iron]])
    rod(col,x,h,z,r,d);
  for(const s of [-1,1]) {
    if (Math.abs(x+s*4)<37) beam(iron,[x,11.7,z],[x+s*3.6,14,z],.17,.19);
    if (Math.abs(z+s*4)<55) beam(iron,[x,11.7,z],[x,14,z+s*3.6],.16,.16);
  }
  globe(gold,x,1.52,z,.23,.09);
}

function truss({beam,box,rod,globe},a,b,z) {
  const m=(a+b)/2;
  // Long tie rod and two courses of webbing below the glass.
  box(iron,m,14,z,b-a,.22,.2);
  for(const x of [a,b]) {
    const p=(t,drop=0)=>[x+(m-x)*t,14+7*t-drop,z];
    beam(iron,p(0),p(1),.23,.26);
    beam(iron,p(.02,.14),p(1,1.7),.16,.18);
    for(let i=0;i<6;i++) {
      const t=i/6, u=(i+1)/6;
      beam(sage,p(t),p(u,1.7*u),.08,.1);
      beam(iron,p(u,1.7*u),p(u),.08,.1);
    }
    beam(iron,p(.65,1.1),[m,14,z],.09,.09);
    beam(iron,p(.65,1.1),[x+(m-x)*.65,14,z],.08,.08);
  }
  rod(iron,m,14.9,z,.045,9);
  rod(gold,m,10.42,z,.43,.14);
  globe(null,m,10.18,z,.32,.29);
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

function envelope(root,k) {
  const {box,beam}=k, glass=glazing(root);
  for(const x of [-37,-13,12,37]) {
    box(iron,x,14,0,.28,.46,110);
    for(let z=-45;z<=45;z+=10) column(k,x,z);
  }
  for(const [a,b] of bays) {
    const m=(a+b)/2;
    for(let z=-55;z<=55;z+=10) truss(k,a,b,z);
    for(const x of [a,b]) {
      glass.panel([x,14,-55],[x,14,55],[m,21,55],[m,21,-55],22,3);
      for(let j=1;j<5;j++) box(sage,x+(m-x)*j/5,14+7*j/5,0,.125,.17,110);
      for(let z=-52.5;z<55;z+=2.5)
        if (z%10!==5 && z%10!==-5) beam(sage,[x,14,z],[m,21,z],.095,.095);
    }
    box(sage,m,21,0,.125,.17,110);
    box(sage,m,21.45,0,2.5,.18,110);
    for(const s of [-1,1]) box(iron,m+s,21.16,0,.12,.53,110);
    for(const z of [-55,55]) {
      glass.panel([a,14,z],[b,14,z],[m,21,z],[m,21,z],5,2);
      for(let j=-3;j<=3;j++) box(sage,m+j*3,14+3.5-.84*Math.abs(j),z,.16,7-1.68*Math.abs(j),.16);
    }
  }
  for(const s of [-1,1]) {
    const x=s*37;
    box(sage,x,1,0,.42,2,110);
    glass.panel([x,2,-55],[x,2,55],[x,14,55],[x,14,-55],22,2);
    for(let z=-55;z<=55;z+=5) box(iron,x,7,z,.25,14,.23);
    for(const y of [1.95,7.96,13.94]) box(sage,x,y,0,.41,.25,110);
  }
  for(const z of [-55,55]) {
      const spans=z<0?[[-37,37]]:[[-37,17],[23,37]];
      for(const [a,b] of spans) {
        const m=(a+b)/2;
        box(sage,m,1,z,b-a,2,.36);
        glass.panel([a,2,z],[b,2,z],[b,14,z],[a,14,z],Math.round((b-a)/5),2);
        for(let i=a;i<b;i+=4) box(iron,i,7,z,.2,14,.2);
        for(const y of [2,8]) box(sage,m,y,z,b-a,.25,.4);
      }
  }
  box(sage,20,9.45,55,6,9.1,.36);
  for(const x of [-25,24.5]) cupola(root,k,x,37);
  for(const z of [-54.6,54.6]) {
    const angle=z>0?Math.PI:0;
    box(iron,-.5,9,z,15.8,2.85,.36);
    sign(root,'S U T R O   B A T H S',-.5,9,z-Math.sign(z)*.2,15.25,2.45,angle);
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
  for(const z of [-36,0,36]) sign(root,'G A L L E R Y',21.76,7.86,z,5,.88,-Math.PI/2);
}

function entrance(root,k) {
  const {box,beam,rod,globe}=k;
  for(const [a,b,top] of STEPS) {
    const y=top-Y, z=(a+b)/2;
    box(0x988576,20,y-5.115,z,6,10,b-a);
    box(trim,20,y-.062,z,6.04,.124,b-a);
    for(const s of [-1,1]) {
      box(sage,20+2.99*s,y+.12,z,.26,.65,b-a);
      box(0x8f754b,20+2.60*s,y+.002,z,.095,.006,b-a);
    }
    if (b-a<.5) box(0x997448,20,y-.014,a-.012,5.7,.042,.061);
    else for (let t=a+.64;t<b;t+=.64) box(0x978574,20,y+.003,t,5.1,.009,.012);
  }
  // Use the collision profile to run continuous handrails over each landing.
  const posts=STEPS.filter(([a,b],i)=>i%4===0||b-a>.5);
  for (const s of [-1,1]) {
    const x=20+2.88*s;
    let last;
    for(const [a,,top] of posts) {
      const h=top-Y+1.23;
      rod(iron,x,h-.61,a,.075,1.22);
      if(last) beam(gold,last,[x,h,a],.105);
      last=[x,h,a];
    }
  }
  const landing=STEPS.find(([a,b])=>a<=106&&b>=106)[2]-Y;
  for(const x of [16.35,23.65]) {
    box(sage,x,landing+2.7,110,1.35,5.6,1.35);
    for(const h of [.6,4.95,5.5]) box(trim,x,landing+h,110,1.64,.32,1.64);
    globe(null,x,landing+6.1,110,.48);
  }
  box(iron,20,landing+4.7,110,7.5,1.45,.42);
  sign(root,'SUTRO BATHS',20,landing+4.7,110.23,7.4,1.32);
  sign(root,'POINT LOBOS AVE',20,landing+4.7,109.77,7.4,1.32,Math.PI);
  sign(root,'POINT LOBOS AVE',20,6,54.75,5.8,1,Math.PI);
  sign(root,'SUTRO BATHS',20,6,55.25,5.8,1);
}

export function buildHall(root,k) {
  k.box(0x625850,0,-8,0,74,14,110);
  for (const s of [-1,1]) {
    for (let z=-55;z<55;z+=5) k.box(dark,37*s,-4.3,z,.55,8.6,.58);
    for (const y of [-.35,-1.3,-2.3]) k.box(iron,37*s,y,0,.3,.31,110);
  }
  envelope(root,k);
  gallery(root,k);
  entrance(root,k);
}
