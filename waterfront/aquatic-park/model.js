import {bathhouse} from './bathhouse.js';
export {museumSignSlot,museumStreetSignSlot} from './bathhouse.js';
import {buildStands} from './stands.js';
import {seatingBanks} from './stands-site.mjs';
import { EAST_LAWN, SCOUTS, SHORE, SHOREFRONT_Y, STEPS, WEST_LAWN, WEST_SAND_START, WALK_SLOPE_M, beachY, museumPoint, shoreAt } from './site.mjs';
import { rgb } from '../marina-landmarks/geometry.js';
import { sash } from '../marina-landmarks/parts.js';
import { addDistantShore, copyMuseumMassing } from './distant.js';

const cement = rgb(0xe4e1d7), footing = rgb(0xbab9b2), steel = rgb(0xa1a9a8);
const steps = rgb(0x777870), wash = rgb(0xc7c1ad), turf = rgb(0x708351);
const sand = rgb(0xcdb88e);
const point = ([x, z], y) => [x, y, z];
const up = [0, 1, 0], sea = [0, 0, -1];
function sampleShore(x, offset, height) {
  const s = shoreAt(x), d = typeof offset === 'function' ? offset(s) : offset;
  return [x,height(s,d,x),s.z+d];
}
function ribbon(builder, a, b, d0, d1, h0, h1, color, facing = up) {
  const n = Math.max(1, Math.ceil((b - a) / 2));
  for (let i = 0; i < n; i++) {
    const x = a + (b-a)*i/n, next = a + (b-a)*(i+1)/n;
    builder.quadFacing(sampleShore(x,d0,h0),sampleShore(next,d0,h0),sampleShore(next,d1,h1),sampleShore(x,d1,h1),color,facing);
  }
}
function coast(kit, detail, ground) {
  const stairWidth = STEPS.count * STEPS.run;
  const flat = s => s.y;
  const walk = s => s.walk;
  // The curved concrete walk (landing) and stairs are modeled separately from the sand.
  for (let i = 1; i < SHORE.length; i++) {
    const a = SHORE[i-1][0], b = SHORE[i][0];
    ribbon(kit.ground, a,b,0,walk,flat,flat,wash);
    ribbon(kit.ground, a,b,walk,s=>s.walk+WALK_SLOPE_M,flat,(s,d,x)=>ground(x,s.z+d)-.07,wash);
    for (let j=0;j<STEPS.count;j++) {
      const land = -j*STEPS.run, water = land-STEPS.run;
      const top = s=>s.y-j*STEPS.rise, tread = s=>s.y-(j+1)*STEPS.rise;
      ribbon(kit.ground,a,b,land,land,top,tread,steps,sea);
      ribbon(kit.ground,a,b,water,land,tread,tread,j % 2 ? wash : footing);
    }
    if (a >= WEST_SAND_START) {
      const bands = [0,0.12,0.3,0.53,0.77,1];
      for (let j=1;j<bands.length;j++) ribbon(kit.b.sand,a,b,s=>-stairWidth-s.sand*bands[j],s=>-stairWidth-s.sand*bands[j-1],beachY,beachY,sand);
    } else {
      // The rocky west end beside the Sea Scouts wharf has a short retaining apron.
      const bottom = (s,d,x) => Math.min(0, ground(x,s.z+d))-.12;
      const landing = s => s.y-STEPS.count*STEPS.rise-.05;
      ribbon(kit.ground,a,b,-stairWidth-.65,-stairWidth,landing,landing,footing);
      ribbon(kit.matte,a,b,-stairWidth-.65,-stairWidth-.65,landing,bottom,steps,sea);
    }
  }
  for (let x = -2855; x < -2490; x += 23) {
    const s = shoreAt(x), z = s.z + 1.4;
    detail.metal.cylinder(x,s.y,z,.08,3.35,steel,7);
    detail.matte.cylinder(x,s.y,z,.19,.69,footing,8);
    detail.matte.ball(x,s.y+3.5,z,.20,rgb(0xf7dfa7),1.5,1);
  }
  buildStands(kit,detail,ground);
  for (let x = -2856; x <= -2480; x += 5.7) {
    const s = shoreAt(x);
    const y = s.y+.013;
    detail.matte.quadFacing([x-.025,y,s.z+.07],[x+.025,y,s.z+.07],[x+.025,y,s.z+s.walk-.04],[x-.025,y,s.z+s.walk-.04],footing,up);
  }
  kit.b.parkTurf.drape(EAST_LAWN,ground,.10,turf,3.5);
  kit.b.parkTurf.drape(WEST_LAWN,ground,.10,turf,3.5);
  // Connect the Cove-level veranda and lower doors to the waterfront walkway.
  const aprons = [museumPoint(-1,-10.2),museumPoint(78.8,-10.2),[-2620,-1239],[-2698,-1226]];
  kit.ground.drape(aprons,()=>SHOREFRONT_Y,.019,wash,3.5);
}
function seaScouts(kit, detail) {
  kit.matte.prism(SCOUTS.deck,SCOUTS.base-.55,SCOUTS.base,rgb(0x827669));
  const C = rgb(0xbdb4a0);
  kit.matte.prism(SCOUTS.cabin,SCOUTS.base,SCOUTS.base+3.6,C,{top:false});
  const [a,b,c,d] = SCOUTS.cabin;
  const mid = (p,q)=>[(p[0]+q[0])/2,(p[1]+q[1])/2];
  const y = SCOUTS.base+3.6;
  const pa=point(a,y),pb=point(b,y),pc=point(c,y),pd=point(d,y),m=point(mid(a,b),y+1.72),n=point(mid(c,d),y+1.72);
  kit.matte.quadFacing(pa,pd,n,m,steel,up);
  kit.matte.quadFacing(pb,pc,n,m,steel,up);
  kit.matte.triFacing(pa,pb,m,C,[-1,0,-1]);
  kit.matte.triFacing(pc,pd,n,C,[1,0,1]);
  for(const [px,pz] of SCOUTS.deck) kit.matte.cylinder(px,-1.2,pz,.36,SCOUTS.base+.66,steps,8,false);
  const side = {out:[.74,0,-.67],at:(s,o=0)=>[b[0]+s*.684+o*.74,b[1]+s*.729-o*.67]};
  for(const a of [2.2,7.5,12.8]) sash(detail,side,a,a+2.7,SCOUTS.base+.8,SCOUTS.base+2.6,cement,{cols:3,rows:2});
}
export function buildAquaticPark(kit, detail, { ground, distant }) {
  bathhouse(kit,detail,ground);
  seaScouts(kit,detail);
  if (distant) {
    copyMuseumMassing(distant,kit,detail);
    addDistantShore(distant);
  }
  coast(kit,detail,ground);
  return { shoreStations: SHORE.length, beachSteps: STEPS.count, bleachers: seatingBanks.length, museumFloor: SHOREFRONT_Y };
}
