// What the city parks change in the world a car meets: their walls stop it, and a park's small house, which the
// survey reads from the air as high as the trees over it, is one storey (build.js draws it).
import data from './plans.json' with { type: 'json' };

/**
 * Every small house: { id (the survey's building), ring, high, kind }. Union Square's are glass kiosks and its column
 * (`square.js`), on their own footprints; `gone` marks tree crowns that the survey took for a building.
 */
export const HUTS = data.plans.flatMap((p) => p.huts ?? []);
const HUT = new Map(HUTS.map((h) => [h.id, h]));

/** Drawn walls are 34 cm thick; their solids stand a little over the coping, so that no car climbs a knee-high one. */
const THICK_M = 0.4, OVER_M = 0.35, PIECE = 2;

/** The top of a wall at a point of its line, and the lowest ground beside it: `build.js` draws it so. */
export function wallAt([x, z, dx, dz], top, ground) {
  const y = ground(x, z), a = ground(x - dz * 1.4, z + dx * 1.4), b = ground(x + dz * 1.4, z - dx * 1.4);
  return [Math.min(y, a, b) - 0.4, Math.max(y, a, b) + top];
}
/** The walls as solids, one for each PIECE points of the line (about 3 m), so that they follow a slope. */
export function wallColliders(ground, plans = data.plans) {
  const out = [];
  for (const plan of plans) (plan.walls ?? []).forEach(({ line, top }, w) => {
    for (let i = 0; i + 1 < line.length; i += PIECE) {
      const [ax, az] = line[i], [bx, bz] = line[Math.min(line.length - 1, i + PIECE)], l = Math.hypot(bx - ax, bz - az);
      if (l < 0.1) continue;
      const dx = (bx - ax) / l, dz = (bz - az) / l, h = THICK_M / 2, a = wallAt([ax, az, dx, dz], top, ground), b = wallAt([bx, bz, dx, dz], top, ground);
      out.push({ id: `park-wall-${plan.id}-${w}-${i}`, baseY: Math.min(a[0], b[0]), topY: Math.max(a[1], b[1]) + OVER_M,
        footprint: [[ax - dz * h, az + dx * h], [bx - dz * h, bz + dx * h], [bx + dz * h, bz - dx * h], [ax + dz * h, az - dx * h]] });
    }
  });
  return out;
}
export const lowHuts = (tile) => (tile.buildings.some((b) => HUT.has(b.id))
  ? { ...tile, buildings: tile.buildings.filter((b) => HUT.get(b.id)?.kind !== 'gone').map((b) => {
    const hut = HUT.get(b.id);
    return hut ? { ...b, topY: b.baseY + hut.high, ...(hut.kind ? { footprint: hut.ring } : {}) } : b;
  }) } : tile);
