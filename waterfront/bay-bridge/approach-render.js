import { Vector3 } from 'three';
import { approachFrames, approachTraces } from './approach.mjs';

const concrete=[.46,.45,.42], fascia=[.39,.395,.385], bottom=[.40,.395,.37], rib=[.43,.425,.40];
const steel=[.31,.34,.36], asphalt=[.095,.10,.105], white=[.70,.72,.70], yellow=[.75,.54,.18];
const at=(f,offset,dy=0)=>[f.p[0]+f.rx*offset,f.p[1]+dy,f.p[2]+f.rz*offset];
const mix=(a,b,t)=>a.map((v,i)=>v+(b[i]-v)*t);

// Bent sites are selected in gaps in the DataSF surface street and ramp ribbons.
// [local z, transverse shaft offset(s)] relative to the independent deck centerline.
const bents={
  east:[[2400.05,0],[2303.37,0],[2216.72,4],[2150.56,7],[2091.69,0],[2047.82,0],[1983.67,0],[1935.24,0],[1872.17,-7],[1806.17,0],[1740.18,0],[1641.45,-7],[1566.36,-4],[1491.26,-4],[1409.75,0],[1332.79,0],[1268.39,0],[1208.11,0],[1156.07,4],[1105.54,0]],
  west:[[2449.2,0],[2348.13,0],[2262.38,0],[2181.45,0],[2120.86,0],[2076.41,0],[2030.04,0],[1960.72,0],[1895.85,7],[1841.12,7],[1765.38,7],[1704.98,7],[1645.2,0],[1586.67,-7],[1524.34,-12],[1425.12,-14.2,19.35],[1358.98,-14.52,13],[1292.83,-14.51,13],[1226.69,-14.51,13],[1184.35,-14.2,12],[1124.35,-14.53,13],[1083.22,-14.52,13]],
};

function roadway(b,f,g,depth,direction) {
  const top=(frame,side,dy=0)=>at(frame,side*frame.half,dy);
  b.quad(top(f,-1),top(f,1),top(g,1),top(g,-1),asphalt);
  b.quad(top(f,-1,-depth),top(g,-1,-depth),top(g,1,-depth),top(f,1,-depth),bottom);
  // Box-girder soffit: three webs under the deck slab, so the underside reads as concrete
  // structure in light and shade instead of one flat dark plane.
  for(const k of [-.64,0,.64])b.beam(at(f,k*f.half,-depth-.9),at(g,k*g.half,-depth-.9),.5,.9,rib);
  for(const s of [-1,1]){
    const curb=(frame,w,h)=>at(frame,s*(frame.half-w),h);
    const a=curb(f,0,-depth),c=curb(g,0,-depth),d=curb(g,0,.88),e=curb(f,0,.88);
    const quad=(a,c,d,e,col)=>b.quad(...(s===1?[a,c,d,e]:[c,a,e,d]),col);
    quad(a,c,d,e,fascia);
    quad(e,d,curb(g,.34,.88),curb(f,.34,.88),concrete);
    quad(curb(f,.34,.88),curb(g,.34,.88),curb(g,.58,0),curb(f,.58,0),concrete);
    const edge=(frame,w)=>curb(frame,w,.022);
    quad(edge(f,1),edge(f,.84),edge(g,.84),edge(g,1),s*(direction==='east'?1:-1)<0?yellow:white);
  }
  // Lane stripes are marked in metres along each deck, including seams and bends.
  const halfLane=(frame,n,offset)=>at(frame,frame.half*(n*2/5-1)+offset,.024);
  for(let dash=Math.floor(f.s/13)*13;dash<g.s;dash+=13){
    const t0=(Math.max(dash,f.s)-f.s)/(g.s-f.s),t1=(Math.min(dash+3.2,g.s)-f.s)/(g.s-f.s);
    if(t0>=t1)continue;
    for(let n=1;n<5;n++){
      const u=halfLane(f,n,-.075),v=halfLane(g,n,-.075),p=halfLane(f,n,.075),q=halfLane(g,n,.075);
      b.quad(mix(u,v,t0),mix(p,q,t0),mix(p,q,t1),mix(u,v,t1),white);
    }
  }
}

// Long straight deck spans can share one slab. Preserve the surveyed bends and smooth grade
// wherever the edges would depart more than a handspan from the fitted cross sections.
function slabFrames(frames){
  const stations=[frames[0]];
  let first=0;
  for(let i=2;i<frames.length;i++){
    const a=frames[first],b=frames[i];
    let split=b.s-a.s>78;
    for(let j=first+1;j<i&&!split;j++){
      const f=frames[j],t=(f.s-a.s)/(b.s-a.s);
      for(const side of [-1,1]){
        const expected=mix(at(a,side*a.half),at(b,side*b.half),t);
        const actual=at(f,side*f.half);
        if(Math.hypot(...actual.map((v,k)=>v-expected[k]))>.12){split=true;break;}
      }
    }
    if(split){first=i-1;stations.push(frames[first]);}
  }
  stations.push(frames.at(-1));
  return stations;
}

export function buildBayApproach(b,seam,tangent,anchorage) {
  for(const dir of ['east','west']){
    const frames=approachFrames(dir,seam,tangent),depth=dir==='east'?1.25:1.75;
    const slabs=slabFrames(frames);
    for(let i=1;i<slabs.length;i++)roadway(b,slabs[i-1],slabs[i],depth,dir);
    // Cross diaphragms between the webs at every frame (about 16 m).
    for(const f of frames)b.beam(at(f,-.66*f.half,-depth-.9),at(f,.66*f.half,-depth-.9),.38,.9,rib);
    for(const [z,...offsets] of bents[dir]){
      const f=frames.reduce((near,v)=>Math.abs(z-v.p[2])<Math.abs(z-near.p[2])?v:near);
      const y=f.p[1]-depth-1.15;
      for(const offset of offsets){
        const p=at(f,offset);
        b.column(p[0],p[2],0,y+.15,1.36,1.6,12,concrete);
      }
      b.beam(at(f,Math.min(-6.8,...offsets),-depth-1.2),at(f,Math.max(6.8,...offsets),-depth-1.2),2.6,1.20,concrete);
    }
    if(dir==='west'){
      // The Beale anchorage to Spear still belongs to the steel-truss section.
      for(let i=1;i<frames.length;i++){
        const f=frames[i-1],g=frames[i];
        if((f.p[0]+g.p[0])*.5<anchorage[0])continue;
        for(const side of [-9.6,9.6]){
          b.beam(at(f,side,i%2?-8.3:-.9),at(g,side,i%2?-.9:-8.3),.68,.62,steel);
          b.beam(at(f,side,-8.6),at(g,side,-8.6),.72,.73,steel);
          b.column(...[at(f,side,0)].map(p=>[p[0],p[2]])[0],f.p[1]-8.6,f.p[1]-.9,.3,.3,4,steel,false);
        }
        // Floor beam at each panel point and X lateral bracing in the bottom chord plane.
        b.beam(at(f,-9.6,-8.4),at(f,9.6,-8.4),.55,.8,steel);
        b.beam(at(f,-9.4,-8.5),at(g,9.4,-8.5),.3,.3,steel);
        b.beam(at(f,9.4,-8.5),at(g,-9.4,-8.5),.3,.3,steel);
      }
    }
  }
}

// The raw GLB batches freeways and on-ramps together, but its ribbon UVs record
// the true distance from the start of *each CNN*. Match the encoded station, world
// centre and full cross-section width. A nearby or intersecting ramp cannot qualify.
const shoreline={
  east:[[489.78,770],[2310.61,-1370.91]],
  west:[[2313.42,-1367.34],[490.95,770.98]],
};
// The mainline through Yerba Buena Island: bridge.js draws its decks and the tunnel's two portals 60 m up, and
// the flat ribbons lay over the hill on top of the tunnel, across Treasure Island Road, at up to 110%.
// [CNN, its points, the first point from which it is in the tunnel]; the rest of 14244000 meets the ramps.
export const islandTunnel=Object.freeze([
  ['14240000',[[2310.61,-1370.91],[2318.77,-1380.73],[2409.77,-1490.28],[2418.93,-1501.16],[2451.36,-1539.68],[2494.49,-1590.9],[2505.49,-1603.96],[2529.46,-1632.43]],0],
  ['14244000',[[2619.46,-1729.37],[2543.09,-1640.35],[2509.23,-1600.87],[2485.11,-1572.76]],1],
  ['14245000',[[2485.11,-1572.76],[2455.64,-1537.52],[2422.73,-1498.18],[2347.74,-1408.5],[2313.42,-1367.34]],0],
]);
const segments=points=>{
  let s=0;
  return points.slice(1).map((q,i)=>{
    const p=points[i],len=Math.hypot(q[0]-p[0],q[1]-p[1]),a=s;
    s+=len;
    return {p,dx:(q[0]-p[0])/len,dz:(q[1]-p[1])/len,a,b:s};
  });
};
const ribbons=Object.entries(approachTraces).flatMap(([direction,edges])=>
  [...edges.map(([,p])=>direction==='east'?p:p.toReversed()),shoreline[direction]].flatMap(segments));
const islandRibbons=islandTunnel.flatMap(([,points,from])=>segments(points).slice(from));

export function trimBayApproachTile(id,root) {
  const island=/^t[45]_-[34]$/.test(id);
  if(!island&&!/^t(?:-3|-2|-1|0|1)_[1-5]$/.test(id))return 0;
  const mesh=root.getObjectByName('freeways');
  if(!mesh?.isMesh || mesh.userData.bayApproachTrimmed)return 0;
  mesh.updateWorldMatrix(true,false);
  const geo=mesh.geometry,uv=geo.getAttribute('uv'),pos=geo.getAttribute('position'),idx=geo.index;
  if(!uv || !idx)return 0;
  const keep=[],left=new Vector3(),right=new Vector3();
  for(let i=0;i<idx.count;i+=3){
    const triangle=[idx.getX(i),idx.getX(i+1),idx.getX(i+2)];
    let belongs=false;
    for(let k=0;k<3;k++){
      const v=triangle[k],w=triangle[(k+1)%3];
      const s=uv.getY(v);
      if(s!==uv.getY(w)||Math.abs(uv.getX(v)-uv.getX(w))<.99)continue;
      left.fromBufferAttribute(pos,v).applyMatrix4(mesh.matrixWorld);
      right.fromBufferAttribute(pos,w).applyMatrix4(mesh.matrixWorld);
      const x=(left.x+right.x)*.5,z=(left.z+right.z)*.5;
      if(!island&&x>700||Math.abs(Math.hypot(left.x-right.x,left.z-right.z)-13.8)>.04)break;
      belongs=(island?islandRibbons:ribbons).some(r=>{
        if(s<r.a-.035||s>r.b+.035)return false;
        return Math.hypot(x-r.p[0]-(s-r.a)*r.dx,z-r.p[1]-(s-r.a)*r.dz)<.042;
      });
      break;
    }
    if(!belongs)keep.push(...triangle);
  }
  const removed=(idx.count-keep.length)/3;
  if(removed)geo.setIndex(keep);
  mesh.userData.bayApproachTrimmed=true;
  return removed;
}
