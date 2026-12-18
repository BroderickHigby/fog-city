// Where the Pier 39 entrance plaza's night light goes. Pure (node specs run it).
//
// The plaza in front of the entrance shops (grounds.json entranceApron) is lit after dark by the
// promenade's pole lanterns along its open edge and between the shop fronts, and by the lit shop
// windows themselves. A lantern keeps 7 m off the Crab Topiary and its flag masts, 1 m inside the
// apron, and 8 m from the next one.
import grounds from '../pier39/grounds.json' with { type: 'json' };

/** The Crab Topiary and its masts (Pier 39 site: "Pier 39 Crab Topiary and plaza masts"). */
export const TOPIARY = Object.freeze({ x: -1449.5, z: -1441, clear: 7 });
/** Candidate lantern spots on the apron: its open (Beach St) edge, then between the shop fronts. */
export const LANTERN_SPOTS = Object.freeze([
  [-1474, -1444.5], [-1461, -1441.5], [-1437, -1441], [-1424.5, -1437.5], [-1412, -1439],
  [-1470, -1452], [-1455, -1455], [-1441, -1450],
]);
/** Pole lantern: model, colour of its pool on the paving, pool radius (m), lens height (m). */
export const LANTERN = Object.freeze({ model: 'models/street/lamp-promenade_lod1.glb', pool: '#ffcf96', radius: 7.5, lens: 4.1, strength: 0.55 });
/** Shop fronts that glow after dark: mesh name -> emissive share of the lit colour. */
export const SHOP_GLOW = Object.freeze({
  'Interior displays and aquarium mural': 0.85,
  'Pier 39 entrance nameboards': 0.45,
  'Sportswear and souvenirs fascia': 0.35,
});

export function pointInRing(x, z, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i], [xj, zj] = ring[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

function edgeDistance(x, z, ring) {
  let best = Infinity;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, az] = ring[j], [bx, bz] = ring[i], dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
    const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)) : 0;
    best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
  }
  return best;
}

/** The lantern spots that stand on the apron, clear of the topiary and of each other: [[x, z]]. */
export function lanternPlan(ring = grounds.entranceApron, spots = LANTERN_SPOTS) {
  const out = [];
  for (const [x, z] of spots) {
    if (!pointInRing(x, z, ring) || edgeDistance(x, z, ring) < 1) continue;
    if (Math.hypot(x - TOPIARY.x, z - TOPIARY.z) < TOPIARY.clear) continue;
    if (out.some(([px, pz]) => Math.hypot(px - x, pz - z) < 8)) continue;
    out.push([x, z]);
  }
  return out;
}
