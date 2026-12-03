// The Hyde Street Pier fleet at its classic berths, traced on the City of San Francisco 2019
// orthophoto (p2019_rgb8cm, 5 px/m crop of x -2590..-2410, z -1670..-1490). Metres east (x)
// and south (z) of the Ferry Building clock. `bow` is the compass bearing of the stem.
// Main dimensions: National Park Service and the ships' HAER records (length on deck, beam).
// In 2025 and 2026 the NPS moved most of the fleet off the pier for repair. The game keeps
// the postcard fleet that visitors know from Aquatic Park.
const deg = Math.PI / 180;
export const WATER_Y = 0;

export const BERTHS = Object.freeze([
  // Full-rigged ship, 1886. Bow toward the shore, west side of the outer pier.
  {id: 'balclutha', name: 'Balclutha', x: -2533.6, z: -1586.2, bow: 134.5 * deg, length: 78.2, beam: 11.8},
  // Walking-beam side-wheel ferry, 1890. East side, double-ended.
  {id: 'eureka', name: 'Eureka', x: -2462.5, z: -1565.5, bow: 140.6 * deg, length: 82.6, beam: 12.8, guards: 23.8},
  // Steam ocean tug, 1907. East side at the outer finger, bow to the bay.
  {id: 'hercules', name: 'Hercules', x: -2512.4, z: -1605.0, bow: -35.1 * deg, length: 41.1, beam: 7.9},
  // Three-masted lumber schooner, 1895. West side near the shore, bow toward Hyde Street.
  {id: 'thayer', name: 'C.A. Thayer', x: -2458.0, z: -1508.5, bow: 137.6 * deg, length: 47.5, beam: 11.0},
  // Scow schooner, 1891. Off the outer end of the pier, bow to the south-west.
  {id: 'alma', name: 'Alma', x: -2561.5, z: -1649.5, bow: 229 * deg, length: 18.0, beam: 6.9},
]);

/** Ship frame: `along` metres toward the bow, `across` metres to starboard. Returns [x, z]. */
export function shipPoint(berth, along, across = 0) {
  const fx = Math.sin(berth.bow), fz = -Math.cos(berth.bow);
  // Starboard is the right hand when facing the bow: (-fz, fx) in x/z.
  return [berth.x + fx * along - fz * across, berth.z + fz * along + fx * across];
}

/** The hull's plan outline at the waterline, as a ring of [x, z] (for clearance checks). */
export function hullRing(berth, n = 24) {
  const half = berth.length / 2, b = (berth.guards ?? berth.beam) / 2, out = [];
  for (let i = 0; i < n; i++) {
    const t = (i / n) * Math.PI * 2, u = Math.cos(t);
    const w = Math.sin(t) * b * Math.pow(Math.max(0, 1 - Math.pow(Math.abs(u), 4)), .35);
    out.push(shipPoint(berth, u * half, w));
  }
  return out;
}
