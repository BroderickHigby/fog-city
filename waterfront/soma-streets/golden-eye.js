import * as T from 'three';
import { roleAnisotropy } from '../look/texture-roles.mjs';
import { Builder } from '../south-waterfront/models.js';
import { streetXZ } from './grade.mjs';

// Third Street stations in metres from Folsom. The 2026 Board of Appeals
// packet for 311 Third (exhibits C-3/C-5 and drawings A0.2/A0.5) identifies
// the stepped entrance, three door groups, window dining and projecting sign.
import { createShopDoors } from '../pier39/shop-entrance.mjs';
import { restaurantStart, restaurantEnd, restaurantDoors as doors, restaurantLeaf, frontV,
  floorY, nearRestaurant, entryLocal, galleryPosts, postV, tableStations } from './restaurant-entry.mjs';
export { restaurantStart, restaurantEnd };
const curb = 12.5;
const heading = Math.atan2(47.59, 46.63);
const metal = [.10,.112,.115], bronze = [.31,.23,.13], wood = [.17,.095,.057];
const dark = [.036,.033,.029], seat = [.12,.064,.038], cement = [.28,.28,.255];
const fascia = [.07,.21,.216], jamb = [.21,.235,.222];

export function addGoldenEye(root, shell) {
  const panes = new Builder(), decals = new Builder(), uv = [];
  const position = (u,v,y) => {const [x,z] = streetXZ(u,curb+v); return [x,y,z];};
  const box = (u,v,y,w,h,d,color) => {
    const [x,,z] = position(u,v,y);
    shell.box(x,y,z,w,h,d,heading,color);
  };
  const floor = floorY;
  const ceiling = floor+3.54;
  // Interior is behind the recessed glass, with a deep ceiling and returns.
  const length = restaurantEnd-restaurantStart;
  const middle = (restaurantStart+restaurantEnd)/2;
  // The raised courtyard has a separate surface behind the active window bays.
  // The visible dining room ends before the hillside rises into the rear wall.
  box(middle,1.95,floor-.14,length,.14,4.3,cement);
  box(middle,3.87,floor,length,3.6,.20,dark);
  for(let u=restaurantStart+.3;u<restaurantEnd;u+=1.35) {
    box(u,3.74,floor+.14,1.26,1.06,.078,wood);
    box(u,3.75,floor+1.20,1.33,.035,.095,bronze);
  }
  box(middle,1.9,ceiling,length,.16,4.5,dark);
  for(const end of [restaurantStart,restaurantEnd]) box(end,1.93,floor,.13,3.56,4.0,dark);
  const glass = (a,b,depth,low,high) => {
    panes.quad(position(a,depth,low),position(a,depth,high),
               position(b,depth,high),position(b,depth,low),[1,1,1]);
  };
  const panel = (u,w,depth) => {
    const top=ceiling-.53;
    glass(u-w/2+.035,u+w/2-.035,depth,floor+.085,top);
    glass(u-w/2+.035,u+w/2-.035,depth,top+.065,ceiling-.08);
    box(u-w/2,depth,floor,.068,ceiling-floor,.105,metal);
    box(u,depth,top,w,.063,.107,metal);
    box(u,depth,floor+.05,w,.065,.107,jamb);
  };
  let cursor = restaurantStart;
  // Set the recessed northwest bays back in successive steps; keep doors
  // paired while the adjoining fixed panes follow the available wall length.
  const windowsTo = (end,depth) => {
    const length=end-cursor, count=Math.max(1,Math.round(length/1.35));
    for(let i=0;i<count;i++)panel(cursor+(i+.5)*length/count,length/count,depth);
    cursor=end;
  };
  windowsTo(38.4,3.1); windowsTo(41.6,2.1); windowsTo(43.7,1.5);
  for(const [at,v1,v2] of [[38.4,3.1,2.1],[41.6,2.1,1.5],[43.7,1.5,1]]) {
    box(at,(v1+v2)/2,floor,.12,ceiling-floor,v1-v2+.09,jamb);
  }
  for(const centre of doors) {
    windowsTo(centre-.98,1);
    const top=floor+2.35;
    for (const side of [-1,1]) {
      const u=centre+side*restaurantLeaf;
      box(u,1,floor,.064,ceiling-floor,.105,metal);
      glass(Math.min(centre,u)+.03,Math.max(centre,u)-.03,1,top+.065,ceiling-.08);
    }
    box(centre,1,top,2*restaurantLeaf,.063,.107,metal);
    cursor=centre+.98;
  }
  windowsTo(restaurantEnd,1);
  for(const u of galleryPosts) {
    box(u,postV-curb,floor,.37,ceiling-floor,.43,fascia);
    box(u,postV-curb,floor,.44,.16,.47,cement);
  }
  for(const u of tableStations) {
    box(u,1.99,floor+.71,.76,.06,.64,wood);
    box(u,1.99,floor+.04,.12,.67,.12,metal);
    for(const side of [-1,1]) {
      box(u+side*.57,2.0,floor+.05,.13,.34,.13,metal);
      box(u+side*.57,2.0,floor+.39,.38,.09,.42,seat);
      box(u+side*.73,2.0,floor+.39,.055,.42,.40,wood);
    }
  }
  box(59,3.25,floor,9.2,1.03,.48,wood);
  box(59,3.25,floor+1.03,9.35,.075,.59,bronze);
  for(const u of [54.8,57.2,59.6,62]) {
    box(u,3.65,floor+1.88,2.10,.055,.25,wood);
    for(const offset of [-.7,-.48,.04,.22,.67])
      box(u+offset,3.61,floor+1.94,.09,.23+Math.abs(offset)*.17,.095,bronze);
  }
  for(const u of [48.6,54,59.4,64.8,70.2,78]) {
    box(u,2.45,ceiling-.53,.021,.53,.021,metal);
    box(u,2.45,ceiling-.62,.22,.10,.22,[.78,.61,.33]);
  }
  const sign=(points,lower) => {
    decals.quad(...points,[1,1,1]);
    const lo = lower ? .003 : .503, hi = lower ? .497 : .997;
    uv.push(0,lo,1,lo,1,hi,0,lo,1,hi,0,hi);
  };
  box(48.7,.56,ceiling-.43,6.7,.46,.14,dark);
  sign([[45.35,.48,ceiling-.41],[52.05,.48,ceiling-.41],[52.05,.48,ceiling+.01],[45.35,.48,ceiling+.01]].map(p=>position(...p)),false);
  const blade=65.7;
  box(blade,-.48,ceiling-.58,.14,.56,1.37,metal);
  box(blade,-.14,ceiling+.01,.085,.24,.40,metal);
  for(const side of [-1,1]){
    const u=blade+side*.071, front=side===1?-1.12:.14, back=side===1?.14:-1.12;
    sign([position(u,front,ceiling-.54),position(u,back,ceiling-.54),
          position(u,back,ceiling-.07),position(u,front,ceiling-.07)],true);
  }
  const local=root.matrixWorld.clone().invert();
  const paneMesh=new T.Mesh(panes.geometry().applyMatrix4(local),new T.MeshStandardMaterial({
    name:'Third Street clear shop windows',color:0x647c79,metalness:.24,roughness:.135,
    transparent:true,opacity:.29,depthWrite:false,side:T.DoubleSide,forceSinglePass:true
  }));
  paneMesh.name='311 Third display and door glass';root.add(paneMesh);
  const geom=decals.geometry().applyMatrix4(local);
  geom.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  const material=new T.MeshStandardMaterial({name:'Golden Eye shop signs',side:T.DoubleSide,roughness:.69});
  if(typeof document!=='undefined'){
    material.map=new T.TextureLoader().load(new URL('./golden-eye-signs.webp',import.meta.url).href);
    material.map.colorSpace=T.SRGBColorSpace;material.map.anisotropy=roleAnisotropy('sign',4);
  }
  const signs=new T.Mesh(geom,material);signs.name='311 Third fascia and projecting sign';
  root.add(signs);
}

// Each pair hinges toward the sidewalk, as drawn on the tenant floor plan.
// Batched static framing and transoms stay part of the streamed facade.
export function addRestaurantDoors(scene) {
  const group = new T.Group();
  group.name='Golden Eye Social · entrance doors';
  const [x,z]=streetXZ(0,frontV);
  group.position.set(x,floorY,z);
  group.rotation.y=-heading;
  scene.add(group);
  const frameMat=new T.MeshStandardMaterial({vertexColors:true,roughness:.55,metalness:.28});
  const glassMat=new T.MeshStandardMaterial({color:0x647c79,metalness:.24,roughness:.135,
    transparent:true,opacity:.29,depthWrite:false,side:T.DoubleSide,forceSinglePass:true});
  const banks=doors.map(centre=>[-1,1].map(side=>{
    const pivot=new T.Group(), width=restaurantLeaf-.025, cx=-side*restaurantLeaf/2;
    pivot.name='311 Third hinged glass leaf';
    pivot.position.x=centre+side*restaurantLeaf;
    const frame=new Builder();
    for(const edge of [-1,1]) frame.box(cx+edge*(width/2-.025),.015,0,.05,2.31,.075,0,metal);
    frame.box(cx,.016,0,width,.145,.078,0,jamb);
    frame.box(cx,2.255,0,width,.072,.078,0,metal);
    const handle=cx-side*(width/2-.115);
    frame.box(handle,.85,.069,.036,.42,.051,0,bronze);
    for(const y of [.87,1.22])frame.box(handle,y,.04,.036,.035,.057,0,bronze);
    const metalwork=new T.Mesh(frame.geometry(),frameMat);
    metalwork.castShadow=true;metalwork.receiveShadow=true;pivot.add(metalwork);
    const glass=new T.Mesh(new T.PlaneGeometry(width-.10,2.094),glassMat);
    glass.position.set(cx,1.208,0);pivot.add(glass);
    group.add(pivot);return pivot;
  }));
  const controller=createShopDoors((bank,angle)=>{
    banks[bank].forEach((pivot,i)=>{pivot.rotation.y=(i ? 1 : -1)*angle;});
  },{centres:doors,leaf:restaurantLeaf,swing:-1,local:entryLocal,point:(u,d)=>streetXZ(u,frontV+d),near:nearRestaurant});
  return controller;
}
