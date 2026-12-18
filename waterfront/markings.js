import * as T from 'three';
import { makeRoute } from './route.mjs';
import { ODOUL_EDGES, onOdoulDeck } from './crossings/streets.mjs';
import { wearPaint } from './city-surfaces/road-paint.js';

const white = new T.Color('#eceada'), gold = new T.Color('#e9b649');
function paintStreet(buffer, road, street, length, ground) {
  function stripe(start, end, offset, halfWidth, color) {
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
  for (let s=12;s<length-12;s+=10) {
    if (!street.oneway) {
      for (const side of [-1,1]) stripe(s,Math.min(s+10,length-11),side*.14,.065,gold);
    }
    for (let lane=1;lane<lanes;lane++) {
      if (!street.oneway && (lanes%2 || lane===lanes/2)) continue;
      stripe(s,Math.min(s+3.3,length-11),street.width*(lane/lanes-.5),.081,white);
    }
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
const batch = () => ({xyz:[],rgb:[],uv:[],half:[],indices:[]});
export function addRoadMarkings(scene, route, roads, ground) {
  const buffer=batch(), byId=new Map(roads.edges.map(e=>[e.id,e]));
  route.streets.forEach((street,i)=>{
    const edge=byId.get(street.id);
    if (edge) paintStreet(buffer,route,{...street,oneway:edge.oneway,lanes:edge.lanes},
      (route.streets[i+1]?.s??route.length)-street.s,ground);
  });
  const g=geometry(buffer);
  scene.add(new T.Mesh(g,paintMaterial()));
  return g;
}
// Normal driving can leave the itinerary. Stream markings for adjacent mapped boulevards.
export function createNeighborhoodMarkings(scene,route,roads,ground) {
  const routed=new Set(route.streets.map(street=>street.id));
  const size=250, cells=new Map(), active=new Map(), material=paintMaterial();
  for (const edge of roads.edges) {
    if (routed.has(edge.id) || !['arterial','collector'].includes(edge.kind) || !edge.points.length) continue;
    const [x,z]=edge.points[Math.floor(edge.points.length/2)];
    const key=Math.floor(x/size)+','+Math.floor(z/size);
    if (!cells.has(key)) cells.set(key,[]);
    cells.get(key).push(edge);
  }
  let previous;
  return function update(car) {
    const x=Math.floor(car.x/size),z=Math.floor(car.z/size),key=x+','+z;
    if (key===previous) return;
    previous=key;
    const keep=new Set();
    for(let iz=z-1;iz<=z+1;iz++) for(let ix=x-1;ix<=x+1;ix++){
      const id=ix+','+iz, edges=cells.get(id);
      if(!edges)continue;
      keep.add(id);
      if(active.has(id)) continue;
      const buffer=batch();
      for(const edge of edges){
        const local=makeRoute({edges:[{...edge,width:edge.widthM}],districts:[]});
        paintStreet(buffer,local,local.street(0),local.length,ground);
      }
      const mesh=new T.Mesh(geometry(buffer),material);
      mesh.name='Neighborhood lane markings';scene.add(mesh);active.set(id,mesh);
    }
    for(const [id,mesh] of active) if(!keep.has(id)){
      mesh.removeFromParent();mesh.geometry.dispose();active.delete(id);
    }
  };
}
