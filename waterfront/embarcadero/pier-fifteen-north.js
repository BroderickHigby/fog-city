import {triangulate} from '../marina-landmarks/geometry.js';
import {agricultureKit} from './agriculture-materials.js';
import {pierFifteenMasonry,pierFifteenSash,finishPierFifteenWing} from './pier-fifteen.js';
import {northWing as s,northApronGrade,northCornicePath,cornicePoint} from './pier-fifteen-north-site.mjs';

// The 2021 registered images show six hanging graphics. The far side uses
// subdued earth and teal tones; the near triplet is violet, fuchsia and blue.
const posters=[
  [0x413d35,0xacaa88,0x78735e],[0xa15e38,0xe1a86a,0xc98453],
  [0x254944,0x91b1a0,0x548a80],[0x4c4658,0xb69ba7,0x87747f],
  [0x8f365e,0xe7b5c7,0xba5986],[0x175769,0xb9bd75,0x509aa7],
];
function displayCase({panel,box,face},l,r,sill,head,i){
  const w=r-l,roomCenter=(l+r)*.5,d=[.97,.78,1.16,1.01,.77,1.09][i];
  const cx=roomCenter+w*[.016,-.026,.025,.015,.014,-.022][i],half=w*[.35,.37,.37,.38,.36,.37][i];
  const low=sill+[.37,.34,.40,.42,.30,.46][i],high=head-[.44,.36,.45,.45,.36,.44][i];
  const [color,ink,mid]=posters[i],back=d+.041;
  box('display',color,cx-half,cx+half,low,high,d,back);
  box('frame',0x64665f,cx-half-.014,cx+half+.014,high,high+.027,d-.01,back+.012);
  for(const x of [cx-.73*half,cx+.73*half])box('frame',0x53574f,x-.007,x+.007,high+.01,head-.02,d+.014,d+.03);
  function stroke(x,y,X,Y,thick,tint,z=d-.008){
    const dx=X-x,dy=Y-y,n=Math.hypot(dx,dy);if(n<.0001)return;
    const a=thick*dy/n,b=-thick*dx/n;
    face('display',tint,[[x+a,y+b,z],[X+a,Y+b,z],[X-a,Y-b,z],[x-a,y-b,z]]);
  }
  function curve(x,y,rx,ry,start,end,line,tint,z){
    let old;
    for(let j=0;j<=32;j++){
      const a=start+(end-start)*j/32,next=[x+rx*Math.cos(a),y+ry*Math.sin(a)];
      if(old)stroke(...old,...next,line,tint,z);
      old=next;
    }
  }
  const center=low+(high-low)*.53;
  if(i===1||i===4){
    // Ochre and magenta tall graphic sheets show changing vertical and
    // horizontal blocks. The museum changes the exhibition periodically.
    for(let row=0;row<5;row++){
      const y=low+.40+row*.255,x=cx-half*.82;
      panel('display',row%2?mid:ink,x,x+half*(1.00+.25*Math.cos(1.64*row)),y,y+.028+(i===4?.024:0),d-.011);
      for(let k=0;k<3;k++)panel('display',mid,x+k*.136,x+k*.136+.087,y+.082,y+.099,d-.014);
    }
    for(let k=0;k<4;k++)stroke(cx-half*.80+k*.22,low+.26,cx-half*.66+k*.22,high-.15,.008,mid);
  }else{
    const radius=half*[.66,1,.77,.81,1,.79][i],cy=center+.08;
    curve(cx,cy,radius,radius*.99,i===5?.02:.16,Math.PI*(i===5?.99:1.87),.032,ink,d-.016);
    curve(cx+.06,cy-.045,radius*.72,radius*.69,1.03,1.91*Math.PI,.017,mid,d-.021);
    for(let j=0;j<13;j++){
      const rel=(j-6)/6,x=cx+rel*radius*.85;
      const y=cy-.23+.085*Math.sin(j*.76+i);
      stroke(x,cy-.39,x,y,.015,i===5?0x4e9aab:mid);
    }
    for(let j=0;j<3;j++)stroke(cx-.74*half,cy-.56-j*.064,cx+half*(.66-j*.22),cy-.56-j*.064,.0075,ink);
  }
  // The panels hang above a real sill and their printed fronts sit behind
  // both the glass and sash. Side linings pick up only their own case light.
  for(const x of [l+.05,r-.07])box('room',0x777971,x,x+.021,sill+.03,head-.03,.36,1.48);
  box('room',0x98988f,l+.07,r-.07,sill+.055,sill+.13,.49,1.43);
  if([1,3,5].includes(i)){
    const top=head-.048,x=cx-.18;
    box('frame',0x454b47,x-.24,x+.24,top-.080,top,.65,.88);
    box('fixture',0xf3e0bf,x-.21,x+.21,top-.09,top-.082,.67,.86);
  }
}
const lighting=`
float pnPool(vec3 p,vec3 center,vec3 scale){
  vec3 q=(p-center)*scale;return exp(-dot(q,q));
}
vec3 gallery15(vec3 p){
  if(p.z<.075)return vec3(0.);
  if(p.y>9.0&&p.y<11.0){
    float a=pnPool(p,vec3(4.54,10.04,.85),vec3(1.08,.96,.84))*step(3.92,p.x)*(1.-step(5.08,p.x));
    float b=pnPool(p,vec3(15.77,10.32,1.03),vec3(1.28,1.16,.83))*step(15.36,p.x)*(1.-step(16.50,p.x));
    return vec3(.48,.48,.35)*a+vec3(.26,.31,.31)*b;
  }
  if(p.y<4.51||p.y>7.42)return vec3(0.);
  float gold=pnPool(p,vec3(5.39,6.24,.91),vec3(.75,.61,.66))*step(4.51,p.x)*(1.-step(6.40,p.x));
  float plum=pnPool(p,vec3(12.37,6.25,1.12),vec3(.74,.67,.51))*step(11.55,p.x)*(1.-step(13.43,p.x));
  float blue=pnPool(p,vec3(17.40,6.31,1.04),vec3(.76,.62,.53))*step(16.65,p.x)*(1.-step(18.37,p.x));
  return vec3(1.,.84,.65)*gold+vec3(1.,.78,.70)*plum+vec3(.72,.86,1.)*blue;
}`;
function drawApron(kit,ground){
  const depth=[-.076,0,.52,1.26,2.2,3.4,4.76],count=24;
  const v=(u,out)=>[u,northApronGrade(u,out,ground),-out];
  for(let i=0;i<count;i++){
    const a=s.length*i/count,b=s.length*(i+1)/count;
    for(let j=1;j<depth.length;j++){
      const x=depth[j-1],y=depth[j];kit.face('paving',0xcac6ba,[v(a,x),v(b,x),v(b,y),v(a,y)]);
    }
  }
}
// The relief profile sweeps continuously across the northwest corner and
// around the inner step. Horizontal beds, projecting noses, the inner masonry
// and the weathered flashing form a closed section seated on the shed roof.
function northCornice(kit){
  const cap=s.cap,roof=s.roof,plaster=0xeeeae1,trim=0xf2eee5,shadow=0xa9a79f;
  const profile=[
    [.055,roof-.008,plaster], [.055,cap-1.10,0xb8b4a9],[-.099,cap-1.10,0xc6c3b9],
    [-.099,cap-1.04,shadow],[-.142,cap-1.04,trim],[-.142,cap-.91,shadow],
    [-.188,cap-.91,0xbcb8af],[-.188,cap-.83,shadow],[-.244,cap-.83,trim],
    [-.244,cap-.67,0xd3cec2],[-.103,cap-.67,plaster],[-.103,cap-.084,0xb3b0a6],
    [-.14,cap-.084,trim],[-.14,cap,0xdcd7ca],[.30,cap,0xc0bcae],
    [.30,cap-.09,0xc7c2b6],[.315,cap-.09,0xbab6a9],[.315,roof+.257,0x9c9a8e],
    [.64,roof+.012,0x9c998b],[.64,roof-.008,0xa7a497],
  ];
  for(let i=0;i<northCornicePath.length-1;i++){
    const a=northCornicePath[i],b=northCornicePath[i+1];
    for(let j=0;j<profile.length;j++){
      const [d,y,col]=profile[j],[e,h]=profile[(j+1)%profile.length];
      kit.face('stone',col,[cornicePoint(a,d,y),cornicePoint(b,d,y),cornicePoint(b,e,h),cornicePoint(a,e,h)]);
    }
  }
  for(const end of [northCornicePath[0],northCornicePath.at(-1)]){
    for(const tri of triangulate(profile.map(([d,y])=>[d,y])))
      kit.face('stone',0xcac5b7,tri.map(([d,y])=>cornicePoint(end,d,y)));
  }
}
// Keep the existing return skins up to their original roof at both junctions.
// Above the shared shed roof a new end cap closes the exposed parapet.
function wingBox(kit,mat,col,l,r,low,high,near,far){
  // The continuous roof-height trim and the two old end plugs are now
  // drawn by northCornice as a single mitered, fully backed perimeter.
  if(low>=s.roof-.07&&(l===0&&r===s.length||r-l<=.046&&(l===0||r===s.length)))return;
  const omitL=l===0,omitR=r===s.length;
  if(!omitL&&!omitR){kit.box(mat,col,l,r,low,high,near,far);return;}
  const a=Math.min(near,far),b=Math.max(near,far),end=Math.max(low,s.roof+.006);
  kit.panel(mat,col,l,r,low,high,a);kit.panel(mat,col,l,r,low,high,b);
  kit.face(mat,col,[[l,high,a],[l,high,b],[r,high,b],[r,high,a]]);
  kit.face(mat,col,[[l,low,a],[r,low,a],[r,low,b],[l,low,b]]);
  for(const [u,base] of [[l,omitL?end:low],[r,omitR?end:low]])if(base<high)
    kit.face(mat,col,[[u,base,a],[u,high,a],[u,high,b],[u,base,b]]);
}
export function createPierFifteenNorthWing(sky,ground=()=>s.grade){
  const kit=agricultureKit(),wall={...kit,box:(...args)=>wingBox(kit,...args),
    panel:(mat,col,l,r,low,high,d)=>kit.panel(mat,col,l,r,low,Math.min(s.roof-.008,high),d)};
  pierFifteenMasonry(wall,s,[[0,1.60],[9.35,11.14],[18.66,s.length]],[[1.58,9.38],[11.11,18.67]]);
  s.lower.forEach((span,i)=>pierFifteenSash(kit,s,span,false,i,displayCase));
  s.upper.forEach((span,i)=>pierFifteenSash(kit,s,span,true,i));
  northCornice(kit);drawApron(kit,ground);
  return finishPierFifteenWing(kit,s,sky,'Pier 15 north display wing',lighting);
}
