import * as T from 'three';
import { roleAnisotropy } from '../look/texture-roles.mjs';
import {Builder, rgb} from '../marina-landmarks/geometry.js';
import {addCabins} from './skystar-cabins.js';

const radius=20.70, axleY=24.40, width=1.34, tau=Math.PI*2;
const paint=rgb('#e5e4df'), alloy=rgb('#bfc3c1'), iron=rgb('#778182'), dark=rgb('#495151');
const red=rgb('#ff2630'), ice=rgb('#e0f6ff');
const radial=(a,r,z,offset=0)=>[Math.sin(a)*r+Math.cos(a)*offset, axleY+Math.cos(a)*r-Math.sin(a)*offset,z];

function texture(url){
  if(typeof document==='undefined')return null;
  const t=new T.TextureLoader().load(url);
  t.colorSpace=T.SRGBColorSpace;t.anisotropy=roleAnisotropy('prop',8);return t;
}
export function wheelMaterials(){
  const lights=new T.MeshBasicMaterial({vertexColors:true,transparent:true,depthWrite:false,toneMapped:false,side:T.DoubleSide,forceSinglePass:true});
  return {
    paint:new T.MeshStandardMaterial({vertexColors:true,roughness:.51,metalness:.12}),
    glass:new T.MeshPhysicalMaterial({color:0x58666a,vertexColors:true,transparent:true,side:T.DoubleSide,depthWrite:false,roughness:.23,metalness:.07,clearcoat:.65,opacity:.57}),
    undertray:new T.MeshStandardMaterial({map:texture(new URL('./skystar-undertray.webp',import.meta.url)),roughness:.66}),
    distant:new T.MeshStandardMaterial({map:texture(new URL('./wheel-spokes.png',import.meta.url)),transparent:true,depthWrite:false,roughness:.68,side:T.DoubleSide,forceSinglePass:true}),
    lights
  };
}
function axleDisk(b,z,r,col,sign,sides=32){
  for(let i=0;i<sides;i++)b.triFacing([0,axleY,z],radial(i*tau/sides,r,z),radial((i+1)*tau/sides,r,z),col,[0,0,sign]);
}
function support(b,lights,near){
  for(const side of [-1,1]){
    const top=[0,axleY-.14,side*2.02];
    for(const foot of [-1,1]){
      const base=[foot*9.75,.60,side*5.18];
      b.rod(base,top,.46,paint,near?12:7);
      b.box(base[0],.51,base[2],1.22,1.56,.35,0,alloy);
      // The hinged assembly in the waterfront photo divides the mast at a bolted collar.
      const at=(t,dx=0,dz=0)=>base.map((v,j)=>v+(top[j]-v)*t+(j===0?dx:j===2?dz:0));
      for(const t of [.12,.49,.79])b.rod(at(t),at(t+.009),.485,alloy,near?12:7);
      if(near){
        const inboard=side*-.62;
        b.rod(at(.02,-foot*.15,inboard),at(.51,-foot*.08,inboard),.123,alloy,8);
        b.rod(at(.51,-foot*.08,inboard),at(.80,0,inboard*.3),.082,alloy,8);
        for(const t of [.13,.49])b.rod(at(t,0,inboard*.1),at(t,0,inboard),.083,iron,8);
      }
      lights.rod(at(.035,foot*.31,side*.41),at(.965,foot*.31,side*.41),.080,red,6);
    }
    b.rod([-9.75,.77,side*5.18],[9.75,.77,side*5.18],.15,alloy,7);
    const end=side*2.43;
    b.rod([0,axleY,side*2.01],[0,axleY,end],1.16,alloy,32);axleDisk(b,end,1.16,dark,side);
    axleDisk(b,end+side*.021,.84,alloy,side);
    axleDisk(lights,end+side*.048,1.12,rgb('#95232a'),side);
    for(const r of [.39,.76,1.06]){
      for(let i=0;i<36;i++){
        const a=i*tau/36,n=(i+1)*tau/36;
        const ledZ=end+side*.078;
        lights.rod(radial(a,r,ledZ),radial(n-.035,r,ledZ),.051,rgb('#ff6352'),5);
      }
    }
  }
  b.rod([0,axleY,-2.12],[0,axleY,2.12],.84,alloy,24);
}
function rimSegment(b,a,n,z){
  const zOuter=z+Math.sign(z)*.067,zInner=z-Math.sign(z)*.067;
  const hi=radius+.055,lo=radius-.21;
  const section=(angle)=>[radial(angle,lo,zOuter),radial(angle,hi,zOuter),radial(angle,hi,zInner),radial(angle,lo,zInner)];
  const p=section(a),q=section(n);
  for(let j=0;j<4;j++){
    const dir=j===0?[0,0,z]:j===2?[0,0,-z]:[Math.sin((a+n)/2)*(j===1?1:-1),Math.cos((a+n)/2)*(j===1?1:-1),0];
    b.quadFacing(p[j],q[j],q[(j+1)%4],p[(j+1)%4],j===3?alloy:paint,dir);
  }
}
function radialTruss(b,a,z){
  for(const offset of [-.135,.135]){
    b.rod(radial(a,.82,z,offset),radial(a,radius-.09,z,offset),.039,paint,5);
  }
  for(let j=0;j<28;j++){
    const r=1.12+j*.69;
    b.rod(radial(a,r,z,-.135),radial(a,r,z,.135),.022,alloy,4);
  }
  const innerZ=Math.sign(z)*.33;
  b.rod(radial(a,.86,innerZ),radial(a,radius-.10,z),.065,paint,5);
  for(const r of [5.9,10.0,14.45])b.rod(radial(a,r,z),radial(a,r,innerZ+(z-innerZ)*(r/radius)),.037,alloy,5);
}
export function observationWheel(group,near,materials){
  group.name='SkyStar observation wheel';
  const b=new Builder(), illumination=new Builder(),pinCenters=[];
  support(b,illumination,near);
  for(let i=0;i<36;i++){
    const a=i*tau/36,n=(i+1)*tau/36;
    pinCenters.push(radial(a,radius,0));
    b.rod(radial(a,radius,-width),radial(a,radius,width),.074,iron,near?8:5);
    for(const side of [-1,1]){
      const z=side*width;
      if(near)for(let j=0;j<2;j++)rimSegment(b,a+j*(n-a)/2,a+(j+1)*(n-a)/2,z);
      illumination.rod(radial(a,radius-.08,z+side*.105),radial(n,radius-.08,z+side*.105),.089,red,6);
      if(i%2!==0)continue;
      const spokeAngle=a+tau/72, next=spokeAngle+tau/18;
      if(near){
        radialTruss(b,spokeAngle,z);
        for(const r of [5.9,14.45])b.rod(radial(spokeAngle,r,z),radial(next,r,z),.043,alloy,5);
      }
      illumination.rod(radial(spokeAngle,1.17,z+side*.056),radial(spokeAngle,radius-.21,z+side*.056),.054,i%4===0?red:ice,5);
    }
  }
  const physical=new T.Mesh(b.geometry(),materials.paint);
  physical.name='A-frames, ring beams and axle';physical.castShadow=physical.receiveShadow=true;group.add(physical);
  if(!near){
    const disk=new T.CircleGeometry(radius,72);
    const spokes=new T.InstancedMesh(disk,materials.distant,2);
    for(const [i,z] of [-width,width].entries())spokes.setMatrixAt(i,new T.Matrix4().makeTranslation(0,axleY,z));
    spokes.instanceMatrix.needsUpdate=true;spokes.computeBoundingSphere();
    spokes.name='Filtered spoke ladders';group.add(spokes);
  }
  const cabinLights=addCabins(group,pinCenters,near,materials);
  const led=new T.Mesh(illumination.geometry(),materials.lights);
  led.name='Rim, spindle and truss LEDs';group.add(led);
  led.visible=cabinLights.visible=false;
  return {setLit(on){led.visible=cabinLights.visible=on;}};
}
