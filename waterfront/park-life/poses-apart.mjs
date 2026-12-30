// For tests: how far apart the poses of two people are (issue 441: no two of five people in one pose).
import { solvePose } from './rig.mjs';

const JOINTS = ['shL', 'shR', 'elL', 'elR', 'wrL', 'wrR', 'hipL', 'hipR', 'knL', 'knR', 'anL', 'anR', 'head'];
/** Somebody's joints as seen from the hips, turned with them, at one size for everybody. */
export function ownJoints(d, pose) {
  const j = solvePose(d, pose), a = Math.atan2(j.hipR[2] - j.hipL[2], j.hipR[0] - j.hipL[0]), c = Math.cos(a), s = Math.sin(a), k = 0.72 / Math.max(0.3, j.head[1] - j.P[1]);
  return JOINTS.map((n) => { const x = j[n][0] - j.P[0], z = j[n][2] - j.P[2]; return [(x * c + z * s) * k, (j[n][1] - j.P[1]) * k, (z * c - x * s) * k]; });
}
/** The mean way from joint to joint, in centimeters. Under 2.5 two people look like copies. */
export const cmApart = (a, b) => a.reduce((sum, p, i) => sum + Math.hypot(p[0] - b[i][0], p[1] - b[i][1], p[2] - b[i][2]), 0) / a.length * 100;
