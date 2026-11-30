import { PIER_ONE } from './sites.mjs';

// Metres along the surveyed west face of Piers 1½ and 3, from its north end.
// Depth is positive into the passage, toward the water.
const ax = -213.34, az = -273.84;
const dx = 109.12, dz = 150.56, length = Math.hypot(dx, dz);
const ux = dx / length, uz = dz / length;
export const PIER_HALF_PASSAGE = Object.freeze({
  left: 82.243, right: 87.817, center: 85.030, innerWallDepth: 8.859,
  exitDepth: 13.291, ceilingY: 7.99,
  tile: 't-1_-1', hall: '201006.0000524', connector: '201006.0003105',
});

export function passagePoint(s, d) {
  return [ax + s * ux + d * uz, az + s * uz - d * ux];
}
export function passageLocal(x, z) {
  return [(x - ax) * ux + (z - az) * uz, (x - ax) * uz - (z - az) * ux];
}

// The south half of the outlet meets the diagonal corner of the back apron.
const corner = passageLocal(-152.58, -212.65);
const north = passageLocal(-159.92, -223.01);
const south = passageLocal(-144.44, -212.26);
export function passageExitDepth(station) {
  const end = station <= corner[0] ? north : south;
  return corner[1] + (station - corner[0]) * (end[1] - corner[1]) / (end[0] - corner[0]);
}

// The existing Pier 1½ deck begins at this projected edge of landing-outlines.json.
const shoreA = passageLocal(-154.84, -214.76);
const shoreB = passageLocal(-132.91, -184.61);
export function passageDockStart(station) {
  return shoreA[1] + (station - shoreA[0]) * (shoreB[1] - shoreA[1]) / (shoreB[0] - shoreA[0]);
}

export const PIER_HALF_GUARD = Object.freeze([[82.46,13.23],[83.62,14.04],[88.52,21.17],[88.52,28]]);
export const PIER_HALF_GUARD_HEIGHT = 1.04;
export const PIER_HALF_GUARD_RADIUS = .055;
const clamp = t => Math.max(0, Math.min(1,t));
const lerp = (a,b,t) => a+(b-a)*clamp(t);

// Match the drawn street at its seam. The terrain underneath the hall drops to
// water. A ramp inside the jambs reaches the surveyed rear floor and the pier.
export function passageFloorY(station, depth, groundAt) {
  const bay=PIER_HALF_PASSAGE;
  const street=groundAt(...passagePoint(station,0))+.008;
  if (depth <= bay.innerWallDepth) return lerp(street,3.09,depth/bay.innerWallDepth);
  return lerp(3.09,PIER_ONE.deckY,(depth-bay.innerWallDepth)/(passageDockStart(station)-bay.innerWallDepth));
}
