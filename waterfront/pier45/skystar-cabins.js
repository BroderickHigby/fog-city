import * as T from 'three';
import {Builder, rgb} from '../marina-landmarks/geometry.js';

const paint = rgb('#e2e3de'), gasket = rgb('#384043'), cap = rgb('#d0d2ce');
const interior = rgb('#aba89c'), upholstery = rgb('#943d36');
// Outline in plan. Folding doors face the axle ends, broad curved windshields face along the rim.
const outline = [[-.76,-1.12],[.76,-1.12],[.94,-.96],[.94,.96],[.76,1.12],[-.76,1.12],[-.94,.96],[-.94,-.96]];
// y below the transverse pin, half-width and half-length multipliers.
const courses = [
  [-2.49,.76,.83],[-2.42,.90,.93],[-2.22,.98,.98],[-2.17,.99,.99],
  [-1.69,1.075,1],[-1.13,1.07,1],[-.68,.99,.98],[-.51,.93,.97],
  [-.46,.92,.96],[-.32,.86,.94],[-.26,.76,.89]
];
function vertex(i, level, t=0) {
  const a=outline[i], b=outline[(i+1)%8], [y,sx,sz]=courses[level];
  return [(a[0]+(b[0]-a[0])*t)*sx,y,(a[1]+(b[1]-a[1])*t)*sz];
}
function patch(b,face,level,l,r,col) {
  const a=vertex(face,level,l), d=vertex(face,level+1,l);
  const mid=vertex(face,level,.5);
  b.quadFacing(a,vertex(face,level,r),vertex(face,level+1,r),d,col,[mid[0],0,mid[2]]);
}
function markerLights(lamps,face,detail) {
  const eastWest=face===2||face===6;
  const normal=eastWest?[face===2?1:-1,0,0]:[0,0,face===4?1:-1];
  for(const [j,t,tint] of [[1,.51,'#e5fbff'],[8,.66,'#a7dcff']]){
    const point=(u,height)=>{
      const a=vertex(face,j,u),b=vertex(face,j+1,u);
      return [a[0]+(b[0]-a[0])*t+normal[0]*.045,a[1]+(b[1]-a[1])*t+height,a[2]+(b[2]-a[2])*t+normal[2]*.045];
    };
    const ribbon=(lo,hi,height,col)=>lamps.quadFacing(point(lo,-height),point(hi,-height),point(hi,height),point(lo,height),col,normal);
    const l=eastWest?.04:.10,r=1-l;
    ribbon(l,r,.061,rgb('#578cb0'));
    if(detail){
      const n=eastWest?15:8;
      for(let k=0;k<n;k++)ribbon(l+(r-l)*k/n,l+(r-l)*(k+.78)/n,.036,rgb(tint));
    }else ribbon(l,r,.043,rgb(tint));
  }
}
function cabinShell() {
  const body=new Builder(),glass=new Builder(),lamps=new Builder();
  // Keep the same exterior profile at both detail levels for stable approach silhouettes.
  for(let face=0;face<8;face++) {
    const door=face===0||face===4, brow=face===2||face===6;
    for(let j=0;j<courses.length-1;j++) {
      if(j<3||j>=7) {
        patch(body,face,j,0,1,j===2||j===7?gasket:paint);
        continue;
      }
      const post=door?.075:brow?.045:.26;
      patch(body,face,j,0,post,paint);patch(body,face,j,1-post,1,paint);
      if(door) {
        patch(glass,face,j,post,.474,rgb('#808c91'));patch(glass,face,j,.526,1-post,rgb('#808c91'));
        patch(body,face,j,.474,.495,paint);patch(body,face,j,.495,.505,gasket);patch(body,face,j,.505,.526,paint);
      } else patch(glass,face,j,post,1-post,brow?rgb('#8c999f'):rgb('#727d7f'));
    }
    if(brow||door)markerLights(lamps,face,true);
  }
  const bottom=outline.map((_,i)=>vertex(i,0)),top=outline.map((_,i)=>vertex(i,10));
  body.polygonFacing(bottom,cap,[0,-1,0]);body.polygonFacing(top,paint,[0,1,0]);
  const ceiling=outline.map((_,i)=>vertex(i,7));
  body.polygonFacing(ceiling,interior,[0,-1,0]);
  for(const z of [-.63,.63])body.box(0,-.54,z,.12,.35,.026,0,cap,{bottom:true});
  body.box(0,-2.32,0,1.98,1.60,.16,0,interior);
  for(const side of [-1,1]){
    body.box(side*.59,-1.85,0,1.83,.35,.12,0,upholstery,{bottom:true});
    body.box(side*.748,-1.70,0,1.84,.065,.27,0,upholstery);
    body.box(side*.68,-2.16,0,1.68,.09,.33,0,paint);
    for(const z of [-.62,.62])body.cylinder(side*.42,-2.16,z,.039,.32,gasket,6);
  }
  // The cross-roof HVAC enclosure and suspension straddle the cabin centerline.
  body.box(0,-.28,0,1.60,1.08,.19,0,cap);
  for(const side of [-1,1]){
    for(let j=-3;j<=3;j++)body.box(side*.552,-.232,j*.146,.085,.015,.084,0,gasket);
    for(let j=-.55;j<=.56;j+=.11) body.box(j,-.56,side*1.079,.035,.044,.11,0,gasket);
  }
  body.rod([0,-.03,-1.36],[0,-.03,1.36],.09,cap,10);
  for(const z of [-.82,.82])for(const x of [-.47,.47])
    body.rod([x,-.24,z],[0,-.03,z],.058,paint,8);
  return {body:body.geometry(),glass:glass.geometry(),lamps:lamps.geometry()};
}

// At skyline scale each windshield and bench occupy a few pixels. Bake their
// combined tone into the bowed outer shell to keep that silhouette in one draw.
function distantCabin(){
  const body=new Builder(),lamps=new Builder(),levels=[0,2,4,6,8,10];
  const glass=rgb('#66717a'),lowerGlass=rgb('#6c6765');
  for(let i=0;i<8;i++){
    for(let k=1;k<levels.length;k++){
      const lo=levels[k-1],hi=levels[k];
      const band=(l,r,col)=>{
        const a=vertex(i,lo,l),b=vertex(i,lo,r);
        body.quadFacing(a,b,vertex(i,hi,r),vertex(i,hi,l),col,[a[0]+b[0],0,a[2]+b[2]]);
      };
      if(k===1||k===5||i%2===1)band(0,1,paint);
      else {
        const shade=k===2?lowerGlass:glass;
        if(i===0||i===4){band(0,.478,shade);band(.478,.522,paint);band(.522,1,shade);}
        else band(0,1,shade);
      }
    }
    if(i%2===0)markerLights(lamps,i,false);
  }
  body.polygonFacing(outline.map((_,i)=>vertex(i,0)),cap,[0,-1,0]);
  body.polygonFacing(outline.map((_,i)=>vertex(i,10)),paint,[0,1,0]);
  body.box(0,-.28,0,1.60,1.08,.19,0,cap);
  return {body:body.geometry(),lamps:lamps.geometry()};
}
export function addCabins(group, positions, near, materials) {
  const cabin=near?cabinShell():distantCabin();
  const matrix=new T.Matrix4();
  function instance(name,geometry,material) {
    const mesh=new T.InstancedMesh(geometry,material,positions.length);
    for(const [i,[x,y,z]] of positions.entries())mesh.setMatrixAt(i,matrix.makeTranslation(x,y,z));
    mesh.instanceMatrix.needsUpdate=true;mesh.computeBoundingSphere();
    mesh.name=name;mesh.receiveShadow=true;group.add(mesh);return mesh;
  }
  const shell=instance(near?'Painted cabin shells, roof vents and benches':'Distant glazed cabins',cabin.body,materials.paint);
  shell.castShadow=true;
  if(near){
    instance('Bowed tinted cabin glazing',cabin.glass,materials.glass);
    // Adapted, perspective-rectified undertray photograph, Sharon Mollerus, CC BY 4.0.
    const pts=outline.map((_,i)=>vertex(i,0)),pos=[],uv=[];
    for(let i=0;i<8;i++){
      for(const [x,y,z] of [[0,-2.49,0],pts[i],pts[(i+1)%8]]){
        pos.push(x,y-.006,z);uv.push(.5+x/1.429,.5+z/1.859);
      }
    }
    const plate=new T.BufferGeometry();
    plate.setAttribute('position',new T.Float32BufferAttribute(pos,3));
    plate.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
    plate.computeVertexNormals();
    instance('Pressed undertrays',plate,materials.undertray);
  }
  return instance('Cabin marker lights',cabin.lamps,materials.lights);
}
