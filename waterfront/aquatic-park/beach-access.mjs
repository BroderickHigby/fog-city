import { groundWater, circleBlockedBand } from '../../src/sim/world.ts';
import { SHORE, STEPS, WEST_SAND_START, shoreAt, beachY, shoreSurface } from './site.mjs';
import { seatingBanks, standPoint } from './stands-site.mjs';

const stairRun = STEPS.count * STEPS.run;
const lastSandX = -2480;
function beachSection(x,z) {
  if(x < WEST_SAND_START || x > lastSandX || z> -1210 || z< -1400)return null;
  const section=shoreAt(x),offset=z-section.z;
  return offset<=section.walk && offset>=-stairRun-section.sand ? {section,offset} : null;
}

// Ground-level sand, promenade and treads replace the excavated rendering lattice.
// Municipal Pier and other boards over water keep their own step-height checks.
export function beachWalkingGround(x,z) {
  if(!beachSection(x,z))return undefined;
  return shoreSurface(x,z)?.y;
}

function waterline(x) {
  const section=shoreAt(x);
  let wet=-stairRun-section.sand,dry=-stairRun;
  for(let i=0;i<16;i++){
    const middle=(wet+dry)*.5;
    if(beachY(section,middle)<0)wet=middle;else dry=middle;
  }
  return section.z+(wet+dry)*.5;
}

// Replace the 10 m DEM staircase which formerly cut across the visible dry sand.
// Both adjacent coastline endpoints (the clubs and Sea Scouts) stay connected.
export function beachBoundary(boundary) {
  if(!boundary)return boundary;
  return {...boundary,shore:boundary.shore.map(line=>{
    const first=line.points.findIndex(([x,z])=>x===-2455&&z===-1410);
    const last=line.points.findIndex(([x,z])=>x===-2855&&z===-1340);
    if(first===-1||last<=first)return line;
    const beach=SHORE.filter(([x])=>x>=WEST_SAND_START&&x<=lastSandX).reverse().map(([x])=>[x,waterline(x)]);
    return {...line,points:[...line.points.slice(0,first+1),...beach,...line.points.slice(last)]};
  })};
}

// The bathhouse seating banks are solid for a car (drive notes 2026-11-29, item 1). Their rows rise
// 0.44 m each, more than a tyre mounts: before, the tyre contact (main.js tireHeight, standSurface)
// lifted a wheel row by row up to 3 m and the springs threw the car onto its side. A car meets the
// front and the ends of each bank as a low wall and is slowed; walkers still climb the rows (these
// circles are a car's obstacles only, as the stair-top stops below).
const STAND_POST = { r: .25, step: .5, reach: 9 };
export const standOutlines = seatingBanks.map((bank) => {
  const ring = [];
  for (let i = 0; i <= 24; i++) ring.push(standPoint(bank, i / 24, 0));
  for (let i = 1; i <= 8; i++) ring.push(standPoint(bank, 1, i / 8));
  for (let i = 23; i >= 0; i--) ring.push(standPoint(bank, i / 24, 1));
  for (let i = 7; i >= 1; i--) ring.push(standPoint(bank, 0, i / 8));
  const posts = [];
  for (let i = 0; i < ring.length; i++) {
    const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length], len = Math.hypot(bx - ax, bz - az);
    for (let d = 0; d < len; d += STAND_POST.step) posts.push({ x: ax + (bx - ax) * d / len, z: az + (bz - az) * d / len, r: STAND_POST.r });
  }
  const xs = ring.map((p) => p[0]), zs = ring.map((p) => p[1]);
  return { bank: bank.name, ring, posts, box: [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)] };
});
export function standCarBarrier(car) {
  const out = [], R = STAND_POST.reach;
  for (const { posts, box: [x0, z0, x1, z1] } of standOutlines) {
    if (car.x < x0 - R || car.x > x1 + R || car.z < z0 - R || car.z > z1 + R) continue;
    for (const p of posts) if (Math.abs(p.x - car.x) < R && Math.abs(p.z - car.z) < R) out.push(p);
  }
  return out;
}

export function beachCarBarrier(car) {
  const stands = standCarBarrier(car);
  if(car.x<WEST_SAND_START-6 || car.x>lastSandX+6 || car.z> -1225||car.z< -1370)return stands;
  // Start with an existing car already below the steps free to recover.
  const stops=stands;
  const section=shoreAt(car.x);
  if(section && (car.z>section.z+6 || car.z<section.z-2))return stops;
  const first=Math.max(WEST_SAND_START,Math.floor((car.x-5)*2)*.5),last=Math.min(lastSandX,car.x+5);
  for(let x=first;x<=last;x+=.5){
    const z=shoreAt(x).z+.24;
    if(Math.abs(z-car.z)<6)stops.push({x,z,r:.22});
  }
  return stops;
}

export function beachRescuePose(car,roads,height,world,nearby) {
  const beach=beachSection(car.x,car.z);
  if(!beach || beach.offset> -stairRun+.1)return null;
  const candidates=[];
  for(const edge of roads.edges){
    if(!['c15101000','c2846000','c2847000','c2848000'].includes(edge.id))continue;
    for(let i=1;i<edge.points.length;i++){
      const [ax,az]=edge.points[i-1], [bx,bz]=edge.points[i], dx=bx-ax, dz=bz-az;
      const len=Math.hypot(dx,dz),heading=Math.atan2(dx,-dz);
      for(let s=5;s<len-4;s+=7){
        const x=ax+(s*dx-1.65*dz)/len,z=az+(s*dz+1.65*dx)/len;
        candidates.push({x,z,heading});
      }
    }
  }
  candidates.sort((a,b)=>Math.hypot(a.x-car.x,a.z-car.z)-Math.hypot(b.x-car.x,b.z-car.z));
  for(const p of candidates){
    const y=height(p.x,p.z);
    if(groundWater(world,p.x,p.z)||circleBlockedBand(world,p.x,p.z,2.5,y+.3,y+1.8))continue;
    if(nearby(p).some(o=>Math.hypot(o.x-p.x,o.z-p.z)<2.8+o.r))continue;
    return {...p,y};
  }
  return null;
}
