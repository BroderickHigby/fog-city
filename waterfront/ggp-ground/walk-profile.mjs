// The heights of the park's kerb dressing and road shoulders (kerbs.js), pure for the specs.
// Heights are over the game's ground (meshGroundHeight). Measured in the game on John F. Kennedy
// Drive: the drawn asphalt stands 0.143 m over the ground, the park patches 0.075 m (the lawn the car
// rides, landscape/driving-surface.mjs), the side-street strip base 0.225 m and its top 0.385 m.
import { CURB_HEIGHT, CURB_BASE_LIFT } from '../curbs.mjs';
import { nearestOnLine } from './site.mjs';

export const ROAD_LIFT = 0.143, LAWN_LIFT = 0.075;
/** A walker's largest step, metres (the brief's rule). */
export const MAX_STEP = 0.03;
export const KERB = Object.freeze({ overlay: 0.004, chamfer: 0.03, faceOut: 0.004, below: 0.05, gutter: 0.45, gutterLift: 0.012, ramp: 2.0 });
/** Verge behind the walk: offsets past the strip's back edge (m) and the length of the taper past a strip's end. */
export const VERGE = Object.freeze({ offsets: [-0.03, 0.22, 0.55, 0.95, 1.45, 2.0], run: 2.0, taper: 1.8 });
/** Road shoulder: offsets from the kerb line (m), sample step along the drive, build and show distances. */
export const SHOULDER = Object.freeze({ offsets: [-0.4, 0, 0.35, 0.75, 1.15, 1.6], run: 1.6, step: 2.5, build: 650, show: 760 });

const smooth = (t) => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };
/** Verge height at `o` metres past the back edge, from the walk top `top` to the lawn `lawn`. */
export const vergeHeight = (o, top, lawn) => lawn + (top - lawn) * (1 - smooth(o / VERGE.run));
/** Shoulder height over the ground at `o` metres from the kerb line (negative: under the asphalt). */
export function shoulderLift(o) {
  const edge = ROAD_LIFT - 0.006;
  if (o <= 0) return edge + Math.max(-0.008, o * 0.02);
  return LAWN_LIFT - 0.004 + (edge - (LAWN_LIFT - 0.004)) * (1 - smooth(o / SHOULDER.run));
}
/** Verge rows behind a strip point p ({ x, z, nx, nz }) of strip width `width`: [[x, y, z]]. */
export function vergeRows(p, width, top, ground) {
  return VERGE.offsets.map((o) => {
    const x = p.x + p.nx * (width + o), z = p.z + p.nz * (width + o);
    const lawn = ground(x, z) + LAWN_LIFT - 0.004;
    return [x, o <= 0 ? top - 0.002 : vergeHeight(o, top - 0.002, lawn), z];
  });
}
/** Shoulder rows at a kerb point p: [[x, y, z]]; `below(x, z)` true where another drive's asphalt covers the point. */
export function shoulderRows(p, ground, below) {
  return SHOULDER.offsets.map((o) => {
    const x = p.x + p.nx * o, z = p.z + p.nz * o, g = ground(x, z);
    return [x, o > 0 && below(x, z) ? g + LAWN_LIFT - 0.06 : g + shoulderLift(o), z];
  });
}
/** The box round a drive's asphalt: [x0, z0, x1, z1] (worked out once a drive). */
const boxes = new WeakMap();
function asphaltBox(d) {
  let box = boxes.get(d);
  if (!box) {
    const r = d.half + 0.25;
    box = [Infinity, Infinity, -Infinity, -Infinity];
    for (const [x, z] of d.points) { box[0] = Math.min(box[0], x - r); box[1] = Math.min(box[1], z - r); box[2] = Math.max(box[2], x + r); box[3] = Math.max(box[3], z + r); }
    boxes.set(d, box);
  }
  return box;
}
/** True where (x, z) lies on the asphalt of a drive other than `self` (index into drives). */
export function otherRoadBelow(drives, self, x, z) {
  for (let i = 0; i < drives.length; i++) {
    if (i === self) continue;
    // (a line is searched only where its asphalt can be: every point of the park's edges asks this of all 127 drives)
    const d = drives[i], box = asphaltBox(d);
    if (x < box[0] || z < box[1] || x > box[2] || z > box[3]) continue;
    if (nearestOnLine(x, z, d.points).d < d.half + 0.25) return true;
  }
  return false;
}
/** Heights across a strip and its dressing, from the road to the lawn behind (the specs walk them). */
export function crossSection(ground0 = 0, width = 2.35, lawnSlope = 0, step = 0.05) {
  // the strip's back edge stands on the ground behind it (curbs.mjs outerY), like the drawn verge
  const top = ground0 + lawnSlope * width + CURB_BASE_LIFT + CURB_HEIGHT + KERB.overlay;
  const out = [];
  for (let o = 0; o <= VERGE.run + 0.3; o += step) {
    const lawn = ground0 + lawnSlope * (width + o) + LAWN_LIFT - 0.004;
    out.push([width + o, o <= 0 ? top - 0.002 : vergeHeight(o, top - 0.002, lawn)]);
  }
  return { road: ground0 + ROAD_LIFT, top, verge: out };
}
/** The kerb ramp where a run of strips stops: heights along it, from the walk top to the road (kerbs.js endCap). */
export function kerbRamp(ground0 = 0, step = 0.01) {
  const top = ground0 + CURB_BASE_LIFT + CURB_HEIGHT + KERB.overlay, road = ground0 + ROAD_LIFT + 0.006, out = [];
  for (let a = 0; a <= KERB.ramp + 1e-9; a += step) out.push([a, top + (road - top) * (a / KERB.ramp)]);
  return { top, road, ramp: out };
}
