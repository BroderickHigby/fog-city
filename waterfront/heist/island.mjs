// Where Alcatraz is, and its rocks as something a boat cannot pass. (The island is drawn by art/alcatraz.js; the
// city's shore walls do not have it.) Frame: u along the island toward the north-west, v toward the dock side.
import { ALCATRAZ_FRAME, alcatrazShore } from '../art/alcatraz.js';

export { ALCATRAZ_FRAME, alcatrazShore };

/** The shortest way off the rocks for a boat of radius r: { nx, nz, push }, or null when it is clear of them. */
export function islandPush(x, z, r) {
  const [u, v] = ALCATRAZ_FRAME.toIsland(x, z);
  if (Math.abs(u) > 340 || Math.abs(v) > 190) return null;
  const over = alcatrazShore(u, v) + r; // (the shore function is positive on land)
  if (over <= 0) return null;
  const du = alcatrazShore(u + 2, v) - alcatrazShore(u - 2, v), dv = alcatrazShore(u, v + 2) - alcatrazShore(u, v - 2);
  const [ax, az] = ALCATRAZ_FRAME.toWorld(u, v), [bx, bz] = ALCATRAZ_FRAME.toWorld(u - du, v - dv), d = Math.hypot(bx - ax, bz - az);
  if (d < 1e-6) return null;
  return { nx: (bx - ax) / d, nz: (bz - az) / d, push: Math.min(over, 3) };
}
