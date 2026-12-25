// Historic twin pendant streetlights along The Embarcadero; at the Ferry Building they carry a banner.
// Proportions from DXR's south view and the
// KartaView run north of the market. The pennant is an original design.
// The blue of the iron is measured on a sunlit post (53,103,135) in a photo of 2019 at Bay Street.
// https://commons.wikimedia.org/wiki/File:Ferry_building,_San_Francisco,_South_view_20110804_1.jpg
// https://kartaview.org/details/12017/2253/track
import * as T from 'three';
import {Builder} from '../south-waterfront/models.js';
import {cullInstances} from '../../src/render/pass-cull.ts';
import {createFallingLamps} from '../falling-lamps.js';

export function ferryLampGeometry({ banner = true } = {}) {
  const pole = new Builder(), glass = new Builder();
  const iron = [.036,.132,.200], brass = [.30,.186,.07];
  // Cast plinth, turned collars and cap. Keep the fixture's origin at the
  // existing collision pivot. Local X runs down the curb.
  const profile = [
    [0,.22],[.14,.22],[.18,.18],[.26,.157],[.83,.14],[.88,.16],[.92,.158],
    [1.03,.105],[1.08,.09],[6.93,.067],[7,.11],[7.15,.11],[7.21,.07],
    [7.34,.053],[7.40,.094],[7.48,.09],[7.59,.005],
  ];
  for(let i=1;i<profile.length;i++){
    const [a,r0]=profile[i-1], [b,r1]=profile[i];
    pole.column(0,0,a,b,r0,r1,12,i===6||i===11?brass:iron,false);
  }
  for (const s of [-1,1]) {
    const x = s*1.18;
    let last = [0,6.79,0];
    for(let i=1;i<=8;i++){
      const t=i/8, next=[x*t,6.79+.39*Math.sin(Math.PI*t)-.02*t,0];
      pole.beam(last,next,.058,.055,iron);
      last=next;
    }
    pole.beam([0,6.52,0],[.65*s,7.16,0],.041,.042,iron);
    pole.column(x,0,6.63,6.86,.07,.05,8,iron);
    pole.column(x,0,6.48,6.64,.247,.067,10,iron);
    pole.column(x,0,6.45,6.49,.24,.24,10,brass);
    for(const [a,b,r0,r1] of [[6.01,6.1,.10,.19],[6.1,6.27,.19,.235],[6.27,6.46,.235,.20]])glass.column(x,0,a,b,r0,r1,10,[1,.96,.86]); // (an acorn globe)
    pole.column(x,0,5.94,6.05,.065,.164,10,iron);
    pole.column(x,0,5.84,5.95,.012,.056,8,brass);
    for(let j=0;j<4;j++){
      const a=j*Math.PI/2;
      const rib=(r,y)=>[x+r*Math.cos(a),y,r*Math.sin(a)];
      pole.beam(rib(.196,6.1),rib(.203,6.46),.016,.016,iron);
    }
  }
  if (!banner) {
    const frame=pole.geometry();frame.setAttribute('uv',new T.BufferAttribute(new Float32Array(frame.attributes.position.count*2).fill(.01),2));
    return {frame,lens:glass.geometry()};
  }
  // The banner hangs perpendicular to the sidewalk and faces traffic.
  for(const y of [3.05,5.35])pole.box(0,y,.57,.05,.04,1.22,0,iron);
  const count=pole.p.length/3;
  const a=[0,3.07,.17],b=[0,3.07,1.09],c=[0,5.35,1.09],d=[0,5.35,.17];
  pole.quad(a,b,c,d,[1,1,1]);pole.quad(b,a,d,c,[1,1,1]);
  const frame=pole.geometry(),uv=new Float32Array(frame.attributes.position.count*2).fill(.01);
  for(const i of [count,count+6])uv.set([.06,.04,.94,.04,.94,.96,.06,.04,.94,.96,.06,.96],2*i);
  frame.setAttribute('uv',new T.BufferAttribute(uv,2));
  return {frame,lens:glass.geometry()};
}

function bannerMap() {
  const canvas=document.createElement('canvas');
  canvas.width=256;canvas.height=640;
  const ctx=canvas.getContext('2d');
  ctx.fillStyle='#fff';ctx.fillRect(0,0,256,640);
  ctx.fillStyle='#164754';ctx.fillRect(12,20,232,600);
  ctx.fillStyle='#b3543e';ctx.fillRect(12,20,232,335);
  ctx.fillStyle='#efbe75';ctx.beginPath();ctx.arc(128,196,86,0,2*Math.PI);ctx.fill();
  ctx.fillStyle='#ffecc6';
  ctx.fillRect(90,185,76,170);ctx.fillRect(84,180,88,11);ctx.fillRect(98,136,60,44);
  ctx.beginPath();ctx.moveTo(83,137);ctx.lineTo(128,66);ctx.lineTo(173,137);ctx.fill();
  ctx.fillStyle='#17444d';ctx.beginPath();ctx.arc(128,247,30,0,2*Math.PI);ctx.fill();
  ctx.strokeStyle='#f8e8bf';ctx.lineWidth=5;ctx.beginPath();ctx.moveTo(128,224);
  ctx.lineTo(128,247);ctx.lineTo(145,252);ctx.stroke();
  for(let x=104;x<160;x+=19)ctx.fillRect(x,142,10,32);
  ctx.textAlign='center';ctx.fillStyle='#fff6db';ctx.font='bold 54px Georgia,serif';
  ctx.fillText('FERRY',128,435);ctx.font='bold 35px Georgia,serif';ctx.fillText('BUILDING',128,483);
  ctx.font='bold 18px Arial,sans-serif';ctx.fillText('SAN FRANCISCO',128,561);
  const map=new T.CanvasTexture(canvas);map.colorSpace=T.SRGBColorSpace;map.anisotropy=4;
  return map;
}

export function ferryLamps(points,batch,lightWash,{ banner = true, name = 'Ferry Building', passCull = null } = {}) {
  const {frame,lens}=ferryLampGeometry({ banner });
  const place=(o,p)=>{o.position.set(p.x,p.y,p.z);o.rotation.y=Math.PI/2-p.heading;};
  const pole=batch(points,frame,new T.MeshStandardMaterial({
    vertexColors:true,map:banner?bannerMap():null,roughness:.63,metalness:.18,
  }),place);
  const glass=new T.MeshStandardMaterial({vertexColors:true,emissive:0xffcf90,emissiveIntensity:0});
  const bulbs=batch(points,lens,glass,place);
  const pool=batch(points,new T.PlaneGeometry(1,1),lightWash,(o,p)=>{
    o.position.set(p.x,p.y+.012,p.z);o.rotation.x=-Math.PI/2;
    o.rotation.z=Math.PI/2-p.heading;o.scale.set(6.5,4.2,1);
  });
  pole.name=name+' twin pendants';bulbs.name=name+' lamp glass';
  pole.castShadow=true;
  // (some 70 lamps in one long row: draw only those in view)
  if(passCull)for(const mesh of [pole,bulbs,pool])cullInstances(mesh,passCull);
  return {...createFallingLamps(points,[pole,bulbs],[pool]),
    setWeather(id){glass.emissiveIntensity=id==='clear'?0:id==='fog'?.48:2.4;}};
}

// Round granite bollards at the tower crossing (https://youtu.be/v-zt_wuySss?t=550).
// Dimensions and spacing estimated from walking footage. Keep the opening
// beneath the clock and the route to both arcades clear.
export function crossingStones(ferry,ground) {
  const sites=[];
  for(const side of [-1,1])for(let i=0;i<8;i++){
    const [x,z]=ferry.toWorld(side*(5.6+i*2.65),-10.65);
    sites.push({kind:'bollard',id:'ferry-stone:'+side+':'+i,x,z,y:ground(x,z),r:.325});
  }
  return sites;
}

export function graniteBollards(points,batch) {
  const texture=new Uint8Array(256*256*4);
  let seed=71227;
  for(let i=0;i<texture.length;i+=4){
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    const grain=seed>>>24;
    const value=grain>218?215:grain<32?91:144+(grain>>2);
    texture.set([value,value-2,value-6,255],i);
  }
  const granite=new T.DataTexture(texture,256,256);
  granite.colorSpace=T.SRGBColorSpace;granite.generateMipmaps=true;
  granite.minFilter=T.LinearMipMapLinearFilter;granite.magFilter=T.LinearFilter;
  granite.needsUpdate=true;
  const sphere=new T.SphereGeometry(.325,20,14);
  const material=new T.MeshStandardMaterial({map:granite,roughness:.84});
  const stones=batch(points,sphere,material,(o,p,i)=>{
    o.position.set(p.x,p.y+.288,p.z);o.rotation.y=i*1.96;
  });
  stones.name='Ferry Building granite bollards';stones.castShadow=true;stones.receiveShadow=true;
}
