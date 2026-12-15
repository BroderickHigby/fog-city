// Pier 43 headhouse. Architectural survey and restoration description:
// https://www.sfport.com/files/2022-12/EmbarcaderoRegisterNominationSec7.pdf (section 7, p. 93).
import * as T from 'three';
import { roleAnisotropy } from '../look/texture-roles.mjs';
import {Builder,rgb} from '../marina-landmarks/geometry.js';
import {archPoint as point,archHalfWidth as half,boreRadius as radius,springY,archDepth,apronY} from './ferry-arch-site.mjs';

const colors={
  wall:'#e8e4d9',trim:'#f0eadc',recess:'#acaa9e',roof:'#9e9b93',underside:'#75756f',
  rail:'#875e47',iron:'#524f4a',wood:'#797166',end:'#615e53',plank:'#8d8174'
};
for(const key in colors)colors[key]=rgb(colors[key]);
const depth=archDepth/2;
const roofY=u=>17.07-2.19*Math.min(1,Math.abs(u)/7.18);

function block(b,u0,u1,y0,y1,d0,d1,c) {
  b.extrude([[u0,y0],[u1,y0],[u1,y1],[u0,y1]],(u,y,t)=>point(u,y,d0+(d1-d0)*t),c);
}
function band(b,path,bottom,top,front,back,color) {
  for(let i=1;i<path.length;i++){
    const [u,y]=path[i-1],[v,h]=path[i];
    b.extrude([[u,y+bottom],[v,h+bottom],[v,h+top],[u,y+top]],
      (x,j,t)=>point(x,j,front+(back-front)*t),color);
  }
}
function addArch(b,detail){
  const steps=detail?32:16;
  // The portal is a real void from the apron to the bay. Each profile slice
  // extends through the headhouse, including the shaded intrados.
  const us=[-half,-7.18,-radius];
  for(let i=1;i<steps;i++)us.push(-radius*Math.cos(i*Math.PI/steps));
  us.push(radius,7.18,half);
  const ceiling=u=>springY+Math.sqrt(Math.max(0,radius**2-u*u));
  for(let i=1;i<us.length;i++){
    const l=us[i-1],r=us[i],bore=l>=-radius&&r<=radius;
    const y=bore?ceiling(l):apronY,h=bore?ceiling(r):apronY;
    const profile=[[l,y],[r,h],[r,roofY(r)-.19],[l,roofY(l)-.19]];
    b.extrude(profile,(u,j,t)=>point(u,j,-depth+archDepth*t),colors.wall,
      {sideColor:k=>k===0?colors.underside:k===2?colors.roof:colors.wall});
  }
  block(b,-13.35,-half,apronY,6.62,-3.25,2.95,colors.wall);
  block(b,-13.54,-half+.1,6.48,6.75,-3.42,3.13,colors.trim);
  const ridge=[-half-.18,-7.18,0,7.18,half+.18].map(u=>[u,roofY(u)]);
  band(b,ridge,-.17,0,-depth-.07,depth+.07,colors.roof);
  // The flat cornice wraps around both narrow ends. The west engine house
  // has its own capped parapet, a set-back sash, and a small service door.
  for(const edge of [-1,1]){
    const u=edge*half;
    block(b,u-.20,u+.20,14.20,14.43,-depth-.47,depth+.47,colors.trim);
    if(detail){
      for(const d of [-depth,depth])for(let y=apronY+.07;y<12.61;y+=.66)
        block(b,u-.09,u+.09,y,Math.min(12.61,y+.61),d-.62,d+.62,colors.trim);
    }
  }
  if(detail){
    const end=-13.36;
    block(b,end-.10,end,2.08,5.63,.17,1.51,colors.trim);
    block(b,end-.12,end-.10,2.20,5.47,.30,1.38,colors.underside);
    block(b,end-.14,end-.11,3.83,3.91,.30,1.38,colors.trim);
    block(b,end-.14,end-.11,2.20,5.47,.81,.86,colors.trim);
    block(b,end-.07,end,apronY,3.76,-2.49,-1.18,colors.recess);
  }
  for(const side of [-1,1]){
    const d=depth*side;
    band(b,ridge,-.97,-.64,d+.20*side,d-.05*side,colors.recess);
    band(b,ridge,-.67,-.48,d+.47*side,d-.08*side,colors.trim);
    if(detail)band(b,ridge,-1.65,-1.53,d+.16*side,d-.04*side,colors.trim);
    // Stepped cove follows the full curved rim and continues down both jambs.
    const arcs=[[radius,radius+.30,.08,colors.recess],[radius+.30,radius+.52,.17,colors.trim]];
    for(const [inner,outer,lift,col] of arcs){
      for(let j=0;j<steps;j++){
        const a=j*Math.PI/steps,h=(j+1)*Math.PI/steps;
        const on=(r,t)=>[Math.cos(t)*r,springY+Math.sin(t)*r];
        b.extrude([on(inner,a),on(outer,a),on(outer,h),on(inner,h)],(u,y,t)=>point(u,y,d+side*(.006+lift*t)),col);
      }
      for(const direction of [-1,1]){
        const l=inner*direction,r=outer*direction;
        block(b,Math.min(l,r),Math.max(l,r),apronY,springY,Math.min(d,d+lift*side),Math.max(d,d+lift*side),col);
      }
    }
    if(detail){
      for(const end of [-1,1]){
        const u=end*(half-1.05);
        for(let y=apronY+.07;y<12.61;y+=.66)
          block(b,u-1.04,u+1.04,y,Math.min(y+.61,12.61),Math.min(d,d+.13*side),Math.max(d,d+.13*side),colors.trim);
      }
      for(let u=-half+.22;u<half;u+=.61)
        block(b,u-.08,u+.08,roofY(u)-1.13,roofY(u)-.93,Math.min(d,d+.22*side),Math.max(d,d+.22*side),colors.trim);
    }
  }
}
function railApron(b,detail){
  // The shore-side barrier protects the former rail ferry ramp. Two tracks run
  // the length of the apron in the 2025 8 cm orthophoto.
  const grade=d=>apronY+.13+(28.5-d)*.015;
  const shape=(u0,u1,d0,d1,h,t,col)=>{
    const profile=[[d0,grade(d0)+h],[d1,grade(d1)+h],[d1,grade(d1)+h+t],[d0,grade(d0)+h+t]];
    b.extrude(profile,(d,y,f)=>point(u0+(u1-u0)*f,y,d),col);
  };
  shape(-4.95,4.95,-depth-2.4,28.5,-.16,.16,colors.end);
  if(detail){
    for(let d=-depth-2;d<28.48;d+=.57)shape(-4.77,4.77,d,d+.33,.001,.075,colors.wood);
    for(const u of [-2.20,-.77,.77,2.20])shape(u-.053,u+.053,-depth-2.4,28.5,.077,.10,colors.rail);
  }else{
    for(const u of [-2.20,-.77,.77,2.20])shape(u-.065,u+.065,-depth-2.4,28.5,.02,.08,colors.rail);
  }
  for(const u of [-5.4,5.4]){
    shape(u-.11,u+.11,depth,28.55,.81,.14,colors.wood);
    for(let d=depth+.3;d<28.8;d+=detail?2.32:4.64)
      block(b,u-.09,u+.09,apronY,grade(d)+.82,d-.09,d+.09,colors.end);
  }
  for(const h of [.09,.97])block(b,-6.05,6.05,apronY+h,apronY+h+.105,28.4,28.56,colors.wood);
  for(const u of [-6,0,6])block(b,u-.075,u+.075,apronY,apronY+1.02,28.39,28.57,colors.end);
}
// Rusted wire between the apron rail and the public boardwalk. Mipmaps
// average the open diamonds when individual strands are below a pixel.
function apronFence(){
  const size=48,pixels=new Uint8Array(size*size*4);
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const a=Math.abs((x+y)%size-size/2),c=Math.abs((x-y+size)%size-size/2);
    const i=4*(y*size+x);
    pixels[i]=105;pixels[i+1]=91;pixels[i+2]=76;pixels[i+3]=Math.min(a,c)<1.55?190:0;
  }
  const texture=new T.DataTexture(pixels,size,size);
  texture.wrapS=texture.wrapT=T.RepeatWrapping;texture.colorSpace=T.SRGBColorSpace;
  texture.generateMipmaps=true;texture.minFilter=T.LinearMipmapLinearFilter;texture.magFilter=T.LinearFilter;texture.needsUpdate=true;
  const kits=new Builder(),uv=[];
  function panel(a,b,c,d,width,height){
    kits.quad(a,b,c,d,[1,1,1]);
    uv.push(0,0,width/.095,0,width/.095,height/.095,0,0,width/.095,height/.095,0,height/.095);
  }
  panel(point(-6,apronY+.19,28.47),point(6,apronY+.19,28.47),point(6,apronY+.97,28.47),point(-6,apronY+.97,28.47),12,.78);
  for(const u of [-5.4,5.4]){
    const a=depth,z=28.48,grade=d=>apronY+.13+(28.5-d)*.015;
    panel(point(u,grade(a)+.06,a),point(u,grade(z)+.06,z),point(u,grade(z)+.82,z),point(u,grade(a)+.82,a),z-a,.76);
  }
  const g=kits.geometry();g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  const mesh=new T.Mesh(g,new T.MeshStandardMaterial({map:texture,transparent:true,depthWrite:false,roughness:1,side:T.DoubleSide}));
  mesh.name='rail apron protective net';return mesh;
}
export function addFerryArch(scene,world){
  const group=new T.Group();group.name='pier-43-ferry-arch';
  const material=new T.MeshStandardMaterial({vertexColors:true,roughness:.93});
  const finish=material.clone();
  if(typeof document!=='undefined')new T.TextureLoader().load(new URL('./painted-timber.webp',import.meta.url).href,texture=>{
    texture.colorSpace=T.SRGBColorSpace;texture.wrapS=texture.wrapT=T.RepeatWrapping;
    texture.anisotropy=roleAnisotropy('facade',4);finish.map=texture;finish.needsUpdate=true;
  });
  const levels=[true,false].map(detail=>{
    const b=new Builder();addArch(b,detail);
    const architecture=b.p.length/3;railApron(b,detail);
    const geom=b.geometry(),pos=geom.attributes.position,norm=geom.attributes.normal,uv=[];
    for(let i=0;i<pos.count;i++){
      const dx=pos.getX(i)+1730.23,dz=pos.getZ(i)+1527.52;
      const along=.4526*dx-.8917*dz,cross=.8917*dx+.4526*dz;
      const end=Math.abs(norm.getX(i)*.4526-norm.getZ(i)*.8917)>.75;
      uv.push((end?cross:along)/5.2,Math.abs(norm.getY(i))>.75?cross/5.2:pos.getY(i)/3.05);
    }
    geom.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
    geom.addGroup(0,architecture,0);geom.addGroup(architecture,pos.count-architecture,1);
    const mesh=new T.Mesh(geom,[finish,material]);mesh.name=detail?'detailed':'distant';
    mesh.castShadow=mesh.receiveShadow=true;group.add(mesh);return mesh;
  });
  const net=apronFence();group.add(net);scene.add(group);levels[1].visible=false;
  function update(eye){
    const distance=Math.hypot(eye.x+1730.23,eye.y-8,eye.z+1527.52);
    const near=distance<(levels[0].visible?330:285);
    levels[0].visible=near;levels[1].visible=!near;
    net.visible=distance<220;
    if(net.visible)net.material.opacity=1-T.MathUtils.smoothstep(distance,125,220);
  }
  const source=world.tiles.find(tile=>tile.pier43Source)?.pier43Source;
  return {group,update,replacedBuildings:source?[source]:[]};
}
