// Aquatic Park bathhouse seating. The front and back edges were traced in San Francisco's
// 2025 8 cm ortho. The NPS Cultural Landscape Report (pp. 69–70) records four west rows
// and eleven east rows in two buildings, separated by a service driveway.
const west = {
  name:'West', rows:4, floor:3.8, plinth:.94, rise:.44, aisles:[],
  front:[[-2728.50,-1228.33],[-2721.17,-1226.50],[-2713.17,-1224.83],[-2704.83,-1223.67],[-2698.33,-1223.17]],
  rear:[[-2730.50,-1224.17],[-2724.17,-1221.50],[-2715.50,-1218.83],[-2708.00,-1217.17],[-2702.67,-1215.83]],
};
const center = {
  name:'Center', rows:11, floor:3.8, plinth:.10, rise:.44, aisles:[.22,.69],
  front:[[-2623.17,-1239.17],[-2592.83,-1259.33]],
  rear:[[-2613.67,-1222.0],[-2582.0,-1243.33]],
  roundEnd:[[-2623.17,-1239.17],[-2626.67,-1235.33],[-2627.0,-1233.83],[-2625.17,-1231.67],[-2621.33,-1230.67],[-2618.17,-1228.17],[-2615.67,-1225.33],[-2613.67,-1222.0]],
};
const east = {
  name:'East', rows:11, floor:3.73, plinth:.12, rise:.44, aisles:[.075,.54],
  front:[[-2589.0,-1262.0],[-2552.83,-1287.0]], rear:[[-2578.0,-1246.33],[-2542.0,-1271.0]],
};
export const seatingBanks=[west,center,east];
export const serviceDrive=[center.front.at(-1),east.front[0],east.rear[0],center.rear.at(-1)];
export const courtFloor=3.82;
// Planted strips follow the sloping park paths behind the parapets. The pale square
// covers in the 2025 aerial cover the skylights of the dressing rooms documented in the NPS report.
const fromOrtho=points=>points.map(([x,y])=>[-2820+x/3,-1330+y/3]);
export const standGardens=[
  {bank:west, y:6.72, ring:fromOrtho([[252,318],[283,329],[314,337],[346,345],[344,364],[336,377],[307,365],[280,350],[249,328]]),
    skylights:fromOrtho([[300,349],[327,358]]),size:4.65,angle:.30},
  {bank:center,y:8.71,ring:fromOrtho([[624,324],[713,264],[719,265],[729,282],[725,290],[638,348],[623,356],[626,342]]),
    skylights:fromOrtho([[637,332],[674,304],[711,279]]),size:5.70,angle:-.60},
  {bank:east,y:8.61,ring:fromOrtho([[731,250],[836,178],[845,187],[847,201],[839,211],[825,215],[810,237],[791,254],[756,263],[742,277],[731,272],[724,259]]),
    skylights:[]},
];
export const coveredSkylights=standGardens.flatMap(({bank,y,skylights,size,angle})=>skylights.map(([x,z])=>{
  const ux=Math.cos(angle),uz=Math.sin(angle),half=size/2;
  const p=(s,t)=>[x+s*ux-t*uz,z+s*uz+t*ux];
  const rect=(x0,z0,x1,z1)=>[p(x0,z0),p(x1,z0),p(x1,z1),p(x0,z1)];
  return {bank,y:y+.24,ring:rect(-half,-half,half,half),rect,half};
}));
const mix=(a,b,t)=>[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t];
function along(points,t) {
  const n=points.length-1, i=Math.min(n-1,Math.floor(t*n));
  return mix(points[i],points[i+1],t*n-i);
}
// Parameterize the round return by perpendicular distance into the stand. This keeps
// every riser parallel where a full seat meets the two shorter steps of a stair aisle.
const dx=center.front[1][0]-center.front[0][0],dz=center.front[1][1]-center.front[0][1],length=Math.hypot(dx,dz);
const tangent=[dx/length,dz/length],normal=[-dz/length,dx/length];
const depthOf=p=>(p[0]-center.front[0][0])*normal[0]+(p[1]-center.front[0][1])*normal[1];
const rounded=center.roundEnd.map(p=>depthOf(p)/depthOf(center.rear[0]));
export function standPoint(bank,s,t) {
  if(bank.roundEnd) {
    const i=Math.max(1,rounded.findIndex((v,index)=>index>0 && t<=v));
    const left=mix(bank.roundEnd[i-1],bank.roundEnd[i],(t-rounded[i-1])/(rounded[i]-rounded[i-1]));
    const right=mix(bank.front.at(-1),bank.rear.at(-1),t);
    // The round return tapers into straight, parallel risers towards the service court.
    const linear=mix(bank.front[0],bank.rear[0],t);
    const p=mix(linear,right,s),w=Math.max(0,1-s/.18);
    const offset=((left[0]-linear[0])*tangent[0]+(left[1]-linear[1])*tangent[1])*w;
    return [p[0]+offset*tangent[0],p[1]+offset*tangent[1]];
  }
  return mix(along(bank.front,s),along(bank.rear,s),t);
}
export const standTop=(bank,row)=>bank.floor+bank.plinth+row*bank.rise;
const halfAisle=.018;
const cuts=bank=>[...new Set([0,...bank.front.map((_,i)=>i/(bank.front.length-1)),...(bank.roundEnd?[.18]:[]),
  ...bank.aisles.flatMap(s=>[s-halfAisle,s+halfAisle]),1])].sort((a,b)=>a-b);
const cells=[];
export const standTreads=new Map();
for(const bank of seatingBanks){
  const list=[],slices=cuts(bank);
  for(let i=1;i<slices.length;i++)for(let row=0;row<bank.rows;row++){
    const left=slices[i-1],right=slices[i],aisle=bank.aisles.some(s=>Math.abs((left+right)/2-s)<halfAisle);
    const steps=aisle?2:1;
    for(let step=0;step<steps;step++){
      const front=row+step/steps,back=row+(step+1)/steps;
      const ring=[standPoint(bank,left,front/bank.rows),standPoint(bank,right,front/bank.rows),
        standPoint(bank,right,back/bank.rows),standPoint(bank,left,back/bank.rows)];
      const cell={ring,lower:standTop(bank,front),y:standTop(bank,back),aisle,row};
      list.push(cell);cells.push(cell);
    }
  }
  standTreads.set(bank,list);
}
cells.push({ring:serviceDrive,y:courtFloor});
cells.push(...coveredSkylights);
cells.push(...standGardens.map(({ring,y})=>({ring,y,kind:'meadow'})));
for(const cell of cells){
  const xs=cell.ring.map(p=>p[0]),zs=cell.ring.map(p=>p[1]);
  cell.bounds=[Math.min(...xs),Math.min(...zs),Math.max(...xs),Math.max(...zs)];
}
const minX=Math.min(...cells.map(c=>c.bounds[0])),minZ=Math.min(...cells.map(c=>c.bounds[1]));
const maxX=Math.max(...cells.map(c=>c.bounds[2])),maxZ=Math.max(...cells.map(c=>c.bounds[3]));
function inside(x,z,ring){
  let hit=false;
  for(let i=0,j=ring.length-1;i<ring.length;j=i++){
    const a=ring[i],b=ring[j];
    if((a[1]>z)!==(b[1]>z)&&x<(b[0]-a[0])*(z-a[1])/(b[1]-a[1])+a[0])hit=!hit;
  }
  return hit;
}
export function standSurface(x,z){
  if(x<minX||x>maxX||z<minZ||z>maxZ)return null;
  for(const {ring,y,kind='pavement',bounds:[x0,z0,x1,z1]} of cells)
    if(x>=x0&&x<=x1&&z>=z0&&z<=z1&&inside(x,z,ring))return {y,kind};
  return null;
}

export const standHeight=(x,z)=>standSurface(x,z)?.y??null;

// The 10 m terrain triangles extend beyond the seating outline. Lower nearby lattice
// points underneath the steps and the open driveway; a narrow falloff joins the hillside.
export function cutStandBed(x,z,height){
  if(x<minX-9||x>maxX+9||z<minZ-9||z>maxZ+9)return height;
  let out=height;
  for(const {ring,y,bounds:[x0,z0,x1,z1]} of cells){
    if(x<x0-9||x>x1+9||z<z0-9||z>z1+9)continue;
    let dist=0;
    if(!inside(x,z,ring)){
      let d2=Infinity;
      for(let i=0;i<ring.length;i++){
        const a=ring[i],b=ring[(i+1)%ring.length],dx=b[0]-a[0],dz=b[1]-a[1];
        const u=Math.min(1,Math.max(0,((x-a[0])*dx+(z-a[1])*dz)/(dx*dx+dz*dz)));
        d2=Math.min(d2,(x-a[0]-dx*u)**2+(z-a[1]-dz*u)**2);
      }
      dist=Math.sqrt(d2);
    }
    const u=Math.max(0,Math.min(1,(9-dist)/6)),w=u*u*(3-2*u);
    out=Math.min(out,height+w*(y-.62-height));
  }
  return out;
}
