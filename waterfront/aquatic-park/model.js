import {bathhouse} from './bathhouse.js';
export {museumSignSlot,museumStreetSignSlot} from './bathhouse.js';
import {buildStands} from './stands.js';
import {seatingBanks} from './stands-site.mjs';
import { EAST_LAWN, LOWER_WALK, SCOUTS, SHORE, SHOREFRONT_Y, STEPS, WEST_LAWN, WEST_SAND_START, WALK_SLOPE_M, beachY, lowerWalkY, museumPoint, shoreAt, stairY } from './site.mjs';
import { rgb } from '../marina-landmarks/geometry.js';
import { sash } from '../marina-landmarks/parts.js';
import { addDistantShore, copyMuseumMassing } from './distant.js';
import { ensureAquatic, shadedQuad } from './surface.js';
import { buildBackdrop, addDistantBackdrop } from './backdrop.js';
import { buildCoveLife } from './life-geometry.js';
import { runSteps } from '../air-perf/steps.mjs';

const cement = rgb(0xe4e1d7), footing = rgb(0xbab9b2), steel = rgb(0xa1a9a8);
const steps = rgb(0x777870), wash = rgb(0xc7c1ad), turf = rgb(0x708351);
const sand = rgb(0xcdb88e);
// Promenade concrete (photographs: warm pale grey, scored in squares), the step treads a shade
// darker with shadowed risers, and a pale coping on every edge that meets the sand or a drop.
// Second pass (2026-11-30): weathered grey concrete as in the photographs, not white; the step treads and risers
// close in tone (shadow, not paint, tells them apart); a soft shadow at each riser foot and at the kerb.
const pave = rgb(0x9f9c94), lowerPave = rgb(0x9a978f), tread = rgb(0x9b988f), riser = rgb(0x8b8880), wall = rgb(0x96938b);
const coping = rgb(0xaaa79e), joint = rgb(0x67645e), rail = rgb(0x8f9796);
const shadow = rgb(0x7f7c75), sandShadow = rgb(0xa8946f), blown = rgb(0xc4b48f), track = rgb(0x5e5a54);
const point = ([x, z], y) => [x, y, z];
const mixColor = (a, b, t) => [a[0]+(b[0]-a[0])*t, a[1]+(b[1]-a[1])*t, a[2]+(b[2]-a[2])*t];
// 0..1 by x, for patchy sand drifts on the lower walk.
const drift = x => .5 + .5 * Math.sin(x * .37) * Math.sin(x * .113 + 1.7);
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
/** A ribbon whose colour runs from c0 at offset d0 to c1 at d1 (colours may be functions of x). */
function shadedRibbon(builder, a, b, d0, d1, h0, h1, c0, c1, facing = up) {
  const n = Math.max(1, Math.ceil((b - a) / 2));
  const col = (c, x) => typeof c === 'function' ? c(x) : c;
  for (let i = 0; i < n; i++) {
    const x = a + (b-a)*i/n, next = a + (b-a)*(i+1)/n;
    shadedQuad(builder,[sampleShore(x,d0,h0),sampleShore(next,d0,h0),sampleShore(next,d1,h1),sampleShore(x,d1,h1)],
      [col(c0,x),col(c0,next),col(c1,next),col(c1,x)],facing);
  }
}
/** A promenade lamp standard (photographs r03, r04): fluted iron post on a square plinth, a single globe. */
function lamp(detail, x, y, z) {
  const iron = rgb(0x3a4440), plinth = rgb(0x9d9a92);
  detail.matte.prism([[x-.27,z-.27],[x+.27,z-.27],[x+.27,z+.27],[x-.27,z+.27]],y,y+.55,plinth);
  detail.metal.cylinder(x,y+.55,z,.17,.5,iron,8);
  detail.metal.cylinder(x,y+1.05,z,.075,2.75,iron,8);
  for (const h of [1.05,2.3,3.75]) detail.metal.cylinder(x,y+h,z,.11,.09,iron,8);
  detail.metal.cylinder(x,y+3.84,z,.15,.14,iron,8);
  detail.b.lit.ball(x,y+4.22,z,.25,rgb(0xf4ead6),1.15,2);
  detail.metal.cylinder(x,y+4.5,z,.07,.12,iron,6);
}
function coast(kit, detail, ground) {
  const stairWidth = STEPS.count * STEPS.run;
  const flat = s => s.y;
  const walk = s => s.walk;
  const foot = s => lowerWalkY(s);
  const outer = s => -stairWidth - s.lower;
  const sandTop = s => beachY(s, outer(s) - .001);
  // Bands across the lower walk, in order from the kerb: coping, blown sand, paving, the last step's shadow.
  const copingTo = s => outer(s) + Math.min(.3, s.lower * .1);
  const blownTo = s => outer(s) + Math.min(1.6, s.lower * .45);
  const shadowFrom = s => -stairWidth - Math.min(.35, s.lower * .15);
  // The curved concrete walk (landing), the beach steps, the lower promenade at their foot and the sand.
  for (let i = 1; i < SHORE.length; i++) {
    const a = SHORE[i-1][0], b = SHORE[i][0];
    ribbon(kit.b.apWalk, a,b,.34,walk,flat,flat,pave);
    ribbon(kit.b.apWalk, a,b,0,.34,s=>s.y+.012,s=>s.y+.012,coping);
    ribbon(kit.b.apWalk, a,b,walk,s=>s.walk+WALK_SLOPE_M,flat,(s,d,x)=>ground(x,s.z+d)-.07,pave);
    if (a >= LOWER_WALK.rampWest) {
      // The east end: a ramp in the stair band climbs from the lower promenade to the upper one.
      const ramp = (s,d,x) => stairY(x,s,-.01);
      ribbon(kit.b.apWalk,a,b,-stairWidth,0,ramp,ramp,pave);
      ribbon(kit.matte,a,b,0,0,ramp,flat,wall,sea);
      ribbon(kit.matte,a,b,-stairWidth,-stairWidth,foot,ramp,wall,sea);
      const n = Math.ceil((b-a)/2);
      for (let k=0;k<=n;k++) {
        const x=a+(b-a)*k/n, s=shoreAt(x), y=stairY(x,s,-.01);
        for (const [d,lo] of [[.12,s.y],[-stairWidth+.12,y]]) detail.metal.cylinder(x,lo,s.z+d,.035,1.0,rail,6);
      }
      for (const [d,h] of [[.12,s=>s.y],[-stairWidth+.12,(s,x)=>stairY(x,s,-.01)]]) for (const up of [.5,.98]) {
        const p = x => { const s=shoreAt(x); return [x,h(s,x)+up,s.z+d]; };
        for (let k=0;k<n;k++) detail.metal.rod(p(a+(b-a)*k/n),p(a+(b-a)*(k+1)/n),.03,rail,5);
      }
    } else for (let j=0;j<STEPS.count;j++) {
      const land = -j*STEPS.run, water = land-STEPS.run;
      const top = s=>s.y-j*STEPS.rise, step = s=>s.y-(j+1)*STEPS.rise;
      shadedRibbon(kit.b.apWalk,a,b,land,land,top,step,riser,mixColor(riser,shadow,.5),sea);
      ribbon(kit.b.apWalk,a,b,water,land-.3,step,step,tread);
      // The riser's soft shadow on the tread at its foot.
      shadedRibbon(kit.b.apWalk,a,b,land-.3,land,step,step,tread,mixColor(tread,shadow,.55));
      // A worn nosing on each tread edge.
      ribbon(kit.b.apWalk,a,b,water,water+.07,s=>step(s)+.006,s=>step(s)+.006,coping);
    }
    if (b > LOWER_WALK.west) {
      ribbon(kit.b.apWalk,a,b,blownTo,shadowFrom,foot,foot,lowerPave);
      // The last step's shadow on the lower walk, and sand blown up onto its beach side.
      shadedRibbon(kit.b.apWalk,a,b,shadowFrom,-stairWidth,foot,foot,lowerPave,mixColor(lowerPave,shadow,.5));
      shadedRibbon(kit.b.apWalk,a,b,copingTo,blownTo,foot,foot,x=>mixColor(lowerPave,blown,.35+.5*drift(x)),lowerPave);
      ribbon(kit.b.apWalk,a,b,outer,copingTo,s=>foot(s)+.008,s=>foot(s)+.008,mixColor(coping,blown,.3));
      ribbon(kit.matte,a,b,outer,outer,sandTop,foot,wall,sea);
      // The kerb's soft shadow on the sand below it.
      shadedRibbon(kit.b.apSand,a,b,s=>outer(s)-.7,outer,(s,d)=>beachY(s,d)+.012,(s,d)=>beachY(s,d)+.012,sand,sandShadow);
    }
    if (a >= WEST_SAND_START) {
      const bands = [0,0.12,0.3,0.53,0.77,1];
      const band = k => s => outer(s)-(s.sand-s.lower)*bands[k];
      for (let j=1;j<bands.length;j++) ribbon(kit.b.apSand,a,b,band(j),band(j-1),beachY,beachY,sand);
    } else {
      // The rocky west end beside the Sea Scouts wharf has a short retaining apron.
      const bottom = (s,d,x) => Math.min(0, ground(x,s.z+d))-.12;
      const landing = s => s.y-STEPS.count*STEPS.rise-.05;
      ribbon(kit.b.apWalk,a,b,-stairWidth-.65,-stairWidth,landing,landing,footing);
      ribbon(kit.matte,a,b,-stairWidth-.65,-stairWidth-.65,landing,bottom,steps,sea);
    }
  }
  // Scored joints across both promenades, about every three metres.
  for (let x = LOWER_WALK.west + LOWER_WALK.taper; x <= LOWER_WALK.east - 20; x += 3.1) {
    const s = shoreAt(x), y = foot(s)+.014;
    detail.matte.quadFacing([x-.025,y,s.z-stairWidth-.04],[x+.025,y,s.z-stairWidth-.04],[x+.025,y,s.z+outer(s)+.3],[x-.025,y,s.z+outer(s)+.3],joint,up);
    for (let k = 1; k < 2; k++) {
      const d = -stairWidth - s.lower * k / 2;
      detail.matte.quadFacing([x-1.55,y,d+s.z-.025],[x+1.55,y,d+s.z-.025],[x+1.55,y,d+s.z+.025],[x-1.55,y,d+s.z+.025],joint,up);
    }
  }
  for (let x = -2855; x < -2490; x += 23) {
    const s = shoreAt(x);
    lamp(detail,x,s.y,s.z+1.4);
  }
  // The State Belt Railroad's curved rails, still set flush in the upper promenade (photograph r09).
  for (let i = 1; i < SHORE.length; i++) {
    const a = Math.max(SHORE[i-1][0],-2850), b = Math.min(SHORE[i][0],-2470);
    if (b <= a) continue;
    for (const g of [-.7175,.7175]) {
      const mid = s => s.walk*.55+g;
      ribbon(detail.metal,a,b,s=>mid(s)-.036,s=>mid(s)+.036,s=>s.y+.016,s=>s.y+.016,rgb(0x8a8680));
      ribbon(detail.matte,a,b,s=>mid(s)-.09,s=>mid(s)-.036,s=>s.y+.014,s=>s.y+.014,track);
    }
  }
  buildStands(kit,detail,ground);
  for (let x = -2856; x <= -2470; x += 3.1) {
    const s = shoreAt(x);
    const y = s.y+.013;
    detail.matte.quadFacing([x-.025,y,s.z+.36],[x+.025,y,s.z+.36],[x+.025,y,s.z+s.walk-.04],[x-.025,y,s.z+s.walk-.04],joint,up);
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
export function* aquaticParkSteps(kit, detail, { ground, distant }) {
  ensureAquatic(kit); ensureAquatic(detail);
  bathhouse(kit,detail,ground);
  yield;
  seaScouts(kit,detail);
  yield;
  const backdrop = buildBackdrop(kit,detail,ground);
  yield;
  const cove = buildCoveLife(kit,detail);
  yield;
  if (distant) {
    copyMuseumMassing(distant,kit,detail);
    addDistantShore(distant);
  yield;
    addDistantBackdrop(distant,ground);
  }
  yield;
  coast(kit,detail,ground);
  return { backdrop, cove, shoreStations: SHORE.length, beachSteps: STEPS.count, bleachers: seatingBanks.length, museumFloor: SHOREFRONT_Y };
}
/** buildAquaticPark, all its steps at once. */
export function buildAquaticPark(...args) { return runSteps(aquaticParkSteps(...args)); }
