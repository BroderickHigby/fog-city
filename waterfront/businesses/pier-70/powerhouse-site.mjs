import parcel from './building-102-host.json' with {type:'json'};

// The survey combines RH's west building, its connector and the 1912 powerhouse.
export const host=parcel, tileId='t1_7', eastId='pier70-580-powerhouse';
export const width=39.1668, depth=12.9032, height=14.6304;
export const footprint=[28,29,30,0].map(i=>host.footprint[i]);
export const westRing=host.footprint.slice(1,28);
export const streetBays=[-12.68,-6.34,0,6.34,12.68];
export const heading=Math.atan2(footprint[0][1]-footprint[1][1],footprint[1][0]-footprint[0][0]);
export const center=[(footprint[0][0]+footprint[2][0])/2,(footprint[0][1]+footprint[2][1])/2];
export const ridgeY=host.baseY+height;
const c=Math.cos(heading),s=Math.sin(heading);
export const sitePoint=(x,z)=>[center[0]+c*x+s*z,center[1]-s*x+c*z];
const localDepth=([x,z])=>(x-center[0])*s+(z-center[1])*c;
function wallFootprint(ring){
  // The survey is the roof eave. People can reach the measured wall beneath the
  // overhang. Keep the short party-wall connector attached to the retained west.
  return [[-width/2,depth/2],[width/2,depth/2],[width/2,-depth/2],
    [-width/2,-depth/2],[-width/2,localDepth(ring[1])]].map(([x,z])=>sitePoint(x,z))
    .concat([ring[1],ring[27],sitePoint(-width/2,localDepth(ring[27]))]);
}

export function splitPowerhouse(tile,visualCuts) {
  if(tile.tileId!==tileId)return tile;
  const combined=tile.buildings.find(b=>b.id===host.id);
  // Both the packed physics world and the JSON streamer pass this hook. A tile
  // already split (or a future resurvey with a different boundary) is left alone.
  if(!combined||combined.footprint.length!==host.footprint.length||
      !combined.footprint.every(([x,z],i)=>Math.hypot(x-host.footprint[i][0],z-host.footprint[i][1])<.12))return tile;
  const ring=combined.footprint;
  const west={...combined,footprint:ring.slice(1,28)};
  const east={id:eastId,footprint:wallFootprint(ring),baseY:combined.baseY,topY:ridgeY};
  // The native mesh splitter keeps the baked colours, wall coordinates and the
  // original RH building ID on the 590 portion. 580 has its own mesh and collider.
  if(visualCuts&&!visualCuts.some(r=>r.id===eastId)){
    visualCuts.push({id:eastId,sources:[combined],colliders:[west]});
  }
  return {...tile,buildings:tile.buildings.flatMap(b=>b===combined?[west,east]:[b])};
}
