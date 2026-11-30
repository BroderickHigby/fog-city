import {nearbyBuildings,meshGroundHeight} from '../../src/sim/world.ts';
import {pier17,pier17Point,metalRoof,pier17Cut,behindPier17Canopy} from './pier-seventeen-site.mjs';
import {registeredFootEdge} from './pier-nine-south-site.mjs';
import {replaceFootBuilding} from '../foot-building.mjs';
import {trackStockRelief,maskEntryRelief} from './pier-entry-relief.mjs';
const N=[-495.22,-693.13],S=pier17.north,L=Math.hypot(S[0]-N[0],S[1]-N[1]),ax=(S[0]-N[0])/L,az=(S[1]-N[1])/L;
export const gable={north:N,south:S,length:L,axis:[ax,az],edge:3,tile:pier17.tile,building:pier17.building,roof:11.44,grade:3.75,
  ridge:16.13,run:21.0,measuredEnd:16,monitor:[12.76,19.52],monitorStart:5.92,receive:12.04,
  portal:[13.61,18.83],open:[12.99,19.82],track:[8.31,24.24],leafHead:8.38,head:8.03,
  northDoor:[1.70,3.06],southDoor:[27.35,29.25],southWindow:[25.11,26.94],upper:[25.0,29.31],staffDepth:.30};
const s=gable,up=(dx,dz)=>(dx*ax+dz*az)/(dx*az-dz*ax);
const kN=up(-300.90-N[0],-831.13-N[1]),sw=pier17Point(0,0,1),kS=up(sw[0]-S[0],sw[2]-S[1]);
export function gablePoint(v,y,d){
  const u=v+d*(kN+(kS-kN)*v/L);return[N[0]+u*ax+d*az,y,N[1]+u*az-d*ax];
}
export function gableLocal(x,z){
  const X=x-N[0],Z=z-N[1],d=X*az-Z*ax,u=X*ax+Z*az;return[(u-d*kN)/(1+d*(kS-kN)/L),d];
}
const xy=(v,d)=>{const [x,,z]=gablePoint(v,0,d);return[x,z];};
const bound=v=>Math.max(0,Math.min(1,v));
export function roofY(v,d){
  const measured=15.32-.369*Math.max(0,s.ridge-v)-.365*Math.max(0,v-s.ridge);
  return measured+(s.roof-measured)*bound((d-s.measuredEnd)/(s.run-s.measuredEnd));
}
export function adjacentRoofY(d){
  const point=gablePoint(L,0,d),sideDepth=(point[0]-S[0])*pier17.axis[1]-(point[2]-S[1])*pier17.axis[0];
  return metalRoof(0,sideDepth);
}
// The steel edge trim on the pale portion turns through the slight angle
// between the two registered front planes and meets the workshop drip.
export const gableCoping=[[-.13,.01],[-.13,.16],[-.035,.211],[.19,.201],[.19,.07],[.10,.045]];
const workshopCoping=[[-.042,-.023],[-.042,.136],[-.032,.136],[.19,.136],[.19,.024],[.14,.024]];
export function shoulderCoping(t,k){
  const [d,y]=gableCoping[k],[e,Y]=workshopCoping[k];
  const from=gablePoint(L,0,d),to=pier17Point(pier17.darkStart,0,e);
  const [v,depth]=gableLocal(from[0]+(to[0]-from[0])*t,from[2]+(to[2]-from[2])*t);
  const start=roofY(L,0)+y,end=metalRoof(pier17.darkStart,0)+Y;
  return [v,start+(end-start)*t,depth];
}
export function monitorY(v,d){
  const measured=17.09-.36*Math.abs(v-s.ridge);
  const frac=bound((d-s.measuredEnd)/(s.run-s.measuredEnd));
  return measured+(s.roof-measured)*frac;
}
export const roofBreaks=[0,s.monitor[0],s.ridge,s.monitor[1],L-3.26,L];
export const gableDepths=[0,s.monitorStart,8,9,10,11,12.05,s.measuredEnd,17,18,19,20,s.run];
// Use the very same planar facets for drawing the membrane and clipping
// level physics supports. The rear tie changes slope in both directions.
export function gableRoofFaces(){
  const faces=[];
  for(let j=1;j<gableDepths.length;j++)for(let i=1;i<roofBreaks.length;i++){
    const l=roofBreaks[i-1],r=roofBreaks[i],d=gableDepths[j-1],e=gableDepths[j];
    const raised=d>=s.monitorStart&&l>=s.monitor[0]&&r<=s.monitor[1],h=raised?monitorY:roofY;
    const q=[[l,h(l,d),d],[l,h(l,e),e],[r,h(r,e),e],[r,h(r,d),d]];
    if(Math.abs(q[0][1]+q[2][1]-q[1][1]-q[3][1])<.008)faces.push(q);
    else faces.push([q[0],q[1],q[2]],[q[0],q[2],q[3]]);
  }
  return faces;
}
function abovePlane(points,h,above){
  const kept=[];let p=points.at(-1);
  for(const q of points){
    const a=(p[1]-h)*above,b=(q[1]-h)*above;
    if((a>=0)!==(b>=0)){const t=a/(a-b);kept.push(p.map((n,i)=>n+t*(q[i]-n)));}
    if(b>=0)kept.push(q);p=q;
  }
  return kept;
}
export function gableGround(v,d,ground){
  const [x,z]=xy(v,d),h=ground(x,z);
  const mix=bound((d+4.24)/2.26)*bound(v/.72)*bound((L-v)/.72);
  return h+.012+(s.grade-h-.012)*mix;
}
export function gableFloor(x,z,ground){
  const [v,d]=gableLocal(x,z);
  if(v<0||v>L||d< -4.24||d>s.receive)return null;
  if(d>0&&!((v>=s.portal[0]&&v<=s.portal[1])||((s.northDoor[0]<=v&&v<=s.northDoor[1]||s.southDoor[0]<=v&&v<=s.southDoor[1])&&d<=s.staffDepth)))return null;
  return gableGround(v,d,ground);
}
const limits=[v=>v.u+.002,v=>L+.002-v.u,v=>v.d+.021,v=>s.run-v.d];
export function gableCut(tile,geo,matrix){
  const config={site:s,local:gableLocal,sideStation:0,limits};
  if(!pier17Cut(tile,geo,matrix,config))return null;
  // Both workshop and gable cut the same native roof triangle. Re-plan after
  // the workshop mounts so its retained fragments and roof opening are honored.
  return ()=>pier17Cut(tile,geo,matrix,config)?.();
}
export const gableSideSkin=builder=>behindPier17Canopy(builder,p=>gableLocal(p[0],p[2])[1]-s.run);
export const gableRelief=tile=>trackStockRelief(tile,geo=>{
  const ix=geo.getIndex(),pos=geo.attributes.position,range=geo.userData.fcBuildings?.find(([key])=>key===s.building);
  const moved=new Map(),old=[];
  if(!range||!ix)return;
  // North-side stock relief is generated as full-length metal courses.
  // Preserve those courses beyond the modeled shed bay, including their caps.
  const p=(i)=>{const x=pos.getX(i),z=pos.getZ(i),y=pos.getY(i),[v,d]=gableLocal(x,z);return {i,x,z,y,v,d};};
  const endPoints=new Set();const key=q=>[q.x,q.y,q.z].join('/');
  for(let k=range[1];k<range[1]+range[2];k+=3){
    const a=[0,1,2].map(n=>p(ix.getX(k+n)));
    if(a.every(q=>Math.abs(q.v)<1.1)&&a.some(q=>q.d>100)&&a.some(q=>Math.abs(q.d)<.25))
      for(const q of a)if(Math.abs(q.d)<.25)endPoints.add(key(q));
  }
  for(let k=range[1];k<range[1]+range[2];k++){
    const i=ix.getX(k);if(moved.has(i))continue;
    const q=p(i);if(!endPoints.has(key(q)))continue;
    moved.set(i,[q.x,q.y,q.z]);pos.setXYZ(i,...gablePoint(q.v,q.y,s.run));
  }
  if(moved.size)pos.needsUpdate=true;
  for(let k=range[1];k<range[1]+range[2];k+=3){
    const is=[0,1,2].map(n=>ix.getX(k+n)),a=is.map(p);
    if(!a.every(q=>Math.abs(q.v)<1.14&&q.d>-.14&&q.d<s.run-.03)||a.every(q=>Math.abs(q.d)<.03))continue;
    old.push([k,is[1],is[2]]);ix.setX(k+1,is[0]);ix.setX(k+2,is[0]);
  }
  if(old.length)ix.needsUpdate=true;
  const front=maskEntryRelief(geo,s,s);
  return ()=>{front?.();for(const [k,b,c]of old){ix.setX(k+1,b);ix.setX(k+2,c);}ix.needsUpdate=true;
    for(const [i,q]of moved)pos.setXYZ(i,...q);pos.needsUpdate=true;};
});
export function gableFootWorld(world){
  const host=nearbyBuildings(world,...N,.5).find(b=>b.id===s.building),edge=registeredFootEdge(host,s);
  if(edge<0)return world;
  const ring=host.footprint.slice(),following=ring[(edge+2)%ring.length];
  const [v,d]=gableLocal(...following);
  // The neighboring workshop cut already moved its wall back along this
  // joint. Going through the original street vertex would double back and
  // leave a zero-area wall at the height of the old shed, above the coping.
  const meetsWorkshopCut=Math.abs(v-L)<.025&&d>0&&d<s.run;
  ring.splice(edge,2,xy(0,s.run),xy(L,s.run),...(meetsWorkshopCut?[]:[S]));
  const parts=[{...host,footprint:ring}];
  const rect=(a,b,d,e)=>[xy(a,d),xy(b,d),xy(b,e),xy(a,e)];
  const add=(id,fp,y,under)=>parts.push({...host,id:s.building+'-west-gable-'+id,footprint:fp,topY:y,...(under==null?{}:{underY:under})});
  const [a,b]=s.portal,[n,N1]=s.northDoor,[z,Z1]=s.southDoor;
  const front=[[0,0],[n,0],[n,s.staffDepth-.035],[N1,s.staffDepth-.035],[N1,0],[s.track[0],0],[s.track[0],-.38],[s.track[0]+.32,-.38],[s.track[0]+.32,0],
    [s.open[0],0],[s.open[0],.27],[a,.27],[a,s.receive],[b,s.receive],[b,.27],[s.open[1],.27],[s.open[1],0],[s.track[1]-.32,0],[s.track[1]-.32,-.38],[s.track[1],-.38],[s.track[1],0],
    [z,0],[z,s.staffDepth-.035],[Z1,s.staffDepth-.035],[Z1,0],[L,0],[L,s.run],[0,s.run]];
  add('walls',front.map(([v,d])=>xy(v,d)),s.head);
  for(const door of [s.northDoor,s.southDoor])add('staff-lintel-'+door[0],rect(...door,0,s.staffDepth),s.head,6.15);
  add('track',rect(...s.track,-.38,0),11.34,s.leafHead);
  add('north-hood',rect(1.22,4.45,-.64,.05),7.03,6.78);
  const caps=roofBreaks.slice(1).map((r,i)=>{
    const l=roofBreaks[i];return [[l,roofY(l,0)+.201,-.13],[l,roofY(l,0)+.201,.19],[r,roofY(r,0)+.201,.19],[r,roofY(r,0)+.201,-.13]];
  });
  caps.push([shoulderCoping(0,1),shoulderCoping(0,3),shoulderCoping(1,3),shoulderCoping(1,1)]);
  const roof=gableRoofFaces();let ix=0;
  for(const [fi,face] of [...roof,...caps].entries()){
    const low=Math.min(...face.map(p=>p[1])),high=Math.max(...face.map(p=>p[1]));
    const n=Math.max(1,Math.ceil((high-low)/.070));
    for(let i=0;i<n;i++){
      const y=low+(high-low)*i/n,Y=low+(high-low)*(i+1)/n;
      const polygon=n===1?face:abovePlane(abovePlane(face,y-.0000002,1),Y+.0000002,-1);
      if(polygon.length>=3)add('roof-'+ix++,polygon.map(([v,,d])=>xy(v,d)),(y+Y)/2,fi>=roof.length?y-.20:s.head-.002);
    }
  }
  const next=replaceFootBuilding(world,host,parts);
  return {...next,walkableGround:(x,z)=>gableFloor(x,z,(x,z)=>meshGroundHeight(world,x,z))??world.walkableGround?.(x,z)};
}
