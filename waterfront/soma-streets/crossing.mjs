// The Third Street leg at Folsom, measured on the city's 2025 8 cm orthophoto.
// Stations run southeast from the mapped intersection. Cross-street offsets here
// are positive to the driver's right when looking southeast.
import { streetUV, streetXZ } from './grade.mjs';

const centre = streetXZ(0, 0);
const third = streetXZ(1, 0);
const southeastEdge = 'c170000';
const node = 'n24583000';
const barCentres = [-6, -4.45, -2.88, -1.31, .24, 1.8, 3.36, 4.92, 6.48, 8.04];

export function surveyedThirdCrossing(markings) {
  if (!markings?.junctions) return markings;
  return {...markings, junctions: markings.junctions.map(junction => {
    if (junction.id !== node || junction.surfaceLifts) return junction;
    const ring = [];
    for (let i = 0; i < junction.ring.length; i += 2) {
      const dx = junction.ring[i], dz = junction.ring[i + 1];
      const [u, v] = streetUV(junction.x + dx, junction.z + dz);
      if (u < 8.9) { ring.push(dx, dz); continue; }
      // Carry the asphalt under the outermost bar and stop line; blend the
      // south curb return back into the surveyed corners of the existing box.
      const extension = Math.max(0, Math.min(1, (u - 9.3) / 1.62));
      const [x, z] = streetXZ(u + 5.0 * extension, v < 0 ? v - 1.35 * Math.min(1, u - 8.6) : v);
      ring.push(x - junction.x, z - junction.z);
    }
    const legs = junction.legs.map(leg => leg[0] === southeastEdge
      ? [southeastEdge, third[0] - centre[0], third[1] - centre[1], 0, 0, leg[5], 15.6,
        'c', 8.65, 13.32, 14.9, -6.0, 8.04, barCentres]
      : leg);
    return {...junction, ring, legs, surfaceLifts: {asphalt: .029, paint: .047}};
  })};
}

// The baked road normally floats 15 cm over terrain. Bring only the ground-level
// ribbons at this crossing down to their wheel surface, easing the tie-in over 14 m.
export function crossingBlend(x, z) {
  const radius = Math.max(Math.abs(x - centre[0]), Math.abs(z - centre[1]));
  if (radius >= 39) return 0;
  const t = Math.max(0, Math.min(1, (39 - radius) / 14));
  return t * t * (3 - 2 * t);
}

export function crossingRibbonDrop(x, z, height, ground) {
  const blend=crossingBlend(x,z);
  if(!blend)return 0;
  const lift=height-ground(x,z);
  return lift>=-.08 && lift<=.55 ? (.014-lift)*blend : 0;
}
