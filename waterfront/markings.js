import * as T from 'three';
import { makeRoute } from './route.mjs';
import { ODOUL_EDGES, onOdoulDeck } from './crossings/streets.mjs';
import { wearPaint } from './city-surfaces/road-paint.js';
import { paintRuns } from './paint-runs.mjs';
import { ARGUELLO_EDGES, arguelloPaint } from './arguello/width.mjs';

const white = new T.Color('#eceada'), gold = new T.Color('#e9b649');
// The bike lanes' green (SFMTA's green-backed lanes), as faded as the white beside it.
const green = new T.Color('#3f8f4e');
/** `mouths`: how far from its two ends the street's stripes keep clear of the junction boxes.
 * `run`: only the stripes that start on this part of the street (paint-runs.mjs). */
function paintStreet(buffer, road, street, length, ground, mouths = [0, 0], run = null) {
  function stripe(start, end, offset, halfWidth, color) {
    if (run && (start < run.from || start >= run.to)) return;
    if (ODOUL_EDGES.includes(street.id)) {
      const onDeck = at => { const p = road.at(street.s + at,offset); return onOdoulDeck(p.x,p.z); };
      const fromDeck = onDeck(start), toDeck = onDeck(end);
      if (fromDeck && toDeck) return;
      if (fromDeck !== toDeck) {
        let lo=start, hi=end;
        for (let i=0; i<8; i++) {
          const mid=(lo+hi)/2;
          if (onDeck(mid) === fromDeck) lo=mid; else hi=mid;
        }
        if (fromDeck) start=hi; else end=lo;
      }
    }
    const first = buffer.xyz.length / 3, mid=(start+end)/2, halfLength=(end-start)/2;
    for (const [station, lateral] of [[start,-halfWidth],[start,halfWidth],[end,halfWidth],[end,-halfWidth]]) {
      const p=road.at(street.s+station,offset+lateral);
      buffer.xyz.push(p.x,ground(p.x,p.z)+.276,p.z);
      buffer.rgb.push(color.r,color.g,color.b);
      // Worn paint (city-surfaces/road-paint.js): metres from the stripe centre and its half size.
      buffer.uv.push(lateral,station-mid);
      buffer.half.push(halfWidth,halfLength);
    }
    buffer.indices.push(first,first+1,first+2,first,first+2,first+3);
  }
  const lanes=Math.max(street.oneway?1:2,street.lanes??2);
  const from=Math.max(12,Math.min(mouths[0],length*.45)), to=length-Math.max(11,Math.min(mouths[1],length*.45));
  // The Embarcadero's narrow one-way carriageways: a yellow line by the median, a bike lane by the curb.
  if (street.oneway && lanes===1 && street.width>7) for (let s=from;s<to-1;s+=10) {
    const end=Math.min(s+10,to);
    stripe(s,end,.55-street.width/2,.065,gold);
    stripe(s,end,street.width/2-1.9,.075,white);
  }
  // Arguello Boulevard: a buffered bike lane each way, green, beside the parked cars (arguello/width.mjs).
  if (ARGUELLO_EDGES.has(street.id)) for (let s=from;s<to;s+=10) for (const side of [-1,1]) for (const [a,b,kind] of arguelloPaint())
    stripe(s,Math.min(s+10,to),side*(a+b)/2,(b-a)/2,kind==='green'?green:white);
  for (let s=from;s<to-1;s+=10) {
    if (!street.oneway) {
      for (const side of [-1,1]) stripe(s,Math.min(s+10,to),side*.14,.065,gold);
    }
    for (let lane=1;lane<lanes;lane++) {
      if (!street.oneway && (lanes%2 || lane===lanes/2)) continue;
      stripe(s,Math.min(s+3.3,to),street.width*(lane/lanes-.5),.081,white);
    }
  }
}
const mouthsOf=(junctions,edge,a,b)=>junctions ? [junctions.mouth(edge,a.x,a.z),junctions.mouth(edge,b.x,b.z)] : undefined;
// Limit lines, turn arrows and lane guides (junction-paint.mjs), in the same batch as the stripes.
function paintJunctions(buffer, quads, ground) {
  for (const {corners,uv,half} of quads) {
    const first=buffer.xyz.length/3;
    corners.forEach(([x,z],k)=>{
      buffer.xyz.push(x,ground(x,z)+.276,z);
      buffer.rgb.push(white.r,white.g,white.b);
      buffer.uv.push(...uv[k]);buffer.half.push(...half);
    });
    buffer.indices.push(first,first+1,first+2,first,first+2,first+3);
  }
}
function geometry(buffer) {
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(buffer.xyz,3));
  g.setAttribute('color',new T.Float32BufferAttribute(buffer.rgb,3));
  g.setAttribute('uv',new T.Float32BufferAttribute(buffer.uv,2));
  g.setAttribute('paintHalf',new T.Float32BufferAttribute(buffer.half,2));
  g.setIndex(buffer.indices);
  return g;
}
function paintMaterial() {
  // Lit, so stripes take sun, shadow and night like the road under them.
  return wearPaint(new T.MeshStandardMaterial({name:'fc:lane-paint',vertexColors:true,side:T.DoubleSide,transparent:true,opacity:.92,
    roughness:.7,metalness:0,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-2}),{centred:true,wear:.2,spread:.22});
}
// A cut road's junction paint goes with the run at that end of it.
function nearRun({corners:[[x,z]]},points,run) {
  const [a,b]=[points[0],points.at(-1)].map(p=>Math.hypot(p[0]-x,p[1]-z));
  return a<b ? run.from===-Infinity : run.to===Infinity;
}
const batch = () => ({xyz:[],rgb:[],uv:[],half:[],indices:[]});
export function addRoadMarkings(scene, route, roads, ground, junctions = null) {
  const buffer=batch(), byId=new Map(roads.edges.map(e=>[e.id,e]));
  const routed=route.streets.filter(street=>byId.has(street.id));
  route.streets.forEach((street,i)=>{
    const edge=byId.get(street.id), end=route.streets[i+1]?.s??route.length;
    if (edge) paintStreet(buffer,route,{...street,oneway:edge.oneway,lanes:edge.lanes},end-street.s,ground,
      mouthsOf(junctions,edge,route.at(street.s,0),route.at(end,0)));
  });
  const stripeIndices=buffer.indices.length;
  if (junctions) for (const street of routed) paintJunctions(buffer,junctions(byId.get(street.id)),ground);
  const g=geometry(buffer);
  // Only the stripes before this index may be clipped at a junction (embarcadero/markings.js).
  g.userData.stripeIndices=stripeIndices;
  scene.add(new T.Mesh(g,paintMaterial()));
  return g;
}
// Normal driving can leave the itinerary. Stream markings for adjacent mapped boulevards.
export function createNeighborhoodMarkings(scene,route,roads,ground,junctions = null) {
  const routed=new Set(route.streets.map(street=>street.id));
  const size=250, cells=new Map(), active=new Map(), material=paintMaterial();
  for (const edge of roads.edges) {
    if (routed.has(edge.id) || !(['arterial','collector'].includes(edge.kind) || edge.name==='The Embarcadero') || !edge.points.length) continue;
    for (const run of paintRuns(edge.points)) {
      const key=Math.floor(run.x/size)+','+Math.floor(run.z/size);
      if (!cells.has(key)) cells.set(key,[]);
      cells.get(key).push({edge,run});
    }
  }
  function draw(id) {
    const buffer=batch();
    for(const {edge,run} of cells.get(id)){
      const local=makeRoute({edges:[{...edge,width:edge.widthM}],districts:[]});
      paintStreet(buffer,local,local.street(0),local.length,ground,mouthsOf(junctions,edge,local.at(0,0),local.at(local.length,0)),run);
      if (junctions) paintJunctions(buffer,run.from===-Infinity&&run.to===Infinity ? junctions(edge) : junctions(edge).filter(q=>nearRun(q,edge.points,run)),ground);
    }
    const mesh=new T.Mesh(geometry(buffer),material);
    mesh.name='Neighborhood lane markings';scene.add(mesh);active.set(id,mesh);
  }
  function drop(id) {
    const mesh=active.get(id);
    mesh.removeFromParent();mesh.geometry.dispose();active.delete(id);
  }
  let previous;
  function update(car) {
    const x=Math.floor(car.x/size),z=Math.floor(car.z/size),key=x+','+z;
    if (key===previous) return;
    previous=key;
    const keep=new Set();
    for(let iz=z-1;iz<=z+1;iz++) for(let ix=x-1;ix<=x+1;ix++){
      const id=ix+','+iz;
      if(!cells.has(id))continue;
      keep.add(id);
      if(!active.has(id)) draw(id);
    }
    for(const id of active.keys()) if(!keep.has(id)) drop(id);
  }
  /** These streets (a set of ids) have other junction paint now. Steps (air-perf/steps.mjs): a drawn piece with one of them is made again, a piece a step. */
  update.refresh=function*(streets) {
    for(const id of [...active.keys()]) if(active.has(id) && cells.get(id).some(({edge})=>streets.has(edge.id))) {
      drop(id);draw(id);
      yield;
    }
  };
  return update;
}
