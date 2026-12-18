import * as T from 'three';
import { agricultureKit } from './agriculture-materials.js';
import { addBulkheadCornice,addRusticatedPiers,clerestory,recessedDoor,planters,clippedCrowns } from './pier-wing-front.js';
import { finishPierWing } from './pier-wing-materials.js';
import { entry, wing } from './pier-wing-site.mjs';
import { addEntryCanopy,addEntryFixtures,addEntryPortals } from './pier-entry-details.js';

const cream=0xe3d0b5;

// Convert a point on the short return into the long entrance wall's local axes.
// The return is part of the same surveyed shell, and is responsible for closing
// the seam between the two independently accepted street-facing wall planes.
function shortReturn(kit){
  const [ex,ez]=entry.south, [sx,sz]=wing.north;
  const width=Math.hypot(sx-ex,sz-ez),ux=(sx-ex)/width,uz=(sz-ez)/width;
  const point=([s,y,d])=>{
    const dx=ex-entry.north[0]+s*ux+d*uz,dz=ez-entry.north[1]+s*uz-d*ux;
    return [dx*entry.axis[0]+dz*entry.axis[1],y,dx*entry.axis[1]-dz*entry.axis[0]];
  };
  const quad=(tint,left,right,low,high,d0,d1=d0)=>kit.face('plaster',tint,
    [[left,low,d0],[left,high,d1],[right,high,d1],[right,low,d0]].map(point));
  quad(0xc9bca7,0,width,-.06,wing.cornice-.48,0);
  for(let y=1.88;y<wing.cornice-.50;y+=.72){
    const t=Math.min(y+.699,wing.cornice-.50);
    quad(0xe5d8c0,0,width,y,t,-.064);
    quad(0xc8bda9,0,width,t,t+.013,-.064,-.023);
  }
  quad(0xc4b9a3,0,width,wing.cornice-.53,wing.cornice-.39,-.14);
  quad(0xc1b59e,0,width,wing.cornice-.39,wing.cornice-.28,-.14,-.44);
  quad(0xefe0c6,0,width,wing.cornice-.28,wing.cornice,-.44);
  quad(0x9b978c,0,width,wing.cornice,wing.roof,1.12);
  // Two short horizontal strips bridge the cornice cap and the city roof underside.
  for(const [y,a,b,tint] of [[wing.cornice,-.44,1.13,0xe4dbca],[wing.roof,0,1.13,0x8b8880]]){
    kit.face('plaster',tint,[[0,y,a],[width,y,a],[width,y,b],[0,y,b]].map(point));
  }
}

export function createPierEntryFront(skyUniforms){
  const kit=agricultureKit(), {panel,box}=kit;
  const openings=[...entry.doors.map(([l,r],i)=>({l,r,b:entry.doorGrades[i]-.025,t:wing.doorHead})),
    ...entry.portals.map(([l,r])=>({l,r,b:entry.landingY-.035,t:7.54})),
    ...entry.windows.map(([l,r])=>({l,r,b:wing.sill,t:wing.windowHead}))];
  const levels=[...new Set([-.06,wing.cornice-.49,...openings.flatMap(o=>[o.b,o.t])])].sort((a,b)=>a-b);
  for(let i=1;i<levels.length;i++){
    const bottom=levels[i-1],top=levels[i],mid=(bottom+top)/2;
    const gaps=openings.filter(o=>o.b<mid&&o.t>mid).sort((a,b)=>a.l-b.l);
    let left=0;
    for(const {l,r} of gaps){
      panel('plaster',cream,left,l,bottom,top,0);
      left=r;
    }
    panel('plaster',cream,left,entry.length,bottom,top,0);
  }
  for(const [i,bay] of entry.doors.entries())recessedDoor(kit,bay,entry.doorGrades[i]);
  for(const [i,bay] of entry.windows.entries())clerestory(kit,bay,i);
  addRusticatedPiers(kit,[[0,1.56],[10.18,12.30],[20.75,entry.length]]);
  box('plaster',0xc3b7a2,1.56,10.18,7.96,7.986,-.016,.005);
  addBulkheadCornice(kit,entry.length);
  addEntryCanopy(kit);
  addEntryPortals(kit);
  addEntryFixtures(kit);
  planters(kit,entry);
  shortReturn(kit);
  const group=new T.Group();
  group.name='Pier bulkhead canopy and north wing';
  group.position.set(entry.north[0],0,entry.north[1]);
  group.rotation.y=-Math.atan2(entry.axis[1],entry.axis[0]);
  group.scale.z=-1;
  return finishPierWing(group,kit.builders,clippedCrowns(entry),skyUniforms,true);
}
