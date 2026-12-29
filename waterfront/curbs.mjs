import {makePath,pathPoint} from '../src/sim/roads.ts';
import {meshGroundHeight} from '../src/sim/world.ts';

// Raised sidewalks. One segment is a strip CURB_WIDTH wide that starts at the
// kerb line (half the DataSF street width) and rises CURB_HEIGHT above the
// road. The same segment records drive the drawn stone (curbGeometry) and the
// tyre contact (segmentHeight), for the guided route (makeCurbs) and for the
// streamed side streets (neighborhood-curbs.mjs).
export const CURB_HEIGHT=.16;
/** Sample spacing along a street, strip width and contact grid cell, metres. */
export const CURB_STEP=2.5, CURB_WIDTH=2.35, CURB_CELL=16;
/** The curb base sits this far above the drawn ground (the asphalt ribbon is 0.20 above it). */
export const CURB_BASE_LIFT=.225;
/** Contact reaches past each face by the bevel and past each end by this share of the segment. */
export const CURB_BEVEL=.12, CURB_ALONG_SLACK=.012;
/** Stone colours as sRGB hex (converted to linear like three.js Color). */
export const CURB_COLORS=Object.freeze({top:'#ada595',side:'#837e77',seam:'#a59e90'});
export const MARINA_WALK_WIDTH=6.25;
export const sidewalkWidth=(street,nz)=>street==='Marina Blvd' && nz<-.45 ? MARINA_WALK_WIDTH : CURB_WIDTH;
const STEP=CURB_STEP, WIDTH=CURB_WIDTH, CELL=CURB_CELL;
export const curbCellKey=(x,z)=>Math.floor(x/CELL)+','+Math.floor(z/CELL);
const key=curbCellKey;
export function insertCurbCell(grid,box,item){
  for(let x=Math.floor(box[0]/CELL);x<=Math.floor(box[2]/CELL);x++)
    for(let z=Math.floor(box[1]/CELL);z<=Math.floor(box[3]/CELL);z++){
      const k=x+','+z,bin=grid.get(k);
      if(bin)bin.push(item);else grid.set(k,[item]);
    }
}
const insert=insertCurbCell;
/** The height the curb base follows: the drawn ground plus CURB_BASE_LIFT. */
export const curbGround=world=>(x,z)=>meshGroundHeight(world,x,z)+CURB_BASE_LIFT;

/**
 * The kerb point at arc length s on one side (+1 right of travel, -1 left).
 * The outward normal is the chord over s-4..s+4, so strips mitre at bends.
 */
export function curbSample(path,s,side,half,height,street){
  const p=pathPoint(path,s),before=pathPoint(path,Math.max(0,s-4)),after=pathPoint(path,Math.min(path.len,s+4));
  const length=Math.hypot(after.x-before.x,after.z-before.z)||1;
  const nx=-(after.z-before.z)/length*side,nz=(after.x-before.x)/length*side;
  const x=p.x+nx*half,z=p.z+nz*half;
  const width=sidewalkWidth(street,nz);
  return {x,z,nx,nz,width,s,y:height(x,z),outerY:height(x+nx*width,z+nz*width)};
}
/** A strip between two kerb samples, or null when it is degenerate (too short, or folded at a bend). */
export function curbSegment(a,b){
  const dx=b.x-a.x,dz=b.z-a.z,len=Math.hypot(dx,dz);
  if(len<.1||len>STEP*2)return null;
  return {a,b,dx,dz,len,width:a.width??WIDTH};
}
/** Height of one strip above the road at (x, z): 0 outside, CURB_HEIGHT on top, a 0.24 m ramp across each face. */
export function segmentHeight(seg,x,z){
  const {a,b,dx,dz,len}=seg;
  const along=((x-a.x)*dx+(z-a.z)*dz)/(len*len);
  if(along<-.012||along>1.012)return 0;
  const nx=a.nx+(b.nx-a.nx)*along,nz=a.nz+(b.nz-a.nz)*along;
  const across=(x-a.x-dx*along)*nx+(z-a.z-dz*along)*nz;
  if(across<-.12||across>seg.width+.12)return 0;
  const edge=Math.min(1,(across+.12)/.24,(seg.width+.12-across)/.24);
  return CURB_HEIGHT*Math.max(0,edge);
}
/** The highest strip of a contact-grid bin at (x, z). */
export function binHeight(bin,x,z){
  let best=0;
  if(bin)for(const seg of bin)best=Math.max(best,segmentHeight(seg,x,z));
  return best;
}

const linear=c=>c<.04045?c*.0773993808:Math.pow(c*.9478672986+.0521327014,2.4);
function rgb(hex){
  const v=parseInt(hex.slice(1),16);
  return [linear((v>>16&255)/255),linear((v>>8&255)/255),linear((v&255)/255)];
}
const STONE={top:rgb(CURB_COLORS.top),side:rgb(CURB_COLORS.side),seam:rgb(CURB_COLORS.seam)};
/** How far the far end of a drawn end ramp (withEndRamps) is below the curb's top: it goes into the ground. */
const RAMP_DROP=-.1-CURB_HEIGHT;
/** Same rendered curb surface when the caller already owns a grid of candidate segments. */
export function stoneTopIn(segments,x,z){
  let best=null;
    for(const seg of segments??[]){
      // Joints on a bend leave a sliver between two chords: accept 2 % past either end.
      const {a,b,dx,dz,len}=seg,t0=((x-a.x)*dx+(z-a.z)*dz)/(len*len);
      if(t0<-.02||t0>1.02)continue;
      const t=Math.min(1,Math.max(0,t0));
      const nx=a.nx+(b.nx-a.nx)*t,nz=a.nz+(b.nz-a.nz)*t,u=(x-a.x-dx*t)*nx+(z-a.z-dz*t)*nz;
      if(u<0||u>seg.width)continue;
      const y=(a.y+(a.outerY-a.y)*u/seg.width)*(1-t)+(b.y+(b.outerY-b.y)*u/seg.width)*t
        +(seg.drop?CURB_HEIGHT+RAMP_DROP*(seg.drop==='a'?1-t:t):CURB_HEIGHT);
      if(best===null||y>best)best=y;
    }
    return best;
}

/**
 * Vertex arrays for the drawn stone of a segment list: per segment, an inner
 * face, a top and an outer face, as six vertices at each end. A segment with a
 * boolean `seam` uses it; otherwise every sixth segment is a paler seam.
 * Upload with BufferGeometry position/color/index, then computeVertexNormals.
 */
// (a ramp segment's `drop` end, 'a' or 'b', goes into the ground instead of standing a curb high)
export function curbGeometry(segments){
  const n=segments.length,positions=new Float32Array(n*36),colors=new Float32Array(n*36);
  const indices=n*12>65535?new Uint32Array(n*18):new Uint16Array(n*18);
  let v=0,c=0,t=0;
  for(let i=0;i<n;i++){
    const seg=segments[i],{a,b,width}=seg,start=i*12;
    const top=(seg.seam??i%6===0)?STONE.seam:STONE.top,side=STONE.side;
    for(const p of [a,b]){
      const high=seg.drop&&p===seg[seg.drop]?CURB_HEIGHT+RAMP_DROP:CURB_HEIGHT;
      for(const [out,rise,color] of [[0,Math.min(0,high),side],[0,high,side],[0,high,STONE.top],[width,high,top],[width,high,side],[width,Math.min(0,high),side]]){
        positions[v++]=p.x+out*p.nx;positions[v++]=(out?p.outerY:p.y)+rise;positions[v++]=p.z+out*p.nz;
        colors[c++]=color[0];colors[c++]=color[1];colors[c++]=color[2];
      }
    }
    for(const j of [0,2,4]){indices[t++]=start+j;indices[t++]=start+j+6;indices[t++]=start+j+1;indices[t++]=start+j+1;indices[t++]=start+j+6;indices[t++]=start+j+7;}
  }
  return {positions,colors,indices,vertexCount:n*12,byteLength:positions.byteLength+colors.byteLength+indices.byteLength};
}

/** The concrete gutter between the asphalt and the curb, two feet wide as in the city's streets, meters. */
export const GUTTER_M=.6;
/**
 * The gutter as one flat quad a segment, 1.5 cm above the asphalt: { positions, slab, indices, count } to draw
 * after `first` vertices of the same mesh. slab: meters along the street, and from the curb (negative: on the road).
 */
export function gutterGeometry(segments,first=0){
  const n=segments.length,positions=new Float32Array(n*12),slab=new Float32Array(n*8),indices=new Uint32Array(n*6);
  segments.forEach((seg,i)=>{
    let v=i*4;
    for(const p of [seg.a,seg.b]){
      const along=p.s??p.x*seg.dx/seg.len+p.z*seg.dz/seg.len,fall=(p.outerY-p.y)*GUTTER_M/seg.width;
      for(const out of [-GUTTER_M,.01]){
        positions.set([p.x+out*p.nx,p.y-.01-(out<0?fall:0),p.z+out*p.nz],v*3);
        slab.set([along,Math.min(-.001,out)],v*2);v++;
      }
    }
    const o=first+i*4;indices.set([o,o+2,o+1,o+1,o+2,o+3],i*6);
  });
  return {positions,slab,indices,count:n*4};
}

/** Length of the ramp that closes an open sidewalk end, metres. */
export const RAMP_M=.9;
/**
 * The drawn list: `segments`, then a ramp for every end that no other segment continues. The strips
 * stop 8 m short of a corner and were left open there, so they looked like a sheet hanging in the air.
 * Drawing only: tire contact keeps using `segments`.
 */
export function withEndRamps(segments,skip=()=>false){
  const at=(p)=>Math.round(p.x*20)+','+Math.round(p.z*20),starts=new Set(),ends=new Set();
  for(const {a,b} of segments){starts.add(at(a));ends.add(at(b));}
  const ramps=[];
  for(const seg of segments){
    if(skip(seg))continue;
    const {a,b,dx,dz,len}=seg;
    const low=(p,q,sign)=>{
      const k=RAMP_M/len,x=p.x+sign*dx*k,z=p.z+sign*dz*k;
      const fall=(from,to)=>from+Math.max(-.3,Math.min(.3,(from-to)*k));
      return {...p,x,z,y:fall(p.y,q.y),outerY:fall(p.outerY,q.outerY),...(p.s===undefined?{}:{s:p.s+sign*RAMP_M})};
    };
    const add=(from,to,drop)=>ramps.push({...seg,a:from,b:to,dx:dx*RAMP_M/len,dz:dz*RAMP_M/len,len:RAMP_M,seam:false,drop});
    if(!ends.has(at(a)))add(low(a,b,-1),a,'a');
    if(!starts.has(at(b)))add(b,low(b,a,1),'b');
  }
  return ramps.length?segments.concat(ramps):segments;
}

function roadSegments(roads,minX,minZ,maxX,maxZ){
  const grid=new Map();
  for(const e of roads.edges){
    const points=e.points,hw=(e.widthM??8)/2;
    for(let j=1;j<points.length;j++){
      const [ax,az]=points[j-1],[bx,bz]=points[j];
      const box=[Math.min(ax,bx)-hw,Math.min(az,bz)-hw,Math.max(ax,bx)+hw,Math.max(az,bz)+hw];
      if(box[0]>maxX||box[1]>maxZ||box[2]<minX||box[3]<minZ)continue;
      const dx=bx-ax,dz=bz-az,l2=dx*dx+dz*dz;
      if(l2>0)insert(grid,box,{id:e.id,ax,az,dx,dz,l2,hw});
    }
  }
  return grid;
}
function otherPavement(grid,id,x,z){
  return (grid.get(key(x,z))??[]).some(r=>{
    if(r.id===id)return false;
    const t=Math.max(0,Math.min(1,((x-r.ax)*r.dx+(z-r.az)*r.dz)/r.l2));
    return (x-r.ax-r.dx*t)**2+(z-r.az-r.dz*t)**2<(r.hw+.3)**2;
  });
}
/**
 * The guided route's curbs: { segments, contact(x, z) }. Unchanged contract;
 * side streets come from createNeighborhoodCurbs (neighborhood-curbs.mjs).
 */
export function makeCurbs(route,roads,world){
  const segments=[],grid=new Map(),h=curbGround(world);
  const xs=route.path.xs,zs=route.path.zs;
  const paved=roadSegments(roads,Math.min(...xs)-20,Math.min(...zs)-20,Math.max(...xs)+20,Math.max(...zs)+20);
  const edgeById=new Map(roads.edges.map(e=>[e.id,e]));
  for(const street of route.streets){
    const edge=edgeById.get(street.id),pts=edge.points;
    const path=makePath(pts.map(p=>p[0]),pts.map(p=>p[1])),half=edge.widthM/2;
    for(const side of [-1,1]){
      // Crosswalks and junction mouths stay flush. The same polygons are used
      // for the visible stone and for contact, including gaps at side streets.
      for(let s=8;s<path.len-8;s+=STEP){
        const a=curbSample(path,s,side,half,h,street.name),b=curbSample(path,Math.min(s+STEP,path.len-8),side,half,h,street.name);
        const item=curbSegment(a,b);
        if(!item)continue;
        const mx=(a.x+b.x)/2,mz=(a.z+b.z)/2;
        if(otherPavement(paved,edge.id,mx+a.nx*.4,mz+a.nz*.4)||otherPavement(paved,edge.id,mx+a.nx*item.width,mz+a.nz*item.width))continue;
        item.edge=edge.id;
        segments.push(item);
        const reach=item.width+CURB_BEVEL;
        insert(grid,[Math.min(a.x,b.x)-reach,Math.min(a.z,b.z)-reach,Math.max(a.x,b.x)+reach,Math.max(a.z,b.z)+reach],item);
      }
    }
  }
  return {segments,contact:(x,z)=>binHeight(grid.get(key(x,z)),x,z)};
}
