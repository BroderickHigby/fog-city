import { BUILDING_A } from '../../marina-landmarks/sites.mjs';
import { fade } from '../../aquatic-park/site.mjs';
import { pointInPolygon } from '../../../src/sim/world.ts';
import survey from './paths.json' with { type: 'json' };

// The survey's northwestern corner touches the water/land transition. The building floor
// instead follows the Lower Fort Mason apron on the east and the entrance at the south end.
export const BUILDING_A_FLOOR = 6.28;
const A = BUILDING_A;
const length = Math.hypot(A.nw[0] - A.sw[0], A.nw[1] - A.sw[1]);
const ux = (A.nw[0] - A.sw[0]) / length, uz = (A.nw[1] - A.sw[1]) / length;
// The 10 m city lattice formerly carried the beach slope under the access bridge. A short
// section of shore is traced on the USDA NAIP orthophoto between the lot and Building A.
// Distances are metres from the seawall, positive on its water side.
export function fuelDockInlet(x,z) {
  if(x < -3430 || x > -3391 || z < -1196 || z > -1148) return 0;
  const shoreZ = -1156.25 - .34 * (x + 3406.25);
  return fade((shoreZ-z+1)/7) * fade((x+3430)/7) * fade((-3391-x)/6) * fade((z+1196)/8);
}
// Continue the cove against the straight western quay of Building A. Lower the lattice
// a few metres behind the quay so its coarse triangle edges stay underneath the apron.
export function buildingAChannel(x, z) {
  const dx = x - A.sw[0], dz = z - A.sw[1];
  const along = dx * ux + dz * uz, across = -dx * uz + dz * ux;
  // Keep the entrance tiles at the south end at the level of the paved lot.
  const approach = fade((along + 2 - 9 * fade((across + 3) / 4)) / 5);
  // The quay runs on past the building's north end, along its lean-to and to the first bents of Pier 1.
  return approach * fade((length + 52 - along) / 10)
    * fade((across + 16) / 6) * fade((6 - across) / 4);
}

export function lowerFortGrade(x, z, original) {
  const inlet=fuelDockInlet(x,z);
  if(inlet>0)original+=inlet*(Math.min(original,-2.8)-original);

  if (x < -3424 || x > -3348 || z < -1332 || z > -1138) return original;
  const dx = x - A.sw[0], dz = z - A.sw[1];
  const along = dx * ux + dz * uz, across = -dx * uz + dz * ux;
  const apron = fade((along + 18) / 13) * fade((length + 20 - along) / 15) * fade((across + 7) / 9) * fade((31 - across) / 11);
  const level = 6.02 - 0.67 * Math.max(0, Math.min(1, along / length));
  const land = original + (level - original) * apron;
  return land + buildingAChannel(x, z) * (Math.min(land, -4.4) - land);
}

// Edge of the Great Meadow at the Lower Fort Mason lot. Trace stops on the uphill side
// of the access path and covers the slope down to the paved parking lot.
export const LOWER_MEADOW = [
  [-3378,-1102],[-3342,-1126],[-3293,-1158],[-3246,-1189],[-3209,-1213],[-3195,-1242],
  [-3189,-1262],[-3183,-1286],[-3179,-1279],[-3184,-1262],
  [-3181,-1241],[-3171,-1224],[-3196,-1193],[-3243,-1165],[-3273,-1152],[-3307,-1137],
  [-3347,-1116],[-3365,-1101],
];

export const LOWER_MEADOW_PATH = survey.paths.flatMap(({ points, width }) => points.slice(1).flatMap((b, i) => {
  const a = points[i];
  return pointInPolygon((a[0]+b[0])/2, (a[1]+b[1])/2, LOWER_MEADOW) ? [[a,b,width]] : [];
}));

export function onLowerMeadowPath(x,z) {
  return LOWER_MEADOW_PATH.some(([[ax,az],[bx,bz],width]) => {
    const dx=bx-ax, dz=bz-az, length=dx*dx+dz*dz;
    const t=Math.max(0,Math.min(1,((x-ax)*dx+(z-az)*dz)/(length||1)));
    return Math.hypot(x-ax-dx*t,z-az-dz*t)<=width/2;
  });
}
