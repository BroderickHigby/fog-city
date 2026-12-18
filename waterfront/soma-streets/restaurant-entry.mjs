// The street-side doors and stepped glazing follow the tenant drawings for 311 Third.
// u follows Third southeast, v increases toward the dining room.
import { streetXZ, streetUV, thirdSurface } from './grade.mjs';
import { replaceFootBuilding } from '../foot-building.mjs';

export const restaurantStart = 35.25, restaurantEnd = 82.5;
export const restaurantDoors = [45.7, 65.7, 75.8];
export const restaurantLeaf = .98, frontV = 13.5, rearV = 16.27;
export const floorY = thirdSurface(58, 12.5) + .065;
// Projecting supports read from sheet A0.5, registered on the three door centres.
export const galleryPosts = [38.4,43.7,49.8,56.6,63.3,67.2,73.9,80.5];
export const postV = frontV - 2.05;
export const tableStations = [47.8,50.6,53.4,56.2,59.0,61.8,68.3,71.1,78.3,80.8];

export function entryLocal(x,z) {
  const [u,v] = streetUV(x,z);
  return [u,v-frontV];
}
export function nearRestaurant(x,z) {
  return x > -433 && x < -385 && z > 1309 && z < 1360;
}
export function restaurantFloor(x,z) {
  if (!nearRestaurant(x,z)) return null;
  const [u,v] = streetUV(x,z);
  if (u < restaurantStart || u > restaurantEnd || v < 12.30 || v > rearV) return null;
  return floorY;
}

function entrySolids(podium) {
  const parts = [];
  function rect(name,u0,v0,u1,v1,underY,topY=podium.topY) {
    parts.push({...podium,id:podium.id+'-'+name,topY,...(underY===undefined?{}:{underY}),
      footprint:[[u0,v0],[u0,v1],[u1,v1],[u1,v0]].map(([u,v])=>streetXZ(u,v))});
  }
  rect('west',30,12.5,restaurantStart,30);
  rect('east',restaurantEnd,12.5,114,30);
  rect('back',restaurantStart,rearV,restaurantEnd,30);
  rect('ceiling',restaurantStart,12.5,restaurantEnd,rearV,floorY+3.45);
  // The fixed glazing follows the three steps in the surveyed northwest return.
  for (const [a,b,v] of [[restaurantStart,38.4,15.6],[38.4,41.6,14.6],[41.6,43.7,14]]) {
    rect('window-'+a,a,v-.045,b,v+.045);
  }
  for (const [u,outer,inner] of [[38.4,14.6,15.6],[41.6,14,14.6],[43.7,frontV,14]]) {
    rect('return-'+u,u-.06,outer,u+.06,inner);
  }
  let start=43.7;
  for(const center of restaurantDoors) {
    rect('window-'+center,start,frontV-.045,center-restaurantLeaf,frontV+.045);
    start=center+restaurantLeaf;
  }
  rect('end-window',start,frontV-.045,restaurantEnd,frontV+.045);
  for(const u of tableStations) rect('seats-'+u,u-.81,14.18,u+.81,14.85,undefined,floorY+.84);
  rect('bar',54.32,15.43,63.68,16.04,undefined,floorY+1.11);
  for(const u of galleryPosts) rect('post-'+u,u-.22,postV-.235,u+.22,postV+.235);
  return parts;
}

// Swap only the pedestrian collision cells occupied by the podium. Driving keeps
// its continuous retail frontage. All other spatial indices remain shared.
export function restaurantFootWorld(world) {
  const source=world.tiles.find(t=>t.tileId==='t-1_2')?.buildings.find(b=>b.id==='soma-square-third-podium');
  return source ? replaceFootBuilding(world,source,entrySolids(source)) : world;
}
