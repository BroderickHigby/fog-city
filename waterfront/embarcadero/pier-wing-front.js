import * as T from 'three';
import { agricultureKit } from './agriculture-materials.js';
import { wing } from './pier-wing-site.mjs';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { streetCrownV2 } from '../../src/render/foliage-crowns.ts';
import { finishPierWing } from './pier-wing-materials.js';
import { rgb } from '../marina-landmarks/geometry.js';

const plaster = 0xe3d0b5, casing = 0xefe0c6, joint = 0x998d79;
const wood = 0x332f2a, bevel = 0x50483a, sash = 0x312e28;
const footing = -.06;
const doorGrade = [2.81, 2.79];

export function recessedDoor(kit, [a,b], y0) {
  const {box,panel}=kit;
  const y1=wing.doorHead, mid=(a+b)/2, depth=wing.leafDepth;
  // A stone casing projects beyond the plaster. Its inside surfaces form the jamb.
  for (const [left,right] of [[a-.21,a],[b,b+.21]]) {
    box('plaster',casing,left,right,y0-.07,y1+.16,-.061,depth+.025);
  }
  box('plaster',casing,a,b,y1,y1+.16,-.061,depth+.025);
  box('plaster',0xa9997e,a-.035,b+.035,y0-.13,y0,-.105,depth+.040);
  box('wood',0x2b2723,a,b,y0,y1,depth,depth+.065);
  for (const [l,r] of [[a+.028,mid-.012],[mid+.012,b-.028]]) {
    box('wood',wood,l,r,y0+.026,y1-.032,depth-.036,depth);
    // Two recessed fields per leaf, with stepped raised mouldings and a broad centre rail.
    const il=l+.13, ir=r-.13;
    for (const [bottom,top] of [[y0+.19,y0+1.29],[y0+1.50,y1-.21]]) {
      const lip=.039;
      box('wood',bevel,il-lip,il,bottom-lip,top+lip,depth-.074,depth-.031);
      box('wood',0x272622,ir,ir+lip,bottom-lip,top+lip,depth-.074,depth-.031);
      box('wood',0x252521,il,ir,top,top+lip,depth-.074,depth-.031);
      box('wood',0x484137,il,ir,bottom-lip,bottom,depth-.074,depth-.031);
      panel('wood',0x282722,il,ir,bottom,top,depth-.037);
    }
  }
  box('hardware',0x746b51,mid-.145,mid-.11,y0+1.00,y0+1.16,depth-.084,depth-.032);
}

// Geometry in each reveal encloses a small volume. The fitted steel head and its
// drip cap project independently from the glass; the real upper sash is three lights.
export function clerestory(kit,[a,b],index) {
  const {box,panel}=kit;
  const s=wing.sill, h=wing.windowHead, d=wing.windowDepth, w=b-a;
  const room=1.65;
  for(const [l,r] of [[a-.043,a],[b,b+.043]])
    box('plaster',0xbcae94,l,r,s-.03,h+.065,0,room);
  box('plaster',0x9f9281,a,b,h,h+.095,-.02,room);
  box('plaster',0xd6c7ab,a,b,s-.07,s,-.052,room);
  box('hardware',0x4b463a,a-.12,b+.12,h+.064,h+.178,-.17,.035);
  box('hardware',0x5b5547,a-.07,b+.07,h+.012,h+.064,-.112,.06);
  box('hardware',sash,a,b,s,s+.074,d-.058,d+.034);
  box('hardware',sash,a,b,h-.091,h,d-.062,d+.030);
  for(const u of [a+.033,a+w*.23,a+w*.73,b-.033])
    box('hardware',sash,u-.028,u+.028,s+.070,h-.088,d-.050,d+.044);
  panel('glass',0xffffff,a+.025,b-.025,s+.05,h-.06,d);
  // The upper space is closed. In the northern bay a short wall returns at an
  // angle behind the glass. A secondary jamb casts a broad shadow on its lining.
  // The survey shows dark daylight glass; its interior lighting is an estimate.
  if(index===0) {
    const turn=a+w*.64, rear=2.08, side=1.04;
    box('room',0x69645a,a-.055,a+.003,s-.025,h+.045,room-.015,rear+.016);
    box('room',0x6e6658,a-.055,turn+.015,s-.04,s+.003,room-.015,rear+.016);
    box('room',0x837763,a-.055,turn+.015,h-.004,h+.045,room-.015,rear+.016);
    panel('spill',0xb0a590,a-.04,turn,s-.026,h+.04,rear);
    kit.face('spill',0x968b75,[[turn,s-.026,rear],[turn,h+.04,rear],
      [turn+.46,h+.04,side],[turn+.46,s-.026,side]]);
    panel('room',0x55554f,turn+.46,b+.04,s-.026,h+.04,side);
    box('room',0x635e51,turn+.44,turn+.52,s-.01,h+.02,side-.07,side+.05);
    box('room',0x646353,turn+.53,b-.04,h-.34,h-.21,side-.04,room-.03);
    // A folded lining hangs back from the mullion on the left. Only its lit
    // edges and the occluded strip against the broad rear plaster are visible.
    const start=a+.12;
    for(let i=0;i<5;i++) {
      const l=start+i*.078;
      kit.face('spill',0xab9c85,[[l,s+.31,1.00],[l,h-.14,1.00],[l+.04,h-.14,1.17],[l+.04,s+.31,1.17]]);
      kit.face('room',0x5c5a50,[[l+.04,s+.31,1.17],[l+.04,h-.14,1.17],[l+.078,h-.14,1.00],[l+.078,s+.31,1.00]]);
    }
  } else {
    panel('room',0x5b6264,a-.031,b+.031,s-.026,h+.04,room);
    box('room',0x555850,a+w*.77,a+w*.77+.070,s+.01,h-.022,room-.37,room-.01);
  }
  box('room',0x797464,a+.055,b-.04,h-.14,h-.07,d+.16,room);

}

export function planters(kit,site=wing) {
  const {box}=kit;
  for(const [index,u] of site.pots.entries()) {
    const base=site.potGrades[index], out=site.potOut, half=site.potHalf, rim=base+site.potHeight;
    const d=-out;
    box('plaster',0xc3b497,u-half,u+half,base-(site.potBurial??.17),rim-.06,d-half,d+half);
    box('plaster',0xcfc3aa,u-half-.032,u+half+.032,rim-.07,rim,d-half-.032,d+half+.032);
    box('room',0x443b28,u-half+.045,u+half-.045,rim,rim+.011,d-half+.045,d+half-.045);
    const bark=kit.builders.get('wood');
    bark.rod([u,rim,d],[u+.04,base+1.64,d+.012],.053,rgb(0x65543b),7);
    for(let i=0;i<5;i++) {
      const phi=i*2.4+index;
      bark.rod([u+.03,base+1.01+i*.053,d],[u+.32*Math.cos(phi),base+1.75,d+.26*Math.sin(phi)],.025,rgb(0x5c5039),5);
    }
  }
}

export function clippedCrowns(site=wing) {
  // Use the same photographed leaf sprays as the surrounding street trees,
  // pruned to the squat oval silhouette seen in both views of this wing.
  const source=streetCrownV2('round',false), leaves=source.leaves, groups=[];
  for (const [i,u] of site.pots.entries()) {
    const geo=leaves.clone(), selected=[], original=leaves.index.array;
    // Each six-index spray is a complete atlas card. Keep alternating sprays
    // together so each clipping retains the leaf-shaped alpha cutouts.
    for(let k=i*6;k<original.length;k+=12)selected.push(...original.subarray(k,k+6));
    geo.setIndex(selected);
    geo.translate(0,-5.0,0);
    geo.scale(.258,i===0?.245:.265,.206);
    geo.rotateY(i===0?.18:1.21);
    geo.translate(u,site.potGrades[i]+1.88,-site.potOut);
    groups.push(geo);
  }
  const merged=mergeGeometries(groups);
  for(const geo of [...groups,source.bark,leaves])geo.dispose();
  return merged;
}

export function addRusticatedPiers(kit,spans) {
  const {box,face}=kit;
  for (const [l,r] of spans) {
    box('plaster',joint,l,r,footing,wing.cornice-.5,-.055,-.008);
    for(let y=1.88;y<wing.cornice-.50;y+=.72) {
      const top=Math.min(y+.699,wing.cornice-.50);
      box('plaster',y<3.16?0xc8bba1:casing,l,r,y,top,-.103,-.052);
      face('plaster',0xc9bca6,[[l,top,-.104],[r,top,-.104],[r,top+.014,-.071],[l,top+.014,-.071]]);
    }
  }
}

export function addBulkheadCornice(kit,width) {
  const {box,face}=kit, crown=wing.cornice;
  box('plaster',0xbcae95,0,width,crown-.53,crown-.39,-.18,.04);
  face('plaster',0xc1b59e,[[0,crown-.39,-.18],[width,crown-.39,-.18],[width,crown-.28,-.44],[0,crown-.28,-.44]]);
  box('plaster',casing,0,width,crown-.28,crown,-.44,1.16);
  box('plaster',0x9b978c,0,width,crown-.025,wing.roof,1.12,1.16);
  for(const u of [0,width])
    face('plaster',0x989184,[[u,crown,0],[u,crown,1.16],[u,wing.roof,1.16],[u,wing.roof,0]]);
}

export function createPierWingFront(skyUniforms) {
  const kit=agricultureKit(), {box,panel,face}=kit, width=wing.length;
  const cover=(bands,bottom,top,tint)=> {
    let start=0;
    for(const [l,r] of bands){panel('plaster',tint,start,l,bottom,top,0);start=r;}
    panel('plaster',tint,start,width,bottom,top,0);
  };
  cover(wing.doors,footing,wing.doorHead,plaster);
  for(const [i,[l,r]] of wing.doors.entries())panel('plaster',0xafa18a,l,r,footing,doorGrade[i]-.025,0);
  panel('plaster',plaster,0,width,wing.doorHead,wing.sill,0);
  cover(wing.windows,wing.sill,wing.windowHead,plaster);
  panel('plaster',plaster,0,width,wing.windowHead,wing.cornice-.49,0);
  for(const [i,bay] of wing.doors.entries())recessedDoor(kit,bay,doorGrade[i]);
  for(const [i,bay] of wing.windows.entries())clerestory(kit,bay,i);

  // Pilasters are horizontally rusticated. The uninterrupted centre spandrel and
  // the bands of their narrow shadow joints are distinct in both street photos.
  addRusticatedPiers(kit,[[0,1.32],[10.22,width]]);
  // Shallow scored line above the tall doors. It stops at the two flanking piers.
  box('plaster',0xc3b7a2,1.32,10.22,7.96,7.986,-.016,.005);
  // Real cornice height is lower than the single municipal shell roof's maximum.
  // Close the lip and set the roof return back. The shared roof and side walls remain intact.
  addBulkheadCornice(kit,width);
  planters(kit);

  const group=new T.Group();
  group.name='Pier bulkhead southern two-bay wing';
  group.position.set(wing.north[0],0,wing.north[1]);
  group.rotation.y=-Math.atan2(wing.axis[1],wing.axis[0]);
  group.scale.z=-1; // positive modelling depth points into this west-facing wing
  return finishPierWing(group,kit.builders,clippedCrowns(),skyUniforms);
}
