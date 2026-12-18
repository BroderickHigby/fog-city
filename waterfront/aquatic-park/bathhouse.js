import { rgb } from '../marina-landmarks/geometry.js';
import { wallRect } from '../marina-landmarks/parts.js';
import { museumPoint, SHOREFRONT_Y as Y } from './site.mjs';
import { ensureAquatic } from './surface.js';

// Roof limits in metres from the 2025 orthophoto. Storey heights, portholes,
// loggia bays and entrance piers follow the elevations in HABS CA-2225, sheet 8.
// Second pass (2026-11-30): gleaming white walls, dark reflective glass in thin steel frames (Commons r01-r05).
const shell = rgb(0xf3f1ea), sill = rgb(0xe3e0d7), paving = rgb(0xcbbba5);
const terrace = rgb(0xb89280), slate = rgb(0x586a61), slateEdge = rgb(0x44534c);
const metal = rgb(0xdcdcd5), frame = rgb(0x4f5858), shade = rgb(0x544e46);
// Panes with a warm (red over blue) colour glow at night in the apGlass shader (surface.js); by day all read dark.
const coveGlass = rgb(0x1e2a30), darkGlass = rgb(0x182226), litGlass = rgb(0x2a2722);
const north = [-.1587, 0, -.9873], south = [.1587, 0, .9873], up = [0, 1, 0];
const face = (t, side) => ({ at: (s, offset = 0) => museumPoint(s, t + offset * side), out: side > 0 ? south : north });
const pos = (s, t, h) => { const [x,z] = museumPoint(s,t); return [x,Y+h,z]; };
const rect = (s0,s1,t0,t1) => [[s0,t0],[s1,t0],[s1,t1],[s0,t1]].map(([s,t])=>museumPoint(s,t));
const wall = (builder, facade, a, b, h0, h1, color, offset) =>
  wallRect(builder,facade,a,b,Y+h0,Y+h1,color,offset);

function deck(s0,s1,t0,t1,r) {
  const ring=[];
  for (const [s,t,start] of [[s1-r,t1-r,0],[s0+r,t1-r,90],[s0+r,t0+r,180],[s1-r,t0+r,270]]) {
    for (let j=0; j<=8; j++) {
      const a=(start+j*90/8)*Math.PI/180;
      ring.push([s+r*Math.cos(a),t+r*Math.sin(a)]);
    }
  }
  return ring;
}
const world = ring => ring.map(([s,t])=>museumPoint(s,t));

function glazing(kit, detail, side, a, b, lo, hi, rows, cols, color=coveGlass) {
  wall(kit.b.apGlass,side,a,b,lo,hi,color,.035);
  for(let i=1;i<rows;i++){
    const h=lo+(hi-lo)*i/rows;
    wall(detail.metal,side,a,b,h-.018,h+.018,frame,.068);
  }
  for(let i=1;i<cols;i++){
    const s=a+(b-a)*i/cols;
    wall(detail.metal,side,s-.017,s+.017,lo,hi,frame,.068);
  }
}

function ribbonEnds(kit,detail,ring,lo,hi,rows) {
  for(let i=0;i<ring.length;i++){
    // Both long flat elevations have their own openings.
    if(i===8 || i===26) continue;
    const [a,b]=world([ring[i],ring[(i+1)%ring.length]]);
    const dx=b[0]-a[0], dz=b[1]-a[1], length=Math.hypot(dx,dz);
    if(length<.08) continue;
    const nx=dz/length,nz=-dx/length;
    const panel={out:[nx,0,nz],at:(s,o)=>[a[0]+dx*s/length+nx*o,a[1]+dz*s/length+nz*o]};
    const jamb=i%4===0 ? .19 : .002;
    if(length>2*jamb) glazing(kit,detail,panel,jamb,length-jamb,lo,hi,rows,1,i%9===4?litGlass:coveGlass);
  }
}

function rail(detail,ring,h,closed=true) {
  for(let i=0;i<ring.length-(closed?0:1);i++){
    const [a,b]=ring[i], [c,d]=ring[(i+1)%ring.length], len=Math.hypot(a-c,b-d);
    if(len<.06) continue;
    for(const height of [.32,.65,.98])
      detail.metal.rod(pos(a,b,h+height),pos(c,d,h+height),.033,metal,5);
    const posts=Math.ceil(len/2.0);
    for(let j=0;j<posts;j++){
      const s=a+(c-a)*j/posts,t=b+(d-b)*j/posts;
      detail.metal.rod(pos(s,t,h),pos(s,t,h+1.0),.032,metal,5);
    }
  }
}

function entranceRamp(kit,detail,apronTop,floor) {
  // The ramp ascends parallel to Beach Street before turning north to the doors.
  const west=29.35,east=39.5,t0=12.19,t1=13.77;
  const rampHeight=(s,t)=>{
    const [x,z]=museumPoint(west,t);
    const lo=apronTop(x,z)+.065, hi=Y+floor+.39;
    return lo+(hi-lo)*Math.max(0,Math.min(1,(s-west)/(east-west)));
  };
  const rampPoint=(s,t,offset)=>{const [x,z]=museumPoint(s,t);return [x,rampHeight(s,t)+offset,z]};
  const top=[rampPoint(west,t0,0),rampPoint(east,t0,0),rampPoint(east,t1,0),rampPoint(west,t1,0)];
  kit.matte.quadFacing(...top,sill,up);
  for(const t of [t0,t1]){
    const a=rampPoint(west,t,0),b=rampPoint(east,t,0);
    kit.matte.quadFacing([a[0],a[1]-.08,a[2]],[b[0],b[1]-.16,b[2]],b,a,slate,south);
    for(const h of [.24,.56,.86]) detail.metal.rod(rampPoint(west,t,h),rampPoint(east,t,h),.034,metal,6);
    for(let j=0;j<=6;j++){
      const s=west+(east-west)*j/6;
      detail.metal.rod(rampPoint(s,t,0),rampPoint(s,t,.86),.032,metal,5);
    }
  }
  kit.matte.prism(rect(east,east+2.0,10.31,t1),Y+floor-.08,Y+floor+.39,sill,{top:paving});
}

function streetEntrance(kit,detail,ground) {
  const street=face(10.2,1), floor=4.48;
  for(const s of [12.8,16.7,20.65,59.3,63.25,67.2]){
    for(const [r,o,col,builder] of [[1.10,.047,sill,detail.matte],[.94,.072,metal,detail.metal],[.885,.092,darkGlass,kit.b.apGlass]]){
      const ring=Array.from({length:24},(_,i)=>{
        const theta=i*Math.PI/12;
        return pos(s+r*Math.cos(theta),10.2+o,6.82+r*Math.sin(theta));
      });
      builder.polygonFacing(ring,col,south);
    }
  }
  for(const s of [26.7,28.46,30.22,49.05,50.81,52.57]){
    wall(detail.matte,street,s-.68,s+.68,4.59,8.95,sill,.039);
    glazing(kit,detail,street,s-.53,s+.53,4.69,8.83,4,1,darkGlass,.06);
  }
  for(const [a,b] of [[24.9,32],[47.4,54.4]]) for(let j=0;j<4;j++)
    wall(detail.matte,street,a,b,8.76+j*.136,8.805+j*.136,sill,.067);

  const approach=rect(24.6,55.3,10.15,14.9);
  const apronTop=(x,z)=>{
    const [ox,oz]=museumPoint(0,0);
    const t=(x-ox)*.1587+(z-oz)*.9873;
    const blend=Math.max(0,Math.min(1,(t-11.2)/3.7));
    return (Y+floor)*(1-blend)+(ground(x,z)+.14)*blend;
  };
  kit.matte.prism(approach,(x,z)=>Math.min(Y+floor-.24,ground(x,z)-.07),apronTop,sill,{top:false});
  kit.ground.drape(approach,apronTop,.012,rgb(0xc6d2bb),.9);
  for (let line=0;line<2;line++) {
    const curve=[];
    for(let s=24.69;s<55.36;s+=.28)
      curve.push(museumPoint(s,12.45+line*1.16+.46*Math.sin((s-24)*.57+line*.7)));
    for(let i=1;i<curve.length;i++)
      detail.matte.stripe(curve[i-1],curve[i],.17,apronTop,.041,rgb(0x739787),.5);
  }

  entranceRamp(kit,detail,apronTop,floor);
  const alcove=face(10.28,1);
  wall(kit.matte,alcove,35.1,44.9,floor,8.22,shade,.01);
  // Recessed indoor doors reflect very little sky below the projecting green canopy.
  const bronze=rgb(0x726458);
  for(let j=0;j<4;j++){
    const a=37.32+j*1.34;
    wall(kit.matte,alcove,a,a+1.30,floor+.36,8.14,j%2?rgb(0x344040):rgb(0x273134),.065);
    wall(detail.metal,alcove,a,a+.062,floor+.36,8.14,bronze,.086);
  }
  for(const h of [floor+.42,5.55,7.01,8.09]) wall(detail.metal,alcove,37.29,42.71,h,h+.074,bronze,.09);
  for(const s of [38.53,41.12]) {
    detail.metal.rod(pos(s,10.47,5.3),pos(s,10.47,5.97),.038,metal,6);
  }
  for(const [a,b] of [[33.51,37.32],[42.69,46.55]]){
    kit.matte.prism(rect(a,b,10.12,11.56),Y+floor,Y+8.21,slate);
    const jamb=face(11.56,1);
    for(let j=0;j<5;j++)
      wall(detail.matte,jamb,a+.06,b-.06,5.12+j*.59,5.14+j*.59,slateEdge,.02);
  }
  const cap=deck(33.46,46.59,10.12,12.28,.58);
  kit.matte.prism(world(cap),Y+8.12,Y+9.53,slate,{top:sill,bottom:shade});
  // Shallow incised wave courses run across the green cut-stone canopy.
  for(const h of [8.54,8.68,8.82]) {
    for(let j=0;j<106;j++) {
      const a=34.09+j*.112,b=a+.112;
      detail.metal.rod(pos(a,12.294,h+.085*Math.cos(a*2.55)),pos(b,12.294,h+.085*Math.cos(b*2.55)),.012,slateEdge,3);
    }
  }
  for(const [a,b] of [[31.28,37.3],[42.7,48.72]]) {
    kit.matte.prism(rect(a,b,10.24,12.10),Y+floor,Y+floor+.28,slate);
    kit.matte.prism(rect(a+.20,b-.20,10.24,11.93),Y+floor+.28,Y+floor+.51,slate);
  }
  for(const s of [30.85,53.12]) {
    const [x,z]=museumPoint(s,9.09);
    detail.matte.cylinder(x,Y+11.05,z,.21,1.26,sill,8);
    detail.matte.ball(x,Y+12.3,z,.31,shell,.88,1);
  }
  for(const a of [31.96,45.62]) for (let j=0;j<3;j++)
    wall(kit.matte,face(8.7,1),a,a+1.72,12.35+j*.26,12.48+j*.26,shade,.04);
}

const main=deck(1.2,78.8,-6.2,10.2,8.12);
const middle=deck(21.5,58.6,-3.8,8.7,6.12);
const eastAnnex=deck(53.5,65.05,-1.35,6.35,3.8);
const cabin=deck(34,46.1,-1.9,7.1,4.4);
export const bathhouseRoofRings = {
  main:world(main), middle:world(middle), eastAnnex:world(eastAnnex), pilotHouse:world(cabin)
};

export function bathhouse(kit,detail,ground) {
  ensureAquatic(kit); ensureAquatic(detail);
  const body=main.slice();
  body.splice(27,0,[23.1,-6.2],[23.1,-3.88],[55.75,-3.88],[55.75,-6.2]);
  kit.matte.prism(bathhouseRoofRings.main,(x,z)=>Math.min(Y-.45,ground(x,z)-.22),Y+4.48,sill,{top:paving});
  kit.b.apShell.prism(world(body),Y+4.48,Y+9.1,shell,{top:false});
  kit.b.apShell.prism(bathhouseRoofRings.main,Y+9.1,Y+11.05,shell,{top:terrace,bottom:sill});
  kit.b.apShell.prism(bathhouseRoofRings.middle,Y+11.04,Y+15.4,shell,{top:terrace});
  kit.b.apShell.prism(bathhouseRoofRings.eastAnnex,Y+11.04,Y+13.81,shell,{top:sill});
  kit.b.apShell.prism(bathhouseRoofRings.pilotHouse,Y+15.39,Y+18.8,shell,{top:sill});

  ribbonEnds(kit,detail,main,4.83,9.06,4);
  ribbonEnds(kit,detail,middle,11.4,13.67,3);
  ribbonEnds(kit,detail,cabin,15.72,16.96,2);
  for (const [a,b] of [[9.4,15.9],[64.1,70.56]]) glazing(kit,detail,face(-6.2,-1),a,b,4.83,9.06,4,3);
  const veranda=deck(12.4,67.6,-8.6,-5.6,1.47);
  kit.matte.prism(world(veranda),Y+3.48,Y+4.17,sill,{top:paving,bottom:shade});
  for(const s of [15,23.0,29.8,36.55,43.30,50.05,56.8,64.65])
    kit.matte.prism(rect(s-.21,s+.21,-7.98,-7.57),Y+.12,Y+3.48,sill,{top:false});
  for(let i=0;i<7;i++) {
    const a=15.87+i*6.75,b=a+6.16,front=face(-6.2,-1);
    wall(kit.matte,front,a,b,.44,3.32,rgb(0x8e9e9f),.042);
    for(let j=0;j<7;j++){
      const left=a+.08+j*.86;
      wall(kit.b.apGlass,front,left,left+.675,1.49,3.16,i===3?darkGlass:(i+j)%5===1?litGlass:coveGlass,.074);
    }
    wall(detail.matte,front,a,b,1.38,1.53,shell,.10);
  }
  // Ambient light decreases inside the covered loggia; its sheltered returns
  // are visible from the opposite end of the beach even on a clear afternoon.
  function reveal(s,dir,tEnd) {
    const x=s+.012*dir, n=[.9873*dir,0,-.1587*dir];
    const jamb=[pos(x,-6.17,4.48),pos(x,tEnd,4.48),pos(x,tEnd,9.10),pos(x,-6.17,9.10)];
    kit.matte.quadFacing(...jamb,rgb(0xb6b1a4),n);
    const innermost=[pos(x,-5.84,4.48),pos(x,tEnd,4.48),pos(x,tEnd,9.1),pos(x,-5.84,9.1)];
    for(const p of innermost){p[0]+=.012*n[0];p[2]+=.012*n[2];}
    kit.matte.quadFacing(...innermost,rgb(0x96958d),n);
  }
  reveal(23.10,1,-3.88);
  reveal(55.75,-1,-3.88);
  for (let i=0;i<5;i++){
    const a=23.1+i*6.75, b=a+5.65;
    if(i<4) {
      kit.b.apShell.prism(rect(b,a+6.75,-6.2,-5.32),Y+4.48,Y+9.1,shell,{top:false});
      reveal(b,-1,-5.32);
      reveal(a+6.75,1,-5.32);
    }
    const inner=face(-3.88,-1);
    wall(kit.matte,inner,a,b,4.48,9.1,shade,.012);
    glazing(kit,detail,inner,a+.25,b-.25,4.53,8.64,2,5,darkGlass);
    wall(kit.b.apShell,inner,a+.19,b-.19,8.61,8.93,sill,.066);
    rail(detail,[[a,-6.1],[b,-6.1]],4.5,false);

  }
  for(const side of [-1,1]){
    const mid=face(side<0?-3.8:8.7,side);
    if(side<0) for(let i=0;i<5;i++)
      glazing(kit,detail,mid,27.9+i*4.88,32.55+i*4.88,11.4,13.67,3,3);
    else for(const [a,b] of [[27.62,29.47],[50.68,52.46]]) glazing(kit,detail,mid,a,b,11.4,13.67,3,2);
  }
  glazing(kit,detail,face(-1.9,-1),38.46,41.68,15.72,16.96,2,3);
  // Three tiers of ship's rails: the main deck, the upper deck and the pilot house.
  rail(detail,main,11.05);
  rail(detail,middle,15.4);
  rail(detail,cabin,18.8);
  // Portholes along the east annex and the pilot house, bay side.
  for (const [s,t,h] of [[57.6,-1.35,12.45],[59.3,-1.35,12.45],[61.0,-1.35,12.45],[36.2,-1.9,17.6],[43.9,-1.9,17.6]]) {
    for (const [r,o,col,builder] of [[.46,.04,sill,detail.matte],[.38,.06,metal,detail.metal],[.33,.075,darkGlass,kit.b.apGlass]]) {
      const ring=Array.from({length:16},(_,i)=>{const a=i*Math.PI/8;return pos(s+r*Math.cos(a),t-o,h+r*Math.sin(a));});
      builder.polygonFacing(ring,col,north);
    }
  }
  streetEntrance(kit,detail,ground);

  // The central nautical mast and its two shorter side poles sit on the pilot house.
  for (const [s,t,h,r] of [[39.94,2.7,28.60,.087],[34.82,2.73,22.05,.047],[45.33,2.73,22.55,.047]]) {
    const [x,z]=museumPoint(s,t);
    kit.metal.cylinder(x,Y+18.74,z,r,h-18.74,metal,7);
  }
  detail.metal.rod(pos(37.94,2.70,26.32),pos(42.08,2.70,26.32),.056,metal,6);
  usFlag(detail,39.94+.09,2.7,28.45);
  for(const s of [37.98,42.04])
    detail.metal.rod(pos(s,2.70,26.32),pos(39.94,2.70,28.36),.015,metal,4);
}

/** The flag at the masthead, flown east on the prevailing westerly (photograph r03). */
function usFlag(detail,s0,t,top) {
  const len=1.9, h=1.0, red=rgb(0xa8222e), white=rgb(0xf2f0ea), blue=rgb(0x283c6e);
  const P=(s,y)=>pos(s0+s,t+.18*Math.sin(s*2.2),y);
  for(let k=0;k<7;k++){
    const y1=top-k*h/7, y0=y1-h/7, col=k%2?white:red;
    for(let j=0;j<4;j++){
      const a=len*j/4,b=len*(j+1)/4;
      if(k<4 && b<=len*.4) continue;
      detail.matte.panel(P(a,y0),P(b,y0),P(b,y1),P(a,y1),col);
    }
  }
  detail.matte.panel(P(0,top-h*4/7),P(len*.4,top-h*4/7),P(len*.4,top),P(0,top),blue);
}
function sign(s,t,h,normal) {
  const [x,z]=museumPoint(s,t);
  return {x,z,y:Y+h,normal};
}
export const museumSignSlot = () => sign(40,-6.28,9.93,north);
export const museumStreetSignSlot = () => sign(40,8.78,12.57,south);
