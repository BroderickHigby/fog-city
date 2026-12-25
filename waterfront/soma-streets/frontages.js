// Independent street-level shells below the surveyed upper structures.
// Exhibit C-3 shows the shops, tree-lined gallery and stair to SoMa Square.
// C-8 shows Moscone's ribbed concrete, green clerestory and vehicle doors.
import * as T from 'three';
import { heightOnField } from '../../src/sim/world.ts';
import { regradeGround, regradePavement } from '../marine-drive/render.js';
import { addGoldenEye, restaurantStart, restaurantEnd } from './golden-eye.js';
import { Builder } from '../south-waterfront/models.js';
import { levelSource } from '../road-level/index.mjs';
import { zones, streetXZ, podiums, podiumTile, somaSource, thirdSurface, folsomSurface, stairs, stairSurface, loadingSurface } from './grade.mjs';

const wall=[.47,.445,.39], trim=[.54,.55,.51], recess=[.083,.098,.095];
const teal=[.11,.24,.225], rail=[.17,.22,.214], steel=[.205,.214,.213];
const glass=[.072,.125,.138], sill=[.36,.37,.342], paving=[.44,.435,.393];
const angle=Math.atan2(47.59,46.63);

function addFrontage(builder,site) {
  const {id,rect:[a,b,c,d],top}=site;
  const third=id.includes('third'), shops=id.startsWith('soma-square');
  // Along the main facade t follows the street and depth increases inside it.
  const from=third?a:b,to=third?c:d,front=third?(shops?b:d):(shops?a:c);
  const depth=third?d-b:c-a, dir=shops?1:-1;
  const local=(t,q)=>third?[t,front+dir*q]:[front+dir*q,t];
  const point=(t,q,y)=>{const [x,z]=streetXZ(...local(t,q));return [x,y,z];};
  function box(t,q,y,w,h,deep,color) {
    const [x,z]=streetXZ(...local(t,q));
    builder.box(x,y,z,third?w:deep,h,third?deep:w,angle,color);
  }
  const ground=(t)=>{const [u,v]=local(t,0);return (third?thirdSurface:folsomSurface)(u,v);};
  const g=Math.min(ground(from),ground(to))-.28;
  const close=(a,b,c,d,color)=>builder.quad(a,b,c,d,color);
  // Returns close the ends of each volume and hide the DEM break inside.
  for(const t of [from,to])close(point(t,0,g),point(t,depth,g),point(t,depth,top),point(t,0,top),wall);
  close(point(from,0,top),point(to,0,top),point(to,depth,top),point(from,depth,top),paving);
  const length=to-from;
  const bays=Math.max(1,Math.round(length/(shops?5.3:9.5))), bay=length/bays;
  for(let i=0;i<bays;i++) {
    const t=from+(i+.5)*bay, floor=ground(t)-.10;
    if(shops) {
      const header=Math.min(top-.93,floor+3.64);
      const restaurant = id==='soma-square-third-podium' && t>restaurantStart && t<restaurantEnd;
      if(!restaurant) {
        box(t,1.10,floor-.15,bay+.01,header-floor+.28,.45,recess);
        box(t,.86,floor+.35,bay-.61,header-floor-.52,.095,glass);
        for(const pos of [-.39,-.13,.13,.39])box(t+pos*bay,.77,floor+.18,.062,header-floor-.31,.115,steel);
        box(t,.76,header-.79,bay-.5,.073,.105,steel);
      }
      box(t,.37,header-.12,bay+.02,.31,1.55,teal);
      box(t,.51,header+.17,bay+.01,top-header-.19,1.04,teal);
      // The upper frontage has a second row of recessed glazing, with a solid
      // turquoise fascia between it and the street-level restaurant bays.
      if(top-header>1.38) {
        box(t,-.022,header+.75,bay-.68,top-header-1.05,.07,glass);
        for(const pos of [-.19,.19])box(t+pos*bay,-.075,header+.75,.07,top-header-1.05,.06,rail);
      }
      box(t,-.035,top-.27,bay+.02,.14,.12,rail);
      const pierBottom = restaurant ? header : floor-.14;
      box(t-bay/2+.15,.12,pierBottom,.30,top-pierBottom,.54,restaurant?teal:wall);
    } else {
      // Recessed dock door behind a projecting concrete lintel and green glazing.
      const lintel=Math.min(top-1.75,floor+4.05);
      box(t,1.02,g,bay+.02,lintel-g+.1,.42,recess);
      const width=bay-(i%4===2?3.1:1.3);
      box(t,.78,floor+.12,width,lintel-floor-.26,.12,i%4===1?recess:steel);
      if(i%4!==1)for(let h=.45;h<lintel-floor-.16;h+=.35)
        box(t,.695,floor+h,width,.045,.065,rail);
      box(t,0,lintel,bay+.02,top-lintel,.62,wall);
      box(t,-.322,top-1.72,bay-.52,.89,.04,teal);
      for(const n of [-.33,0,.33])box(t+n*bay,-.354,top-1.73,.07,.91,.055,trim);
      for(const y of [top-1.83,top-.75,top-.34])box(t,-.36,y,bay+.02,.085,.11,trim);
      box(t-bay/2+.23,0,g,.47,top+.23-g,.91,wall);
    }
    box(t,0,floor-.13,bay+.1,.16,.65,sill);
  }
}

export function correctSomaTile(id,root,fields) {
  const ground=fields.get(id)?.ground, survey=somaSource(ground);
  if(!survey&&!(levelSource(ground)&&zones.has(id)))return;
  root.updateMatrixWorld(true);
  // (with level streets the whole tile is laid in one step: prepareTelegraphMesh)
  if(!levelSource(ground))root.traverse(mesh=>{
    if(!mesh.isMesh)return;
    const name=mesh.material?.name;
    if(name==='ground')regradeGround(mesh,survey.original,ground,survey.changed);
    if(name==='road'||name==='freeway')regradePavement(mesh,(x,z)=>{
      const f=fields.get('t'+Math.floor(x/500)+'_'+Math.floor(z/500))?.ground;
      const before=somaSource(f);
      return before?{base:heightOnField(before.original,x,z),graded:heightOnField(f,x,z)}:null;
    });
  });
  const model=new Builder();
  for(const site of podiums) {
    if(id!==podiumTile(site))continue;
    addFrontage(model,site);
    if(site.id==='soma-square-third-podium') addGoldenEye(root,model);
  }
  if(id==='t-2_2') {
    // The curb at walking height screens the sunken service approach. The
    // dock floor ramps down independently of the near lane's four tyres.
    const p=(u,v,h)=>{const [x,z]=streetXZ(u,v);return [x,h,z];};
    for(let u=-98;u< -50;u+=2) {
      const a=thirdSurface(u,-12.6),b=thirdSurface(u+2,-12.6);
      const low=loadingSurface(u),next=loadingSurface(u+2);
      model.quad(p(u,-12.4,a+.42),p(u+2,-12.4,b+.42),p(u+2,-14.4,b+.42),p(u,-14.4,a+.42),trim);
      model.quad(p(u,-12.4,a-.24),p(u+2,-12.4,b-.24),p(u+2,-12.4,b+.42),p(u,-12.4,a+.42),wall);
      model.quad(p(u,-14.4,low-.14),p(u+2,-14.4,next-.14),p(u+2,-14.4,b+.42),p(u,-14.4,a+.42),wall);
      model.beam(p(u,-13,a+.99),p(u+2,-13,b+.99),.052,.052,rail);
      const [x,z]=streetXZ(u,-13);
      if(u%4===-2) model.column(x,z,a+.42,a+.99,.047,.047,6,rail);
    }
  }
  if(id==='t-1_2') {
    const steps=39, {first,end,width,u,top}=stairs;
    const bottom=stairSurface(first);
    const runoff=(end-first)/steps, rise=(top-bottom)/steps;
    for(let i=0;i<steps;i++) {
      const [x,z]=streetXZ(u,first+(i+.5)*runoff);
      model.box(x,bottom-.17,z,width,(i+1)*rise+.17,runoff+.012,angle,paving);
      const [nx,nz]=streetXZ(u,first+i*runoff+.045);
      model.box(nx,bottom+(i+1)*rise+.004,nz,width-.12,.014,.09,angle,trim);
    }
    const handrail=(u,v,h)=>{const [x,z]=streetXZ(u,v);return [x,h,z];};
    for(const side of [u-width/2+.23,u+width/2-.23]){
      model.beam(handrail(side,first,bottom+1.04),handrail(side,end,top+1.04),.068,.068,rail);
      for(let i=0;i<=5;i++){
        const t=i/5, [x,z]=streetXZ(side,first+t*(end-first)),h=bottom+t*(top-bottom);
        model.column(x,z,h-.05,h+1.04,.045,.045,6,rail);
      }
    }
    const [x,z]=streetXZ(u,33.35);model.box(x,bottom,z,width,top-bottom,2.03,angle,paving);
  }
  if(!model.triangles)return;
  const mesh=new T.Mesh(model.geometry().applyMatrix4(root.matrixWorld.clone().invert()),new T.MeshStandardMaterial({name:'SoMa street frontages',vertexColors:true,roughness:.86,side:T.DoubleSide}));
  mesh.name='Third and Folsom street-level frontages';mesh.castShadow=true;mesh.receiveShadow=true;root.add(mesh);
}
