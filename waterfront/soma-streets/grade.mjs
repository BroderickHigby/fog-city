// Third and Folsom meet at DataSF node n24583000. Local u runs southeast on
// Third, v northeast on Folsom. The 3DEP centreline sections are in metres.
// The table retains Folsom's uphill run toward Hawthorne. Its adjacent raised
// residential podium and the sunken Moscone service ramp are separate levels.
import { museumId, museumVolumes } from './museum-site.mjs';
import { refineStreetFieldSteps } from '../marine-drive/field.mjs';
import { runSteps } from '../air-perf/steps.mjs';
import { smoothstep } from '../marine-drive/corridor.mjs';

const x0 = -460.67, z0 = 1300.29;
const angle = Math.atan2(47.59,46.63), c = Math.cos(angle), s = Math.sin(angle);
export function streetXZ(u,v) { return [x0+c*u+s*v, z0+s*u-c*v]; }
export function streetUV(x,z) { return [c*(x-x0)+s*(z-z0), s*(x-x0)-c*(z-z0)]; }

const third = [[-180,9.55],[-140,9.28],[-100,8.90],[-70,8.68],[-30,8.31],[-10,8.17],[0,8.16],[30,8.08],[80,7.93],[120,7.77],[160,7.65]];
const folsom = [[-160,6.48],[-120,6.99],[-80,7.41],[-40,7.87],[-15,8.10],[0,8.16],[10,8.23],[20,8.54],[40,9.31],[80,10.86],[120,12.43],[140,13.18],[160,13.68]];
function profile(stations,at) {
  let i = 1;
  while (i < stations.length-1 && stations[i][0] < at) i++;
  const [a,y] = stations[i-1], [b,z] = stations[i];
  return y + (z-y)*Math.max(0,Math.min(1,(at-a)/(b-a)));
}
function crossfall(d) {
  const edge=Math.min(8,Math.abs(d));
  return -.016*edge + .10*smoothstep(8,10,Math.abs(d));
}
export function thirdSurface(u,v) { return profile(third,u)+crossfall(v); }
export function folsomSurface(u,v) { return profile(folsom,v)+crossfall(u); }
export const stairs = {u:23.88, width:10.6, first:14.9, end:32.4, top:15.48};
export function stairSurface(v) {
  const base=thirdSurface(stairs.u,stairs.first);
  const run=(v-stairs.first)/(stairs.end-stairs.first);
  return base+(stairs.top-base)*Math.min(1,Math.max(0,run));
}
// The Moscone service vehicle ramp is a lower, separate approach behind
// the curb on Third. 3DEP's central lane samples descend to 3.7 m.
const loadingSections=[[-99,3.67],[-91,3.67],[-83,4.42],[-73,5.75],[-62,7.31],[-52,8.24]];
export const loadingSurface = u => profile(loadingSections,u);
export const zones = new Set(['t-1_2','t-2_2']);
const sources = new WeakMap();
export const somaSource = ground => sources.get(ground);

// Pull the street and its pedestrian apron out from under contaminated 10 m
// samples. Extend the low grade slightly inside each new vertical wall; the
// shop floor and the service structure conceal the transition to the upper deck.
function grade(x,z,base) {
  if(x < -630 || x > -313 || z < 1150 || z > 1425) return {y:base};
  const [u,v]=streetUV(x,z), a=Math.abs(u), b=Math.abs(v);
  const service = smoothstep(-130,-115,u)*(1-smoothstep(-18,-9,u));
  const thirdApron = v < 0 ? 13+14*service : 16.5;
  const w3 = (1-smoothstep(thirdApron,thirdApron+9,b))*smoothstep(-172,-150,u)*(1-smoothstep(114,146,u));
  const rear = smoothstep(-128,-112,v)*(1-smoothstep(-18,-8,v));
  const folsomApron = u < 0 ? 14+8*rear : 17;
  const wf = (1-smoothstep(folsomApron,folsomApron+10,a))*smoothstep(-151,-135,v)*(1-smoothstep(132,149,v));
  if(w3+wf===0 && (u<16 || u>32 || v<13 || v>38)) return {y:base};
  // A crossing belongs to both approaches. Keep the near-centreline's height as
  // they diverge, without a ridge along their diagonal bisector.
  const f = smoothstep(-7,7,b-a);
  const wt = w3*(1-f), wv = wf*f;
  const target = wt+wv>0 ? (thirdSurface(u,v)*wt+folsomSurface(u,v)*wv)/(wt+wv) : (w3>wf?thirdSurface(u,v):folsomSurface(u,v));
  let y=base+(target-base)*Math.max(w3,wf);
  const ramp=smoothstep(-106,-99,u)*(1-smoothstep(-53,-46,u))*smoothstep(13.1,16.5,-v)*(1-smoothstep(21.8,27,-v));
  y+=(loadingSurface(u)-y)*ramp;
  // Bring the collision ramp up beneath the individual visible treads.
  const stair=smoothstep(16.6,18.5,u)*(1-smoothstep(29.4,31.3,u))*smoothstep(13,15,v)*(1-smoothstep(35.5,40,v));
  y+=(stairSurface(v)-y)*stair;
  return {y};
}

// These ground-floor solids hold the upper pavement. Bounds follow the 2025
// city ortho, 3DEP cross sections, and the February 2026 city hearing photos.
// The entrance plaza is open in front of the steps.
export const podiums = [
  {id:'soma-square-third-podium', rect:[30,12.5,114,30], top:15.48},
  {id:'soma-square-folsom-podium', rect:[17,34,33,84], top:15.48},
  {id:'moscone-third-service', rect:[-115,-39,-24,-23.5], top:15.65},
  {id:'moscone-folsom-service', rect:[-38,-118,-16,-30], top:16.40},
];
function solid({id,rect:[a,b,c,d],top}) {
  return {id, footprint:[[a,b],[a,d],[c,d],[c,b]].map(([u,v])=>streetXZ(u,v)), baseY:5, topY:top};
}
export function podiumTile({rect:[a,b,c,d]}) {
  const [x]=streetXZ((a+c)/2,(b+d)/2);
  return x< -500?'t-2_2':'t-1_2';
}
export function correctSomaCollider(tile) { return runSteps(somaTile(tile)); }
/** The steps in which one of the tiles gets its streets (air-perf/steps.mjs); any other tile as it is. */
export const somaTile = tile => !zones.has(tile?.tileId) || tile.ground?.cellSizeM!==10 ? tile : tileSteps(tile);
function* tileSteps(tile) {
  const { field, changed }=yield* refineStreetFieldSteps(tile.ground,grade,2.5);
  sources.set(field,{original:tile.ground,changed});
  const museum=tile.buildings.find(b=>b.id===museumId);
  const surveyed=museum ? tile.buildings.flatMap(b=>b===museum ? museumVolumes(b) : [b]) : tile.buildings;
  const buildings=[...surveyed,...podiums.filter(site=>podiumTile(site)===tile.tileId).map(solid)];
  return {...tile, ground:field, buildings, ...(museum && {museumSource:museum})};
}
