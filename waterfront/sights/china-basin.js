// South bank of McCovey Cove. The shoreline alignment is measured on the USGS NAIP
// orthophoto. The trail, planted slope and pocket beach follow SCAPE's China Basin
// Park photographs. Elevations between the trail and the water are approximations.
// https://www.scapestudio.com/projects/china-basin-park
import * as T from 'three';
import { Builder, hash01, rgb } from '../ballpark/geometry.mjs';

const MIN_X = 355, MAX_X = 543;
const shore = [[355, 2094], [380, 2090.5], [410, 2086], [445, 2082.5], [473, 2079.5], [508, 2076], [529, 2076], [543, 2078]];
const profile = [-7, 0, 2.5, 5.5, 8, 11, 14, 18, 22, 27, 32];
const stone = [0x6a6357, 0x817f73, 0x978b77, 0x767773, 0xada290].map(rgb);
const reed = [0x809457, 0x8c914c, 0x627f4e, 0x8a9859].map(rgb);
function waterEdge(x) {
  let i = 1;
  while (i < shore.length - 1 && x > shore[i][0]) i++;
  const [a,b] = [shore[i-1],shore[i]];
  return a[1] + (b[1]-a[1]) * (x-a[0]) / (b[0]-a[0]);
}
function bankHeight(x, depth, ground) {
  const z = waterEdge(x) + depth;
  const base = ground(x,z);
  // Keep the lawn and trail anchored to the same shoreline ground the wheels sample.
  const lower = T.MathUtils.clamp((depth + 4) / 22, 0, 1);
  return Math.max(base + 0.09, lower * 3.9 - 0.33) - 0.75 * (1 - T.MathUtils.smoothstep(depth, -7, 0));
}
function beachWeight(x) {
  return T.MathUtils.smoothstep(x, 440, 463) * (1 - T.MathUtils.smoothstep(x, 501, 521));
}
function rock(b, x, y, z, scale, seed) {
  const sides = 6, ring = [], top = [];
  const tone = stone[Math.floor(hash01(seed,15)*stone.length)];
  for(let i=0;i<sides;i++) {
    const a=i/sides*2*Math.PI+hash01(seed,5), radius=scale*(0.76+0.46*hash01(seed,i));
    const dx=radius*Math.cos(a), dz=radius*Math.sin(a)*0.82;
    ring.push([x+dx,y-scale*0.48,z+dz]);
    top.push([x+dx*0.78,y+scale*(0.23+0.34*hash01(seed,i+6)),z+dz*0.78]);
  }
  for(let i=0;i<sides;i++) {
    const j=(i+1)%sides;
    b.quad(ring[i],top[i],top[j],ring[j],tone);
    b.tri(top[i],[x-scale*0.12,y+scale*0.55,z],top[j],tone);
  }
}
function bank(ground) {
  const b = new Builder('China Basin Park shoreline');
  const stoneColor=new T.Color(),sandColor=new T.Color(0xcbbd9b),gravelColor=new T.Color(0x9b9682);
  for(let x=MIN_X;x<MAX_X;x+=2){
    const end=Math.min(x+2,MAX_X), beach=beachWeight(x+1);
    for(let i=0;i<profile.length-1;i++){
      const d0=profile[i],d1=profile[i+1];
      if(d0>=27)stoneColor.setHex(0x788b54);
      else if(d0>=22)stoneColor.setHex(0xbaad9a);
      else if(d0>=14)stoneColor.setHex(0x889265);
      else stoneColor.copy(gravelColor).lerp(sandColor,beach);
      const tone=stoneColor.clone().multiplyScalar(0.97+0.03*Math.sin(x*0.059+d0*0.15)).toArray();
      const P=(u,d)=>[u,bankHeight(u,d,ground),waterEdge(u)+d];
      b.quad(P(x,d0),P(x,d1),P(end,d1),P(end,d0),tone);
    }
  }
  for(let i=0;i<320;i++){
    const x=MIN_X+2+hash01(i,5)*(MAX_X-MIN_X-4);
    const d=-6+hash01(i,1)*19;
    if(hash01(i,12)<0.96*beachWeight(x) && d<8)continue;
    const y=bankHeight(x,d,ground),z=waterEdge(x)+d;
    rock(b,x,y-0.08,z,0.34+hash01(i,7)*0.91,i);
  }
  for(let n=0;n<570;n++){
    const x=MIN_X+1+hash01(n,33)*(MAX_X-MIN_X-2);
    const d=12+hash01(n,34)*9.2,z=waterEdge(x)+d,y=bankHeight(x,d,ground);
    const h=0.18+hash01(n,39)*0.32;
    for(let k=0;k<12;k++){
      const a=k*2.4+n, dx=Math.cos(a), dz=Math.sin(a);
      const w=0.009+0.009*hash01(n,k+42), length=h*(0.7+hash01(n,k+61));
      const root=[x+dx*0.065,y,z+dz*0.065];
      const tip=[root[0]+dx*length*0.62,y+length*0.84,root[2]+dz*length*0.62];
      const mid=[root[0]+dx*length*0.18,y+length*0.60,root[2]+dz*length*0.18];
      const left=[mid[0]-dz*w,mid[1],mid[2]+dx*w],right=[mid[0]+dz*w,mid[1],mid[2]-dx*w];
      const col=reed[(n+k)%reed.length];
      b.tri(root,right,left,col); b.tri(left,right,tip,col);
    }
  }
  return b;
}
function kayak(paint) {
  const hull=new Builder('Sea kayak and paddler');
  const colors={hull:rgb(paint),bottom:rgb(0xddd8c6),cockpit:rgb(0x202a2b),skin:rgb(0xad775f),vest:rgb(0xe0892c),cap:rgb(0x385164)};
  const stations=[[-2.25,.008,.12],[-1.68,.21,.16],[-.82,.32,.18],[0,.36,.17],[.9,.31,.15],[1.75,.16,.16],[2.16,.008,.19]];
  const section=([z,w,h])=>[[-w,h,z],[w,h,z],[w*.82,-.07,z],[0,-.16,z],[-w*.82,-.07,z]];
  let last=section(stations[0]);
  for (const st of stations.slice(1)){
    const next=section(st);
    for(let i=0;i<5;i++){const j=(i+1)%5;hull.quad(last[j],last[i],next[i],next[j],i===2||i===3?colors.bottom:colors.hull);}
    last=next;
  }
  hull.box(0,0.12,0,0.75,0.46,.18,.195,colors.cockpit);
  hull.cylinder(0,0.18,.16,.22,.18,.63,9,colors.vest);
  hull.cylinder(0,0.17,.105,.11,.62,.85,9,colors.skin);
  hull.cylinder(0,.17,.135,.10,.81,.90,9,colors.cap);
  const paddle=new Builder('Kayak double paddle');
  const shaft=rgb(0x4b5150), blade=rgb(0xf2cb67);
  paddle.box(0,0,0.5*Math.PI,2.08,.035,-.02,.02,shaft);
  for (const side of [-1,1]){
    paddle.quad([side*.75,0,0],[side*.96,.02,-.12],[side*1.22,.03,-.10],[side*1.19,0,.085],blade);
    paddle.box(side*.32,0,0,0.10,.09,-.05,.04,colors.skin);
  }
  return [hull.toGeometry(),paddle.toGeometry()];
}
// Aggregate and weathered rock keep their detail at walking distance. The pixel
// footprint fades fine grain with distance so the shore stays still in motion.
function shorelineMaterial() {
  const m=new T.MeshStandardMaterial({vertexColors:true,roughness:0.94,side:T.DoubleSide});
  m.name='China Basin gravel, stone and grass';
  m.onBeforeCompile=shader=>{
    shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nvarying vec3 vBankPosition;')
      .replace('#include <begin_vertex>','#include <begin_vertex>\nvBankPosition = position;');
    shader.fragmentShader=shader.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vBankPosition;
      float shoreHash(vec2 cell) {
        vec3 v = fract(vec3(cell.xyx) * vec3(.1031,.1030,.0973));
        v += dot(v, v.yzx + 33.33);
        return fract((v.x + v.y) * v.z);
      }
      float shoreNoise(vec2 p) {
        vec2 i=floor(p), f=fract(p);
        f=f*f*(3.0-2.0*f);
        return mix(mix(shoreHash(i),shoreHash(i+vec2(1.,0.)),f.x),
                   mix(shoreHash(i+vec2(0.,1.)),shoreHash(i+1.),f.x),f.y);
      }
      float shoreDetail(vec2 p,float frequency) {
        float fw = max(fwidth(p.x),fwidth(p.y))*frequency;
        return (shoreNoise(p*frequency)-0.5)*(1.0-smoothstep(.4,1.7,fw));
      }`).replace('#include <color_fragment>', `#include <color_fragment>
        vec2 beachUV=vBankPosition.xz+vBankPosition.y*vec2(.39,.68)-vec2(400.,2080.);
        float broad=shoreDetail(beachUV,.31);
        float mottling=shoreDetail(beachUV,2.7);
        float grain=shoreDetail(beachUV,27.)+0.55*shoreDetail(beachUV,61.);
        diffuseColor.rgb*=1.0+.23*broad+.28*mottling+.46*grain;
        diffuseColor.r += broad*.024;
        diffuseColor.b -= broad*.018;`);
  };
  return m;
}
export function createChinaBasin(scene,ground,waterY) {
  const group=new T.Group();
  const material=new T.MeshStandardMaterial({vertexColors:true,roughness:0.91,side:T.DoubleSide});
  const land=new T.Mesh(bank(ground).toGeometry(),shorelineMaterial());
  land.receiveShadow=true;
  group.add(land);
  const routes=[
    {x:448,z:2048,rx:9,rz:4,rate:.044,phase:1.1,paint:0xc75932},
    {x:421,z:2034,rx:12,rz:5,rate:.033,phase:3.2,paint:0x2b8997},
    {x:486,z:2020,rx:10,rz:3,rate:.042,phase:4.6,paint:0xd4b144}
  ];
  const boats=routes.map(r=>{
    const [hull,shaft]=kayak(r.paint),boat=new T.Mesh(hull,material),paddle=new T.Mesh(shaft,material);
    paddle.position.set(0,.54,-.02);boat.add(paddle);group.add(boat);
    return {boat,paddle};
  });
  group.name='China Basin Park and McCovey Cove';scene.add(group);
  return {
    deckHeight(x,z){
      if(x<MIN_X||x>MAX_X||z<2068||z>2127)return null;
      const d=z-waterEdge(x);
      return d>=0&&d<=32 ? bankHeight(x,d,ground) : null;
    },
    update(eye,t){
      group.visible=Math.hypot(eye.x-450,eye.z-2080)<1000;
      if(!group.visible)return;
      routes.forEach((r,i)=>{
        const {boat,paddle}=boats[i],a=r.phase+t*r.rate;
        boat.position.set(r.x+r.rx*Math.cos(a),waterY+.065+.035*Math.sin(t*1.7+i),r.z+r.rz*Math.sin(a));
        boat.rotation.set(.01*Math.cos(t+i),Math.atan2(r.rx*Math.sin(a),-r.rz*Math.cos(a)),.014*Math.sin(t*1.5+i));
        paddle.rotation.z=.49*Math.sin(t*2.15+i);
        paddle.rotation.y=.38*Math.cos(t*2.15+i);
      });
    }
  };
}
