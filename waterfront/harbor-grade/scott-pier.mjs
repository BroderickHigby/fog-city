// Fixed service pier beside Scott Street. Outline and adjacent water traced on
// the Marina NAIP orthophoto (harbor/layout.mjs), in metres east and south.
import {pointInPolygon} from '../../src/sim/world.ts';
export const SCOTT_SHED='201006.0087366';
export const pierOutline=[[-4295,-1246],[-4378.4,-1229.4],[-4379.5,-1227.2],
  [-4378.3,-1220.6],[-4376.2,-1219.6],[-4306,-1232.2],[-4297,-1229]];
export function pierFloor(x,z){
  if(x< -4380||x> -4295||z< -1246||z> -1219||!pointInPolygon(x,z,pierOutline))return null;
  return 1.94+Math.max(0,Math.min(1,(x+4315)/20))*.91;
}
// The 10 m elevation lattice joined the fixed pier to the float to its south.
// Cut back underneath the new deck, as well as the photographed open slips.
export function pierCut(x,z){
  if(x< -4392||x> -4300||z< -1270||z> -1188)return false;
  // The traced east wall starts at (-4302, -1221); its landward walkway is dry.
  if(z>=-1221 && x>=-4302)return false;
  const axis=-1224-.177*(x+4378);
  return z>axis-17 && z<axis+36;
}
export function pierWater(x,z){
  if(pierFloor(x,z)!==null)return false;
  return pierCut(x,z)?true:null;
}
