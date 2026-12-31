// 2025 San Francisco 8 cm orthophoto, Fisherman's Wharf. Alignments and observed
// occupancy are in bakery-court-site.mjs. Original outdoor furniture is an
// approximation beneath the photographed canopies. https://boudinbakery.com/location/boudin-bakery-bakers-hall/
import * as T from 'three';
import {Builder,pointInRing,rgb} from '../marina-landmarks/geometry.js';
import {meshGroundHeight} from '../../src/sim/world.ts';
import {streetVehicles} from '../street-vehicles.mjs';
import {makeCar} from '../../src/sim/car.ts';
import {apron,patio,umbrellas,cars,stripes,accessAisle,accessibleStalls} from './bakery-court-site.mjs';

const cloth=['#a65759','#b15e60','#984c50','#ae6461','#ac5859'].map(rgb);
const redSeam=rgb('#8c5051'),clothEdge=rgb('#945555'),metal=rgb('#5e615c'),dark=rgb('#45453e'),table=rgb('#89877b');
const bayWhite=rgb('#c5c1ad'),up=[0,1,0],down=[0,-1,0];
const mix=(a,b,t)=>a+(b-a)*t;
const blend=(a,b,t)=>[mix(a[0],b[0],t),mix(a[1],b[1],t)];
const getModel=new Map(streetVehicles.map(v=>[v.id,v]));

function aggregateTexture(){
  const size=256,pixels=new Uint8Array(size*size*4);let seed=45;
  const sample=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
  const coarse=new Float32Array(64).map(()=>sample()*2-1);
  for(let v=0;v<size;v++)for(let u=0;u<size;u++){
    const x=u/32,y=v/32,i=Math.floor(x),j=Math.floor(y),t=x-i,s=y-j;
    const value=(a,b)=>coarse[(a%8)+(b%8)*8];
    const stain=mix(mix(value(i,j),value(i+1,j),t),mix(value(i,j+1),value(i+1,j+1),t),s);
    const grit=sample()+sample()+sample()-1.5,n=stain*4+grit*14+(sample()>.985?25:0),k=4*(v*size+u);
    pixels[k]=124+n;pixels[k+1]=121+n;pixels[k+2]=112+n;pixels[k+3]=255;
  }
  const t=new T.DataTexture(pixels,size,size,T.RGBAFormat);
  t.colorSpace=T.SRGBColorSpace;t.wrapS=t.wrapT=T.RepeatWrapping;
  t.magFilter=T.LinearFilter;t.minFilter=T.LinearMipmapLinearFilter;t.generateMipmaps=true;t.anisotropy=8;t.needsUpdate=true;
  return t;
}
const APRON_LIFT = .043;
// Apply the asphalt height by position, including when a parked car changes
// drivers or a passing car comes into the lot. Skip the polygon test elsewhere.
export function bakeryDrawLift(x,z) {
  if (x < -1922 || x > -1800 || z < -1489 || z > -1447) return undefined;
  return pointInRing(x,z,apron) ? APRON_LIFT : undefined;
}
function surface(ground){
  const b=new Builder();
  b.drape(apron,ground,APRON_LIFT,rgb('#ffffff'),3.8);
  const g=b.geometry(),v=g.getAttribute('position'),uv=[];
  for(let i=0;i<v.count;i++)uv.push((v.getX(i)+1870)*.32,(v.getZ(i)+1460)*.32);
  g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  const m=new T.Mesh(g,new T.MeshStandardMaterial({map:aggregateTexture(),roughness:.93}));
  m.name='Boudin north parking asphalt';m.receiveShadow=true;return m;
}
function markings(kit,ground){
  for(const [a,b] of stripes)kit.stripe(a,b,.095,ground,.064,bayWhite,1.0);
  const [a,b,c,d]=accessAisle;
  kit.outline(accessAisle,.088,ground,.066,bayWhite);
  for(let i=-3;i<6;i++){
    const t=i/5,left=Math.max(0,t),right=Math.min(1,t+.47);
    if(right<=left)continue;
    const at=(u,v)=>blend(blend(a,b,u),blend(d,c,u),v);
    kit.stripe(at((left-t)/.47,left),at((right-t)/.47,right),.085,ground,.067,bayWhite);
  }
  // The wheelchair glyphs are visibly painted at the open ends of the bays.
  for(const [x,z] of accessibleStalls){
    const pos=(u,v)=>[x+u*.988+v*.153,z-u*.153+v*.988];
    const ring=[pos(-.48,-.48),pos(.48,-.48),pos(.48,.48),pos(-.48,.48)];
    kit.outline(ring,.051,ground,.067,bayWhite);
    const body=pos(-.09,-.28);kit.disc(...body,0,.066,ground,.068,bayWhite,8);
    const wheel=pos(-.08,.12);kit.disc(...wheel,.168,.207,ground,.068,bayWhite,15);
    for(const [u,v,s,t] of [[-.10,-.21,-.05,.03],[-.05,.03,.15,.04],[.15,.04,.26,.22]])kit.stripe(pos(u,v),pos(s,t),.064,ground,.069,bayWhite);
  }
}
function umbrella(kit,x,z,y,r,n,index,near){
  const angle=.17+index*.63+(n===4?Math.PI/4:0),peak=y+2.64+(index%3)*.018,hem=peak-.38;
  const pt=(a,rad,h)=>[x+rad*Math.cos(a),h,z+rad*Math.sin(a)];
  const middle=[x,peak,z],colour=cloth[index%cloth.length];
  if(near){
    kit.cylinder(x,y,z,.026,peak-y+.055,metal,6);
    kit.cylinder(x,y+.68,z,.42,.058,table,12);
    kit.cylinder(x,y+.07,z,.19,.075,dark,8);
  }
  for(let i=0;i<n;i++){
    const a=angle+i*2*Math.PI/n,b=a+2*Math.PI/n,med=(a+b)/2;
    // The mid-panel sits below its stitched ribs, softening the straight cone.
    const p=pt(a,r,hem),q=pt(b,r,hem),s=pt(med,r*Math.cos(Math.PI/n),hem-.058);
    const tint=colour.map(v=>v*(.975+.04*Math.cos(i*1.54)));
    if(!near){
      kit.triFacing(middle,p,q,tint,up);
      kit.triFacing(middle,p,q,tint,down);
      continue;
    }
    kit.triFacing(middle,p,s,tint,down);kit.triFacing(middle,s,q,colour,down);
    kit.triFacing(middle,p,s,tint,up);kit.triFacing(middle,s,q,colour,up);
    const bottom=s.map((t,j)=>j===1?t-.055:t);
    kit.quadFacing(p,s,bottom,[p[0],p[1]-.063,p[2]],clothEdge,[Math.cos(med),0,Math.sin(med)]);
    kit.quadFacing(s,q,[q[0],q[1]-.063,q[2]],bottom,clothEdge,[Math.cos(med),0,Math.sin(med)]);
    kit.rod(pt(a,.059,peak-.005),p,.008,redSeam,3);
    kit.rod([x,y+2.08,z],pt(a,r*.84,hem+.035),.011,dark,3);
  }
  if(near)kit.cylinder(x,peak-.014,z,.038,.072,dark,6);
}
function chair(kit,x,z,y,angle){
  const point=(u,h,v)=>[x+u*Math.cos(angle)+v*Math.sin(angle),y+h,z-u*Math.sin(angle)+v*Math.cos(angle)];
  kit.box(x,y+.405,z,.38,.39,.046,angle,dark);
  // Two metal runners, two rear uprights and one curved-back slat.
  for(const u of [-.16,.16]){
    kit.rod(point(u,.02,.18),point(u,.412,.12),.017,metal,4);
    kit.rod(point(u,.02,-.17),point(u,.80,-.216),.017,metal,4);
  }
  const a=point(-.174,.64,-.20),b=point(.174,.64,-.20);
  kit.panel(a,b,point(.176,.776,-.225),point(-.176,.776,-.225),dark);
}
/** The cars in the court's stalls: what stands there does not wait for the court itself. */
export function bakeryParkedCars(world){
  const ground=(x,z)=>meshGroundHeight(world,x,z);
  return cars.map(([x,z,heading,modelId,colour],i)=>{
    const model=getModel.get(modelId),state=makeCar(x,z,heading,ground(x,z)+.046);
    return {id:'pier45:boudin-parked-'+i,model,mass:model.mass,state,home:state,
      seed:colour*4096+i,drawRange:320,awake:false};
  });
}
export function addBakeryCourt(scene,world){
  const ground=(x,z)=>meshGroundHeight(world,x,z);
  const group=new T.Group();group.name='Boudin Bakery parking court';scene.add(group);
  group.add(surface(ground));
  const kit=new Builder(),far=new Builder(),fixed=[];markings(kit,ground);
  kit.drape(patio,ground,.068,rgb('#afa390'),.95);
  far.drape(patio,ground,.068,rgb('#afa390'),3.8);
  kit.outline(patio,.125,ground,.084,rgb('#a79b88'));
  for(const [index,[x,z,r,spokes]] of umbrellas.entries()){
    const y=ground(x,z)+.085;
    umbrella(kit,x,z,y,r,spokes,index,true);
    umbrella(far,x,z,y,r,spokes,index,false);
    fixed.push({x,z,r:.44,person:false});
    // The tight photographed centre rows share an aisle, so chair backs tuck
    // under their own canopies. The accessible edge on the east stays open.
    const rotation=(index%3)*.49+.32;
    for(const a of [rotation,rotation+Math.PI]){
      const cx=x+.60*Math.sin(a),cz=z+.60*Math.cos(a);
      chair(kit,cx,cz,ground(cx,cz)+.085,a+Math.PI);
      fixed.push({x:cx,z:cz,r:.207,person:false});
    }
  }
  const material=new T.MeshStandardMaterial({vertexColors:true,roughness:.87});
  const mesh=new T.Mesh(kit.geometry(),material),distant=new T.Mesh(far.geometry(),material);
  const lod=new T.LOD();
  lod.position.set(-1872,5,-1461);
  mesh.position.copy(lod.position).multiplyScalar(-1);
  distant.position.copy(mesh.position);
  distant.name='Distant Boudin patio and red canopies';
  mesh.name='Boudin market umbrellas, outdoor tables and stall markings';
  mesh.castShadow=mesh.receiveShadow=true;
  lod.addLevel(mesh,0);lod.addLevel(distant,175,.12);group.add(lod);
  function nearby(p){
    if(p.x < -1892 || p.x > -1852 || p.z < -1474 || p.z > -1449)return [];
    return fixed.filter(o=>Math.abs(p.x-o.x)<6.5&&Math.abs(p.z-o.z)<6.5);
  }
  return {group,nearby};
}
