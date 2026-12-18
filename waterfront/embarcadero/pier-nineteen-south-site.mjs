import {meshGroundHeight,nearbyBuildings} from '../../src/sim/world.ts';
import {replaceFootBuilding} from '../foot-building.mjs';
import {sitePoint} from './pier-wing-site.mjs';
import {registeredFootEdge} from './pier-nine-south-site.mjs';
import {pier17Cut} from './pier-seventeen-site.mjs';
import {trackStockRelief,maskEntryRelief} from './pier-entry-relief.mjs';

const north=[-551.77,-750.52],south=[-542.90,-738.52],next=[-535.54,-745.16];
const length=Math.hypot(south[0]-north[0],south[1]-north[1]);
const axis=[(south[0]-north[0])/length,(south[1]-north[1])/length];
const depth=(p)=>(p[0]-north[0])*axis[1]-(p[1]-north[1])*axis[0];
export const pier19={north,south,length,axis,tile:'t-2_-2',building:'201006.0000010',edge:18,
  roof:12.17,grade:3.56,cap:12.27,run:depth(next),start:1.38,end:15.97,face:-.62,cornerDrift:-.061,
  door:[2.82,4.52],windows:[[8.14,9.88],[11.48,13.24]],sill:4.87,head:8.77,rail:5.90,leaf:.44,
  pilasters:[[1.38,1.77],[5.55,6.94],[14.37,15.97]]};
const s=pier19;
export const P19=(u,y,d)=>sitePoint(s,u,y,-d);
export const local19=(x,z)=>[(x-north[0])*axis[0]+(z-north[1])*axis[1],depth([x,z])];
export const side19=d=>s.end+s.cornerDrift*Math.max(0,d-s.face);
export const roof19=d=>11.613-.036*Math.max(-.22,Math.min(8.65,d));
export const rear19=s.run;
export const xy19=(u,d)=>{const [x,,z]=P19(u,0,d);return[x,z];};
const limits=[p=>p.u+.003,p=>side19(p.d)+.003-p.u,p=>p.d+.03,p=>rear19-p.d];
const originalSideDrift=(local19(...next)[0]-length)/rear19;
const sideMatch=poly=>poly.every(p=>Math.abs(p.u-length-originalSideDrift*p.d)<.04)&&poly.some(p=>Math.abs(p.d)<.035)&&poly.some(p=>Math.abs(p.d-rear19)<.04);
export const pier19Cut=(tile,geo,matrix)=>pier17Cut(tile,geo,matrix,{site:s,local:local19,limits,sideMatch});
const sideLength=Math.hypot(next[0]-south[0],next[1]-south[1]);
const originalReturn={north:south,south:next,length:sideLength,axis:[(next[0]-south[0])/sideLength,(next[1]-south[1])/sideLength]};
export const pier19Relief=tile=>trackStockRelief(tile,geo=>{
  const front=maskEntryRelief(geo,s,s),side=maskEntryRelief(geo,originalReturn,s);
  return ()=>{side?.();front?.();};
});
const clamp=n=>Math.max(0,Math.min(1,n));
export function paving19(u,d,ground){
  const [x,z]=xy19(u,d),h=ground(x,z)+.016;
  return h+(s.grade-h)*clamp((u+.03)/1.18)*clamp((d+4.35)/2.60);
}
// Ground-class laser returns follow the same gentle fall across the return
// apron to u22. The dry east edge turns from u18/d16 to u20/d11.25,
// then follows the concrete wharf edge at depth 10.75.
export const apronOuter=-12.4;
export function apronBack(q){
  return 15.72-4.97*clamp((-q-2.76)/2.14);
}
export function returnGrade(t,q,ground){
  const [u,d]=sidePlan(t,q),[x,z]=xy19(u,d),h=ground(x,z)+.016;
  const datum=s.grade+.0186*Math.max(t,0)+.0035*Math.min(5,Math.max(0,-q));
  const street=clamp((d+4.35)/2.60);
  const outer=clamp((q-apronOuter)/6.5);
  // At the landward end there is an existing maintenance passage. Ease to
  // its surface beyond the office. Farther south the quay has a vertical
  // concrete face over the water, visible in the aerial and street photos.
  const back=apronBack(q),tie=clamp((back-d)/(back-10.0)),wharf=clamp((-q-3.03)/1.64);
  const rear=tie+(1-tie)*wharf;
  return h+(datum-h)*street*outer*rear;
}
export function pier19Floor(x,z,ground){
  if(Math.abs(x-north[0])>33||Math.abs(z-north[1])>32)return null;
  const [u,d]=local19(x,z),t=d-s.face,q=side19(d)-u;
  if(d>=-4.35 && d<=apronBack(q) && q>=apronOuter &&
    (q<=0 || (t>=sideDoor[0]&&t<=sideDoor[1]&&q<s.leaf+.018)))return returnGrade(t,q,ground);
  if(u<0||u>s.end||d< -4.35||d>s.face+s.leaf+.018)return null;
  if(d>s.face && (u<s.door[0]||u>s.door[1]))return null;
  return paving19(u,d,ground);
}
// Local coordinates across the south return, measured from its west corner.
// A vertical section has positive q toward the inside of the masonry.
export const sideDoor=[2.25,4.10],sideGlass=[6.09,7.76];
export function sidePlan(t,q){const d=s.face+t;return [side19(d)-q,d];}
const topSections=[[-.61,-.46,11.75],[-.46,-.245,11.99],[-.245,-.196,12.25],[-.196,.32,s.cap]];
export function pier19FootWorld(world){
  const host=nearbyBuildings(world,...north,.55).find(b=>b.id===s.building),edge=registeredFootEdge(host,s);
  if(edge<0)return world;
  const ring=host.footprint.slice();ring.splice(edge+1,2,xy19(0,rear19),next);
  const parts=[{...host,footprint:ring}];
  function piece(id,coords,top,under){
    parts.push({...host,id:s.building+'-south-wing-'+id,footprint:coords.map(([u,d])=>xy19(u,d)),topY:top,...(under===undefined?{}:{underY:under})});
  }
  const [a,b]=s.door,d=s.face;
  const front=[[0,0],[s.start,0],[s.start,d-.07],[1.77,d-.07],[1.77,d-.12],[a+.035,d-.12],[a+.035,d+s.leaf-.04],[b-.035,d+s.leaf-.04],[b-.035,d-.12],[s.end+.12,d-.12]];
  const bottom=front.concat([sidePlan(sideDoor[0],-.12),sidePlan(sideDoor[0],s.leaf-.04),sidePlan(sideDoor[1],s.leaf-.04),sidePlan(sideDoor[1],-.12),sidePlan(rear19-d,-.12),[0,rear19]]);
  piece('base',bottom,s.rail);
  // Retain the original grade-to-head barrier while the roof and sill rise
  // above it. Only the two photographed paired leaves are recessed at grade.
  piece('head',[[s.start,d],[s.end,d],sidePlan(rear19-d,0),[s.start,rear19]],s.head,s.rail);
  for(let j=0;j<13;j++){
    const f=d+(rear19-d)*j/13,g=d+(rear19-d)*(j+1)/13;
    piece('membrane-'+j,[[s.start,f],[side19(f),f],[side19(g),g],[s.start,g]],roof19((f+g)/2),s.head-.09);
    if(g>0)piece('north-membrane-'+j,[[0,Math.max(0,f)],[s.start,Math.max(0,f)],[s.start,g],[0,g]],roof19((Math.max(0,f)+g)/2),s.head-.09);
  }
  // Both stepped noses and the coping turn the corner at a mitred intersection.
  const section=(q,t)=>{
    const corner=[s.end-q+s.cornerDrift*q,d+q];
    const left=[s.start,d+q],right=sidePlan(rear19-d,q);
    return [left,corner,right][t];
  };
  for(const [i,[a,b,top]] of topSections.entries())for(let t=0;t<2;t++){
    piece('coping-'+i+'-'+t,[section(a,t),section(a,t+1),section(b,t+1),section(b,t)],top,10.81);
  }
  piece('north-joint',[[0,0],[s.start,0],[s.start,2.40],[0,2.40]],s.roof,s.head);
  const out=replaceFootBuilding(world,host,parts);
  return {...out,walkableGround:(x,z)=>pier19Floor(x,z,(x,z)=>meshGroundHeight(world,x,z))??world.walkableGround?.(x,z)};
}

// Galvanized U tubes bolted along a single pavement line in the street photos.
// Placement through the existing kit gives these sites normal knockable behavior.
export const pier19Racks=[6.50,10.80,14.60].map((u,i)=>{
  const [x,z]=xy19(u,s.face-1.10);
  return {kind:'bike-rack-u',id:'pier19-south-office-rack-'+i,x,z,y:s.grade,heading:Math.atan2(axis[1],axis[0])};
});
