// Beds and stair in metres from the registered NAIP crop. The source aerial
// records the bed outlines; the bands alternate as in the park's summer displays.
import * as T from 'three';

const world = (px, py) => [-5970 + px / 4, 2470 + py / 4];
const colors = [0xcc5b38,0xf0b442,0xf1e3b6,0x853955,0xdc8158,0xb34551];
const beds = [];
const rect = (x,y,w,h,pattern) => beds.push({x,y,w,h,pattern});
for (const [x,y] of [[340,519],[413,513],[509,505],[591,497],[348,619],[426,613],[525,602],[603,595]]) rect(x,y,26,12,'strip');
for (const [x,y] of [[388,551],[389,574],[551,536],[552,559]]) rect(x,y,92,12,'stripe');
for (const [x,y] of [[299,523],[378,516],[551,496],[630,488],[312,624],[389,615],[562,596],[642,587]]) rect(x,y,14,14,'circle');
for (const [x,y] of [[295,573],[646,536]]) rect(x,y,33,33,'ring');
rect(472,572,15,139,'median');
rect(328,445,22,39,'frame');rect(581,415,21,39,'frame');

export function createValleyGardens(ground) {
  const group = new T.Group();
  group.name='Conservatory Valley summer planting';
  let state=47;
  function random(){state=(state*1664525+1013904223)>>>0;return state/4294967296;}
  const foliage=[], blooms=[];
  const slope=-.093, cos=Math.cos(slope), sin=Math.sin(slope);
  // Each color is another flower with its own height, and no two plants are equally tall: at eye level a bed
  // of one height reads as a carpet.
  function plant(x,z,y,color,size) {
    const tall=(.78+(.16*colors.indexOf(color))%.6)*(.75+.5*random());
    foliage.push([x,y+.12*tall,z,size*.35,.24*tall,size*.33,0x42562b]);
    blooms.push([x,y+.33*tall,z,size*.28,.15*tall,size*.25,color]);
  }
  for (const [i,b] of beds.entries()) {
    const gap=1.3;
    for(let v=-b.h/2;v<b.h/2;v+=gap)for(let u=-b.w/2;u<b.w/2;u+=gap) {
      const nx=(u+gap*.5)/(b.w/2), ny=(v+gap*.5)/(b.h/2), radius=Math.hypot(nx,ny);
      if ((b.pattern==='circle'||b.pattern==='ring') && (radius>1 || b.pattern==='ring'&&radius<.58)) continue;
      const du=u+gap*(.2+.6*random()), dv=v+gap*(.2+.6*random());
      const [x,z]=world(b.x+cos*du-sin*dv,b.y+sin*du+cos*dv);
      let c=(i+Math.floor((ny+1)*1.5))%colors.length;
      if(b.pattern==='frame') c=Math.max(Math.abs(nx),Math.abs(ny))>.70?1:3;
      if(b.pattern==='median') c=ny>.05?0:3;
      if(b.pattern==='circle') c=1;
      plant(x,z,ground(x,z),colors[c],.72+random()*.24);
    }
  }
  // The Dahlia Dell is the teardrop bed inside Conservatory Drive East.
  for(let py=313;py<354;py+=3.2)for(let px=730;px<854;px+=3.2){
    const u=(px-730)/124, half=21*Math.sin(Math.PI*Math.sqrt(u))**.8;
    if(Math.abs(py-(334-u*10))>=half)continue;
    const [x,z]=world(px+random(),py+random());const y=ground(x,z);
    foliage.push([x,y+.38,z,.42,.62,.42,0x425933]);blooms.push([x,y+.7,z,.29,.15,.28,colors[Math.floor(px/13)%6]]);
  }
  // Shared low-poly heads carry color per instance. The fine stalk group is
  // only visible at garden distance; the beds persist in the aerial layer.
  function flowerSpray(){
    const pos=[];
    // Several small flower heads per plant, each with five sloped petals.
    for(const [cx,cz,cy,s] of [[0,0,.65,.37],[-.47,.28,.24,.31],[.37,-.35,.33,.32],[.36,.4,.15,.30]]){
      for(let k=0;k<5;k++){
        const a=k*Math.PI*2/5, dx=Math.cos(a)*s,dz=Math.sin(a)*s;
        pos.push(cx,cy,cz,cx+dx-dz*.54,cy+.28,cz+dz+dx*.54,cx+dx+dz*.54,cy+.21,cz+dz-dx*.54);
      }
    }
    const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(pos,3));g.computeVertexNormals();return g;
  }
  const leaves=new T.IcosahedronGeometry(1,0),petals=flowerSpray();
  for(const list of [foliage,blooms]){
    const mesh=new T.InstancedMesh(list===foliage?leaves:petals,new T.MeshStandardMaterial({roughness:1,side:T.DoubleSide}),list.length);
    const o=new T.Object3D(),c=new T.Color();
    list.forEach(([x,y,z,sx,sy,sz,color],i)=>{o.position.set(x,y,z);o.scale.set(sx,sy,sz);o.rotation.y=i*2.39996;o.updateMatrix();mesh.setMatrixAt(i,o.matrix);mesh.setColorAt(i,c.setHex(color).multiplyScalar(.76+((i*31)%23)/61));});
    mesh.computeBoundingSphere();group.add(mesh);
  }
  // Broad terrace stair on the main axis leading to the entrance: worn concrete treads with
  // lighter stone nosings, between low cheek walls capped in stone, urns on the top piers.
  const stairMat=new T.MeshStandardMaterial({color:0x8d7a6b,roughness:.92});
  const nosing=new T.MeshStandardMaterial({color:0xcbb9a2,roughness:.85});
  const top=world(453,435), bottom=world(458,471);
  const count=14, upper=ground(...top)+.12, lower=ground(...bottom)+.05;
  const rise=Math.max(upper,lower+1.8)-lower, run=Math.hypot(bottom[0]-top[0],bottom[1]-top[1])/count;
  for(let i=0;i<count;i++){
    const t=(i+.5)/count,x=T.MathUtils.lerp(top[0],bottom[0],t),z=T.MathUtils.lerp(top[1],bottom[1],t);
    const level=Math.max(ground(x,z)+.08,lower+rise*(1-i/count));
    const depth=Math.max(.35,level-ground(x,z)+.4);
    const step=new T.Mesh(new T.BoxGeometry(12.6,depth,run+.02),stairMat);
    step.position.set(x,level-depth/2,z);step.rotation.y=.095;group.add(step);
    const nose=new T.Mesh(new T.BoxGeometry(12.6,.05,.12),nosing);
    nose.position.set(x+Math.sin(.095)*run*.45,level+.01,z+Math.cos(.095)*run*.45);nose.rotation.y=.095;group.add(nose);
  }
  // cheek walls: a sloped capped wall each side, a pier with an urn at the top
  const len=Math.hypot(bottom[0]-top[0],bottom[1]-top[1]);
  for(const side of [-1,1]){
    const ox=Math.cos(.095)*6.75*side, oz=-Math.sin(.095)*6.75*side;
    const mid=[(top[0]+bottom[0])/2+ox,(top[1]+bottom[1])/2+oz];
    const pitch=Math.atan2(rise,len);
    const wall=new T.Mesh(new T.BoxGeometry(.45,1.5,len/Math.cos(pitch)+.4),stairMat);
    wall.rotation.order='YXZ';wall.rotation.set(pitch,.095,0);
    wall.position.set(mid[0],lower+rise/2+.0,mid[1]);group.add(wall);
    const cap=new T.Mesh(new T.BoxGeometry(.7,.12,len/Math.cos(pitch)+.6),nosing);
    cap.rotation.order='YXZ';cap.rotation.set(pitch,.095,0);
    cap.position.set(mid[0],lower+rise/2+.81,mid[1]);group.add(cap);
    const pier=new T.Mesh(new T.BoxGeometry(.9,1.3,.9),stairMat);
    pier.position.set(top[0]+ox,upper+.6,top[1]+oz);group.add(pier);
    const slab=new T.Mesh(new T.BoxGeometry(1.12,.13,1.12),nosing);
    slab.position.set(top[0]+ox,upper+1.3,top[1]+oz);slab.rotation.y=.095;pier.rotation.y=.095;group.add(slab);
    const urn=new T.Mesh(new T.LatheGeometry([[.12,0],[.2,.08],[.34,.3],[.3,.55],[.38,.62]].map(([r,y])=>new T.Vector2(r,y)),14),nosing);
    urn.position.set(top[0]+ox,upper+1.36,top[1]+oz);group.add(urn);
  }
  return group;
}
