// Existing pier body and piles are supplied by fishermans-wharf. The 2025 city
// aerial locates the old ferry slip and work buildings. The NPS ship relocation
// update of August 2026 places the historic fleet at Mare Island.
import * as T from 'three';
import { roleAnisotropy } from '../look/texture-roles.mjs';
import {Builder,rgb,triangulate} from '../marina-landmarks/geometry.js';
import {useDeckDetail} from '../deck-surfaces/index.js';
import {meshGroundHeight} from '../../src/sim/world.ts';
import wharves from '../fishermans-wharf/decks.json' with {type:'json'};
import {PIER_DECK as deck,HYDE_PIER_SOURCE_IDS,gantry,streetGate,feeHuts,storageRoof,storeBoats,shops,rampEnds} from './pier-site.mjs';

const colours={
 cream:'#d2c49c',creamDark:'#a3987c',joint:'#7d7460',iron:'#434a44',shadow:'#36433f',
 guard:'#445447',wood:'#99876c',shingle:'#645f53',tan:'#a08b73',wall:'#b8b4a1',
 shop:'#b9bab0',trim:'#647d6d',roof:'#827d6c',ridge:'#a09b89',glass:'#4b625f',
 frame:'#a6a59a',dark:'#5f6359',pile:'#62594b',white:'#d9d5bd',patched:'#847d70'
};
for(const key of Object.keys(colours))colours[key]=rgb(colours[key]);
const C=colours, pier=wharves.find(w=>w.name==='Hyde Street Pier');
const signUV={pier:[8,8,1008,164],park:[8,186,438,310],closure:[463,187,529,129],shield:[464,345,287,145],tickets:[24,532,965,92],feeWindow:[24,664,766,304]};
const point=(xz,y)=>[xz[0],y,xz[1]],mix=(a,b,t)=>a.map((v,i)=>v+(b[i]-v)*t);
function frame(origin,across,inward){
  return (u,y,v)=>[origin[0]+across[0]*u+inward[0]*v,y,origin[1]+across[1]*u+inward[1]*v];
}
function frontFrame(a,b){
  const dx=b[0]-a[0],dz=b[1]-a[1],len=Math.hypot(dx,dz),u=[dx/len,dz/len];
  return {width:len,pt:frame(mix(a,b,.5),u,[u[1],-u[0]])};
}
function beam(kit,a,b,width,height,colour){kit.beam(...a,...b,width,height,colour)}
function post(kit,p,w,h,heading,col){kit.box(p[0],p[1],p[2],w,w,h,heading,col)}
function face(kit,p,colour){kit.panel(...p,colour)}
function quadAt(pt,from,to,base,top,depth){
  return [pt(from,base,depth),pt(to,base,depth),pt(to,top,depth),pt(from,top,depth)];
}
class Lettering{
  constructor(){this.pos=[];this.uv=[]}
  add(p,key){
    const [x,y,w,h]=signUV[key];
    const uv=[[x,y+h],[x+w,y+h],[x+w,y],[x,y]].map(([u,v])=>[u/1024,1-v/1024]);
    for(const i of [0,1,2,0,2,3]){this.pos.push(...p[i]);this.uv.push(...uv[i])}
  }
  mesh(){
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(this.pos,3));g.setAttribute('uv',new T.Float32BufferAttribute(this.uv,2));g.computeVertexNormals();
    const mat=new T.MeshStandardMaterial({color:'#d7ceaf',side:T.DoubleSide,roughness:.85});
    if(typeof document!=='undefined'&&document.createElementNS)new T.TextureLoader().load(new URL('./pier-lettering.webp',import.meta.url).href,tex=>{
      tex.colorSpace=T.SRGBColorSpace;tex.anisotropy=roleAnisotropy('sign',6);mat.color.set(0xffffff);mat.map=tex;mat.needsUpdate=true;
    });
    const mesh=new T.Mesh(g,mat);mesh.name='Hyde Pier lettering photographed and reconstructed';return mesh;
  }
}
function addGantry(kit,letters,near,points,lines){
  const pt=frame(gantry.center,gantry.across,gantry.out),base=deck,top=base+6.56,head=Math.atan2(gantry.out[0],-gantry.out[1]);
  for(const z of [-.76,1.43]){
    for(const side of [-1,1]){
      const u=side*4.04;
      post(kit,pt(u,base,z),.42,6.97,head,C.cream);
      post(kit,pt(u-.44*side,base,z),.23,6.51,head,C.creamDark);
      if(near){
        for(const h of [.26,1.26,3.72,5.71])beam(kit,pt(u-.41,base+h,z),pt(u+.39,base+h,z),.53,.087,C.joint);
        kit.rod(pt(u-side*.15,base+4.91,z),pt(u-side*1.16,top-.22,z),.13,C.creamDark,4);
      }
      points.push({x:pt(u,base,z)[0],z:pt(u,base,z)[2],r:.24,person:false});
    }
    beam(kit,pt(-4.71,top-.52,z),pt(4.71,top-.52,z),.39,.34,C.creamDark);
    beam(kit,pt(-4.37,top-.17,z),pt(4.37,top-.17,z),.36,.32,C.cream);
  }
  for(const u of [-4.03,4.03])beam(kit,pt(u,top-.28,-1.27),pt(u,top-.28,1.9),.45,.35,C.creamDark);
  for(let i=-5;i<=5;i++)beam(kit,pt(i*.87,top+.09,-1.28),pt(i*.87,top+.09,1.66),.105,.13,C.cream);
  beam(kit,pt(-4.0,top+.20,-.81),pt(4.0,top+.20,-.81),.23,1.30,C.shadow);
  letters.add(quadAt(pt,-3.97,3.97,top+.22,top+1.47,-.943),'pier');
  if(near){
    letters.add(quadAt(pt,3.54,4.47,base+2.32,base+3.25,-1.02),'shield');
    for(const s of [-1,1])kit.rod(pt(0,top-.59,-.49),pt(s*3.02,top-.08,-.49),.026,C.iron,5);
    kit.cylinder(...[gantry.center[0],top-.65,gantry.center[1]],.14,.18,C.iron,8);
  }
  // Parallel transfer rails and stored timber loading apron. The black/cream
  // sign stands across this slip, not across the landward street entrance.
  if(!near){
    const a=pt(0,base+.036,-5.525);kit.box(a[0],a[1],a[2],12.55,7.98,.058,head,C.wood);
  }
  for(let i=0;near&&i<31;i++){
    const z=-11.6+i*.405;
    const a=pt(0,base+.036,z);kit.box(a[0],a[1],a[2],.397,7.98,.058,head,[C.wood,C.tan,C.patched][i%3]);
  }
  for(const u of [-4.06,4.06]){
    const a=pt(u,base,-11.5),b=pt(u,base,1.85);
    railing(kit,a,b,near,lines);
  }
}
function railing(kit,a,b,detail,lines,h=1.08){
  const length=Math.hypot(b[0]-a[0],b[2]-a[2]),count=Math.max(1,Math.ceil(length/3.45)),head=Math.atan2(b[0]-a[0],a[2]-b[2]);
  const at=(t,y)=>{const p=mix(a,b,t);p[1]+=y;return p};
  beam(kit,at(0,h-.09),at(1,h-.09),.107,.105,C.guard);
  if(detail)beam(kit,at(0,.35),at(1,.35),.095,.145,C.guard);
  for(let i=0;i<=count;i++){const p=at(i/count,0);post(kit,p,.12,h+.045,head,C.guard)}
  lines.push({a,b,r:.085});
}
function gabled(kit,ring,base,eave,ridge,siding,roof,near,workshop=false){
  // First two points are the north short end of the roof.
  const [a,b,c,d]=ring,rb=mix(a,b,.5),rf=mix(d,c,.5);
  const sides=[[a,b],[b,c],[c,d],[d,a]];
  kit.prism(ring,base-.20,eave,siding,{top:roof});
  for(const [u,v,r] of [[a,b,rb],[c,d,rf]])kit.panel(point(u,eave),point(v,eave),point(r,ridge),point(r,ridge),siding);
  face(kit,[point(a,eave),point(d,eave),point(rf,ridge),point(rb,ridge)],roof);
  face(kit,[point(b,eave),point(c,eave),point(rf,ridge),point(rb,ridge)],roof);
  beam(kit,point(rb,ridge-.03),point(rf,ridge-.03),.19,.105,C.ridge);
  for(const [u,v] of sides)beam(kit,point(u,eave-.12),point(v,eave-.12),.14,.16,C.trim);
  if(!near&&!workshop)return;
  for(const [side,[u,v]] of sides.entries()){
    const len=Math.hypot(v[0]-u[0],v[1]-u[1]);
    if(!workshop){
      for(let i=1;i<Math.floor(len/.21);i++){
        const [x,z]=mix(u,v,i/(len/.21));kit.cylinder(x,base,z,.017,eave-base-.1,C.joint,3);
      }
      continue;
    }
    if(side%2===0)continue;
    const {pt}=frontFrame(u,v),n=Math.max(2,Math.round(len/5));
    // Green steel uprights divide the work bays. A recessed, shaded inner
    // work face makes the roadside shop window readable in an oblique view.
    for(let j=0;j<n;j++){
      const center=-len/2+(j+.5)*len/n,w=len/n*.78;
      if(!near){
        face(kit,quadAt(pt,center-w/2,center+w/2,base+.95,eave-.7,-.18),C.glass);
        continue;
      }
      const depth=-.07;
      face(kit,quadAt(pt,center-w/2,center+w/2,base+.95,eave-.7,depth),C.shadow);
      face(kit,quadAt(pt,center-w/2+.12,center+w/2-.12,base+1.22,eave-.86,depth-.013),C.glass);
      const half=pt(center,base+.98,depth-.03);
      kit.cylinder(half[0],half[1],half[2],.062,eave-base-1.68,C.frame,4);
      beam(kit,pt(center-w/2,base+1.02,depth-.05),pt(center+w/2,base+1.02,depth-.05),.12,.09,C.frame);
    }
  }
}
function addStructures(kit,letters,near,ground){
  for(const [i,ring] of feeHuts.entries()){
    const b=deck+.11,e=b+(i?2.23:2.37);gabled(kit,ring,b,e,e+.72,C.tan,C.shingle,near);
    const {pt,width}=frontFrame(ring[3],ring[2]);
    face(kit,quadAt(pt,-width*.37,width*.37,b+.90,e-.31,-.055),C.glass);
    letters.add(quadAt(pt,-width*.365,width*.365,b+.92,e-.33,-.082),'feeWindow');
    if(i===1){beam(kit,pt(-width*.47,e-.11,-.16),pt(width*.47,e-.11,-.16),.12,.37,C.shadow);letters.add(quadAt(pt,-width*.44,width*.44,e-.09,e+.23,-.245),'tickets')}
  }
  for(const s of shops){
    const base=Math.min(...s.ring.map(([x,z])=>ground(x,z)),3.25);
    // The roofline is level. The north end sits above the sloping foreshore.
    const floor=Math.max(...s.ring.map(([x,z])=>ground(x,z)),3.2);
    const eave=floor+s.wall,ridge=floor+s.ridge;
    gabled(kit,s.ring,base-.25,eave,ridge,C.shop,C.roof,near,true);
    if(s.id==='boat-shop'){
      const [a,b,c,d]=s.ring;
      for(const along of [.32,.47,.62,.77]){
        for(const across of [.27,.73]){
          const roofAt=(t,w)=>point(mix(mix(a,d,t),mix(b,c,t),w),eave+(ridge-eave)*(1-Math.abs(2*w-1))+.065);
          face(kit,[roofAt(along-.019,across-.103),roofAt(along+.019,across-.103),roofAt(along+.019,across+.103),roofAt(along-.019,across+.103)],C.white);
        }
      }
    }
  }
  gabled(kit,storageRoof,deck+.05,deck+1.9,deck+2.13,C.wall,C.white,near);
  for(const [i,[x,z,len,width]] of storeBoats.entries()){
    const u=[.99,-.14],v=[.14,.99],p=frame([x,z],u,v),y=deck+.30,c=[C.tan,C.wall,C.roof,C.white,C.frame,C.tan][i];
    // Small lapstrake hulls stored on the hard in the 2025 orthophoto.
    for(const s of [-1,1])for(let k=0;k<8;k++){
      const section=(t,h)=>p((t*2-1)*len,y+h,s*width*Math.pow(Math.sin(t*Math.PI),.72)*(h>.2?1:.51));
      const a=k/8,b=(k+1)/8;face(kit,[section(a,.04),section(b,.04),section(b,.37),section(a,.37)],c);
      if(near)beam(kit,section(a,.37),section(b,.37),.036,.038,C.wood);
    }
    if(near)for(const along of [-.42,.32])beam(kit,p(along*len,y+.28,-width*.85),p(along*len,y+.28,width*.85),.16,.07,C.tan);
  }
}
function streetClosure(kit,letters,ground,near,lines){
  const [a,b]=streetGate,dy=ground(...mix(a,b,.5)),{pt,width}=frontFrame(a,b);
  const returnEnd=pt(-width/2-2.95,dy,0),west=pt(-width/2,dy,0);
  lines.push({a:returnEnd,b:west,r:.096});
  for(const h of [.12,1.57,1.78])beam(kit,pt(-width/2-2.95,dy+h,0),pt(-width/2,dy+h,0),.09,.062,C.iron);
  if(near)for(let s=.05;s<2.95;s+=.15){
    kit.rod(pt(-width/2-s,dy+.15,0),pt(-width/2-s,dy+1.90,0),.016,C.iron,4);
  }
  for(const h of [.12,1.57,1.78])beam(kit,pt(-width/2,dy+h,0),pt(width/2,dy+h,0),.09,.062,C.iron);
  for(const u of [-width/2,0,width/2])post(kit,pt(u,dy,0),.136,2.03,.14,C.shadow);
  if(near)for(let i=0;i<44;i++){
    const u=width*(i/44-.5);kit.rod(pt(u,dy+.15,0),pt(u,dy+1.90,0),.016,C.iron,4);
  }
  lines.push({a:point(a,dy),b:point(b,dy),r:.096});
  letters.add(quadAt(pt,-.91,.53,dy+.91,dy+1.39,-.069),'closure');
  // The freestanding park identity panel is next to the gate as photographed.
  for(const u of [-width/2+.13,-width/2+1.58])post(kit,pt(u,dy,-.58),.072,1.64,.12,C.shadow);
  face(kit,quadAt(pt,-width/2+.12,-width/2+1.59,dy+.47,dy+1.64,-.58),C.dark);
  letters.add(quadAt(pt,-width/2+.14,-width/2+1.57,dy+.50,dy+1.62,-.63),'park');
}
function deckDetails(kit,near,lines){
  // Keep open the measured small-craft dock connection. Use existing supports
  // and deck physics throughout the fixed pier; only overlay the asphalt.
  const walks=[
    [[-2409.7,-1476],[-2416.8,-1478.9],[-2453.0,-1516.9]],
    [[-2451.38,-1520.28],[-2477.28,-1545.25],[-2555.5,-1618.50]],
    [[-2558.64,-1618.35],[-2566.05,-1625.5]],
    [[-2566.0,-1636.15],[-2510.6,-1584.8]],
    [[-2507.35,-1581.96],[-2445.86,-1524.77],[-2437.07,-1517.73]],
    [[-2424.8,-1523.2],[-2411.3,-1499.0],[-2409.4,-1494.0]],
  ];
  for(const run of walks)for(let i=1;i<run.length;i++)railing(kit,point(run[i-1],deck),point(run[i],deck),near,lines);
  const [a,b]=rampEnds,{pt,width}=frontFrame(a,b);
  const surface=(u,v)=>pt(u,.47+(u/width+.5)*(deck-.46),v);
  face(kit,[surface(-width/2,-.74),surface(width/2,-.74),surface(width/2,.74),surface(-width/2,.74)],C.wood);
  for(const side of [-.76,.76]){
    // Leave a turning space beside the fixed landing at the upper hinge.
    const end=side<0?width/2-2.0:width/2;
    railing(kit,surface(-width/2,side),surface(end,side),near,lines);
  }
  if(near){
    const fixed=[[-2459,-1527.4],[-2475.15,-1543.2],[-2491.25,-1558.3],[-2510.0,-1575.8],[-2527.6,-1592.9],[-2544.47,-1608.65]];
    for(const [x,z] of fixed){kit.cylinder(x,deck,z,.16,.56,C.iron,8);kit.cylinder(x,deck+.54,z,.21,.096,C.iron,8)}
  }
}
function addPierSurface(group){
  const b=new Builder();
  for(const tri of triangulate(pier.ring,pier.holes))b.triFacing(...tri.map(p=>point(p,deck+.022)),C.patched,[0,1,0]);
  const g=b.geometry(),pos=g.attributes.position,uv=[];
  for(let i=0;i<pos.count;i++)uv.push((pos.getX(i)+2572)/177,1-(pos.getZ(i)+1639)/167);
  g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  const mat=new T.MeshStandardMaterial({color:'#938e82',roughness:.94});
  // Pale oxidised asphalt (aggregate, mottling, grain) under the surveyed plan map, from world x/z along the pier.
  useDeckDetail(mat,'asphalt',{worldAxis:[.7,.714],strength:1.3});
  if(typeof document!=='undefined'&&document.createElementNS)new T.TextureLoader().load(new URL('./pier-asphalt.webp',import.meta.url).href,tex=>{
    tex.colorSpace=T.SRGBColorSpace;tex.anisotropy=roleAnisotropy('ground',8);mat.color.set(0xc5c0b5);mat.map=tex;mat.needsUpdate=true;
  });
  const asphalt=new T.Mesh(g,mat);asphalt.receiveShadow=true;asphalt.name='Surveyed asphalt on the Hyde timber pier';group.add(asphalt);
}
function forepierFittings(kit,points,near){
  const survey=(u,v)=>[-2484+u/8,-1551+v/8],heading=2.40;
  for(const [u,v] of [[482,486],[531,536],[566,628],[573,668]]){
    const [x,z]=survey(u,v);
    for(const along of [-.51,.51]){
      const ax=x+Math.sin(heading)*along,az=z-Math.cos(heading)*along;
      post(kit,[ax,deck,az],.11,.47,heading,C.iron);
      if(near)points.push({x:ax,z:az,r:.20,person:false});
    }
    kit.box(x,deck+.45,z,1.65,.38,.073,heading,C.wood);
    const dx=.17*Math.cos(heading),dz=.17*Math.sin(heading);
    kit.box(x+dx,deck+.57,z+dz,1.66,.075,.18,heading,C.tan);
  }
  for(const [u,v] of [[429,441],[310,306]]){
    const [x,z]=survey(u,v);
    kit.cylinder(x,deck,z,.13,.38,C.iron,8);kit.cylinder(x,deck+.36,z,.063,3.86,C.iron,8);
    kit.cylinder(x,deck+4.19,z,.13,.12,C.iron,8);
    kit.ball(x,deck+4.46,z,.181,C.white,1.28,0);kit.cylinder(x,deck+4.66,z,.078,.10,C.iron,8);
    if(near)points.push({x,z,r:.13,person:false});
  }
}
export function addHydePier(scene,world){
  const group=new T.Group(),lod=new T.LOD();
  group.name='Hyde Street Pier and closed historic ferry slip';group.add(lod);addPierSurface(group);scene.add(group);
  lod.position.set(-2444,4,-1500);
  const material=new T.MeshStandardMaterial({vertexColors:true,roughness:.86});
  const obstacles=[],barriers=[];
  const ground=(x,z)=>meshGroundHeight(world,x,z);
  for(const near of [true,false]){
    const kit=new Builder(),letters=new Lettering(),points=[],lines=[];
    deckDetails(kit,near,lines);forepierFittings(kit,points,near);addGantry(kit,letters,near,points,lines);addStructures(kit,letters,near,ground);streetClosure(kit,letters,ground,near,lines);
    if(near){obstacles.push(...points);barriers.push(...lines)}
    const layer=new T.Group(),mesh=new T.Mesh(kit.geometry(),material);
    layer.position.copy(lod.position).multiplyScalar(-1);mesh.castShadow=near;mesh.receiveShadow=true;
    mesh.name=near?'Hyde ferry landing, wood shops, railings and street gate':'Distant ferry landing and park roofs';
    layer.add(mesh,letters.mesh());lod.addLevel(layer,near?0:270,near?0:.12);
  }
  function nearby(p){
    if(p.x< -2577||p.z< -1644||p.x> -2371||p.z> -1360)return [];
    const out=obstacles.filter(o=>Math.abs(p.x-o.x)<6&&Math.abs(p.z-o.z)<6);
    for(const {a,b,r} of barriers){
      if(p.x<Math.min(a[0],b[0])-5||p.x>Math.max(a[0],b[0])+5||p.z<Math.min(a[2],b[2])-5||p.z>Math.max(a[2],b[2])+5)continue;
      const dx=b[0]-a[0],dz=b[2]-a[2],t=Math.max(0,Math.min(1,((p.x-a[0])*dx+(p.z-a[2])*dz)/(dx*dx+dz*dz)));
      out.push({x:a[0]+t*dx,z:a[2]+t*dz,r,person:false});
    }
    return out;
  }
  const ids=new Set(HYDE_PIER_SOURCE_IDS);
  return {group,nearby,replacedBuildings:world.tiles.flatMap(t=>t.hydePierSources??t.buildings.filter(b=>ids.has(b.id)))};
}
