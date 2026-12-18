// Driveway cuts for the harbor lots (sites.mjs LOTS entrances): where the raised sidewalk strip of
// the street beside a lot stops, so cars enter the lot at street level. Pure and tiny, so the curb
// builders (neighborhood-curbs.mjs) can import it without the rest of harbor-grade.
import { pointInPolygon } from '../../src/sim/world.ts';
import { LOTS } from './sites.mjs';

const RINGS = LOTS.flatMap((lot) => lot.entrances.map((e) => e.ring));
const BOX = RINGS.reduce((b, r) => {
  for (const [x, z] of r) { b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], z); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], z); }
  return b;
}, [Infinity, Infinity, -Infinity, -Infinity]);

/** Is (x, z) inside a harbor lot entrance, where no raised curb strip may stand? */
export function harborCurbCut(x, z) {
  if (x < BOX[0] || x > BOX[2] || z < BOX[1] || z > BOX[3]) return false;
  return RINGS.some((r) => pointInPolygon(x, z, r));
}
