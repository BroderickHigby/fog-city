import * as T from 'three';
import { roleAnisotropy } from '../look/texture-roles.mjs';
import { buildingRecordMap } from '../city/building-records.mjs';
import { Kit, rgb, triangulate } from '../marina-landmarks/geometry.js';
import { masonryTextures } from '../ballpark/materials.js';
import { RESTAURANT_SITES } from './sites.mjs';

const COLORS = Object.fromEntries(Object.entries({
  nero:0x202022, gold:0xb89249, ivory:0xe6d6b4, gray:0xaa9e8b, ochre:0xae7948, ash:0x7c7468,
  ink:0x282829, wall:0xb7ada0, darkWall:0x584a39, red:0x983e43, umber:0x683d27,
  oak:0xb78045, wood:0x8b603b, window:0xb6c5bd, brick:0xa35f43, shade:0x364157,
  bright:0xfbda9b, black:0x1b2223, copper:0x7b472f, leaf:0x38543a, lime:0x6f8758,
  rug:0x806645, blue:0x374448, cloud:0xc8c4b6,
}).map(([k,v])=>[k,rgb(v)]));
const c=COLORS;

function face(a,b,base,inside) {
  const dx=b[0]-a[0], dz=b[1]-a[1], width=Math.hypot(dx,dz), ux=dx/width,uz=dz/width;
  const sign=(inside[0]-a[0])*(-uz)+(inside[1]-a[1])*ux>0?-1:1;
  const nx=-uz*sign,nz=ux*sign;
  return {width,normal:[nx,0,nz],point:(u,y,d=0)=>[a[0]+u*ux+d*nx,base+y,a[1]+u*uz+d*nz]};
}
function panel(batch,f,l,r,b,t,d,color){
  if(r<=l||t<=b)return;
  batch.quadFacing(f.point(l,b,d),f.point(r,b,d),f.point(r,t,d),f.point(l,t,d),color,f.normal);
}
function block(batch,f,l,r,b,t,d0,d1,color){
  const ring=[f.point(l,0,d0),f.point(r,0,d0),f.point(r,0,d1),f.point(l,0,d1)].map(([x,,z])=>[x,z]);
  batch.prism(ring,f.point(0,b)[1],f.point(0,t)[1],color,{bottom:true});
}
function stroke(batch,f,pts,r,color){ for(let i=1;i<pts.length;i++)batch.rod(f.point(...pts[i-1]),f.point(...pts[i]),r,color,6); }
function sign(group,ctx,f,l,r,b,t,d,art){
  const canvas=document.createElement('canvas');canvas.width=art.w??512;canvas.height=art.h??256;
  const g=canvas.getContext('2d');art.paint(g,canvas.width,canvas.height);
  const tex=new T.CanvasTexture(canvas);tex.colorSpace=T.SRGBColorSpace;tex.anisotropy=roleAnisotropy('sign',4);ctx.textures.push(tex);
  const m=new T.MeshStandardMaterial({map:tex,emissiveMap:tex,emissive:0xffffff,emissiveIntensity:art.lit?.2:.02,roughness:.65,side:T.DoubleSide,transparent:!art.back,alphaTest:art.back?0:.18});
  ctx.signs.push([m,Boolean(art.lit)]);
  // Keep the texture legible from the sidewalk regardless of its edge winding.
  const mirrored=(f.point(1,0)[0]-f.point(0,0)[0])*f.normal[2]-(f.point(1,0)[2]-f.point(0,0)[2])*f.normal[0]<0;
  const a=mirrored?r:l,z=mirrored?l:r;
  const verts=[f.point(a,b,d),f.point(z,b,d),f.point(z,t,d),f.point(a,t,d)];
  const geo=new T.BufferGeometry();geo.setAttribute('position',new T.Float32BufferAttribute(verts.flat(),3));geo.setAttribute('uv',new T.Float32BufferAttribute([0,0,1,0,1,1,0,1],2));
  geo.setIndex([0,1,2,0,2,3]);geo.computeVertexNormals();
  group.add(new T.Mesh(geo,m));
}
function textArt(text,opts={}){
  return {w:opts.w??512,h:opts.h??128,lit:opts.lit,back:opts.bg,paint(g,w,h){
    if(opts.bg){g.fillStyle=opts.bg;g.fillRect(0,0,w,h);}g.fillStyle=opts.fg??'#f6e4b6';g.textAlign='center';g.textBaseline='middle';
    if(opts.vertical){const letters=[...text];g.font='36px Georgia';letters.forEach((s,i)=>g.fillText(s,w/2,(i+.5)*h/letters.length));}
    else{g.font=(opts.italic?'italic ':'')+(opts.weight??'500')+' '+Math.round(h*(opts.size??.76))+'px '+(opts.font??'Georgia');g.fillText(text,w/2,h*.53,w*.94);}
  }};
}
function roundJoes(g,w,h){
  g.fillStyle='#b98721';g.beginPath();g.arc(w/2,h/2,w*.46,0,Math.PI*2);g.fill();g.lineWidth=8;g.strokeStyle='#8c611d';g.stroke();
  g.textAlign='center';g.fillStyle='#211e12';g.font='bold 64px Georgia';g.fillText('Little',w*.5,h*.37);
  g.font='bold 29px Arial';g.fillText('O R I G I N A L',w*.50,h*.456);
  g.fillStyle='#fff2a3';g.shadowColor='#ffe300';g.shadowBlur=10;g.font='italic 113px Georgia';g.fillText('Joe’s',w*.48,h*.72,w*.86);
}
function interior(kit,f,l,r,theme){
  const depth=-1.83, furnishing=kit.b.interiors;
  panel(furnishing,f,l,r,.21,3.45,depth,theme==='joe'?c.ivory:c.darkWall);
  block(furnishing,f,l,r,.08,.16,-1.9,-.05,theme==='joe'?c.cloud:c.wood);
  block(furnishing,f,l,r,3.12,3.2,-1.9,-.05,c.darkWall);
  for(let u=l+.55;u<r-.25;u+=1.12){
    const back=theme==='joe'?c.red:c.oak;
    panel(furnishing,f,u-.45,u+.45,1.23,2.63,-1.79,back);
    panel(kit.metal,f,u-.46,u+.46,1.84,1.88,-1.70,c.gold);
    for(let i=0;i<3;i++){
      const p=f.point(u-.28+.24*i,1.88,-1.69);kit.glass.cylinder(p[0],p[1],p[2],.055,.16+(i%2)*.07,i%2?c.leaf:c.wood,6);
    }
    block(furnishing,f,u-.33,u+.33,.58,.74,-.95,-.48,back);
  }
  block(furnishing,f,l+.08,r-.08,.82,1.0,-1.56,-1.04,theme==='joe'?c.ivory:c.oak);
  block(furnishing,f,l+.08,r-.08,.26,.83,-1.53,-1.15,theme==='joe'?c.umber:c.wood);
  for(let u=l+.6;u<r-.24;u+=2.7){
    const p=f.point(u,2.67,-.83);kit.b.lamp.ball(...p,.095,c.bright,1,1);
    stroke(kit.metal,f,[[u,2.74,-.83],[u,3.13,-.83]],.012,c.black);
  }
}
function window(kit,f,l,r,b,t,frame,{door=false,mullions=1}={}){
  const surround=.075;
  block(kit.matte,f,l,l+surround,b,t,-.48,.015,frame);
  block(kit.matte,f,r-surround,r,b,t,-.48,.015,frame);
  block(kit.matte,f,l+surround,r-surround,t-.09,t,-.45,.015,frame);
  block(kit.matte,f,l,r,b,b+.06,-.42,.02,frame);
  panel(kit.glass,f,l+surround,r-surround,b+.07,t-.08,-.24,c.window);
  for(let i=1;i<=mullions;i++){const u=l+(r-l)*i/(mullions+1);block(kit.metal,f,u-.024,u+.024,b+.07,t-.09,-.255,-.19,frame);}
  block(kit.metal,f,l+.07,r-.07,t-.65,t-.6,-.23,-.18,frame);
  if(door){
    const u=r-.20;stroke(kit.metal,f,[[u,.90,-.13],[u,1.28,-.13]],.023,c.gold);
    panel(kit.matte,f,l+.08,r-.08,b+.08,b+.35,-.20,frame);
  }
}
function planter(kit,f,u,d,w=.65){
  block(kit.metal,f,u-w/2,u+w/2,0,.50,d-w/2,d+w/2,c.copper);
  for(let i=0;i<5;i++){
    const a=2.4*i;const p=f.point(u+.19*Math.cos(a),.56+.07*(i%3),d+.12*Math.sin(a));
    kit.matte.ball(...p,.20,i%2?c.leaf:c.lime,1.42,1);
  }
}
function marinaMarket(kit,group,ctx,f,left) {
  const right=f.width,span=right-left,door=left+span*.44;
  block(kit.matte,f,left,right,3.35,6.77,-.26,.035,c.ash);
  block(kit.matte,f,left,right,5.92,6.05,-.02,.16,c.ivory);
  block(kit.matte,f,left,right,6.54,6.77,-.08,.20,c.wall);
  panel(kit.b.interiors,f,left,right,.06,3.38,-1.68,c.cloud);
  block(kit.b.interiors,f,left,right,.05,.17,-1.72,-.10,c.ash);
  const goods=[0xb76b43,0xd8c796,0x73876a,0xaa8353,0x8e4940];
  for(let row=0;row<3;row++){
    const y=.76+row*.64;
    for(let u=left+.35,i=0;u<right-.3;u+=.29,i++){
      if(Math.abs(u-door)<1.15)continue;
      const height=.23+.12*Math.abs(Math.sin(i*1.7+row));
      panel(kit.b.interiors,f,u,u+.22,y,y+height,-1.53,rgb(goods[(i*7+row*3)%goods.length]));
      panel(kit.b.interiors,f,u+.02,u+.20,y+.09,y+.12,-1.52,c.ivory);
    }
    for(const [a,b] of [[left,door-1.14],[door+1.14,right]])block(kit.b.interiors,f,a,b,y-.09,y,-1.63,-1.2,c.wall);
  }
  for(const [a,b,isDoor] of [[left,door-.92,false],[door-.92,door+.92,true],[door+.92,right,false]]){
    window(kit,f,a+.09,b-.09,isDoor?.03:.28,3.32,c.cloud,{door:isDoor,mullions:isDoor?1:4});
  }
  kit.matte.quadFacing(f.point(left,3.93,.05),f.point(right,3.93,.05),
    f.point(right,3.16,1.62),f.point(left,3.16,1.62),c.ink,[0,1,0]);
  block(kit.matte,f,left,right,2.93,3.16,1.55,1.64,c.ink);
  for(let u=left+.78;u<right-.55;u+=1.02){
    if(Math.abs(u-door)<1.48)continue;
    block(kit.matte,f,u-.47,u+.47,.20,.71,.37,1.28,c.wood);
    for(let nx=0;nx<4;nx++)for(let nz=0;nz<3;nz++){
      const p=f.point(u-.32+nx*.21,.71+.05*(nz%2),.54+.22*nz);
      const fruit=[0xc95336,0xd69d38,0x759347,0x527642][Math.floor((u-left)*1.63)%4];
      kit.matte.ball(...p,.13,rgb(fruit),.89,1);
    }
  }
  const a=f.point(door,0,.30),b=f.point(door,0,1.67);
  const blade=face([a[0],a[2]],[b[0],b[2]],a[1],[f.point(0,0)[0],f.point(0,0)[2]]);
  block(kit.metal,blade,0,blade.width,3.66,5.63,-.067,.067,c.nero);
  const art={w:288,h:448,back:true,paint(g,w,h){
    g.fillStyle='#182024';g.fillRect(0,0,w,h);g.strokeStyle='#ada697';g.lineWidth=8;g.strokeRect(5,5,w-10,h-10);
    g.fillStyle='#efdaa0';g.textAlign='center';g.font='bold 36px Georgia';g.fillText('M A R I N A',w/2,74,w*.92);
    g.fillStyle='#965140';g.beginPath();g.arc(w/2,h*.40,40,0,2*Math.PI);g.fill();g.strokeStyle='#cba34b';g.lineWidth=5;g.stroke();
    g.fillStyle='#efdaa0';g.font='bold 38px Georgia';g.fillText('M',w/2,h*.43);
    g.font='bold 31px Arial';g.fillText('SUPERMARKET',w/2,h*.65,w*.90);
    for(let i=0;i<13;i++){g.fillStyle=['#dba238','#c45144','#8d9c58','#97718b'][i%4];g.beginPath();g.ellipse(35+i*18,h*.83+11*Math.sin(i*.8),11,17,i*.52,0,Math.PI*2);g.fill();}
  }};
  for(const d of [-.073,.073])sign(group,ctx,d>0?blade:{...blade,normal:blade.normal.map(x=>-x)},0,blade.width,3.66,5.63,d,art);
}
function mamanoko(kit,group,ctx,f,left,right){
  const span=right-left,door=left+span*.52;
  block(kit.matte,f,left,right,0,6.77,-.19,.02,c.ash);
  for(const [a,b] of [[left+.15,door-1.52],[door+1.21,right-.12]]){
    panel(kit.matte,f,a,b,.33,3.14,.045,c.blue);
    for(let u=a+.85;u<b;u+=.92)block(kit.metal,f,u-.035,u+.035,.31,3.20,.045,.11,c.nero);
  }
  block(kit.matte,f,door-.90,door+.90,0,3.18,.025,.09,c.nero);
  for(const sign of [-1,1]){
    const mid=door+sign*.43;
    block(kit.matte,f,mid-.395,mid+.395,.07,2.37,.09,.12,c.darkWall);
    for(const side of [-1,1]){
      const u=mid+side*.174;
      panel(kit.matte,f,u-.147,u+.147,.46,2.24,.13,c.oak);
      for(let j=0;j<23;j++)panel(kit.matte,f,u-.147,u+.147,.48+j*.074,.50+j*.074,.135,c.darkWall);
    }
    const handle=door+sign*.09;
    stroke(kit.metal,f,[[handle,.80,.14],[handle,1.18,.14]],.022,c.gold);
    const lamp=f.point(door+sign*1.04,2.70,.24);
    kit.metal.cylinder(lamp[0],lamp[1]-.16,lamp[2],.095,.39,c.nero,8);
    kit.b.lamp.cylinder(lamp[0],lamp[1]-.10,lamp[2],.099,.24,c.bright,8);
  }
  sign(group,ctx,f,door-1.48,door-1.18,.66,2.66,.055,textArt('mamanoko',{w:90,h:460,vertical:true,fg:'#373632'}));
}
// The round sign is a can: two painted faces 0.17 m apart, closed by a gilded band round the rim
// (in the metal batch, so no extra draw). Centre and radius in the blade frame match roundJoes's disc.
export const JOES_SIGN=Object.freeze({u:.25,y:4.65,radius:.75,half:.085,segments:40});
export function signBand(batch,f,{u,y,radius,half,segments},color){
  const at=(a,d)=>f.point(u+radius*Math.cos(a),y+radius*Math.sin(a),d);
  for(let i=0;i<segments;i++){
    const a0=2*Math.PI*i/segments,a1=2*Math.PI*(i+1)/segments,mid=(a0+a1)/2;
    const o=f.point(u,y,0),p=at(mid,0),out=[p[0]-o[0],p[1]-o[1],p[2]-o[2]];
    batch.quadFacing(at(a0,-half),at(a1,-half),at(a1,half),at(a0,half),color,out);
  }
}
function joes(kit,group,ctx,f,side=false){
  const end=Math.min(side?10.35:14.6,f.width);
  const bottom=.40,top=3.63,roof=6.77;
  interior(kit,f,0,end,'joe');
  block(kit.matte,f,0,end,0,bottom,-.18,.04,c.nero);
  // The pilasters divide two wide picture windows and the corner vestibule.
  const doorWidth=1.8, breaks=side?[0,doorWidth,6.12,end]:[0,doorWidth,7.32,13.2,end];
  for(let i=0;i<breaks.length-1;i++){
    const l=breaks[i],r=breaks[i+1];window(kit,f,l+.11,r-.12,i===0?.14:bottom,top,c.nero,{door:i===0,mullions:i===0?0:3});
    block(kit.metal,f,l,l+.115,.08,roof,-.1,.11,c.gold);
    if(i>0){
      block(kit.metal,f,l+.08,r-.09,3.08,3.5,.03,.22,c.nero);
      planter(kit,f,l+.28,.46,.46);
    }
  }
  block(kit.matte,f,0,end,top,roof,-.33,.025,c.nero);
  block(kit.metal,f,0,end,4.78,4.86,.045,.11,c.gold);
  const n=Math.round(end/1.18),pitch=end/n;
  for(let k=0;k<n;k++){
    const mid=(k+.5)*pitch;
    block(kit.metal,f,k*pitch,k*pitch+.039,3.68,roof+.04,.04,.1,c.gold);
    for(const sideSign of [-1,1]){
      const x=t=>mid+t*pitch*sideSign;
      stroke(kit.metal,f,[[x(.01),5.15,.09],[x(.12),5.5,.09],[x(.30),5.89,.09],[x(.42),6.30,.09],[x(.38),6.55,.09],[x(.28),6.57,.09],[x(.18),6.36,.09],[x(.02),5.17,.09]],.030,c.gold);
      stroke(kit.metal,f,[[x(.04),5.20,.09],[x(.12),5.93,.09],[x(.16),6.5,.09],[x(.09),6.63,.09],[x(0),6.5,.09],[x(0),5.21,.09]],.024,c.gold);
    }
    kit.matte.triFacing(f.point(mid-.45*pitch,roof,.03),f.point(mid+.45*pitch,roof,.03),f.point(mid,roof+.16,.03),c.nero,f.normal);
  }
  if(!side){
    // A thick circular projecting sign faces traffic along Chestnut.
    const back=f.point(.20,4.63,.49),center=f.point(.20,4.63,1.13);
    stroke(kit.metal,f,[[.20,4.63,.03],[.20,4.63,1.16]],.061,c.nero);
    const blade=face([center[0],center[2]],[back[0],back[2]],f.point(0,0)[1],[f.point(4,0)[0],f.point(4,0)[2]]);
    for(const off of [-.085,.085])sign(group,ctx,off>0?blade:{...blade,normal:blade.normal.map(x=>-x)},-.55,1.05,3.85,5.45,off,{w:320,h:320,lit:true,paint:roundJoes});
    signBand(kit.metal,blade,JOES_SIGN,c.gold);
  }
  const next=side?f.width:Math.min(f.width,21.55);
  if(!side){
    if(next-end>3)mamanoko(kit,group,ctx,f,end,next);
    if(f.width-next>3)marinaMarket(kit,group,ctx,f,next);
    return;
  }
  if(end<next){
    block(kit.matte,f,end,next,.05,roof,-.18,.015,side?c.ash:c.gray);
    for(let l=end+.38;l<next-1.25;l+=3){
      const r=Math.min(l+2.68,next-.15);
      panel(kit.matte,f,l,r,.50,3.03,.03,c.blue);
      block(kit.metal,f,l,r,2.56,2.62,.04,.13,c.black);
      block(kit.metal,f,(l+r)/2-.04,(l+r)/2+.04,.5,3,.06,.13,c.black);
    }
  }
}
function cafeTable(kit,f,u,d){
  const p=f.point(u,0,d);
  kit.metal.cylinder(p[0],p[1]+.69,p[2],.33,.045,c.ash,12);
  kit.metal.cylinder(p[0],p[1],p[2],.035,.7,c.black,6);
  kit.metal.cylinder(p[0],p[1],p[2],.21,.024,c.black,8);
  for(const side of [-1,1]){
    const p=f.point(u+side*.49,.39,d);kit.matte.cylinder(p[0],p[1],p[2],.20,.055,c.wood,8);
    stroke(kit.metal,f,[[u+side*.60,.03,d-.12],[u+side*.63,.78,d-.12],[u+side*.63,.78,d+.12],[u+side*.60,.03,d+.12]],.016,c.black);
    stroke(kit.metal,f,[[u+side*.38,.04,d-.12],[u+side*.42,.39,d-.12]],.015,c.black);
  }
}
function darling(kit,group,ctx,f){
  const w=f.width,roof=5.62,span=w/3;
  interior(kit,f,0,w,'darling');
  block(kit.matte,f,0,w,0,.32,-.16,.02,c.ash);
  for(let i=0;i<3;i++){
    const l=i*span,r=l+span;
    window(kit,f,l+.18,r-.16,i===1?.06:.34,2.9,c.wood,{door:i===1,mullions:0});
    block(kit.matte,f,l,l+.17,0,3.31,-.15,.15,c.oak);
    block(kit.matte,f,l,l+.21,0,.61,-.13,.18,c.ash);
  }
  block(kit.matte,f,w-.14,w,0,3.31,-.15,.15,c.oak);
  block(kit.matte,f,0,w,2.9,3.48,-.11,.165,c.oak);
  // Knots and grain break up the restored timber lintel across all three bays.
  let seed=2263;const noise=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
  for(let k=0;k<185;k++){
    const u=noise()*w,y=2.94+noise()*.48;stroke(kit.matte,f,[[u,y,.172],[Math.min(w,u+.025+.18*noise()),y+.013*(noise()-.5),.172]],.008,c.wood);
  }
  const knots=[[.55,3.14],[2.5,3.30],[3.4,3.15],[5.7,3.34],[6.8,3.19]];
  for(const [u,y] of knots){const p=f.point(u,y,.178);kit.matte.ball(...p,.055,c.umber,.55,1);}
  const crest=[0,.7,1.85,2.7,3.5,4.25,5.2,6.25,w].map((x,i)=>[x, [roof+.37,roof+.16,roof-.10,roof-.02,roof+.18,roof-.02,roof-.1,roof+.05,roof+.35][i]]);
  for(let i=1;i<crest.length;i++){
    const [l,yl]=crest[i-1],[r,yr]=crest[i];
    kit.matte.quadFacing(f.point(l,3.48,.02),f.point(r,3.48,.02),f.point(r,yr,.02),f.point(l,yl,.02),c.wall,f.normal);
    stroke(kit.matte,f,[[l,yl-.035,.055],[r,yr-.035,.055]],.064,c.ash);
  }
  block(kit.matte,f,0,w,4.90,5.03,.05,.50,c.gray);
  for(let u=.06;u<w;u+=.22){const p=f.point(u,5.04,.50);kit.matte.cylinder(p[0],p[1],p[2],.057,.045,c.ink,6);}
  for(const u of [.25,w*.50,w-.25])stroke(kit.matte,f,[[u,4.04,.10],[u,4.62,.28],[u,4.91,.46]],.15,c.gray);
  sign(group,ctx,f,w*.05,w*.41,3.58,4.33,.065,textArt('Bar Darling',{fg:'#233527',italic:true,size:.57}));
  planter(kit,f,.49,.55,.64);planter(kit,f,w-.46,.51,.62);
  cafeTable(kit,f,1.42,.70);cafeTable(kit,f,w-1.57,.73);
}
function ristobar(kit,group,ctx,f,side,h){
  const w=f.width, width=side?4.4:4.55,count=Math.round(w/width),step=w/count;
  interior(kit,f,0,w,'risto');
  block(kit.b.brick,f,0,w,4.12,h,-.17,.03,rgb(0xffe5ce));
  // The apartments' pale faceted bays rise out of the restaurant cornice.
  for(let j=0;j<count;j++) {
    const l=j*step+.15,r=(j+1)*step-.16,mid=(l+r)/2;
    const bay=j%2===0;
    if(bay){
      const bayRing=[[l+.29,.03],[r-.29,.03],[r-.65,.64],[l+.65,.64]].map(([u,d])=>{const p=f.point(u,0,d);return[p[0],p[2]];});
      kit.matte.prism(bayRing,f.point(0,4.74)[1],f.point(0,h-.35)[1],c.ivory,{bottom:true});
      for(let y=4.92;y<h-.36;y+=2.70)block(kit.matte,f,l+.52,r-.52,y,y+.10,.61,.72,c.ivory);
    }
    const front=bay?.66:.065;
    for(let level=5.12;level<h-1.38;level+=2.70){
      for(let i=0;i<2;i++){
        const x=mid+(i-.5)*.97;
        panel(kit.matte,f,x-.42,x+.42,level,level+1.65,front,c.blue);
        block(kit.matte,f,x-.46,x+.46,level-.08,level+.02,front-.025,front+.065,c.ivory);
        block(kit.metal,f,x-.41,x+.41,level+1.03,level+1.07,front,front+.044,c.ivory);
      }
    }
    window(kit,f,l,r,.16,3.4,c.ink,{door:j===0,mullions:1});
    block(kit.matte,f,l-.08,l+.09,.0,4.52,-.14,.11,c.ink);
    // Narrow half-elliptical fanlights sit immediately below the high fascia.
    const profile=[];
    for(let i=0;i<=13;i++){const a=i*Math.PI/13;profile.push(f.point(mid+Math.cos(a)*(r-l)*.39,3.56+Math.sin(a)*.46,.035));}
    kit.matte.polygonFacing(profile,c.window,f.normal);
    for(let i=1;i<profile.length;i++)kit.metal.rod(profile[i-1],profile[i],.045,c.ink,6);
    if(!side && (j===1 || j===count-2))cafeTable(kit,f,mid,1.32);
  }
  block(kit.matte,f,0,w,h-.21,h,.03,.26,c.ivory);
  const awning=side?1.24:1.46;
  kit.matte.quadFacing(f.point(0,3.50,.08),f.point(w,3.50,.08),f.point(w,2.98,awning),f.point(0,2.98,awning),c.shade,[0,1,0]);
  block(kit.matte,f,0,w,2.82,3.0,awning-.045,awning,c.shade);
  block(kit.matte,f,0,w,4.03,4.66,-.04,.15,c.shade);
  block(kit.metal,f,0,w,4.05,4.10,.15,.21,c.gold);
  block(kit.matte,f,0,w,4.63,4.72,.09,.24,c.ivory);
  sign(group,ctx,f,w*.28,w*.72,4.10,4.62,.157,textArt('R I S T O B A R',{fg:'#dbc88c',size:.72}));
  if(!side){
    for(const u of [w*.15,w*.83]){
      for(let x=u-.8;x<=u+.8;x+=.20){
        stroke(kit.metal,f,[[x,4.23,.17],[x+.09,4.37,.17],[x,4.51,.17],[x-.09,4.37,.17],[x,4.23,.17]],.013,c.gold);
      }
    }
    const q=f.point(w-.40,0,.15),t=f.point(w-.40,0,.67);
    const cut=face([q[0],q[2]],[t[0],t[2]],q[1],[f.point(2,0)[0],f.point(2,0)[2]]);
    block(kit.matte,cut,0,.66,3.30,5.63,-.06,.06,c.shade);
    const label=textArt('RISTOBAR',{w:100,h:460,vertical:true,fg:'#eee5c8'});
    for(const d of [-.067,.067])sign(group,ctx,d>0?cut:{...cut,normal:cut.normal.map(x=>-x)},.08,.58,3.4,5.55,d,label);
    planter(kit,f,w-.33,.60,.54);planter(kit,f,.39,.63,.54);
  }
}
function colorMaterials(textures){
  const standard=(color,params={})=>new T.MeshStandardMaterial({color,vertexColors:true,...params});
  const interiors=standard(0xffffff,{roughness:.72,emissive:0xffffff,emissiveIntensity:.26});
  interiors.onBeforeCompile=shader=>{
    shader.fragmentShader=shader.fragmentShader.replace('#include <emissivemap_fragment>','#include <emissivemap_fragment>\n totalEmissiveRadiance *= vColor.rgb;');
  };
  return {interiors,brick:standard(0xffffff,{map:textures[0],normalMap:textures[1],normalScale:new T.Vector2(.48,.48),roughness:.92}),matte:standard(0xffffff,{roughness:.86}),metal:standard(0xffffff,{roughness:.43,metalness:.30}),
    glass:standard(0xd3dcd6,{transparent:true,opacity:.24,depthWrite:false,roughness:.16,metalness:.16}),
    lamp:standard(0xffffff,{emissive:0xffc281,emissiveIntensity:.43})};
}
// How far each weather is into the evening: 0 keeps the day values, 1 the night values. At dusk (the
// owner's favourite time) the lit signs, lamps and dining rooms are on while daylight still holds the
// street; they used to stay at their noon values until blue hour.
export const EVENING=Object.freeze({clear:0,morning:0,fog:.3,dusk:.72,'blue-hour':1,night:1});
export function restaurantGlow(id){
  const t=EVENING[id]??0,mix=(day,night)=>day+(night-day)*t;
  return {litSign:mix(.28,1),sign:mix(.055,.25),lamp:mix(.45,1.6),interiors:mix(.26,.9)};
}
export function createMarinaRestaurants(scene,world,{quality='high'}={}){
  const records=buildingRecordMap(world.tiles, RESTAURANT_SITES.flatMap(s => [s.building, s.building+'-tower']));
  const root=new T.Group(),ctx={textures:masonryTextures(),signs:[]},materials=colorMaterials(ctx.textures), sites=[];
  const replacedIds=[]; root.name='Chestnut Street restaurants';scene.add(root);
  for(const spec of RESTAURANT_SITES){
    const b=records.get(spec.building);if(!b)continue;
    const ring=b.footprint,base=b.baseY, h=b.topY-base;
    const center=[0,0];for(const [x,z] of ring){center[0]+=x/ring.length;center[1]+=z/ring.length;}
    const group=new T.Group(),kit=new Kit(materials);group.name=spec.name;root.add(group);
    const facing=([i,j])=>face(ring[i],ring[j],base,center);
    const f=facing(spec.front), side=spec.side?facing(spec.side):null;
    const isJoe=spec.id==='little-original-joes',isRisto=spec.id==='ristobar',height=isJoe?6.77:isRisto?h:5.55;
    // Each photographed street face gets an open floor-to-glazing volume. Preserve the
    // surveyed ring on the roof and every remaining side including back and party walls.
    const edges=new Set();const omit=(i,j)=>edges.add(Math.min(i,j)+','+Math.max(i,j));
    if(isRisto){for(let i=16;i!==9;i=(i+1)%ring.length)omit(i,(i+1)%ring.length);}
    else omit(...spec.front);
    if(spec.side)omit(...spec.side);
    for(let i=0;i<ring.length;i++){
      const j=(i+1)%ring.length;if(edges.has(Math.min(i,j)+','+Math.max(i,j)))continue;
      const other=facing([i,j]);panel(kit.matte,other,0,other.width,0,height,0,isJoe?c.ash:isRisto?c.brick:c.wall);
    }
    for(const tri of triangulate(ring))kit.matte.triFacing(...tri.map(([x,z])=>[x,base+height,z]),c.gray,[0,1,0]);
    if(isJoe){joes(kit,group,ctx,f);joes(kit,group,ctx,side,true);}
    else if(isRisto){ristobar(kit,group,ctx,f,false,height);ristobar(kit,group,ctx,side,true,height);}
    else darling(kit,group,ctx,f);
    const tris=kit.build(group,spec.name,{shadows:quality!=='low'});
    const masonry=group.children.find(o=>o.material===materials.brick);
    if(masonry){
      const geo=masonry.geometry,p=geo.getAttribute('position'),n=geo.getAttribute('normal'),uv=[];
      for(let i=0;i<p.count;i++)uv.push(p.getX(i)*n.getZ(i)-p.getZ(i)*n.getX(i),p.getY(i));
      geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
    }
    replacedIds.push(spec.building);
    if(records.has(spec.building+'-tower'))replacedIds.push(spec.building+'-tower');
    sites.push({id:spec.id,group,center,tris});
  }
  return {replacedIds,update(p){for(const s of sites)s.group.visible=Math.hypot(s.center[0]-p.x,s.center[1]-p.z)<2000;},
    setWeather(id){const glow=restaurantGlow(id);for(const [m,bright] of ctx.signs)m.emissiveIntensity=bright?glow.litSign:glow.sign;materials.lamp.emissiveIntensity=glow.lamp;materials.interiors.emissiveIntensity=glow.interiors;},
    info(){return {sites:sites.map(s=>s.id),triangles:sites.reduce((sum,s)=>sum+s.tris,0),meshes:root.children.reduce((sum,g)=>sum+g.children.length,0)};},
    dispose(){root.traverse(o=>o.geometry?.dispose());root.removeFromParent();for(const m of Object.values(materials))m.dispose();for(const [m] of ctx.signs)m.dispose();for(const t of ctx.textures)t.dispose();}};
}
