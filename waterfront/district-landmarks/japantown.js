import * as T from 'three';
import { roleAnisotropy } from '../look/texture-roles.mjs';
import {SculptureKit} from '../public-art/sculpture-kit.js';
import {PAGODA,FOUNTAIN,MALL_GATE,MALL_HEADING,localPoint} from './sites.mjs';
import basinStone from './surfaces/osaka-basin-stone.webp';
import cobblestones from './surfaces/osaka-cobbles.webp';

const tau=2*Math.PI;
function cylinder(kit,y,bottom,top,height,color,sides=56) {
  kit.add(new T.CylinderGeometry(top,bottom,height,sides),color,[0,y,0]);
}
function along(kit,angle,radius,y,dimensions,color) {
  kit.box([radius*Math.sin(angle),y,radius*Math.cos(angle)],dimensions,color,[0,angle,0]);
}
export function peacePagodaGeometry() {
  const k=new SculptureKit();
  const stone=0xc0beb4, shadow=0x89877f, copper=0x596c67, cap=0x8c9181;
  for(let i=0;i<5;i++) cylinder(k,.085+i*.14,4.4-i*.27,4.4-i*.27,.16,i<3?0x9d9d93:0xa9a99e,5);
  for(let j=0;j<12;j++) along(k,j*tau/12,1.83,11.1,[.43,20.86,.61],stone);
  cylinder(k,13.8,1.22,1.06,16.2,shadow);
  const tiers=[[6.15,7.01],[10.2,6.55],[13.98,6.10],[17.72,5.62],[21.48,5.18]];
  for(const [y,r] of tiers) {
    cylinder(k,y-.10,r*.985,r,.21,stone);
    cylinder(k,y+.15,r,r*.88,.32,copper);
    cylinder(k,y+.48,r*.88,r*.62,.36,copper);
    cylinder(k,y+.90,r*.62,1.48,.53,0x475a55);
    for(let i=0;i<36;i++) {
      const a=i*tau/36;
      along(k,a,(r+1.65)/2,y-.26,[.14,.25,r-1.65],i%3===0?stone:0xaaa99e);
      k.rod([r*Math.sin(a),y+.06,r*Math.cos(a)],[1.5*Math.sin(a),y+1.15,1.5*Math.cos(a)],.026,cap);
    }
  }
  cylinder(k,23.05,1.25,.64,1.05,copper);
  cylinder(k,26.04,.31,.21,5.5,0x665a37,28);
  for(let i=0;i<9;i++){
    const y=23.58+i*.52,r=.96-i*.027;
    k.add(new T.TorusGeometry(r,.081,7,42),0x9b905c,[0,y,0],[Math.PI/2,0,0]);
    for(let n=0;n<4;n++)along(k,n*Math.PI/2,r*.5,y,[.075,.075,r],0x918355);
  }
  k.ellipsoid([0,28.85,0],[.68,.78,.68],0xb49b51);
  cylinder(k,29.73,.40,.08,.85,0xaa8d42,24);
  k.ellipsoid([0,30.29,0],[.19,.19,.19],0xdbbc69);
  return k.finish();
}

export function fountainGeometry() {
  const k=new SculptureKit(), bronze=0x574a38;
  cylinder(k,.17,2.65,2.65,.14,0x888173);
  for(let j=0;j<36;j++){
    const a=tau*j/36;
    along(k,a,2.88,.52,[.49,.11,.41],j%3===0?0x968c79:0xa09787);
  }
  cylinder(k,.65,.15,.18,1.1,bronze,12);
  // Below the closed flower is a second, shallow folded bronze bowl.
  for(let i=0;i<14;i++){
    const a=tau*i/14;
    const polar=(r,y,b)=>[r*Math.sin(b),y,r*Math.cos(b)];
    const tip=polar(.84,.94,a),fold=polar(.86,1.06,a+tau/28),next=polar(.84,.94,a+tau/14);
    k.panel([polar(.14,.79,a),tip,fold,next],bronze);
    const base=polar(.19,1.02,a),ridge=polar(.52,1.43,a+tau/28);
    const outer=polar(.43,1.40,a),end=polar(.43,1.40,a+tau/14),top=polar(.19,1.75,a);
    k.panel([base,outer,ridge],0x514737);k.panel([base,ridge,end],0x655947);
    k.panel([outer,top,ridge],0x776b59);k.panel([ridge,top,end],0x504735);
  }
  cylinder(k,1.80,.20,.16,.14,bronze,18);
  return k.finish();
}

export function mallGateGeometry() {
  const k=new SculptureKit(), timber=0x794832;
  for(const x of [-3.58,3.58])for(const z of [-1.1,1.1]){
    k.add(new T.CylinderGeometry(.43,.5,3.30,20),0xa4a398,[x,1.65,z]);
    k.box([x,3.73,z],[.43,1.08,.45],timber);
  }
  for(const z of [-1.1,1.1])k.box([0,3.69,z],[8.75,.38,.38],0x74472f);
  for(const x of [-3.58,3.58])k.box([x,3.92,0],[.38,.34,3.75],timber);
  for(let i=0;i<13;i++)k.box([(i-6)*.67,4.22,0],[.23,.32,4.25],0x90543a);
  for(const z of [-1.53,-.52,.52,1.53])k.box([0,4.48,z],[9.75,.26,.22],timber);
  return k.finish();
}
export function addJapantown(parent,ground,material) {
  for(const [site,name,geometry,heading] of [[PAGODA,'Peace Pagoda',peacePagodaGeometry,0],[FOUNTAIN,'Osaka Way origami fountain',fountainGeometry,0],[MALL_GATE,'Osaka Way Sutter gateway',mallGateGeometry,MALL_HEADING]]) {
    const mesh=new T.Mesh(geometry(),material);
    mesh.name=name;mesh.position.set(site.x,ground(site.x,site.z)+(site === FOUNTAIN ? .19 : 0),site.z);mesh.rotation.y=heading;
    parent.add(mesh);
  }
  addMallPaving(parent,ground,material);
}

function tiledMaterial(url,repeat) {
  const map=new T.TextureLoader().load(url);
  map.colorSpace=T.SRGBColorSpace;map.wrapS=map.wrapT=T.RepeatWrapping;
  map.repeat.set(...repeat);map.anisotropy=roleAnisotropy('ground',4);
  return new T.MeshStandardMaterial({map,roughness:.96,side:T.DoubleSide});
}

function addMallPaving(parent,ground,material) {
  const floor=ground(FOUNTAIN.x,FOUNTAIN.z);
  const surround=new T.Mesh(new T.CylinderGeometry(3.08,3.20,.47,54,1,true),tiledMaterial(basinStone,[12,1]));
  surround.position.set(FOUNTAIN.x,floor+.445,FOUNTAIN.z);parent.add(surround);
  const positions=[],uv=[],faces=[];
  // The cobbled stream widens into an oval around the basin and curves down the mall.
  for(let d=-60;d<=24;d++){
    const width=1.55+2.7*Math.exp(-((d/6)**2));
    const center=1.15*Math.sin(d*.115);
    for(let i=0;i<=8;i++){
      const u=center+width*(i/4-1);
      const [x,z]=localPoint(FOUNTAIN,MALL_HEADING,u,d);
      positions.push(x,ground(x,z)+.29,z);uv.push(u/2.3,d/1.6);
      if(d>-60&&i>0){const n=positions.length/3-1;faces.push(n-10,n-1,n,n-10,n,n-9);}
    }
  }
  const geometry=new T.BufferGeometry();
  geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  geometry.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  geometry.setIndex(faces);geometry.computeVertexNormals();
  const paving=new T.Mesh(geometry,tiledMaterial(cobblestones,[1,1]));
  paving.name='Buchanan Mall cobblestone stream';parent.add(paving);
  const details=new SculptureKit(false);
  for(const [u,d] of [[4.7,5.1],[-4.8,-13.2],[4.85,-29.7]]) {
    const [x,z]=localPoint(FOUNTAIN,MALL_HEADING,u,d),y=ground(x,z);
    details.add(new T.CylinderGeometry(.57,.48,.73,16),0x99988c,[x,y+.37,z]);
    details.rod([x,y+.7,z],[x+.08,y+1.66,z],.075,0x71624b,.04);
    details.ellipsoid([x-.12,y+1.19,z],[.61,.29,.45],0x455434);
    details.ellipsoid([x+.09,y+1.63,z],[.44,.29,.40],0x53643c);
  }
  for(const d of [-33,-14]) {
    const ends=[-6,0,6].map(u=>{
      const [x,z]=localPoint(FOUNTAIN,MALL_HEADING,u,d);
      return [x,ground(x,z)+5.75+.42*(u/6)**2,z];
    });
    details.tube(ends,.019,0x373b38);
    for(let u=-5;u<=5;u+=1.25){
      const [x,z]=localPoint(FOUNTAIN,MALL_HEADING,u,d),y=ground(x,z)+5.75+.42*(u/6)**2;
      details.rod([x,y,z],[x,y-.12,z],.024,0x47423a);
      details.ellipsoid([x,y-.17,z],[.045,.06,.045],0xe9d6ab);
    }
  }
  parent.add(new T.Mesh(details.finish(),material));
}
