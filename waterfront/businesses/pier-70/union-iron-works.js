import * as T from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import { NEAR_SIGHT_M, onNearSight } from '../../air-perf/near-sight.mjs';
import parcel from './building-104.json' with {type:'json'};

export {parcel as unionIronWorksParcel};

const facadeUrl=new URL('./104-street.webp',import.meta.url).href, westUrl=new URL('./104-west.webp',import.meta.url).href;
// The mean color of each picture: the walls from farther away than anybody fetches them.
const facadeMean=0x7b645f, westMean=0x76564a;

// The south face is the 46.32 m surveyed edge on 20th Street. Dimensions of the
// original office and its roof follow the Port's National Register nomination.
const west=parcel.footprint[3], east=parcel.footprint[4];
const width=Math.hypot(east[0]-west[0],east[1]-west[1]), half=width/2;
const eave=13.6, ridge=18.3, depth=15.1, spring=3.97, opening=1.36;
const cameraCenter=[(west[0]+east[0])/2,parcel.baseY,(west[1]+east[1])/2];

function label(text,fg,bg,ratio) {
  const canvas=document.createElement('canvas');canvas.width=320;canvas.height=Math.round(320/ratio);
  const ctx=canvas.getContext('2d');
  ctx.fillStyle=bg;ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.fillStyle=fg;ctx.font='500 '+Math.round(canvas.height*.79)+'px Arial';
  ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(text,160,canvas.height*.53);
  const map=new T.CanvasTexture(canvas);map.colorSpace=T.SRGBColorSpace;map.anisotropy=8;
  return new T.MeshBasicMaterial({map});
}

export function buildUnionIronWorks() {
  const group=new T.Group(), buckets=new Map();
  group.name='560 20th Street · Union Iron Works office';
  group.rotation.y=Math.atan2(west[1]-east[1],east[0]-west[0]);
  group.position.fromArray(cameraCenter);
  const material=(color,roughness=.85)=>new T.MeshStandardMaterial({color,roughness,side:T.DoubleSide});
  const masonry=material(0x965d4e), sandstone=material(0x967b6b), granite=material(0x9d998d);
  const cornice=material(0x384846), tile=material(0x955c46), trim=material(0x533728);
  const glass=material(0x4b6063,.3), ceiling=material(0xd9cab0), iron=material(0x474a42,.47);
  const face=material(facadeMean), westFace=material(westMean);
  for(const mat of [face,westFace]){mat.emissive.copy(mat.color);mat.emissiveIntensity=.16;}
  const parts=(mat,geometry)=>{
    const g=geometry.index?geometry.toNonIndexed():geometry;
    if(g!==geometry)geometry.dispose();
    if(!g.getAttribute('uv'))g.setAttribute('uv',new T.Float32BufferAttribute(new Array(g.getAttribute('position').count*2).fill(0),2));
    if(!buckets.has(mat))buckets.set(mat,[]);
    buckets.get(mat).push(g);
  };
  function box(x,y,z,w,h,d,mat) {parts(mat,new T.BoxGeometry(w,h,d).translate(x,y,z));}
  function quad(points,mat,uv) {
    const order=points.length===3?[0,1,2]:[0,1,2,0,2,3];
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(order.flatMap(i=>points[i]),3));
    if(uv)g.setAttribute('uv',new T.Float32BufferAttribute(order.flatMap(i=>uv[i]),2));
    g.computeVertexNormals();parts(mat,g);
  }
  // Continuous photographic UVs across the cornice, projecting portico and
  // brick wings. The arch is a hole through to a modeled flight of steps.
  function front(points) {quad(points,face,points.map(([x,y])=>[.5+x/width,y/eave]));}
  function panel(left,right,low,high,z) {
    front([[left,low,z],[right,low,z],[right,high,z],[left,high,z]]);
  }
  const lip=.62, portal=3.18, portalTop=6.83;
  panel(-half,-portal,0,eave,0);panel(portal,half,0,eave,0);
  panel(-portal,portal,portalTop,eave,0);
  panel(-portal,-opening,0,portalTop,lip);panel(opening,portal,0,portalTop,lip);
  for(const x of [-portal,portal])quad([[x,0,0],[x,0,lip],[x,portalTop,lip],[x,portalTop,0]],sandstone);
  box(0,portalTop+.045,lip/2,portal*2+.16,.09,lip+.12,sandstone);
  const back=-3.55,steps=10,run=(lip-back)/steps;
  for(let i=0;i<steps;i++){
    const h=.155*(i+1);
    box(0,h/2,lip-(i+.5)*run,opening*2,h,run+.004,granite);
  }
  for(const x of [-opening,opening]){
    quad([[x,0,lip],[x,0,back],[x,spring,back],[x,spring,lip]],sandstone);
    const rail=new T.CylinderGeometry(.027,.027,Math.hypot(1.43,lip-back),8);
    rail.rotateX(-Math.atan2(lip-back,1.43));
    rail.translate(x*.94,1.65,(lip+back)/2);parts(iron,rail);
  }
  for(let i=0;i<32;i++){
    const t0=Math.PI*i/32,t1=Math.PI*(i+1)/32;
    const x0=-opening*Math.cos(t0),y0=spring+opening*Math.sin(t0);
    const x1=-opening*Math.cos(t1),y1=spring+opening*Math.sin(t1);
    front([[x0,y0,lip],[x1,y1,lip],[x1,portalTop,lip],[x0,portalTop,lip]]);
    quad([[x0,y0,lip],[x0,y0,back],[x1,y1,back],[x1,y1,lip]],ceiling);
    if(i%4===0)quad([[x0,y0,lip],[x0,y0,back],[x0+.035,y0-.015,back],[x0+.035,y0-.015,lip]],sandstone);
  }
  // Recessed timber doors and the curved fanlight at the head of the stone stair.
  const amber=material(0xb89b76,.46), highlight=material(0x9b7150,.43), brass=material(0xb7a070,.28);
  box(0,3.25,back-.06,2*opening,4.2,.12,trim);
  for(const s of [-1,1]){
    box(s*.63,3.03,back+.025,.94,2.55,.08,glass);
    box(s*.62,2.01,back+.08,.91,.90,.07,trim);
    for(const shift of [-.2,.2]){
      box(s*.62+shift,1.97,back+.128,.32,.62,.025,highlight);
      box(s*.62+shift,1.97,back+.150,.26,.54,.02,trim);
    }
    box(s*1.17,3.03,back+.12,.12,2.96,.14,highlight);
    box(s*.12,3.03,back+.11,.07,2.96,.12,highlight);
    box(s*.18,2.78,back+.15,.042,.32,.055,brass);
  }
  box(0,4.41,back+.08,2.4,.13,.14,highlight);
  for(let i=0;i<24;i++){
    const a=Math.PI*i/24,b=Math.PI*(i+1)/24;
    quad([[0,4.44,back+.05],[1.18*Math.cos(a),4.44+.69*Math.sin(a),back+.05],
      [1.18*Math.cos(b),4.44+.69*Math.sin(b),back+.05]],glass);
  }
  box(0,4.71,back+.095,.74,.28,.02,label('560','#fcf3dc','#485451',2.64));
  box(.45,2.66,back+.085,.51,.80,.028,amber);
  box(.45,2.70,back+.115,.32,.32,.02,label('Y','#fff','#da5918',1));
  for(let n=0;n<=4;n++){
    const z=back+(lip-back)*n/4;
    for(let i=0;i<24;i++){
      const a=Math.PI*i/24,b=Math.PI*(i+1)/24;
      const ax=opening*.98*Math.cos(a),ay=spring+opening*.98*Math.sin(a);
      const bx=opening*.98*Math.cos(b),by=spring+opening*.98*Math.sin(b);
      quad([[ax,ay,z],[bx,by,z],[bx,by,z-.11],[ax,ay,z-.11]],amber);
    }
  }
  // The projecting sills retain the registration of the photographed bays.
  for(const c of [75,154,236,319,403,490,577,654,740,827,905]){
    const x=(c/980-.5)*width;
    for(const v of [1-133/280,1-215/280]){
      if(c===490 && v<.3)continue;
      const y=v*eave;
      panel(x-.97,x+.97,y-.085,y+.025,.095);
      quad([[x-.97,y+.025,0],[x+.97,y+.025,0],[x+.97,y+.025,.095],[x-.97,y+.025,.095]],sandstone);
    }
  }

  const mapStrip=(coords,u0,u1)=>quad(coords,face,[[u0,0],[u1,0],[u1,1],[u0,1]]);
  quad([[-half,0,-depth],[-half,0,0],[-half,eave,0],[-half,eave,-depth]],westFace,[[0,0],[1,0],[1,1],[0,1]]);
  mapStrip([[half,0,-depth],[half,0,0],[half,eave,0],[half,eave,-depth]],.04,.31);
  mapStrip([[half,0,-depth],[-half,0,-depth],[-half,eave,-depth],[half,eave,-depth]],.03,.43);
  box(0,-.55,-depth/2,width,1.1,depth,masonry);
  for(const [h,over,thick] of [[eave-.13,.18,.24],[eave+.03,.36,.13]])
    box(0,h,-depth/2,width+2*over,thick,depth+2*over,cornice);
  const roof=[[ -half-.31,eave+.13,.31],[half+.31,eave+.13,.31],[half+.31,eave+.13,-depth-.31],[-half-.31,eave+.13,-depth-.31]];
  const r0=[-half+depth/2,ridge,-depth/2],r1=[half-depth/2,ridge,-depth/2];
  quad([roof[0],roof[1],r1,r0],tile);quad([roof[1],roof[2],r1],tile);
  quad([roof[2],roof[3],r0,r1],tile);quad([roof[3],roof[0],r0],tile);
  // Small tile courses read across the hip planes from an elevated camera.
  for(let i=1;i<19;i++){
    const t=i/19, roofWidth=width+.62-(depth+.62)*t;
    for(const z of [.31+(-depth/2-.31)*t,-depth-.31+(depth/2+.31)*t])
      box(0,eave+.14+(ridge-eave-.13)*t,z,roofWidth,.035,.05,tile);
  }
  // The city footprint also contains the later rear infill and the low check house.
  box(0,5,-depth-2.6,width-2.2,10,5.2,masonry);
  box(half+3.4,2.7,-3.7,7.15,5.4,7.5,masonry);
  box(half+3.4,5.43,-3.7,7.4,.18,7.8,cornice);
  for(const [mat,geos] of buckets){
    const geometry=mergeGeometries(geos);
    const mesh=new T.Mesh(geometry,mat);
    mesh.receiveShadow=true;mesh.castShadow=true;group.add(mesh);
    geos.forEach(g=>g.dispose());
    if(mat===face || mat===westFace)onNearSight([mesh],group.position,NEAR_SIGHT_M,()=>{
      new T.TextureLoader().load(mat===westFace ? westUrl : facadeUrl,map=>{
        map.colorSpace=T.SRGBColorSpace;map.anisotropy=8;
        mat.map=map;mat.emissiveMap=map;mat.color.setHex(0xffffff);mat.emissive.setHex(0xffffff);mat.needsUpdate=true;
      });
    });
  }
  return group;
}
