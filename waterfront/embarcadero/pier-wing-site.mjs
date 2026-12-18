import { Vector3 } from 'three';

// Pier 7½, parcel 9900007H. Stations run north to south along footprint edge 8.
// Two registered street views put the large entrance canopy on the adjacent wall.
const north = [-321.83, -424.16], south = [-314.59, -413.88];
const length = Math.hypot(south[0] - north[0], south[1] - north[1]);
const axis = [(south[0] - north[0]) / length, (south[1] - north[1]) / length];
export const wing = Object.freeze({
  tile: 't-1_-1', building: '201006.0005449', edge: 8, north, south, length, axis,
  doors: [[3.05, 4.95], [6.95, 8.75]], windows: [[1.45, 5.60], [6.35, 10.15]],
  sill: 9.58, windowHead: 11.53, doorHead: 7.61, leafDepth: .30,
  windowDepth: .31, cornice: 14.15, roof: 15.44, pots: [.67, 10.83], potHalf: .48, potOut: .70, potGrades: [2.56,2.72], potHeight: .66,
});

const entryNorth=[-334.24,-441.80], entrySouth=[-322.46,-423.76];
const span=Math.hypot(entrySouth[0]-entryNorth[0],entrySouth[1]-entryNorth[1]);
export const entry=Object.freeze({
  edge:6,north:entryNorth,south:entrySouth,length:span,
  axis:[(entrySouth[0]-entryNorth[0])/span,(entrySouth[1]-entryNorth[1])/span],
  doors:[[2.98,4.9],[6.82,8.73]],doorGrades:[2.70,2.81],
  windows:[[1.7,5.61],[6.22,10.1]], portals:[[13.40,15.03],[17.00,18.64]],
  portDepth:.46, landing:[12.41,19.86], landingY:3.0, landingOut:1.03, stepOut:1.42,
  // Level the inner planter on the uphill pavement at its outside rim (2.805 m).
  // The downhill footing continues below the apron.
  pots:[1.38,11.55],potGrades:[2.69,2.81],potBurial:.23,potOut:.72,potHalf:wing.potHalf,potHeight:wing.potHeight,
});
// Edge 7 is the short return between the frontage and the accepted southern wing.
export const entranceReturn={north:entry.south,south:wing.north};

export function sitePoint(site,u,y,out=0) {
  return [site.north[0]+site.axis[0]*u-site.axis[1]*out,y,site.north[1]+site.axis[1]*u+site.axis[0]*out];
}
export const wingPoint=(u,y,out=0)=>sitePoint(wing,u,y,out);

// Remove only the two source wall triangles. Packed city vertices are quantized,
// and the collider fallback has a slightly higher subterranean foundation.
function planRegisteredWalls(tile, geometry, matrix, sites) {
  if (tile !== wing.tile) return null;
  const range = geometry.userData.fcBuildings?.find(([id]) => id === wing.building);
  const index = geometry.getIndex(), pos = geometry.getAttribute('position'), facade = geometry.getAttribute('_facade');
  if (!range || !index || !pos || !facade) return null;
  const cuts=[], p=new Vector3();
  for(const {north,south} of sites){
    const slots=[],corners=new Set();
    for (let i = range[1]; i < range[1] + range[2]; i += 3) {
      const triangle = new Set();
      for (let j = i; j < i + 3; j++) {
        const v = index.getX(j);
        if (facade.getW(v) >= .5) break;
        p.fromBufferAttribute(pos, v).applyMatrix4(matrix);
        const end = [north, south].findIndex(([x,z]) => Math.hypot(x-p.x,z-p.z) < .035);
        const foot = Math.abs(p.y+.05) < .035 || Math.abs(p.y-.22) < .035;
        if (end === -1 || !(foot || Math.abs(p.y-wing.roof) < .035)) break;
        triangle.add(end*2 + Number(!foot));
      }
      if (triangle.size === 3) {
        slots.push(i);
        for (const key of triangle) corners.add(key);
      }
    }
    if (slots.length !== 2 || corners.size !== 4) return null;
    cuts.push(...slots);
  }
  return () => {
    for (const i of cuts) {
      index.setX(i+1, index.getX(i));
      index.setX(i+2, index.getX(i));
    }
    index.needsUpdate = true;
  };
}

export const planWingCut=(tile,geometry,matrix)=>planRegisteredWalls(tile,geometry,matrix,[wing]);
export const planEntryCut=(tile,geometry,matrix)=>planRegisteredWalls(tile,geometry,matrix,[entry,entranceReturn]);

// The original southern-wing adapter also exposes an immediate cut to inspection tools.
export function cutWing(tile,geometry,matrix){
  const apply=planWingCut(tile,geometry,matrix);
  if(!apply)return false;
  apply();
  return true;
}
