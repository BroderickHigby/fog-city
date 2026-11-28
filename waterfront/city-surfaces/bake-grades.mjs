// Rebuild the sparse ordinary-street corrections from the shipped SF survey.
// Compare inner wheel tracks with the same tracks either side of a short bump.
// A sustained hill, a sharp hilltop, a ramp or a shoreline needs its own profile.
import fs from 'node:fs';
import { makePath, pathPoint } from '../../src/sim/roads.ts';
import { heightOnField } from '../../src/sim/world.ts';

const tiles = new URL('../../public/tiles/sf/', import.meta.url);
const read = name => JSON.parse(fs.readFileSync(new URL(name, tiles)));
const fields = new Map();
for (const tile of read('manifest.json').tiles) {
  if (tile.collider) fields.set(tile.id, read(tile.collider).ground);
}
function sample(x,z) {
  const field = fields.get('t'+Math.floor(x/500)+'_'+Math.floor(z/500));
  if (field?.cellSizeM !== 10) return NaN;
  return heightOnField(field,x,z);
}
const proposals = new Map();
const roads = read('roads.json');
for (const edge of roads.edges) {
  if (!['residential','collector','arterial'].includes(edge.kind) || edge.pedestrian || edge.bridge || edge.gradeSeparated || edge.tunnel) continue;
  const path = makePath(edge.points.map(p=>p[0]),edge.points.map(p=>p[1]));
  // Keep the interpolation inside a single street approach, clear of cross streets.
  for (let s=26;s<path.len-26;s+=3) {
    const p=pathPoint(path,s), a=pathPoint(path,s-25), b=pathPoint(path,s+25);
    const length=Math.hypot(b.x-a.x,b.z-a.z);
    if (length<49.5) continue;
    const dx=(b.x-a.x)/length, dz=(b.z-a.z)/length;
    const x=Math.round(p.x/10)*10, z=Math.round(p.z/10)*10;
    const across=(x-p.x)*dz-(z-p.z)*dx;
    if (Math.abs(across)>edge.widthM/2-.45) continue;
    // Leave individually surveyed shorelines, split levels and park paths intact.
    if ((x>-3500 && z<20) || (x<-4700 && z<0) ||
        (x>-1500 && z<2600) || /steps|tunn?el|ramp|stair/i.test(edge.name)) continue;
    const key=x+','+z;
    const heights=[-24,-14,0,14,24].map(d=>sample(x+dx*d,z+dz*d));
    if (!heights.every(h=>Number.isFinite(h) && h>2)) continue;
    const [lo,nearLo,center,nearHi,hi]=heights;
    const leftSlope=(nearLo-lo)/10, rightSlope=(hi-nearHi)/10;
    // Keep summits and sags whose grade reverses on the two flanks. A steady
    // climb can carry the same sampling ripple as a nearly level street.
    if (Math.max(Math.abs(leftSlope),Math.abs(rightSlope))>.20 || Math.abs(leftSlope-rightSlope)>.07) continue;
    if (leftSlope*rightSlope<0 && Math.min(Math.abs(leftSlope),Math.abs(rightSlope))>.018) continue;
    const left=nearLo+14*leftSlope, right=nearHi-14*rightSlope;
    if (Math.abs(left-right)>.58) continue;
    const diff=(nearLo+nearHi)/2-center;
    if (Math.abs(diff)<.065 || Math.abs(diff)>1.45) continue;
    const cm=Math.round(100*Math.max(-.68,Math.min(.68,diff*.8)));
    const previous=proposals.get(key);
    if (!previous || Math.abs(cm)<Math.abs(previous.cm)) proposals.set(key,{x,z,cm,edge:edge.id,name:edge.name});
  }
}
const corrections={};
// Duplicate border samples into each owner so both terrain triangles meet at the seam.
for(const {x,z,cm} of proposals.values()){
  const ix=Math.floor(x/500), iz=Math.floor(z/500);
  for(const tx of x%500===0?[ix-1,ix]:[ix]) for(const tz of z%500===0?[iz-1,iz]:[iz]){
    const id='t'+tx+'_'+tz, field=fields.get(id);
    if (!field) continue;
    const index=(z-field.z0)/10*field.nx+(x-field.x0)/10;
    (corrections[id]??=[]).push([index,cm]);
  }
}
for(const entries of Object.values(corrections))entries.sort((a,b)=>a[0]-b[0]);
fs.writeFileSync(new URL('./street-grades.json',import.meta.url),JSON.stringify(corrections)+'\n');
if(process.argv[2]) fs.writeFileSync(process.argv[2],JSON.stringify([...proposals.values()]));
console.log(proposals.size,'survey samples on',new Set([...proposals.values()].map(p=>p.name)).size,'named streets in',Object.keys(corrections).length,'tiles');
