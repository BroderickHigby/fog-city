import fs from 'node:fs';
import {CAR} from '../../src/sim/car.ts';
import {buildWorld,blocksBand,groundHeight,nearbyBuildings,pointInPolygon} from '../../src/sim/world.ts';
import {decodeColliderPack} from '../../src/sim/pack.ts';
import {replaceLandmarkWorld} from '../../src/io/landmark-world.ts';
import {roadFlags} from './road-audit-core.mjs';
const root=new URL('../../public/tiles/sf/',import.meta.url),read=file=>fs.readFileSync(new URL(file,root)),json=file=>JSON.parse(read(file));
const argument=process.argv[2],radius=argument===undefined?null:Number(argument);
if(radius!==null&&(!Number.isFinite(radius)||radius<30))throw Error('radius must be at least 30 m; omit for the entire built SF map');
const manifest=json('manifest.json'),world=buildWorld(replaceLandmarkWorld(decodeColliderPack(read(manifest.worldColliders)).tiles,'sf').tiles,json('roads.json'));
const keep=radius===null?()=>true:({x,z})=>x*x+z*z<=radius*radius;
const spacingM=2,minRadius=CAR.wheelbase/Math.tan(CAR.maxSteer);
const rounded=n=>Math.round(n*100)/100;
function mark({x,z}){
 const y=groundHeight(world,x,z);
 return {x:rounded(x),z:rounded(z),groundY:rounded(y),preview:`/?world=sf&debug=1&cam=free&camera=${rounded(x)},${rounded(y+22)},${rounded(z+22)},0,-45`};
}
function blockers({x,z}){
 const y=groundHeight(world,x,z);
 return nearbyBuildings(world,x,z,.1).filter(b=>pointInPolygon(x,z,b.footprint)&&blocksBand(b,y+.15,y+1.65)).map(b=>b.id);
}
const overlaps=[],curves=[];let checked=0;
for(const edge of world.roads.edges){
 if(!edge.drivable)continue;
 if(radius!==null&&(!edge.center.xs.some(x=>Math.abs(x)<=radius+edge.widthM)||!edge.center.zs.some(z=>Math.abs(z)<=radius+edge.widthM))){
  const xs=edge.center.xs,zs=edge.center.zs,r=radius+edge.widthM;
  if(Math.min(...xs)>r||Math.max(...xs)<-r||Math.min(...zs)>r||Math.max(...zs)<-r)continue;
 }
 checked++;
 const f=roadFlags(edge,blockers,{spacingM,minRadius,keep});
 for(const h of f.overlaps)overlaps.push({edge:edge.id,road:edge.name,building:h.id,center:h.center,affectedLanes:h.lanes,...mark(h.point)});
 if(f.minimum)curves.push({edge:edge.id,road:edge.name,radiusM:rounded(f.minimum.radius),...mark(f.minimum.point)});
}
const center=overlaps.filter(h=>h.center).length;
console.log(JSON.stringify({scope:radius===null?'all built SF surface roads eligible for robotaxi routing':`within ${radius} m of the Ferry Building`,summary:{tileCount:manifest.tiles.length,edgesChecked:checked,centerOverlaps:center,laneOnlyOverlaps:overlaps.length-center,tightCenterlineCurves:curves.length},parameters:{sampleSpacingM:spacingM,curveWingM:6,lowSpeedCabTurnRadiusM:rounded(minRadius)},limits:'Candidates only. Point samples can miss narrow hazards; not a swept cab envelope. No junction connectors, grade-separated roads or rendering/collider parity claims. Curvature is a low-speed geometric proxy, not a driving feel or safe-speed score. Use waterfront-road-seams.mjs for mesh corroboration before edits.',overlaps:overlaps.sort((a,b)=>Number(b.center)-Number(a.center)||b.affectedLanes.length-a.affectedLanes.length||a.edge.localeCompare(b.edge)),curves:curves.sort((a,b)=>a.radiusM-b.radiusM)},null,2));
