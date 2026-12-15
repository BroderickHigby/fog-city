// Single-ended Powell car. Local -z is the open grip end. Geometry is original. Car 23
// uses rectified 2025 panels credited in the in-game photo credits.
import * as T from 'three';
import { roleAnisotropy } from '../look/texture-roles.mjs';
import {Builder,rgb} from '../marina-landmarks/geometry.js';

const walnut=rgb('#765235'),oak=rgb('#b7844a'),lightOak=rgb('#c39558'),cream=rgb('#e0cb9f');
const oxblood=rgb('#833e34'),brown=rgb('#59352c'),celadon=rgb('#c7d9d3');
const iron=rgb('#3d403e'),brass=rgb('#ae9061'),glass=rgb('#596969'),charcoal=rgb('#484942');
const roof=rgb('#b69e76'),lining=rgb('#997b54');
const paint=new T.MeshStandardMaterial({vertexColors:true,roughness:.77});
let lettering,photographed;
function letterMaterial(){
  if(!lettering){
    const map=typeof document==='undefined'?null:new T.TextureLoader().load(new URL('./car-boards.webp',import.meta.url).href);
    if(map){map.colorSpace=T.SRGBColorSpace;map.anisotropy=roleAnisotropy('prop',8);}
    lettering=new T.MeshStandardMaterial({map,side:T.DoubleSide,roughness:.82});
  }
  return lettering;
}

export function cableCar(number,detailed){
  const kit=new Builder(),group=new T.Group(),positions=[],uv=[];
  const photoVertices=[],photoUV=[];
  function photoPanel(pts,row,flip=false) {
    const left=flip?.998:.002,right=1-left,low=1-(row+1)/3+.002,high=1-row/3-.002;
    const tex=[[left,low],[right,low],[right,high],[left,high]];
    for(const i of [0,1,2,0,2,3]){photoVertices.push(...pts[i]);photoUV.push(...tex[i]);}
  }
  const box=(x,y,z,w,h,l,c)=>kit.box(x,y,z,l,w,h,0,c,{bottom:true});
  const rod=(a,b,r,c=iron)=>kit.rod(a,b,r,c,8);
  const panel=(pts,row,flip=false)=>{
    const lo=1-(row+1)*.25+.003,hi=1-row*.25-.003;
    const u=flip?[1,0]:[0,1],tex=[[u[0],lo],[u[1],lo],[u[1],hi],[u[0],hi]];
    for(const i of [0,1,2,0,2,3]){positions.push(...pts[i]);uv.push(...tex[i]);}
  };
  function curvedRoof(start,end,half,eave,crown,col){
    const profile=[[-half,eave-.075],[half,eave-.075]];
    for(let i=0;i<=12;i++){
      const t=i/12,x=half*Math.cos(t*Math.PI);
      profile.push([x,eave+crown*Math.sin(Math.PI*t)]);
    }
    kit.extrude(profile,(x,y,t)=>[x,y,start+(end-start)*t],col,{capColor:lining});
  }
  box(0,.33,0,1.69,.25,7.15,iron);box(0,.58,0,2.26,.12,8.29,celadon);
  box(0,.70,0,2.12,.09,8.07,walnut);
  for(const s of [-1,1]){
    box(s*1.18,.32,-1.75,.24,.07,4.28,iron);
    box(s*1.18,.395,-1.75,.24,.035,4.28,cream);
  }
  // Each wheel is a capped disc. The traction equipment is recessed between
  // the trucks, leaving daylight behind the spoke and stepboard silhouettes.
  for(const centre of [-2.2,2.2]){
    box(0,.26,centre,1.13,.24,1.43,iron);
    for(const z of [centre-.39,centre+.39]){
      rod([-.69,.31,z],[.69,.31,z],.09,iron);
      for(const side of [-1,1])for(let j=0;j<18;j++){
        const disk=(rad,a,x)=>[x,.30+rad*Math.cos(a),z+rad*Math.sin(a)];
        const a=j*Math.PI*2/18,b=(j+1)*Math.PI*2/18,x=.638*side;
        const outer=disk(.30,a,x),q=disk(.30,b,x);
        kit.triFacing([x,.30,z],outer,q,iron,[side,0,0]);
        kit.quadFacing(outer,q,disk(.30,b,x-.09*side),disk(.30,a,x-.09*side),charcoal,[0,Math.cos(a),Math.sin(a)]);
        if(detailed)kit.triFacing([x+.003*side,.30,z],disk(.095,a,x+.003*side),disk(.095,b,x+.003*side),brass,[side,0,0]);
      }
    }
  }
  for(const side of [-1,1]){
    const x=side*1.065;
    box(x, .79,1.64,.09,.76,3.98,number===23?oxblood:rgb('#a8773f'));
    box(x,1.55,1.64,.095,.064,3.99,cream);
    box(x,2.51,1.64,.10,.092,4.02,cream);
    for(let j=0;j<5;j++){
      const z=-.32+j*.988;
      box(x,1.59,z,.094,.92,.082,lightOak);
      if(detailed&&j<4){
        box(x,2.32,z+.495,.090,.032,.90,walnut);
        box(side*.74,.94,z+.49,.40,.11,.90,oak);
      }
    }
    if(!detailed)box(x,1.62,1.64,.015,.85,3.93,glass);
    const f=side*1.121;
    const band=(lo,hi)=>[[f,lo,-.32],[f,lo,3.59],[f,hi,3.59],[f,hi,-.32]];
    if(number===23){
      photoPanel(band(.79,1.55),1,side>0);photoPanel(band(1.59,2.52),0,side>0);
    }else{
      panel(band(.80,1.06),1,side>0);
      box(x,1.39,1.65,.113,.029,3.96,brass);
    }
    for(const z of [-3.88,-2.71,-1.54,-.38,3.64,4.02]){
      box(side*1.04,.79,z,.054,1.86,.055,walnut);
      if(detailed){
        rod([side*1.046,1.04,z],[side*1.046,2.54,z],.017,brass);
        rod([side*1.04,2.40,z],[side*.80,2.64,z],.019,brass);
        rod([side*1.04,2.40,z],[side*1.04,2.64,z+.16],.016,brass);
      }
    }
    // Continuous bench backs with varnished slats on the open grip end.
    box(side*.42,.82,-2.1,.37,.22,3.30,walnut);
    box(side*.60,1.04,-2.1,.72,.11,3.42,oak);
    box(side*.29,1.12,-2.1,.064,.42,3.40,oak);
    if(detailed){
      for(let j=0;j<5;j++){
        box(side*(.32+j*.136),1.154,-2.1,.016,.010,3.4,walnut);
        box(side*.33,1.13+j*.08,-2.1,.014,.014,3.40,lightOak);
      }
      for(let j=0;j<5;j++){
        const z=3.64+j*.065;
        rod([side*1.02,.86,z],[side*1.02,1.90,z+.21],.012,iron);
        rod([side*1.02,1.90,z],[side*1.02,.86,z+.21],.012,iron);
      }
    }
  }
  for(const face of [-.33,3.64]){
    box(0,.80,face,2.08,.75,.072,brown);
    for(const x of [-1,0,1])box(x,1.54,face,.085,.98,.07,lightOak);
    box(0,2.48,face,2.06,.08,.07,cream);
  }
  for(const z of [-4.04,4.04]){
    box(0,.77,z,2.08,.66,.075,celadon);box(0,1.42,z,2.15,.045,.10,walnut);
    const f=z+Math.sign(z)*.054,pts=[[-1.01,.77,f],[1.01,.77,f],[1.01,1.43,f],[-1.01,1.43,f]];
    if(number===23&&z>0)photoPanel(pts,2);
    else panel(pts,z>0?3:2,z<0);
    for(const side of [-1,1])rod([side*1.016,1.44,z],[side*1.016,2.64,z],.023,brass);
  }
  curvedRoof(-4.27,4.27,1.225,2.65,.167,roof);
  for(const side of [-1,1]){
    box(side*1.211,2.63,0,.036,.048,8.43,walnut);
    box(side*1.223,2.671,0,.017,.024,8.44,cream);
  }
  box(0,2.79,0,1.14,.47,6.46,walnut);
  if(detailed)for(let z=-3.0;z<3.1;z+=.42)for(const side of [-1,1])box(side*.573,2.97,z,.018,.19,.28,glass);
  curvedRoof(-3.36,3.36,.70,3.25,.12,roof);
  for(const s of [-1,1]){
    const x=s*.595;
    panel([[x,2.945,-2.82],[x,2.945,2.82],[x,3.237,2.82],[x,3.237,-2.82]],0,s>0);
  }
  const hull=new T.Mesh(kit.geometry(),paint);hull.castShadow=hull.receiveShadow=true;group.add(hull);
  const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));g.computeVertexNormals();
  group.add(new T.Mesh(g,letterMaterial()));
  if(photoVertices.length){
    if(!photographed){
      const map=typeof document==='undefined'?null:new T.TextureLoader().load(new URL('./powell-23.webp',import.meta.url).href);
      if(map){map.colorSpace=T.SRGBColorSpace;map.anisotropy=roleAnisotropy('prop',8);}
      photographed=new T.MeshStandardMaterial({map,side:T.DoubleSide,roughness:.85});
    }
    const body=new T.BufferGeometry();body.setAttribute('position',new T.Float32BufferAttribute(photoVertices,3));body.setAttribute('uv',new T.Float32BufferAttribute(photoUV,2));body.computeVertexNormals();
    group.add(new T.Mesh(body,photographed));
  }
  group.name='Powell–Hyde car '+number;
  return group;
}
