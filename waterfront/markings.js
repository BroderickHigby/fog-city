import * as T from 'three';
import { makeRoute } from './route.mjs';
import { ODOUL_EDGES, onOdoulDeck } from './crossings/streets.mjs';
import { wearPaint } from './city-surfaces/road-paint.js';

const white = new T.Color('#eceada'), gold = new T.Color('#e9b649');
/** Stripes on a bend of the ground: the longest piece, and how far the ground may leave a straight one (metres). */
const PIECE_M=1.7, BEND_M=.03;
/**
 * A divided street that has no island: its two one-way carriageways lie side by side with nothing between them.
 * Returns a function edge => (x, z, dx, dz) => metres from the edge's middle, to the left of travel (dx, dz), to the
 * middle of the two carriageways, or null where there is no other side or a real gap lies between.
 * One edge of a pair answers (the lower id), so the double yellow line is drawn once.
 */
const MEDIAN_GAP_M=.6;
/** Streets with something of their own in the middle: a planted island, palms, streetcar tracks, or lines of their own layer. */
const OWN_MIDDLE=new Set(['Marina Blvd','The Embarcadero','Dolores St','Market St','3rd St','Judah St','Ocean Ave','Octavia St','Great Hwy','Sunset Blvd','John F Kennedy Dr']);
export function dividedMiddles(edges) {
  const byName=new Map();
  for (const e of edges) if (e.oneway && e.name && !OWN_MIDDLE.has(e.name) && ['arterial','collector'].includes(e.kind)) byName.set(e.name,[...(byName.get(e.name)??[]),e]);
  return edge => {
    const others=edge.oneway ? (byName.get(edge.name)??[]).filter(e=>e.id!==edge.id) : [];
    if (!others.length) return null;
    return (x,z,dx,dz)=>{
      let best=Infinity, other=null;
      for (const e of others) for (let i=1;i<e.points.length;i++) {
        const [ax,az]=e.points[i-1], bx=e.points[i][0]-ax, bz=e.points[i][1]-az, l=Math.hypot(bx,bz);
        if (!(l>0) || (bx*dx+bz*dz)/l>-.97) continue;                    // the other way, side by side
        const t=((x-ax)*bx+(z-az)*bz)/l/l;
        if (t<0 || t>1) continue;
        const left=(ax+bx*t-x)*dz-(az+bz*t-z)*dx;                        // the left of (dx, dz) is (dz, -dx)
        if (left>2 && left<best) { best=left; other=e; }
      }
      return other && edge.id<other.id && best<(edge.widthM+other.widthM)/2+MEDIAN_GAP_M ? best/2 : null;
    };
  };
}
/** Shopping streets that the map calls residential, and that have a yellow line in the middle all the same. */
const LINED=new Set(['Valencia St','Clement St','Haight St','Irving St','24th St','Polk St','Union St','Chestnut St','Balboa St','Noriega St','Taraval St']);
/** `mouths`: how far from its two ends the street's stripes keep clear of the junction boxes. */
function paintStreet(buffer, road, street, length, ground, mouths = [0, 0], middle = null) {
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
    const mid=(start+end)/2, halfLength=(end-start)/2;
    const height=station=>{ const p=road.at(street.s+station,offset); return ground(p.x,p.z); };
    // A flat 10 m piece sinks into the road where a hill bends: lay it there in short pieces that follow the ground.
    const bent=end-start>PIECE_M && [.25,.5,.75].some(k=>Math.abs(height(start+(end-start)*k)-(height(start)+(height(end)-height(start))*k))>BEND_M);
    const pieces=bent ? Math.ceil((end-start)/PIECE_M) : 1, step=(end-start)/pieces;
    for (let k=0;k<pieces;k++) {
      const first=buffer.xyz.length/3, a=start+k*step, b=k===pieces-1 ? end : a+step;
      for (const [station, lateral] of [[a,-halfWidth],[a,halfWidth],[b,halfWidth],[b,-halfWidth]]) {
        const p=road.at(street.s+station,offset+lateral);
        buffer.xyz.push(p.x,ground(p.x,p.z)+.276,p.z);
        buffer.rgb.push(color.r,color.g,color.b);
        // Worn paint (city-surfaces/road-paint.js): metres from the stripe centre and its half size.
        buffer.uv.push(lateral,station-mid);
        buffer.half.push(halfWidth,halfLength);
      }
      buffer.indices.push(first,first+1,first+2,first,first+2,first+3);
    }
  }
  const lanes=Math.max(street.oneway?1:2,street.lanes??2);
  const from=Math.max(12,Math.min(mouths[0],length*.45)), to=length-Math.max(11,Math.min(mouths[1],length*.45));
  // The Embarcadero's narrow one-way carriageways: a yellow line by the median, a bike lane by the curb.
  if (street.oneway && lanes===1 && street.width>7) for (let s=from;s<to-1;s+=10) {
    const end=Math.min(s+10,to);
    stripe(s,end,.55-street.width/2,.065,gold);
    stripe(s,end,street.width/2-1.9,.075,white);
  }
  if (middle) for (let s=from;s<to-1;s+=5) {
    const end=Math.min(s+5,to), a=road.at(street.s+s,0), b=road.at(street.s+end,0), l=Math.hypot(b.x-a.x,b.z-a.z)||1;
    const off=middle((a.x+b.x)/2,(a.z+b.z)/2,(b.x-a.x)/l,(b.z-a.z)/l);
    if (off) for (const side of [-1,1]) stripe(s,end,side*.16-off,.065,gold);
  }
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
  const size=250, cells=new Map(), active=new Map(), material=paintMaterial(), middles=dividedMiddles(roads.edges);
  for (const edge of roads.edges) {
    if (routed.has(edge.id) || !(['arterial','collector'].includes(edge.kind) || edge.name==='The Embarcadero' || (!edge.oneway && LINED.has(edge.name))) || !edge.points.length) continue;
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
        paintStreet(buffer,local,local.street(0),local.length,ground,mouthsOf(junctions,edge,local.at(0,0),local.at(local.length,0)),middles(edge));
        if (junctions) paintJunctions(buffer,junctions(edge),ground);
      }
      const mesh=new T.Mesh(geometry(buffer),material);
      mesh.name='Neighborhood lane markings';scene.add(mesh);active.set(id,mesh);
    }
    for(const [id,mesh] of active) if(!keep.has(id)){
      mesh.removeFromParent();mesh.geometry.dispose();active.delete(id);
    }
  };
}
