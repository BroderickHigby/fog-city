// Survey the exact raised strips used by the waterfront game and freeze two viewpoints per site.
// Run with Node 26: node scripts/qa/waterfront/sidewalk-survey.mjs OUTPUT [--census]
import fs from 'node:fs/promises';
import path from 'node:path';
import {PerspectiveCamera, Vector3} from 'three';
import {makeMarinaTrail} from '../../../waterfront/marina-trail/alignment.mjs';
import {prepareWorld, prepareStreetDetail} from '../../../waterfront/world.mjs';
import {createNeighborhoodCurbs, CHUNK_M, CURB_REACH_M} from '../../../waterfront/neighborhood-curbs.mjs';
import {CURB_HEIGHT, MARINA_WALK_WIDTH, makeCurbs} from '../../../waterfront/curbs.mjs';
import {curbRoads} from '../../../waterfront/presidio-frontages/site.mjs';
import {trimJunctionCurbs} from '../../../waterfront/embarcadero/curbs.mjs';
import {isHowardMedianPaving} from '../../../waterfront/embarcadero/median-paving.mjs';
import {sidewalkFinish} from '../../../waterfront/city-surfaces/neighborhoods.mjs';
import {meshGroundHeight} from '../../../src/sim/world.ts';
import {roadGround} from '../../../waterfront/crossings/streets.mjs';

const [output,mode]=process.argv.slice(2);
if (!output) throw new Error('Supply a survey output directory');
await fs.mkdir(output,{recursive:true});
const write=(file,data)=>fs.writeFile(path.join(output,file),JSON.stringify(data,null,2)+'\n');
const source=new URL('../../../public/tiles/sf/',import.meta.url);
const read=name=>fs.readFile(new URL(name,source));
const json=async name=>JSON.parse(await read(name));
const [pack,raw,boundaries,markings,furniture,signs]=await Promise.all([
  read('world.colliders.bin'),json('roads.json'),json('boundary.json'),
  json('street-markings.json'),json('street-furniture.json'),json('street-signs.json')
]);
const {world,roads,route}=prepareWorld(pack,raw,boundaries);
const routed=trimJunctionCurbs(makeCurbs(route,roads,world),{roads,world});
const curbNetwork=curbRoads(roads);
const stream=createNeighborhoodCurbs(curbNetwork,world,{
  route,markings:prepareStreetDetail({markings,furniture,signs}).markings
});
const names=new Map(roads.edges.map(e=>[e.id,e.name]));
const roadIDs=new Set(raw.edges.map(e=>e.id));
const finish=s=>isHowardMedianPaving(s)?'howard-median':s.width===MARINA_WALK_WIDTH?'marina-wide':
  ({'-1':'market-brick','-2':'van-ness-panels',0:'ordinary'}[sidewalkFinish(names.get(s.edge),s.a.x,s.a.z)]);
const sites=[
 ['richmond','Outer Richmond • 31st Ave between Balboa and Cabrillo','c1681000','ordinary'],
 ['sunset','Sunset • 28th Ave between Rivera and Santiago','c1593000','ordinary'],
 ['mission','Mission • Folsom St between 18th and 19th','c5693000','ordinary'],
 ['soma','SoMa • 3rd St between Folsom and Clementina','c169000','ordinary'],
 ['marina','Marina • Fillmore St between North Point and Bay','c5569101','ordinary'],
 ['downtown','Jackson Square • Broadway between Battery and Sansome','c3145000','ordinary'],
 ['market','Downtown Market St between Beale and Main','c8739101','market-brick'],
 ['van-ness','Van Ness Ave between Austin and Pine','c13156102','van-ness-panels'],
 ['marina-waterfront','Marina Blvd between Webster and Marina Green Dr','c8703201','marina-wide'],
 ['howard-median','Embarcadero between Howard and Folsom','c12551102','howard-median']
];
const chunks=e=>{
  const pts=e.points, buffer=(e.widthM??8)/2+CURB_REACH_M;
  const loX=Math.floor((Math.min(...pts.map(p=>p[0]))-buffer)/CHUNK_M);
  const hiX=Math.floor((Math.max(...pts.map(p=>p[0]))+buffer)/CHUNK_M);
  const loZ=Math.floor((Math.min(...pts.map(p=>p[1]))-buffer)/CHUNK_M);
  const hiZ=Math.floor((Math.max(...pts.map(p=>p[1]))+buffer)/CHUNK_M);
  const keys=[];
  for(let x=loX;x<=hiX;x++)for(let z=loZ;z<=hiZ;z++)keys.push(x+','+z);
  return keys;
};
const round=n=>Number(n.toFixed(3));
if (mode==='--census') {
  const keys=new Set(curbNetwork.edges.flatMap(chunks));
  const measured=new Map(), byFinish={}, areaByFinish={}, edgesByFinish=new Map();
  function count(s) {
    if(!roadIDs.has(s.edge))return;
    const accepted=measured.get(s.edge)??new Set();
    accepted.add(Math.sign(s.dx*s.a.nz-s.dz*s.a.nx));
    measured.set(s.edge,accepted);
    const f=finish(s);
    const set=edgesByFinish.get(f)??new Set();set.add(s.edge);edgesByFinish.set(f,set);
    byFinish[f]=(byFinish[f]??0)+1;
    areaByFinish[f]=(areaByFinish[f]??0)+s.width*s.len;
  }
  routed.segments.forEach(count);
  for(const key of keys) stream.inspectChunk(...key.split(',').map(Number)).segments.forEach(count);
  await write('coverage.json',{mappedRoadEdges:roadIDs.size,correctedEdges:roads.edges.length,curbNetworkEdges:curbNetwork.edges.length,
    renderedEdges:measured.size,edgesWithAcceptedStripsOnBothSides:[...measured.values()].filter(v=>v.size===2).length,
    edgesByFinish:Object.fromEntries([...edgesByFinish].map(([f,set])=>[f,set.size])),index:stream.report(),inspectedChunks:keys.size,byFinish,estimatedTopAreaM2:areaByFinish,
    coverageDefinition:'Distinct source road edges with at least one real accepted segment on the northern guided route or in the complete CPU replay of the streamed neighborhood renderer. The count excludes synthetic edges and does not establish both sides, street condition or photo fidelity.'});
} else {
  const views=[], samples=[], masks={};
  for(const [key,label,id,expected] of sites){
    const edge=roads.edges.find(e=>e.id===id), p=edge.points;
    const midpoint=[(p[0][0]+p.at(-1)[0])/2,(p[0][1]+p.at(-1)[1])/2];
    const choices=[...routed.segments.filter(s=>s.edge===id),...chunks(edge).flatMap(k=>
      stream.inspectChunk(...k.split(',').map(Number)).segments.filter(s=>s.edge===id))].filter(s=>finish(s)===expected);
    choices.sort((a,b)=>Math.hypot(a.a.x-midpoint[0],a.a.z-midpoint[1])-Math.hypot(b.a.x-midpoint[0],b.a.z-midpoint[1]));
    if(!choices.length) throw new Error('No accepted '+expected+' at '+key+' '+id);
    const seg=choices[0], nx=seg.a.nx,nz=seg.a.nz,tx=seg.dx/seg.len,tz=seg.dz/seg.len,cx=(seg.a.x+seg.b.x)/2,cz=(seg.a.z+seg.b.z)/2;
    const ax=cx+nx*seg.width*.47, az=cz+nz*seg.width*.47, ay=(seg.a.y+seg.b.y+seg.a.outerY+seg.b.outerY)/4+CURB_HEIGHT;
    samples.push({id:key,label,edge:id,finish:expected,kind:edge.kind,curbWidthM:seg.width,representativeTop:[ax,ay,az].map(round),localSegmentCount:choices.length});
    // Survey cameras sit inside the adjacent lane. All point at the same accepted curb strip.
    for(const [type,inset,back,eyeY,fov] of [['curb',1.4,3.3,1.32,56],['drive',3.75,11,1.67,60]]){
      const x=cx-nx*inset-tx*back, z=cz-nz*inset-tz*back;
      const pose=[x,roadGround(world,x,z)+eyeY,z,ax,ay+.02,az,fov].map(round);
      const cam=new PerspectiveCamera(fov,1120/660,.1,10000);
      cam.position.set(...pose.slice(0,3));cam.lookAt(...pose.slice(3,6));cam.updateMatrixWorld();
      const project=(p,u)=>{
        const v=new Vector3(p.x+p.nx*u*seg.width,p.y+(p.outerY-p.y)*u+CURB_HEIGHT,p.z+p.nz*u*seg.width).project(cam);
        return [(v.x+1)*560,(1-v.y)*330,v.z];
      };
      masks[key+'-'+type]=choices.filter(c=>c.a.nx*nx+c.a.nz*nz>.9&&Math.hypot(c.a.x-cx,c.a.z-cz)<15)
        .map(c=>[project(c.a,.08),project(c.b,.08),project(c.b,.92),project(c.a,.92)])
        .filter(poly=>poly.every(([sx,sy,sz])=>sz>=-1&&sz<1&&Math.abs(sx)<2200&&Math.abs(sy)<1500))
        .map(poly=>poly.map(v=>v.slice(0,2).map(round)));
      views.push({id:key+'-'+type,weather:'clear',pose,
        regions:{'aimed pavement':[.44,.47,.56,.55]},site:key,type,label,edge:id,groundAtAim:round(meshGroundHeight(world,ax,az))});
    }
  }
  const plaza=JSON.parse(await fs.readFile(new URL('./pier39-paving-views.json',import.meta.url),'utf8'));
  views.push(...plaza.slice(0,2).map(v=>({...v,site:'pier39',type:'protected-plaza'})));
  await write('pavement-masks.json',masks); await write('sites.json',samples); await write('cameras.json',views);
  // Independently check route markings and the mouth of a residential intersection.
  const trail=makeMarinaTrail(route,roads);
  const marina=samples.find(s=>s.id==='marina-waterfront').representativeTop;
  let lineStation=0, closest=Infinity;
  for(let dist=0;dist<trail.length;dist+=1){
    const point=trail.at(dist);const gap=Math.hypot(point.x-marina[0],point.z-marina[2]);
    if(gap<closest){closest=gap;lineStation=dist;}
  }
  const trailEye=trail.at(lineStation-13,1.35),trailAim=trail.at(lineStation+1,0);
  const rx=-8525.647,rz=2371.135;
  const bearing=268*Math.PI/180;
  const qx=rx+Math.sin(bearing)*27,qz=rz-Math.cos(bearing)*27;
  await write('wayfinding-cameras.json',[
    {id:'cabrillo-31st-ramp',weather:'clear',pose:[rx,roadGround(world,rx,rz)+1.62,rz,qx,roadGround(world,qx,qz)+.85,qz,65].map(round),
      regions:{'corner curb and pedestrian ramp':[.54,.48,.95,.81]},source:'https://kartaview.org/details/1517178/869/track',
      scope:'Published dashboard position and heading. The photograph shows the corner 108 m from the mid-block Richmond material sample. FOV, pitch and eye height are estimates.'},
    {id:'marina-shared-trail',weather:'clear',pose:[trailEye.x,roadGround(world,trailEye.x,trailEye.z)+1.73,trailEye.z,trailAim.x,roadGround(world,trailAim.x,trailAim.z)+.22,trailAim.z,61].map(round),
      regions:{'path markings':[.20,.5,.84,.85]},scope:'Camera over the mapped shared path. Confirm the dedicated asphalt with yellow/worn center marks and pedestrian walk remain distinct.'},
    {id:'third-folsom-stripes',sight:'diamond',weather:'fog',pose:[-460.74695,9.8096,1314.57359,-431.5834,13.17165,1307.53885,39.63356],
      regions:{crossing:[0,.55,.85,1]},scope:'Replays the photo-fitted camera from the Third and Folsom crossing audit.'}
  ]);
  console.log(views.length+' frozen cameras across '+(samples.length+1)+' sites');
}
