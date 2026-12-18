// The 2025 SF ortho fixes the deck and gate in plan. Reinforcement, the
// 60-foot cross section and the terminal shelter follow HALS CA-113-A.
import {Builder,pointInRing,rgb} from '../marina-landmarks/geometry.js';
import {apronSections,apronWidths,bulb,deckRing,gateStation,inner,municipalPoint as P,outer,pierHeight as H,pierLength,pierWidth,roundhouse,stations} from './municipal-site.mjs';

const half=pierWidth/2, wall=1.067, curb=.241;
const concrete=rgb('#b7b3a8'), coping=rgb('#c9c5b8'), deck=rgb('#a29f95'), edge=rgb('#aba89b');
const column=rgb('#939184'), wet=rgb('#747d70'), shade=rgb('#656761'), timber=rgb('#776c5b');
const lamp=rgb('#8b9991'), globe=rgb('#dbd1ac'), iron=rgb('#4d5551'), enamel=rgb('#e5e1cf');
const shell=rgb('#d8dad1'), band=rgb('#a7b3af'), rim=rgb('#9b927d'), cap=rgb('#a09980');
const at=([x,z],y)=>[x,y,z];
const mix=(a,b,t)=>[a[0]+t*(b[0]-a[0]),a[1]+t*(b[1]-a[1])];
const span=(b,a,c,lo,hi,width,col)=>b.beam(...at(a,lo),...at(c,lo),width,hi-lo,col);

function lampPost(b,[x,z]) {
  const top=H+curb+3.4;
  b.cylinder(x,H+curb,z,.24,.30,concrete,8);
  b.cylinder(x,H+curb+.3,z,.14,2.41,lamp,8);
  b.cylinder(x,top-.73,z,.095,.49,lamp,8);
  b.cylinder(x,top-.24,z,.20,.08,shade,8);
  b.ball(x,top-.02,z,.19,globe,1.4,0);
  b.cylinder(x,top+.17,z,.17,.07,lamp,8);
}
function curbRing(w1,w2) {
  return [...stations.map(s=>P(s,w1)),...stations.map(s=>P(s,w2)).reverse()];
}
function parapet(b,detail,rimline) {
  for(let i=1;i<rimline.length;i++){
    const a=rimline[i-1],c=rimline[i],length=Math.hypot(c[0]-a[0],c[1]-a[1]);
    span(b,a,c,H+curb+.13,H+curb+wall-.08,.22,concrete);
    span(b,a,c,H+curb+wall-.08,H+curb+wall,.29,coping);
    const n=Math.max(1,Math.round(length/3.65));
    for(let j=0;j<n;j++){
      const u=j/n,v=(j+1)/n,postEnd=u+.07/length;
      span(b,mix(a,c,u),mix(a,c,postEnd),H,H+curb+wall+.035,.31,coping);
      // Open drainage slots below the historic barrier.
      span(detail,mix(a,c,u+.13/length),mix(a,c,v-.18/length),H+curb,H+curb+.135,.2,concrete);
    }
  }
}
function terminalPileLine(b,spacing) {
  const head=[outer.at(-1),...bulb,inner.at(-1)];
  let next=0;
  for(let i=1;i<head.length;i++){
    const a=head[i-1],c=head[i],dx=c[0]-a[0],dz=c[1]-a[1],len=Math.hypot(dx,dz);
    const u=[a[0]-1.20*dz/len,a[1]+1.20*dx/len];
    const v=[c[0]-1.20*dz/len,c[1]+1.20*dx/len];
    span(b,u,v,H-.65,H-.27,.53,column);
    for(;next<len;next+=spacing){
      const [x,z]=mix(u,v,next/len);
      b.box(x,-.7,z,.56,.56,H+.08,Math.atan2(dx,-dz),column);
    }
    next-=len;
  }
}
function supports(main,near) {
  for(let s=3.6;s<pierLength;s+=3.72) {
    const a=P(s,-half+1.30),c=P(s,half-1.30);
    span(main,a,c,H-.83,H-.27,.56,column);
    const t=P(s+1),p=P(s),heading=Math.atan2(t[0]-p[0],p[1]-t[1]);
    for(const w of [-7.25,-3.62,0,3.62,7.25]){
      const [x,z]=P(s,w),b=Math.abs(w)>7?main:near;
      b.box(x,-.75,z,.56,.56,H-.04,heading,column);
      near.box(x,-.70,z,.569,.569,1.24,heading,wet);
    }
    // The western baffle planks hang just inside the exterior pile line.
    const aa=P(s,-6.72),bb=P(Math.min(s+3.72,pierLength),-6.72);
    span(near,aa,bb,H-1.98,H-.68,.21,timber);
  }
  for(const x of [-2736,-2730,-2724,-2718,-2712,-2706,-2700]) {
    for(const z of [-1684,-1678,-1672,-1666,-1660]){
      if(pointInRing(x,z,deckRing))main.box(x,-.7,z,.56,.56,H+.43,.14,column);
    }
  }
}
// Use shared city-space coordinates for salt mottling, pitted sand-sized
// aggregate and hairline cracks. Fade the smallest marks below a pixel.
function pavement(kit) {
  const key='municipalPavement';
  if(!kit.materials[key]){
    const m=kit.materials.ground.clone();
    m.name='Municipal Pier concrete';
    m.onBeforeCompile=shader=>{
      shader.vertexShader='varying vec2 dockCoord;\n'+shader.vertexShader.replace(
        '#include <begin_vertex>','#include <begin_vertex>\n dockCoord=position.xz;');
      shader.fragmentShader=`varying vec2 dockCoord;
        float dockHash(vec2 p){
          vec3 v=fract(vec3(p.xyx)*.1031);v+=dot(v,v.yzx+33.33);return fract((v.x+v.y)*v.z);
        }
        float grain(vec2 p) {
          vec2 i=floor(p),t=fract(p);t=t*t*(3.-2.*t);
          return mix(mix(dockHash(i),dockHash(i+vec2(1,0)),t.x),
            mix(dockHash(i+vec2(0,1)),dockHash(i+vec2(1,1)),t.x),t.y);
        }
        `+shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
          vec2 p=dockCoord+vec2(2900.,1400.);
          float salt=grain(p*.25)+.5*grain(p*.92)-.75;
          float footprint=max(fwidth(p.x),fwidth(p.y));
          float aggregate=(grain(p*23.)-.5)*(1.-smoothstep(.025,.10,footprint));
          float fracture=abs(grain(p*.35)+.12*grain(p*1.5)-.63);
          float cracks=(1.-smoothstep(.0009,.004+min(.018,footprint*.2),fracture))*
            smoothstep(.48,.62,grain(p*.14))*(1.-smoothstep(.035,.13,footprint));
          diffuseColor.rgb*=1.+.18*salt+.17*aggregate-.23*cracks;
        `);
    };
    m.customProgramCacheKey=()=>'municipal-pavement';
    kit.materials[key]=m;
  }
  return kit.b[key]??=new Builder();
}
function castLanding(b) {
  for(let i=0;i<apronSections.length-1;i++) {
    const [s,lo]=apronSections[i],[t,hi]=apronSections[i+1];
    for(let j=0;j<apronWidths.length-1;j++){
      const w=apronWidths[j],v=apronWidths[j+1];
      b.quadFacing(at(P(s,w),lo[j]),at(P(t,w),hi[j]),at(P(t,v),hi[j+1]),at(P(s,v),lo[j+1]),deck,[0,1,0]);
    }
  }
}
function terminalFurniture(main,near) {
  // Benches and lamp bases visible on the 2025 orthophoto surround the turn.
  for(const [x,z,heading] of [[-2733.6,-1696.8,1.69],[-2700.6,-1684.1,2.56],[-2704.4,-1657.6,1.13],[-2727.1,-1666.2,2.87]]) {
    near.box(x,H+.41,z,1.72,.47,.16,heading,edge);
    for(const offset of [-.54,.54])near.box(x+Math.sin(heading)*offset,H,z-Math.cos(heading)*offset,.28,.32,.41,heading,concrete);
  }
  lampPost(main,[-2737.4,-1697.4]);
  lampPost(main,[-2701.0,-1658.3]);
}
function terminal(main,near) {
  const {x,z,r}=roundhouse;
  for(const [radius,y,h,col] of [[r+.7,0,.15,edge],[r+.45,.15,.17,coping],[r+.2,.32,.16,edge],
    [r,.48,2.93,shell],[r+.012,2.97,.13,band],[r+.07,3.34,.13,coping],
    [r,3.47,.13,shell],[2.08,3.60,1.25,shade],[2.22,4.85,.10,rim]])
    main.cylinder(x,H+y,z,radius,h,col,32);
  // Distinct open louvred lantern with a shallow conical roof.
  for(let i=0;i<16;i++){
    const a=2*Math.PI*i/16;
    near.cylinder(x+2.085*Math.cos(a),H+3.59,z+2.085*Math.sin(a),.052,1.29,band,5);
  }
  for(let i=0;i<32;i++) {
    const a=2*Math.PI*i/32,b=2*Math.PI*(i+1)/32;
    main.triFacing([x+2.23*Math.cos(a),H+4.95,z+2.23*Math.sin(a)],
      [x+2.23*Math.cos(b),H+4.95,z+2.23*Math.sin(b)],[x,H+6.15,z],cap,[0,1,0]);
  }
  for(const angle of [-.35,1.48,2.74,-2.18]){
    const p=(da,y)=>[x+(r+.024)*Math.cos(angle+da),H+y,z+(r+.024)*Math.sin(angle+da)];
    near.quadFacing(p(-.13,1.75),p(.13,1.75),p(.13,2.56),p(-.13,2.56),band,[Math.cos(angle),0,Math.sin(angle)]);
  }
}
export function municipalClosureSlot() {
  const p=P(gateStation-.14,1.55),q=P(gateStation-.14-1,1.55),len=Math.hypot(q[0]-p[0],q[1]-p[1]);
  return {x:p[0],y:H+1.52,z:p[1],normal:[(q[0]-p[0])/len,0,(q[1]-p[1])/len]};
}
function entrance(main,near) {
  const s=gateStation;
  for(const w of [-half+.18,-half/2,0,half/2,half-.18]){
    const [x,z]=P(s,w);main.cylinder(x,H,z,.078,2.29,iron,8);
  }
  for(const h of [.25,1.0,2.13])span(main,P(s,-half+.15),P(s,half-.15),H+h,H+h+.065,.07,iron);
  for(let w=-half+.30;w<half-.2;w+=.155){
    const [x,z]=P(s,w);near.cylinder(x,H+.16,z,.021,2.03,iron,4,false);
  }
  for(const sign of [-1,1]) {
    near.rod(at(P(s,sign*.12),H+.31),at(P(s,sign*(half-.18)),H+2.11),.045,iron,6);
  }
  span(near,P(s-.105,.65),P(s-.105,2.45),H+1.20,H+1.83,.065,enamel);
}
function westFence(b) {
  // HALS plate 49 shows the field of thin, dark pickets between the closed
  // outside sidewalk and the central roadway. Keep the pickets in near LOD.
  const w=-half+3.6, start=gateStation, top=H+1.39;
  for(let s=start;s<pierLength;s+=3.72){
    const end=Math.min(s+3.72,pierLength),a=P(s,w),c=P(end,w);
    const [x,z]=a;
    b.box(x,H,z,.07,.07,1.41,0,iron);
    span(b,a,c,H+.16,H+.195,.035,iron);
    span(b,a,c,top-.10,top-.065,.035,iron);
    for(let t=s+.18;t<end-.06;t+=.18){
      const u=P(t-.009,w),v=P(t+.009,w);
      b.panel(at(u,H+.1),at(v,H+.1),at(v,top),at(u,top),iron);
    }
  }
}
export function buildMunicipalPier(kit,near) {
  const main=kit.matte,detail=near.matte,slab=pavement(kit);
  main.prism(deckRing,H-.29,H,concrete,{top:false,bottom:shade});
  const body=[P(11,-half),...outer.slice(1),...bulb,...inner.slice(1).reverse(),P(11,half)];
  slab.prism(body,H-.29,H,concrete,{walls:false,top:deck});
  castLanding(slab);
  // Narrow dark joints in the cast deck, visible only in the near model.
  for(let s=15.0;s<pierLength;s+=7.44)
    span(detail,P(s,-half+2.12),P(s,half-2.12),H+.003,H+.005,.040,rgb('#938f85'));

  for(const side of [-1,1]) {
    main.prism(curbRing(side*half,side*(half-2.12)),H,H+curb,edge,{top:coping});
    const line=stations.map(s=>P(s,side*(half-.17)));
    parapet(main,detail,line);
    for(let s=22+(side===1?4:0);s<pierLength;s+=29.8){
      lampPost(main,P(s,side*(half-.57)));
      const a=P(s-.85,side*(half-1.7)),c=P(s+.85,side*(half-1.7));
      span(detail,a,c,H+curb+.31,H+curb+.43,.46,edge);
      for(const f of [.12,.86]){const [x,z]=mix(a,c,f);detail.box(x,H+curb,z,.33,.31,.32,0,concrete);}
      span(detail,P(s-.8,side*(half-1.91)),P(s+.8,side*(half-1.91)),H+curb+.54,H+curb+.78,.10,coping);
    }
  }
  const head=[outer.at(-1),...bulb,inner.at(-1)];
  parapet(main,detail,head);
  supports(main,detail);
  terminalPileLine(main,3.72);
  terminal(main,detail);
  terminalFurniture(main,detail);
  entrance(main,detail);
  westFence(detail);
  return {axisLength:Math.round(pierLength),deckY:H,clearWidth:pierWidth,gateStation};
}

// The shared distant batch needs its own (uncut) deck and turning bulb.
// A comb of supports keeps its long shadow legible against sunlit water.
export function addDistantPier(b) {
  b.prism(deckRing,H-.37,H,edge,{top:deck,bottom:shade});
  const boundary=[...outer,...bulb,...inner.toReversed()];
  for(let j=1;j<boundary.length;j++)span(b,boundary[j-1],boundary[j],H,H+curb+wall,.26,concrete);
  for(let s=7;s<pierLength;s+=7.44)for(const side of [-1,1]){
    const [x,z]=P(s,side*7.25);b.box(x,-.6,z,.60,.60,H+.32,0,column);
  }
  for(let s=22;s<pierLength;s+=29.8)for(const side of [-1,1]){
    const [x,z]=P(s,side*(half-.57));b.box(x,H+curb,z,.19,.19,3.35,0,lamp);
  }
  terminalPileLine(b,7.44);
  const {x,z,r}=roundhouse;
  b.cylinder(x,H,z,r,3.60,shell,16);
  b.cylinder(x,H+3.60,z,2.12,1.35,shade,12);
  for(let i=0;i<12;i++){
    const a=i*Math.PI/6,c=(i+1)*Math.PI/6;
    b.triFacing([x+2.2*Math.cos(a),H+4.95,z+2.2*Math.sin(a)],[x+2.2*Math.cos(c),H+4.95,z+2.2*Math.sin(c)],[x,H+6.15,z],cap,[0,1,0]);
  }
}
