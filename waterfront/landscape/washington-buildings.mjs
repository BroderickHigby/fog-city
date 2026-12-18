// North-up NAIP survey pixels, four pixels per metre. The south building's roof
// and north-side spectator seats are distinct from the open ground overlay.
import {heightOnField} from '../../src/sim/world.ts';
export const surveyPoint=(u,v)=>[-8670+u/4,1980+v/4];
export const athleticsRoof=[[333,584],[443,578],[446,631],[336,637]].map(p=>surveyPoint(...p));
export const fieldRoofHeight=ground=>Math.max(...athleticsRoof.map(([x,z])=>ground(x,z)))+3.10;
export function addFieldBuilding(tile) {
  if(tile.tileId!=='t-18_4'||!tile.ground)return tile;
  const ground=(x,z)=>heightOnField(tile.ground,x,z);
  const building={id:'washington-south-athletics-building',footprint:athleticsRoof,
    baseY:Math.min(...athleticsRoof.map(([x,z])=>ground(x,z))),topY:fieldRoofHeight(ground)+.64};
  return {...tile,buildings:[...tile.buildings,building]};
}
