// OSM pier platform rings, mid-berth boarding breaks, and hinged gangway centrelines.
// Ring locations checked against 0.6 m NAIP. Ramp hinges, toes and float houses refined on SF’s 2025 8 cm orthophoto.
// Gates 1–2 depict the operational terminal before the 2026 marine works.
import records from './landings.json' with {type:'json'};
import {pointInPolygon} from '../../src/sim/world.ts';

export const FLOAT_TOP = .72;
const HINGE_TOP = 1.25, HALF_WIDTH = .98;
export const landings = records.map(record => {
  const [x,z] = record.hinge, dx = record.toe[0] - x, dz = record.toe[1] - z;
  const span = Math.hypot(dx,dz), ux = dx / span, uz = dz / span;
  const start = 0, end = span;
  const height = s => HINGE_TOP + (FLOAT_TOP - HINGE_TOP) * (s - start) / (end - start);
  const point = (s,w,lift=0) => [x + ux*s - uz*w, height(s) + lift, z + uz*s + ux*w];
  const rampHeight = (px,pz) => {
    const qx = px-x, qz = pz-z, s = qx*ux + qz*uz;
    return s >= start && s <= end && Math.abs(qz*ux-qx*uz) <= HALF_WIDTH ? height(s) : null;
  };
  return {...record, start, end, span, halfWidth:HALF_WIDTH, heading:Math.atan2(dx,-dz), point, rampHeight};
});

// Gates 2–4 are already included among the Pier 39 marina floats.
export const westFerryFloat = {name:'Pier 41 Gate 1',kind:'floating',ring:landings[0].ring,holes:[],top:FLOAT_TOP};
export function boardingHeight(x,z) {
  if(x < -1670 || x > -1496 || z < -1566 || z > -1476) return null;
  for(const landing of landings) {
    const ramp = landing.rampHeight(x,z);
    if(ramp !== null) return ramp;
    if(pointInPolygon(x,z,landing.ring)) return FLOAT_TOP;
  }
  return null;
}
