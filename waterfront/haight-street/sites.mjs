// Haight Street between Masonic Avenue and Stanyan Street: the shops, signs, murals and hippie
// dressing that make the Upper Haight read as Haight-Ashbury. Data and plain geometry only (no
// three.js), so the node tests can check every placement against the shipped city files.
// Sources are in SOURCES.md. Real business names stay (the owner's standing rule, Dec 4 2026).
import { houseAt, housesBoxes, housesPacked, housesReach } from '../../src/sim/pack.ts';

/** The stretch this module dresses: Haight St from Masonic Ave (east) to Stanyan St (west). */
export const STRETCH = Object.freeze({ east: -4548.7, west: -5270.2 });

/** Where the queued build stands (main.js LATE_SITES uses the same point). */
export const HAIGHT_SITE = Object.freeze([-4880, 2860]);

/** The block that the build looks at: minX, minZ, maxX, maxZ. */
const NEAR = Object.freeze([-5330, 2700, -4480, 3000]);

/** The houses whose first corner stands in that block, in the tiles' order: 527. Only houses whose box touches the block are made for
 * that, 560 in all. To ask each tile for its `buildings` makes every house of the city at once, 181,492 of them in 163 MB. */
export function housesNear(tiles) {
  const [minX, minZ, maxX, maxZ] = NEAR, near = [];
  for (const tile of tiles) {
    if (!housesPacked(tile) && !tile.buildings) continue;
    const reach = housesReach(tile);
    if (!reach || reach[0] > maxX || reach[1] > maxZ || reach[2] < minX || reach[3] < minZ) continue;
    const boxes = housesBoxes(tile);
    for (let i = 0, k = 0; k < boxes.length; i++, k += 4) {
      if (boxes[k] > maxX || boxes[k + 1] > maxZ || boxes[k + 2] < minX || boxes[k + 3] < minZ) continue;
      const house = houseAt(tile, i), [x, z] = house.footprint[0];
      if (x >= minX && x <= maxX && z >= minZ && z <= maxZ) near.push(house);
    }
  }
  return near;
}

/** The hero shops: each one is authored on its own DataSF building footprint (the game's collider). */
export const HERO_SHOPS = Object.freeze([
  { id: 'love-on-haight', name: 'Love on Haight', address: '1400 Haight Street', building: '201006.0004145', kind: 'tie-dye' },
  { id: 'piedmont-boutique', name: 'Piedmont Boutique', address: '1452 Haight Street', building: '201006.0009890', kind: 'legs' },
  { id: 'ben-jerrys', name: 'Ben & Jerry’s', address: '1480 Haight Street', building: '201006.0014903', kind: 'scoop', corner: 'Ashbury St' },
  { id: 'red-victorian', name: 'The Red Victorian', address: '1665 Haight Street', building: '201006.0013092', kind: 'red-vic' },
  { id: 'amoeba-music', name: 'Amoeba Music', address: '1855 Haight Street', building: '201006.0001020', kind: 'amoeba' },
]);

/** Original psychedelic murals (game art, no copied artwork and no real people) on ground-floor walls. */
export const MURALS = Object.freeze([
  { id: 'mural-flower-sun', building: '201006.0007981', art: 'flower-sun' },
  { id: 'mural-rainbow-bus', building: '201006.0071323', art: 'rainbow-bus' },
  { id: 'mural-peace-wave', building: '201006.0010455', art: 'peace-wave' },
  { id: 'mural-mushroom-garden', building: '201006.0004834', art: 'mushroom-garden' },
]);

/**
 * The city's own storefront signs that the hero fronts replace (storefronts.json ids on the Haight face
 * of Love on Haight's building, whose whole street wall is painted). Ben & Jerry's keeps the city's
 * own front and lit counter; this module only adds its projecting sign and the corner clock.
 * city.js leaves them out of the street-detail layer (customShopIds).
 */
export const HERO_STOREFRONT_IDS = Object.freeze(['sf-33e5fe0a77cb', 'sf-36dbb6948fea', 'sf-61b7dcd9721f']);

/** Buildings drawn by another module: never dressed here (city-facades photo frontage). */
export const LEAVE_ALONE = Object.freeze(new Set(['201006.0034071']));

/** Haight St's centre line inside the stretch, as [a, b] segments from roads.json edges. */
export function haightSegments(edges) {
  const out = [];
  for (const e of edges) {
    if (e.name !== 'Haight St') continue;
    for (let i = 1; i < e.points.length; i++) {
      const a = e.points[i - 1], b = e.points[i];
      const mid = (a[0] + b[0]) / 2;
      if (mid <= STRETCH.east + 20 && mid >= STRETCH.west - 20 && Math.hypot(b[0] - a[0], b[1] - a[1]) > 0.5) out.push([a, b]);
    }
  }
  return out;
}

function nearestSegment(x, z, segs) {
  let best = null;
  for (const [a, b] of segs) {
    const dx = b[0] - a[0], dz = b[1] - a[1], len2 = dx * dx + dz * dz;
    const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / len2));
    const d = Math.hypot(x - a[0] - t * dx, z - a[1] - t * dz);
    if (!best || d < best.d) best = { a, b, d };
  }
  return best;
}

/**
 * The building's street front on Haight: a straight line parallel to the street at the footprint's
 * front-most point. `origin` is the front's west-or-east end, `along` runs the length of the front,
 * `out` points from the wall to the street. `point(u, d)` is a ground position `u` metres along and
 * `d` metres out from the front. Null when the footprint does not front Haight St (more than 16 m off).
 */
export function streetFront(footprint, segs, { reach = 2.6 } = {}) {
  const cx = footprint.reduce((s, p) => s + p[0], 0) / footprint.length;
  const cz = footprint.reduce((s, p) => s + p[1], 0) / footprint.length;
  const seg = nearestSegment(cx, cz, segs);
  if (!seg) return null;
  const [a, b] = [seg.a, seg.b];
  let ux = b[0] - a[0], uz = b[1] - a[1];
  const len = Math.hypot(ux, uz); ux /= len; uz /= len;
  // n: from the centre line toward the building
  let nx = -uz, nz = ux;
  if ((cx - a[0]) * nx + (cz - a[1]) * nz < 0) { nx = -nx; nz = -nz; }
  const local = footprint.map(([x, z]) => [(x - a[0]) * ux + (z - a[1]) * uz, (x - a[0]) * nx + (z - a[1]) * nz]);
  const d0 = Math.min(...local.map((p) => p[1]));
  if (d0 > 16 || d0 < 2) return null;
  const front = local.filter((p) => p[1] <= d0 + reach);
  const u0 = Math.min(...front.map((p) => p[0])), u1 = Math.max(...front.map((p) => p[0]));
  const ox = a[0] + ux * u0 + nx * d0, oz = a[1] + uz * u0 + nz * d0;
  const out = [-nx, -nz];
  return {
    origin: [ox, oz], along: [ux, uz], out, width: u1 - u0, setback: d0,
    point: (u, d = 0) => [ox + ux * u + out[0] * d, oz + uz * u + out[1] * d],
    /** Which side of the street: 'north' or 'south' (the street runs about east-west here). */
    side: nz < 0 ? 'north' : 'south',
  };
}

/**
 * Footprint edges that make up the street front (both ends within `reach` of the front line):
 * the bays and returns that a facade skin covers. Each is [i, j] round the ring.
 */
export function frontEdges(footprint, front, reach = 3.2) {
  const [ox, oz] = front.origin, [qx, qz] = front.out;
  const depth = ([x, z]) => -((x - ox) * qx + (z - oz) * qz); // metres behind the front line
  const edges = [];
  for (let i = 0; i < footprint.length; i++) {
    const j = (i + 1) % footprint.length;
    const a = footprint[i], b = footprint[j];
    if (depth(a) <= reach && depth(b) <= reach && Math.hypot(b[0] - a[0], b[1] - a[1]) > 0.3) edges.push([i, j]);
  }
  return edges;
}

/** Street-front buildings of the stretch that get the hippie dressing (flags, awnings, racks, lights). */
export function dressedBuildings(buildings, segs) {
  const heroes = new Set([...HERO_SHOPS.map((s) => s.building), ...MURALS.map((m) => m.building)]);
  const out = [];
  for (const b of buildings) {
    if (LEAVE_ALONE.has(b.id) || b.id.endsWith('-tower')) continue;
    const front = streetFront(b.footprint, segs);
    if (!front || front.setback > 12.5 || front.width < 3.5) continue;
    const [mx] = front.point(front.width / 2);
    if (mx > STRETCH.east || mx < STRETCH.west) continue;
    out.push({ id: b.id, hero: heroes.has(b.id), front, height: b.topY - b.baseY, stories: b.meta?.stories ?? Math.max(1, Math.round((b.topY - b.baseY) / 3.6)) });
  }
  return out.sort((p, q) => q.front.origin[0] - p.front.origin[0]);
}

/** A small deterministic hash for colour choices (never Math.random: the same street every visit). */
export function hashString(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return (h >>> 0) / 4294967296;
}

/** Tie-dye and Summer of Love colours the dressing draws from. */
export const HIPPIE_COLORS = Object.freeze({
  rainbow: ['#e8412f', '#f39a26', '#f6d83a', '#4bb04a', '#2f7fd0', '#7a49b8'],
  prayer: ['#2f6fd1', '#f2f0e6', '#d83a31', '#3f9d47', '#f2c230'],
  awnings: ['#7a3f99', '#d9592b', '#1f8a7a', '#c8336b', '#e0a42a', '#3a62b5', '#5a8f3c', '#a23a2f'],
});

/**
 * Clothing racks on the sidewalk in front of the vintage and thrift shops that face Haight St:
 * [storefront id, x, z, heading] exactly as public/tiles/sf/storefronts.json has them (the anchor
 * stands 0.3 m outside the shopfront, heading = the way the shop faces, clockwise from north).
 */
export const RACK_SHOPS = Object.freeze([
  ['sf-018760320d3a', -4865.06, 2847.01, 2.9845], // Rare Vintage Finds
  ['sf-8b00392d9a0b', -4747.51, 2847.08, 6.1259], // Cal Surplus
  ['sf-7b664948fa3e', -4998.75, 2868.57, 2.9805], // Goodwill
  ['sf-e73dbfffa687', -4613.86, 2824.85, 6.13],   // SanFranPsycho
  ['sf-66850bd92d81', -4597.68, 2823.1, 6.1312],  // Luna Wild
]);

const VIEW_BASE = { place: 'Haight Street · Haight-Ashbury', start: 'haight-ashbury-doolan', streetEdge: 'c6619000', station: 19.36, streamFromEye: true };
/** Cameras for pictures and the sights list (eye and target in the game's metre frame). */
export const HAIGHT_VIEWS = Object.freeze({
  'haight-ashbury-corner': { ...VIEW_BASE, name: 'Haight and Ashbury', place: "Ben & Jerry's · 1480 Haight Street", eye: [-4671, 84.2, 2830], target: [-4681, 86.2, 2817], fov: 64 },
  'piedmont-boutique': { ...VIEW_BASE, name: 'Piedmont Boutique', place: '1452 Haight Street · Haight-Ashbury', eye: [-4622, 84.1, 2824], target: [-4634, 88.5, 2805], fov: 64 },
  'amoeba-music': { ...VIEW_BASE, name: 'Amoeba Music', place: '1855 Haight Street · Haight-Ashbury', eye: [-5178, 85.9, 2900], target: [-5196, 89, 2936], fov: 62 },
  'red-victorian': { ...VIEW_BASE, name: 'The Red Victorian', place: '1665 Haight Street · Haight-Ashbury', eye: [-4957, 84.1, 2865], target: [-4949, 89.5, 2894], fov: 62 },
});
