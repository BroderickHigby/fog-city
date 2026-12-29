import * as T from 'three';
import { Builder, createMaterials, pointInRing, rgb } from '../marina-landmarks/geometry.js';
import { entranceBuildingsSteps } from './entrance-buildings.js';
import { entranceSignSteps } from './entrance-sign.js';
import grounds from './grounds.json' with {type:'json'};
import trimmedBeds from './beds.json' with {type:'json'};
import { TRIM_BEDS_TO_LANES, ISLAND_KERB } from './beds.mjs';
import {createShopDoors} from './shop-entrance.mjs';
import {runSteps} from '../air-perf/steps.mjs';

const ramp = [[-1470.42,-1427.55],[-1461.47,-1426.04],[-1461.10,-1428.90],[-1470.10,-1430.06]];
const [landing,lowEnd] = ramp;
const dx = lowEnd[0]-landing[0], dz = lowEnd[1]-landing[1];
const rampLift = (x,z) => T.MathUtils.lerp(.864, .18,
  T.MathUtils.clamp(((x-landing[0])*dx+(z-landing[1])*dz)/(dx*dx+dz*dz),0,1));
const platforms = [...grounds.stops.map(stop=>({...stop,lift:()=>stop.height})),{ring:ramp,lift:rampLift}];

function entrancePaving(group, ground) {
  const kit = new Builder();
  kit.drape(grounds.entranceApron, ground, .014, [1, 1, 1], 1.5);
  const geometry = kit.geometry();
  const positions = geometry.getAttribute('position');
  const uv = [];
  // The 3.2 m repeat contains 200 × 100 mm pavers. Turn the weave relative to the taxi curb.
  const angle = Math.PI / 4 + Math.atan2(3.5, 26);
  const c = Math.cos(angle), s = Math.sin(angle);
  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i) + 1453.43, z = positions.getZ(i) + 1443.81;
    uv.push((c * x + s * z) / 3.2, (s * x - c * z) / 3.2);
  }
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  const material = new T.MeshStandardMaterial({
    color: 0xaf8971, roughness: .92, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2,
  });
  if (typeof document !== 'undefined') {
    const loader = new T.TextureLoader();
    const load = (url, colorSpace) => {
      const texture = loader.load(url.href);
      texture.colorSpace = colorSpace;
      texture.wrapS = texture.wrapT = T.RepeatWrapping;
      texture.anisotropy = 8;
      return texture;
    };
    material.map = load(new URL('./plaza-pavers.webp', import.meta.url), T.SRGBColorSpace);
    material.normalMap = load(new URL('./plaza-pavers-normal.webp', import.meta.url), T.NoColorSpace);
    material.color.set(0xffffff);
  }
  const mesh = new T.Mesh(geometry, material);
  mesh.name = 'Pier 39 entrance brick paving';
  mesh.receiveShadow = true;
  group.add(mesh);
}

// The beds trimmed to the road ribbons, with a kerb on each cut (beds.mjs, street repair row 16).
const plantedBeds=TRIM_BEDS_TO_LANES?trimmedBeds.grass:grounds.grass,BED_LIFT=.21;
/** (x, z) => the top of the planted bed drawn there, or null: some of the city's trees stand in one. */
export function plantedBedTop(ground){
  const beds=plantedBeds.map(ring=>({ring,x0:Math.min(...ring.map(p=>p[0])),x1:Math.max(...ring.map(p=>p[0])),z0:Math.min(...ring.map(p=>p[1])),z1:Math.max(...ring.map(p=>p[1]))}));
  return (x,z)=>beds.some(b=>x>=b.x0&&x<=b.x1&&z>=b.z0&&z<=b.z1&&pointInRing(x,z,b.ring))?ground(x,z)+BED_LIFT:null;
}
function islandKerbs(group,ground){
  if(!TRIM_BEDS_TO_LANES)return;
  const kit=new Builder(),concrete=rgb('#b9b5ab'),{width,bottom,top}=ISLAND_KERB;
  for(const [a,b] of trimmedBeds.kerbs){
    const L=Math.hypot(b[0]-a[0],b[1]-a[1]),tx=(b[0]-a[0])/L,tz=(b[1]-a[1])/L,n=Math.ceil(L/4),heading=Math.atan2(tx,-tz);
    // The bed lies on the right of a->b (math frame): the kerb's inner face is on the lane edge.
    for(let i=0;i<n;i++){
      const s=(i+.5)*L/n,x=a[0]+tx*s+tz*width/2,z=a[1]+tz*s-tx*width/2;
      kit.box(x,ground(x,z)+bottom,z,L/n+.02,width,top-bottom,heading,concrete);
    }
  }
  if(!trimmedBeds.kerbs.length)return;
  const mesh=new T.Mesh(kit.geometry(),new T.MeshStandardMaterial({vertexColors:true,roughness:.9}));
  mesh.name='Pier 39 West Park island kerb';mesh.receiveShadow=true;mesh.castShadow=true;group.add(mesh);
}

const LAWN=rgb('#667548');
function* lawns(group,ground,groundCover){
  const kit=new Builder();
  for(const ring of plantedBeds)kit.drape(ring,ground,BED_LIFT,LAWN,5);
  yield;
  islandKerbs(group,ground);
  yield;
  const g=kit.geometry();
  // The same grass as the lawns beside it: the aerial photo, 4 KB for the whole park, was one flat olive.
  const mat=createMaterials().parkTurf;
  if(typeof document!=='undefined'){
    new T.TextureLoader().load(new URL('./west-park.webp',import.meta.url).href, texture=>{ // (only read for the blades' colors)
      plantedBeds.forEach((ring,i)=>groundCover?.addPlantedBed('west-park-'+i,ring,(x,z)=>ground(x,z)+BED_LIFT,texture.image,grounds.crop,[.02,.052]));
    });
  }
  const mesh=new T.Mesh(g,mat);
  mesh.name='Pier 39 West Park planted beds';mesh.receiveShadow=true;group.add(mesh);
}

function* streetcarStop(group,ground){
  const roadTop=(x,z)=>ground(x,z)+.225;
  const kit=new Builder(),granite=rgb('#ada99f'),iron=rgb('#273f38'),edge=rgb('#d9b450');
  const bed=new Builder();
  bed.drape(grounds.trackBed,roadTop,.009,[1,1,1],3);
  const geom=bed.geometry(),pos=geom.attributes.position,uv=[];
  for(let i=0;i<pos.count;i++){
    const x=pos.getX(i)+1460,z=pos.getZ(i)+1426;
    uv.push((.992*x+.126*z)/3.2,(.992*z-.126*x)/1.6);
  }
  geom.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  const paving=new T.MeshStandardMaterial({color:0x55534d,roughness:.94});
  if(typeof document!=='undefined')new T.TextureLoader().load(new URL('./track-setts.webp',import.meta.url).href,tex=>{
    tex.wrapS=tex.wrapT=T.RepeatWrapping;tex.colorSpace=T.SRGBColorSpace;tex.anisotropy=4;
    paving.map=tex;paving.color.set(0xffffff);paving.needsUpdate=true;
  });
  const strip=new T.Mesh(geom,paving);
  strip.name='Setts between streetcar rails';strip.receiveShadow=true;group.add(strip);
  yield;
  for(const {ring,lift,height} of platforms){
    const top=(x,z)=>roadTop(x,z)+lift(x,z);
    if(height!==.864){
      kit.prism(ring,ground,top,granite);
      continue;
    }
    // The accessible landing has a yellow cantilevered nosing and a dark tiled plinth.
    const center=ring.reduce(([x,z],p)=>[x+p[0]/ring.length,z+p[1]/ring.length],[0,0]);
    const plinth=ring.map(([x,z])=>[T.MathUtils.lerp(x,center[0],.27),T.MathUtils.lerp(z,center[1],.27)]);
    kit.prism(plinth,ground,(x,z)=>top(x,z)-.08,rgb('#494744'));
    kit.prism(ring,(x,z)=>top(x,z)-.12,top,edge,{top:rgb('#a49978')});
  }
  const rail=(a,b,base)=>{
    const n=Math.ceil(Math.hypot(a[0]-b[0],a[1]-b[1])/1.42);
    let prev;
    for(let i=0;i<=n;i++){
      const t=i/n,x=T.MathUtils.lerp(a[0],b[0],t),z=T.MathUtils.lerp(a[1],b[1],t);
      const y=base(x,z);
      kit.cylinder(x,y,z,.044,.96,iron,8);
      if(prev)for(const h of [.69,.96])
        kit.rod([prev.x,prev.y+h,prev.z],[x,y+h,z],.043,iron,8);
      prev={x,y,z};
    }
  };
  const rampTop=(x,z)=>roadTop(x,z)+rampLift(x,z);
  const padTop=(x,z)=>roadTop(x,z)+.864;
  for(const [a,b] of [[ramp[0],ramp[1]],[ramp[3],ramp[2]]])rail(a,b,rampTop);
  rail([-1472.72,-1430.39],ramp[3],padTop);
  rail([-1473.03,-1427.89],ramp[0],padTop);
  // The street photograph shows a fluted green pole with a globe just east of the ramp.
  const x=-1458.5,z=-1427.5,y=roadTop(x,z)+.18;
  kit.cylinder(x,y,z,.21,.38,iron,12);
  kit.cylinder(x,y+.38,z,.135,.65,iron,12);
  kit.cylinder(x,y+1.03,z,.085,6.35,iron,12);
  for(const level of [1.03,6.9,7.32])kit.cylinder(x,y+level,z,.13,.12,iron,10);
  kit.ball(x,y+7.71,z,.25,rgb('#d4ded3'),1.42,1);
  kit.ball(x,y+8.02,z,.18,iron,.44);
  yield;
  // The F-line contact wire follows the mapped running track through the stop.
  // Keep the crossing wire below the pedestrian bridge.
  const trunk=grounds.tracks.reduce((a,b)=>a.length>b.length?a:b);
  const wire=rgb('#4c4a45'),wireY=(x,z)=>Math.min(roadTop(x,z)+5.55,8.95);
  for(let i=1;i<trunk.length;i++){
    const [ax,az]=trunk[i-1],[bx,bz]=trunk[i];
    kit.rod([ax,wireY(ax,az),az],[bx,wireY(bx,bz),bz],.016,wire,5);
  }
  for(const line of grounds.tracks)for(let i=1;i<line.length;i++){
    const [a,b]=[line[i-1],line[i]],vx=b[0]-a[0],vz=b[1]-a[1],len=Math.hypot(vx,vz);
    for(const side of [-.7175,.7175]){
      const x=-vz/len*side,z=vx/len*side;
      const start=[a[0]+x,a[1]+z],end=[b[0]+x,b[1]+z];
      kit.stripe(start,end,.15,roadTop,.018,rgb('#424542'));
      kit.stripe(start,end,.072,roadTop,.025,rgb('#abb1ab'));
    }
  }
  const mesh=new T.Mesh(kit.geometry(),new T.MeshStandardMaterial({vertexColors:true,roughness:.80}));
  mesh.receiveShadow=true;mesh.name='Pier 39 streetcar boarding island and rails';group.add(mesh);
}

/** (x, z) => the top of the streetcar's platform or of its ramp there, or null: the ground of tires and feet, before the plaza is built, too. */
export const platformTop=(ground)=>(x,z)=>{
  if(x< -1474||x> -1435||z< -1431||z> -1422)return null;
  for(const {ring,lift} of platforms)if(pointInRing(x,z,ring))return ground(x,z)+.225+lift(x,z);
  return null;
};

export const createPier39=(...given)=>runSteps(pier39Steps(...given));
/** The same in steps (air-perf/steps.mjs): the wharf is built after the loading photo (wharf/index.js). */
export function* pier39Steps(scene,world,ground,groundCover){
  const architecture=yield* entranceBuildingsSteps(scene,world);
  const shopDoors=createShopDoors(architecture.setShopDoor);
  const details=new T.Group();details.name='Pier 39 Embarcadero plaza';
  scene.add(details);
  yield;
  entrancePaving(details,ground);
  yield;
  yield* lawns(details,ground,groundCover);
  yield;
  yield* streetcarStop(details,ground);
  yield;
  yield* entranceSignSteps(details,ground);
  return {
    replacedBuildings:architecture.replacedBuildings,
    shopDoors,
    update(eye){
      const distanceSquared=(eye.x+1450)**2+(eye.z+1450)**2+eye.y**2;
      details.visible=distanceSquared<(details.visible?1250:1150)**2;
      architecture.update?.(eye);
    },
  };
}
