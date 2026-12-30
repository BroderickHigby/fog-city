// Stable per-building identity, read from the actual loaded wall vertices, plus a bounded
// street-distance batch of architectural relief. Nothing here changes collision or world data.
import * as THREE from "three";
import type { BuildingCollider } from "../sim/world.ts";
import { dropGeometry } from "./drop-geometry.ts";
import { hashString, unit } from "./hash.ts";
import { MeshBuilder, facadeGrid, srgb, type FacadeCode, type MeshData, type RGB } from "./tile-geometry.ts";
import { geometryFromMeshData } from "./props.ts";
import { armyFinish, heightsFinish, inPresidio, inPresidioHeights, parcelFinish } from "./facade-finish.ts";
import { windowProfileRect } from "./building-window-profile.ts";
import { addFacadeAttachments, type WallPoint } from "./urban-attachments.ts";
import type { GroundFn } from "./types.ts";

/** Historic stone, deco office, brick/utility, low-rise residential, curtain wall. */
export type BuildingFamily = 0 | 1 | 2 | 3 | 4;
export interface CharacterWall {
  ax:number; az:number; bx:number; bz:number;
  nx:number; nz:number; u0:number; u1:number;
  bottom:number; top:number; baseY:number;
}
export interface BuildingCharacter {
  id:string; seed:number; family:BuildingFamily; baseY:number; height:number;
  facade:FacadeCode; wall:RGB; walls:CharacterWall[];
  footprint:ReadonlyArray<readonly[number,number]>;
  minX:number;maxX:number;minZ:number;maxZ:number;
  underY?:number;
  /** An Army building in the Presidio: no awnings, fire escapes or window air conditioners. */
  army?:true;
  /** A house of Presidio Heights (facade-finish.ts heightsFinish): no fire escapes, window units or awnings. */
  heights?:true;
}

/** Relief goes on a building's longest walls, at most this many: the others (half of the city's) are not kept. */
export const RELIEF_WALLS=6;
const wallLength=(w:CharacterWall):number=>Math.hypot(w.bx-w.ax,w.bz-w.az);
function longestWalls(walls:Iterable<CharacterWall>):CharacterWall[]{return[...walls].sort((a,c)=>wallLength(c)-wallLength(a)).slice(0,RELIEF_WALLS);}

/** Classify only from the available visual record; unknown dates remain unknown. */
export function buildingFamily(height:number,glazing:number,year:number|null,color:Readonly<RGB>):BuildingFamily {
  if(glazing<.2)return 2;
  if(height<20&&glazing<.46)return 3;
  if(year!==null&&year<1945)return height>32?1:0;
  if(glazing>=.7||height>=65)return 4;
  if(glazing<.4&&color[0]>color[1]*1.15)return 2;
  return 1;
}

const position=new THREE.Vector3();
/** Metres of rising ground one step of `_ground` holds: a byte reaches 25.5 m up a wall. */
export const WALL_GROUND_STEP_M=.1;
/**
 * Attach `_building`=[seed, world baseY, height, family] without rewriting the shipped GLB.
 * With `ground`, also `_ground`: how far the ground stands above the building's base at each wall
 * vertex, so the shader can lift window sills that a hill would bury.
 */
export function characterizeBuildings(geo:THREE.BufferGeometry,matrix:THREE.Matrix4,colliders:ReadonlyMap<string,BuildingCollider>,ground?:GroundFn):BuildingCharacter[] {
  const steps=characterizeSteps(geo,matrix,colliders,ground);
  for(;;){const step=steps.next();if(step.done)return step.value;}
}

/** Corners read between two steps of characterizeSteps: a few milliseconds of work where the ground is looked up. */
const CHARACTER_STEP=1000;

/** A wall's place in whole centimetres: its triangles come with rounding errors. */
const cents=(n:number):number=>n<0?-Math.round(-n*100):Math.round(n*100);
/** How many ground heights are kept: the corners of a wall panel stand above one another, those of its neighbour beside it. */
const KEPT=8;

/** characterizeBuildings a few buildings at a time: a dense tile in one go was 50 to 230 ms between two frames. */
export function* characterizeSteps(geo:THREE.BufferGeometry,matrix:THREE.Matrix4,colliders:ReadonlyMap<string,BuildingCollider>,ground?:GroundFn):Generator<void,BuildingCharacter[],void> {
  const ranges=geo.userData.fcBuildings as Array<[string,number,number]>|undefined;
  const index=geo.getIndex(),pos=geo.getAttribute("position"),uv=geo.getAttribute("uv"),facade=geo.getAttribute("_facade"),color=geo.getAttribute("color");
  if(!ranges||!index||!pos||!uv||!facade)return [];
  const size=pos.count,values=new Float32Array(size*4);
  const finishes=new Uint8Array(size*4);
  // Four bytes a vertex: Metal wants vertex strides in fours, and a lone byte would be re-packed.
  const rise=ground?new Uint8Array(size*4):null;
  // Every vertex once: where it stands in the world, and its place along and up the wall. (Each is asked for up to six times below.)
  const at3=new Float64Array(size*3),along=new Float64Array(size),up=new Float64Array(size);
  for(let i=0;i<size;i++){
    values[i*4]=-1;values[i*4+3]=-1;
    position.fromBufferAttribute(pos,i).applyMatrix4(matrix);
    at3[i*3]=position.x;at3[i*3+1]=position.y;at3[i*3+2]=position.z;
    along[i]=uv.getX(i);up[i]=uv.getY(i);
  }
  yield;
  const out:BuildingCharacter[]=[];
  // The range that wrote each corner last.
  const done=new Uint32Array(size);
  const keptX=new Float64Array(KEPT).fill(NaN),keptZ=new Float64Array(KEPT),keptY=new Float64Array(KEPT);
  let read=0,mark=0,kept=0;
  for(const [id,first,count]of ranges){
    mark++;
    if(read>=CHARACTER_STEP){read=0;yield;}
    if(typeof id!=="string"||!Number.isInteger(first)||!Number.isInteger(count)||first<0||count<=0)continue;
    const end=Math.min(first+count,index.count),collider=colliders.get(id);read+=count;
    const walls:CharacterWall[]=[],places:number[]=[]; // (places: five numbers a wall)
    let minX=Infinity,maxX=-Infinity,minZ=Infinity,maxZ=-Infinity,maxY=-Infinity;
    let baseY=collider?.baseY??0,code:FacadeCode|undefined,wall:RGB=[.55,.52,.47];
    for(let at=first;at+2<end;at+=3){
      const i0=index.getX(at),i1=index.getX(at+1),i2=index.getX(at+2);
      if(i0>=size||i1>=size||i2>=size)continue;
      const px=at3[i0*3]!,py=at3[i0*3+1]!,pz=at3[i0*3+2]!,qx=at3[i1*3]!,qy=at3[i1*3+1]!,qz=at3[i1*3+2]!,rx=at3[i2*3]!,ry=at3[i2*3+1]!,rz=at3[i2*3+2]!;
      if(px<minX)minX=px;if(qx<minX)minX=qx;if(rx<minX)minX=rx;
      if(px>maxX)maxX=px;if(qx>maxX)maxX=qx;if(rx>maxX)maxX=rx;
      if(pz<minZ)minZ=pz;if(qz<minZ)minZ=qz;if(rz<minZ)minZ=rz;
      if(pz>maxZ)maxZ=pz;if(qz>maxZ)maxZ=qz;if(rz>maxZ)maxZ=rz;
      const top=Math.max(py,qy,ry);
      if(top>maxY)maxY=top;
      if(facade.getW(i0)>=.5)continue;
      if(!code){
        const date=facade.getZ(i0);code={storeyM:facade.getX(i0)*8,glazing:facade.getY(i0),year:date>.01?1840+date*190:null};
        baseY=py-up[i0]!;
        if(color)wall=[color.getX(i0),color.getY(i0),color.getZ(i0)];
      }
      const ex=qx-px,ey=qy-py,ez=qz-pz,fx=rx-px,fy=ry-py,fz=rz-pz;
      let nx=ey*fz-ez*fy,nz=ex*fy-ey*fx;
      const ny=ez*fx-ex*fz,nl=Math.sqrt(nx*nx+ny*ny+nz*nz);
      if(nl<1e-8||Math.abs(ny)/nl>.02)continue;
      // The ends of the wall: the corners with the least and the greatest place along it.
      const s0=along[i0]!,s1=along[i1]!,s2=along[i2]!;
      const lo=s0<=s1?(s0<=s2?i0:i2):s1<=s2?i1:i2,hi=s2>=s1?(s2>=s0?i2:i0):s1>=s0?i1:i0;
      const u0=along[lo]!,u1=along[hi]!,ax=at3[lo*3]!,az=at3[lo*3+2]!,bx=at3[hi*3]!,bz=at3[hi*3+2]!;
      if(u1-u0<.25||Math.sqrt((bx-ax)*(bx-ax)+(bz-az)*(bz-az))<.25)continue;
      const floor=Math.min(py,qy,ry),wallBase=py-up[i0]!;
      const k0=cents(ax),k1=cents(az),k2=cents(bx),k3=cents(bz),k4=cents(wallBase);
      let same=walls.length-1; // (its other triangle is mostly the last one)
      while(same>=0&&(places[same*5]!==k0||places[same*5+1]!==k1||places[same*5+2]!==k2||places[same*5+3]!==k3||places[same*5+4]!==k4))same--;
      if(same>=0){const old=walls[same]!;old.bottom=Math.min(old.bottom,floor);old.top=Math.max(old.top,top);continue;}
      const len=Math.hypot(nx,nz);nx/=len;nz/=len;
      places.push(k0,k1,k2,k3,k4);walls.push({ax,az,bx,bz,nx,nz,u0,u1,bottom:floor,top,baseY:wallBase});
    }
    if(!code||!Number.isFinite(baseY)||!Number.isFinite(maxY)||maxY-baseY<=.5)continue;
    const height=collider?collider.topY-baseY:maxY-baseY;
    const seed=unit(hashString(id)),army=inPresidio(minX,minZ);
    // A house of Presidio Heights (under 20 m, not glass): its brick or painted finish (facade-finish.ts heightsFinish).
    const heights=!army&&height<20&&code.glazing<.46&&inPresidioHeights((minX+maxX)/2,(minZ+maxZ)/2)?heightsFinish(id,wall):null;
    const family=army?3:heights?heights.family:buildingFamily(height,code.glazing,code.year,wall);
    const finish=army?armyFinish(id,wall):heights??parcelFinish(id,family,wall);
    const channels=finish.wall.map(v=>Math.round(Math.min(1,Math.max(0,v))*255));
    for(let at=first;at<end;at++){
      const i=index.getX(at);if(i>=size||done[i]===mark)continue; // (triangles share corners)
      done[i]=mark;
      if(rise&&++read>=CHARACTER_STEP){read=0;yield;}
      values[i*4]=seed;values[i*4+1]=baseY;values[i*4+2]=height;values[i*4+3]=family;
      finishes[i*4]=channels[0]!;finishes[i*4+1]=channels[1]!;finishes[i*4+2]=channels[2]!;finishes[i*4+3]=finish.sash;
      if(rise&&facade.getW(i)<.5){
        const x=at3[i*3]!,z=at3[i*3+2]!;
        let k=0;while(k<KEPT&&(keptX[k]!==x||keptZ[k]!==z))k++;
        if(k===KEPT){k=kept;kept=(kept+1)%KEPT;keptX[k]=x;keptZ[k]=z;keptY[k]=ground!(x,z);}
        const above=keptY[k]!-(at3[i*3+1]!-up[i]!);
        rise[i*4]=Number.isFinite(above)?Math.min(255,Math.max(0,Math.round(above/WALL_GROUND_STEP_M))):0;
      }
    }
    out.push({id,seed,family,baseY,height,facade:code,wall:finish.wall,walls:longestWalls(walls),footprint:collider?.footprint??[],minX,maxX,minZ,maxZ,...(collider?.underY!==undefined?{underY:collider.underY}:{}),...(army?{army}:{}),...(heights?{heights:true as const}:{})});
  }
  geo.setAttribute("_building",new THREE.BufferAttribute(values,4));
  geo.setAttribute("_frontage",new THREE.Uint8BufferAttribute(finishes,4,true));
  if(rise)geo.setAttribute("_ground",new THREE.Uint8BufferAttribute(rise,4,true));
  return out;
}

export const BUILDING_DETAIL_RADIUS=140;
export const BUILDING_DETAIL_COUNT=36;
export const BUILDING_DETAIL_TRIANGLES=90000;
const METAL=srgb(0x485457);
// Painted sash and cornice pairs drawn from the Marina housing finishes.
// Ordinary apartments keep a single paint scheme through streaming and LOD changes.
const residentialTrim = [
  [0xe6ddc9, 0x56655c], [0xdfd8ca, 0x5b6471], [0xd7ccba, 0x815e53],
  [0xeae3d7, 0x6f6a61], [0xccc3af, 0x534d42], [0xded6c5, 0xa19180],
].map(([cornice,sash])=>[srgb(cornice!),srgb(sash!)]);
function tint(c:Readonly<RGB>,scale:number):RGB{return[c[0]*scale,c[1]*scale,c[2]*scale];}

/** Six closed faces with explicit axes, shared by facade fixtures and slender sloping rails. */
function prism(mb:MeshBuilder,center:THREE.Vector3,x:THREE.Vector3,y:THREE.Vector3,z:THREE.Vector3,width:number,height:number,depth:number,color:RGB):void{
  const axes=[x,y,z],half=[width/2,height/2,depth/2];
  for(let face=0;face<3;face++)for(const sign of[-1,1]){
    const u=(face+1)%3,v=(face+2)%3,n=axes[face]!,normalX=n.x*sign,normalY=n.y*sign,normalZ=n.z*sign;
    const ids:number[]=[];
    for(const[a,b]of[[-1,-1],[1,-1],[1,1],[-1,1]]){
      const ua=a!*half[u]!,vb=b!*half[v]!,offset=sign*half[face]!,au=axes[u]!,av=axes[v]!;
      ids.push(mb.v(center.x+n.x*offset+au.x*ua+av.x*vb,center.y+n.y*offset+au.y*ua+av.y*vb,center.z+n.z*offset+au.z*ua+av.z*vb,normalX,normalY,normalZ,color));
    }
    mb.triFacing(ids[0]!,ids[1]!,ids[2]!,normalX,normalY,normalZ);mb.triFacing(ids[0]!,ids[2]!,ids[3]!,normalX,normalY,normalZ);
  }
}
const boxCenter=new THREE.Vector3(),boxX=new THREE.Vector3(),boxY=new THREE.Vector3(0,1,0),boxZ=new THREE.Vector3();
/** A closed box in a wall's tangent/outward coordinate frame. */
function box(mb:MeshBuilder,x:number,y:number,z:number,width:number,height:number,depth:number,tx:number,tz:number,color:RGB):void{
  prism(mb,boxCenter.set(x,y,z),boxX.set(tx,0,tz),boxY,boxZ.set(-tz,0,tx),width,height,depth,color);
}
function inside(fp:ReadonlyArray<readonly[number,number]>,x:number,z:number):boolean{
  let hit=false;for(let i=0,j=fp.length-1;i<fp.length;j=i++){const a=fp[i]!,b=fp[j]!;if((a[1]>z)!==(b[1]>z)&&x<(b[0]-a[0])*(z-a[1])/(b[1]-a[1])+a[0])hit=!hit;}return hit;
}
/** Corners alone can straddle a courtyard notch; every box edge must also stay in the roof. */
function roofContains(fp:ReadonlyArray<readonly[number,number]>,x:number,z:number,w:number,d:number):boolean{
  const corners:[[number,number],[number,number],[number,number],[number,number]]=[[x-w/2,z-d/2],[x+w/2,z-d/2],[x+w/2,z+d/2],[x-w/2,z+d/2]];
  if(!corners.every(p=>inside(fp,p[0],p[1])))return false;
  const cross=(a:readonly[number,number],b:readonly[number,number],p:readonly[number,number])=>(b[0]-a[0])*(p[1]-a[1])-(b[1]-a[1])*(p[0]-a[0]);
  for(let i=0;i<4;i++)for(let j=0;j<fp.length;j++){
    const a=corners[i]!,b=corners[(i+1)%4]!,c=fp[j]!,e=fp[(j+1)%fp.length]!;
    if(Math.max(a[0],b[0])<Math.min(c[0],e[0])||Math.max(c[0],e[0])<Math.min(a[0],b[0])||Math.max(a[1],b[1])<Math.min(c[1],e[1])||Math.max(c[1],e[1])<Math.min(a[1],b[1]))continue;
    if(cross(a,b,c)*cross(a,b,e)<=0&&cross(c,e,a)*cross(c,e,b)<=0)return false;
  }
  return true;
}

/** Physical relief follows the loaded UV grid rather than inventing a second window layout. */
export function addBuildingCharacter(mb:MeshBuilder,b:Readonly<BuildingCharacter>,limit=BUILDING_DETAIL_TRIANGLES,ground?:GroundFn):void{
  if(b.underY!==undefined||b.height<3.5||!b.walls.length)return;
  const stop=Math.min(limit,mb.indexCount/3+4800),grid=facadeGrid(b.facade.storeyM,b.facade.glazing);
  let win=grid.win;
  if(b.facade.year!==null&&b.facade.year<1910.3)win=[.5+(win[0]-.5)*.78,.5+(win[1]-.5)*.78,win[2]*.8,Math.min(.95,win[3]+.06)];
  win=windowProfileRect(win,b.family,b.seed);
  const paint = residentialTrim[hashString(b.id) % residentialTrim.length]!;
  const stone=b.family===2?tint(b.wall,1.26):b.family===3?paint[0]!:tint(b.wall,1.3);
  const accent=b.family===4?METAL:b.family===3?paint[1]!:tint(stone,.82+b.seed*.25);
  const walls=longestWalls(b.walls);
  const wallPoint=(w:CharacterWall,p:WallPoint):THREE.Vector3=>{
    const length=Math.hypot(w.bx-w.ax,w.bz-w.az);
    return new THREE.Vector3(w.ax+(w.bx-w.ax)/length*p.along+w.nx*p.out,p.y,w.az+(w.bz-w.az)/length*p.along+w.nz*p.out);
  };
  const safe=(points:readonly THREE.Vector3[],w:CharacterWall):boolean=>points.every(p=>p.y>=Math.max(b.baseY+3.25,w.bottom+.02)&&p.y<=w.top-.12&&(!ground||p.y>=ground(p.x,p.z)+3.35));
  if(!b.army&&!b.heights)addFacadeAttachments(b,walls,grid.floorH,grid.colW,win,{
    box:(w,at,width,height,depth,col)=>{
      if(mb.indexCount/3+12>stop)return false;
      const len=Math.hypot(w.bx-w.ax,w.bz-w.az);
      if(at.along-width/2<.10||at.along+width/2>len-.10)return false;
      const low=at.y-height/2;
      if(low<Math.max(b.baseY+3.25,w.bottom+.02)||at.y+height/2>w.top-.12)return false;
      if(ground)for(const along of[-width/2,0,width/2])for(const out of[-depth/2,0,depth/2]){
        const px=w.ax+(w.bx-w.ax)/len*(at.along+along)+w.nx*(at.out+out),pz=w.az+(w.bz-w.az)/len*(at.along+along)+w.nz*(at.out+out);
        if(low<ground(px,pz)+3.35)return false;
      }
      const p=wallPoint(w,at);box(mb,p.x,p.y,p.z,width,height,depth,(w.bx-w.ax)/len,(w.bz-w.az)/len,col);return true;
    },
    beam:(w,from,to,width,col)=>{
      if(mb.indexCount/3+12>stop)return false;
      const a=wallPoint(w,from),end=wallPoint(w,to),direction=end.clone().sub(a),length=direction.length();
      if(length<.01)return false;
      const y=direction.multiplyScalar(1/length),x=new THREE.Vector3(w.nx,0,w.nz).cross(y).normalize(),z=x.clone().cross(y).normalize(),center=a.clone().add(end).multiplyScalar(.5);
      if(x.lengthSq()<.5)return false;
      const corners:THREE.Vector3[]=[];
      for(const side of[-1,1])for(const normal of[-1,1])for(const t of[-1,0,1])corners.push(center.clone().addScaledVector(x,side*width/2).addScaledVector(z,normal*width/2).addScaledVector(y,t*length/2));
      if(!safe(corners,w))return false;
      prism(mb,center,x,y,z,width,length,width,col);return true;
    },
  });
  // Small equipment groups sit away from the usual central roof bulkhead. Full box edges,
  // not just the centre, must remain inside the real (possibly concave) roof footprint.
  if(b.footprint.length>=3&&b.height>8){
    const width=1.05+b.seed*.65,depth=.85+b.seed*.45,spots=[[.18,.24],[.76,.18],[.72,.76],[.24,.72]];
    const cx=(b.minX+b.maxX)/2,cz=(b.minZ+b.maxZ)/2;
    const centralW=Math.max(1.6,Math.min(4.4,(b.maxX-b.minX)*.28)),centralD=Math.max(1.6,Math.min(4.4,(b.maxZ-b.minZ)*.28));
    let units=0;
    for(let i=0;i<spots.length&&units<2;i++){
      const [u,v]=spots[(i+Math.floor(b.seed*spots.length))%spots.length]!,x=b.minX+(b.maxX-b.minX)*u!,z=b.minZ+(b.maxZ-b.minZ)*v!;
      if(Math.abs(x-cx)<centralW/2+width/2+.12&&Math.abs(z-cz)<centralD/2+depth/2+.12)continue;
      if(!roofContains(b.footprint,x,z,width+.12,depth+.12)||mb.indexCount/3+96>stop)continue;
      const y=b.baseY+b.height,h=.52+b.seed*.32;
      if(ground&&[-1,0,1].some(a=>[-1,0,1].some(c=>y<ground(x+a*(width+.12)/2,z+c*(depth+.12)/2)+3.35)))continue;
      box(mb,x,y+h/2,z,width,h,depth,1,0,METAL);
      box(mb,x,y+h+.035,z,width+.08,.07,depth+.08,1,0,accent);
      for(let bar=0;bar<4;bar++)box(mb,x,y+.12+bar*.10,z+depth/2+.015,width*.82,.026,.035,1,0,tint(METAL,1.5));
      box(mb,x-width*.26,y+h+.19,z,.15,.32,.15,1,0,METAL);
      box(mb,x-width*.26,y+h+.36,z,.24,.035,.24,1,0,accent);
      units++;
    }
  }
  const add=(w:CharacterWall,along:number,y:number,width:number,height:number,protrusion:number,col:RGB):void=>{
    if(width<=.01||height<=.01||mb.indexCount/3+12>stop||y-height/2<b.baseY+3)return;
    const len=Math.hypot(w.bx-w.ax,w.bz-w.az),tx=(w.bx-w.ax)/len,tz=(w.bz-w.az)/len;
    if(ground){
      const low=y-height/2;
      for(const offset of[-width/2,0,width/2]){
        const gx=w.ax+tx*(along+offset)+w.nx*.15,gz=w.az+tz*(along+offset)+w.nz*.15;
        if(low<ground(gx,gz)+3.25)return;
      }
    }
    // The box extends at most 15 cm beyond the wall; low-level navigation sees no new body.
    const offset=protrusion/2-.012;
    box(mb,w.ax+tx*along+w.nx*offset,y,w.az+tz*along+w.nz*offset,width,height,protrusion,tx,tz,col);
  };
  for(const w of walls){
    const len=Math.hypot(w.bx-w.ax,w.bz-w.az);
    if(len<2||w.top-w.bottom<3||Math.abs(w.baseY-b.baseY)>.5)continue;
    const top=Math.min(w.top,b.baseY+b.height);
    // Cornices, friezes and corner piers give buildings distinct silhouettes and depth.
    add(w,len/2,top-.2,len+.12,b.family===1?.36:.22,.15,stone);
    if(b.family!==4)add(w,len/2,top-.5,len,.12,.1,accent);
    if(b.family===0||b.family===1||b.family===3){
      for(const x of [.22,len-.22])add(w,x,(Math.max(w.bottom,b.baseY+3)+top-.65)/2,.2,Math.max(0,top-.65-Math.max(w.bottom,b.baseY+3)),.1,stone);
    }
    if(b.family===1&&b.height>12){for(let floor=2;floor<Math.min(9,b.height/grid.floorH);floor+=2)add(w,len/2,b.baseY+floor*grid.floorH,len,.14,.09,stone);}
    if(b.facade.glazing<.04)continue;
    const first=Math.ceil(w.u0/grid.colW),last=Math.floor(w.u1/grid.colW);
    for(let cell=first;cell<=last;cell++){
      const center=(cell+.5)*grid.colW;
      const along=(center-w.u0)/(w.u1-w.u0)*len;
      if(along<.6||along>len-.6||cell-first>=18)continue;
      const ww=(win[1]-win[0])*grid.colW*len/(w.u1-w.u0);
      for(let floor=0;floor<Math.min(8,Math.ceil(b.height/grid.floorH));floor++){
        const y0=b.baseY+(floor+win[2])*grid.floorH,y1=b.baseY+(floor+win[3])*grid.floorH;
        if(y0<Math.max(b.baseY+3,w.bottom+.15,b.baseY+grid.shopH)||y1>top-.8)continue;
        // Curtain walls project their jamb at the edge of the opening. Sash layout
        // varies by parcel, so a fixed central bar would bisect solid picture panes.
        if(b.family===4){add(w,along-ww/2,(y0+y1)/2,.055,y1-y0+.15,.055,accent);continue;}
        add(w,along,y0-.045,ww+.2,.1,.14,stone);
        add(w,along,y1+.045,ww+.16,b.family===3?.17:.1,.12,stone);
        if((b.family===0||b.family===3)&&floor%2===0)for(const side of[-1,1])add(w,along+side*(ww/2+.035),(y0+y1)/2,.075,y1-y0,.06,accent);
      }
    }
    // A shallow high entrance canopy marks one facade without creating a ground obstacle.
    if(w===walls[0]&&b.family!==4&&b.height>6&&len>7){add(w,len*(.35+b.seed*.3),b.baseY+3.35,Math.min(3.2,len*.28),.18,.15,accent);}
  }

}

const FAMILY_NAMES=["masonry","deco","brick","residential","modern"] as const;
export interface BuildingDetailStats {buildings:number;triangles:number;drawCalls:number;pending:boolean;registered:number;styles:Record<typeof FAMILY_NAMES[number],number>}
/** One material / one draw call, nearest 36 buildings only, incrementally rebuilt on movement. */
export class BuildingDetailLayer {
  private readonly tiles=new Map<string,readonly BuildingCharacter[]>();
  private readonly material=new THREE.MeshStandardMaterial({name:"building-character-relief",vertexColors:true,roughness:.82,metalness:.06});
  private readonly mesh:THREE.Mesh;
  private readonly hidden=new Set<string>();
  private dirty=true;private key="";private x=Infinity;private z=Infinity;
  private pending:Generator<void,{mesh:MeshData;count:number;styles:number[]},void>|null=null;private count=0;private styles=[0,0,0,0,0];
  private parts:MeshData["ranges"]=[]; // (what the mesh shows: a building, its first index, how many)
  private readonly parent:THREE.Object3D;
  private readonly ground:GroundFn|undefined;
  constructor(parent:THREE.Object3D,ground?:GroundFn){this.parent=parent;this.ground=ground;this.mesh=new THREE.Mesh(new THREE.BufferGeometry(),this.material);this.mesh.name="building-character-details";this.mesh.receiveShadow=true;this.mesh.castShadow=true;}
  register(tile:string,buildings:readonly BuildingCharacter[]):void{this.tiles.set(tile,buildings);this.dirty=true;}
  unregister(tile:string):void{
    const buildings=this.tiles.get(tile);
    if(this.tiles.delete(tile))this.drop(new Set(buildings!.map(b=>b.id)));
  }
  hide(ids:Iterable<string>):void{const gone=new Set(ids);for(const id of gone)this.hidden.add(id);this.drop(gone);}
  /** These buildings lose their details at once. The others keep theirs until the new set is built: all of them were bare until then. */
  private drop(gone:ReadonlySet<string>):void{
    const index=this.mesh.geometry.getIndex(),left=this.parts.filter(([id])=>!gone.has(id));
    if(index&&left.length<this.parts.length){
      if(left.length)for(const [id,start,count] of this.parts)if(gone.has(id))for(let i=start;i<start+count;i+=3){const at=index.getX(i);index.setX(i+1,at);index.setX(i+2,at);} // (a triangle of one point)
      index.needsUpdate=true;
      if(left.length)this.parts=left;else this.clear();
    }
    this.dirty=true;
  }
  private clear():void{this.pending=null;this.key="";this.count=0;this.parts=[];this.styles=[0,0,0,0,0];this.mesh.removeFromParent();dropGeometry(this.mesh.geometry);this.mesh.geometry=new THREE.BufferGeometry();}
  update(x:number,z:number,budgetMs=1):void{
    if(this.dirty||Math.hypot(x-this.x,z-this.z)>20){
      this.dirty=false;this.x=x;this.z=z;
      const nearest=[...this.tiles.values()].flat().filter(b=>!this.hidden.has(b.id)&&b.underY===undefined).map(b=>({b,d:Math.hypot(Math.max(b.minX-x,0,x-b.maxX),Math.max(b.minZ-z,0,z-b.maxZ))})).filter(v=>v.d<BUILDING_DETAIL_RADIUS).sort((a,b)=>a.d-b.d||(a.b.id<b.b.id?-1:a.b.id>b.b.id?1:0)).slice(0,BUILDING_DETAIL_COUNT).map(v=>v.b);
      const key=nearest.map(b=>b.id).sort().join("|");
      if(key!==this.key){this.key=key;const ground=this.ground;this.pending=(function*(){const mb=new MeshBuilder(),styles=[0,0,0,0,0];let count=0;for(const b of nearest){const before=mb.indexCount;mb.beginRange(b.id);addBuildingCharacter(mb,b,BUILDING_DETAIL_TRIANGLES,ground);mb.endRange();if(mb.indexCount>before){count++;styles[b.family]=styles[b.family]!+1;}yield;}return{mesh:mb.build(),count,styles};})();}
    }
    const start=performance.now();
    while(this.pending){const next=this.pending.next();if(next.done){dropGeometry(this.mesh.geometry);this.mesh.geometry=geometryFromMeshData(next.value.mesh);this.count=next.value.count;this.styles=next.value.styles;this.parts=next.value.mesh.ranges;this.pending=null;if(next.value.mesh.indices.length)this.parent.add(this.mesh);else this.mesh.removeFromParent();break;}if(performance.now()-start>=budgetMs)break;}
  }
  settled():boolean{return !this.dirty&&!this.pending;}
  stats():BuildingDetailStats{const triangles=(this.mesh.geometry.getIndex()?.count??0)/3;return{buildings:this.count,triangles,drawCalls:triangles>0?1:0,pending:!this.settled(),registered:[...this.tiles.values()].reduce((n,b)=>n+b.length,0),styles:Object.fromEntries(FAMILY_NAMES.map((name,i)=>[name,this.styles[i]!])) as BuildingDetailStats["styles"]};}
  dispose():void{this.tiles.clear();this.clear();this.mesh.geometry.dispose();this.material.dispose();}
}
