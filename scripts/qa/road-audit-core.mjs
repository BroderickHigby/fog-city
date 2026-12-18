export function curveRadius(a,b,c) {
 const ab=Math.hypot(b.x-a.x,b.z-a.z),bc=Math.hypot(c.x-b.x,c.z-b.z),ac=Math.hypot(c.x-a.x,c.z-a.z);
 const area2=Math.abs((b.x-a.x)*(c.z-a.z)-(b.z-a.z)*(c.x-a.x));
 return area2<1e-8?Infinity:ab*bc*ac/(2*area2);
}
export function* samplePath(path,spacing=2){
 if(!Number.isFinite(spacing)||spacing<=0)throw new RangeError('positive sample spacing required');
 let length=0,next=0;
 for(let i=1;i<path.xs.length;i++){
  const x=path.xs[i-1],z=path.zs[i-1],dx=path.xs[i]-x,dz=path.zs[i]-z,d=Math.hypot(dx,dz);
  if(!d)continue;
  while(next<length+d){const t=(next-length)/d;yield{x:x+t*dx,z:z+t*dz};next+=spacing;}
  length+=d;
 }
 if(path.xs.length)yield{x:path.xs.at(-1),z:path.zs.at(-1)};
}
// The blocker callback uses the actual game's vertical collision band. Sampling is triage, not proof of clearance.
export function roadFlags(edge,blockers,{spacingM=2,minRadius=4.5,keep=()=>true}={}){
 const hits=new Map(),paths=[['center',edge.center]];
 for(const [dir,lanes] of edge.lanePaths.entries())for(const [i,path] of lanes.entries())paths.push([`lane-${dir}-${i}`,path]);
 let minimum;
 for(const [label,path] of paths){
  const points=[...samplePath(path,spacingM)];
  for(let i=0;i<points.length;i++){
   const p=points[i];if(!keep(p))continue;
   for(const id of blockers(p)) {
    const hit=hits.get(id)??{id,point:p,center:false,lanes:new Set()};
    if(label==='center'){if(!hit.center)hit.point=p;hit.center=true;}
    else hit.lanes.add(label);
    hits.set(id,hit);
   }
   // Six-metre wings reduce noise from tiny centerline wiggles; edges' junction connectors need a separate pass.
   const wing=Math.max(1,Math.round(6/spacingM));
   if(label==='center'&&i>=wing&&i+wing<points.length){
    const radius=curveRadius(points[i-wing],p,points[i+wing]);
    if(radius<minRadius&&(!minimum||radius<minimum.radius))minimum={radius,point:p};
   }
  }
 }
 return {overlaps:[...hits.values()].map(h=>({...h,lanes:[...h.lanes]})),minimum};
}
