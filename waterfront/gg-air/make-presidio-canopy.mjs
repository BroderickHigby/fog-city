// Bakes the canopy of the Presidio bluff above Fort Point (presidio-canopy.json), grown by
// waterfront/golden-gate-set/planting.js like the Mount Sutro forest.
//
// From the air the bluff between Marine Drive, Long Avenue and Lincoln Boulevard is a dark,
// lumpy roof of Monterey cypress with blue gum standing out of it, cut by the roads, the bridge
// approach and a few lawns (Carol M. Highsmith's aerial views, the 1950s U.S. Army aerial; see
// work/gg-air/SOURCES.md). The tiles drew it as open lawn with a few street trees.
//   conifer  Monterey cypress, 12 to 24 m, most of the canopy, in groves;
//   gum      blue gum, 25 to 40 m, one in five, taller than the cypress;
//   scrub    coyote brush on the steep shore face below the trees.
// A point is dropped on or beside a road (half width + sidewalk + 3 m), within 6 m of a building,
// near the fort, at the Fort Point postcard corner, below 6 m (the beach and riprap) or in a clearing.
//
//   LC_ALL=C node waterfront/gg-air/make-presidio-canopy.mjs [--debug <file.ppm>]
import { readFileSync, writeFileSync } from 'node:fs';
import { decodeColliderPack } from '../../src/sim/pack.ts';
import { buildWorld, meshGroundHeight } from '../../src/sim/world.ts';
import { replaceLandmarkWorld } from '../../src/io/landmark-world.ts';
import { roadHalfWidth, sidewalkWidth } from '../../src/render/roads.ts';
import { inside, noise2 } from '../golden-gate-set/make-sutro-forest.mjs';

/** The wooded bluff: from the fort's landward side east along Marine Drive to the Crissy end of
 * the bluff, south across the bridge approach to Lincoln Boulevard. */
export const CANOPY_OUTLINE = Object.freeze([
  [-7520, -1600], [-7420, -1640], [-7290, -1610], [-7160, -1560], [-7020, -1500], [-6900, -1440],
  [-6830, -1330], [-6870, -1200], [-7020, -1130], [-7200, -1100], [-7380, -1120], [-7520, -1200], [-7580, -1380],
]);
export const FORT = Object.freeze([-7345, -1676]);
/** The Fort Point postcard camera (golden-gate-fort-point, eye at -7200, -1520): what it sees within
 * `radius` (compass bearings `from` to `to`, degrees) is kept open, as the photograph from there shows
 * lawn and low scrub, not a wall of trees in front of the anchorage. */
export const POSTCARD_OPEN = Object.freeze({ at: [-7200, -1520], radius: 240, from: -95, to: 8 });
export function inPostcardView(x, z) {
  const dx = x - POSTCARD_OPEN.at[0], dz = z - POSTCARD_OPEN.at[1];
  if (Math.hypot(dx, dz) > POSTCARD_OPEN.radius) return false;
  const bearing = (Math.atan2(dx, -dz) * 180) / Math.PI;
  return bearing >= POSTCARD_OPEN.from && bearing <= POSTCARD_OPEN.to || Math.hypot(dx, dz) < 40;
}
export const REGION = Object.freeze([-7600, -1700, -6800, -1080]);

const rand = (i, k) => { const s = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return s - Math.floor(s); };
const r1 = (v) => Math.round(v * 10) / 10;
function segDist(x, z, a, b) {
  const dx = b[0] - a[0], dz = b[1] - a[1], l = dx * dx + dz * dz;
  const t = l > 0 ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / l)) : 0;
  return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t);
}
function ringDist(ring, x, z) {
  if (inside(ring, x, z)) return -1;
  let d = Infinity;
  for (let i = 0; i < ring.length; i++) d = Math.min(d, segDist(x, z, ring[i], ring[(i + 1) % ring.length]));
  return d;
}

export function bakeCanopy(root = new URL('../../', import.meta.url)) {
  const read = (f) => readFileSync(new URL('public/tiles/sf/' + f, root));
  const tiles = replaceLandmarkWorld(decodeColliderPack(read('world.colliders.bin')).tiles, 'sf').tiles;
  const world = buildWorld(tiles, null, JSON.parse(read('boundary.json')));
  const roads = JSON.parse(read('roads.json'));
  const [X0, Z0, X1, Z1] = REGION;
  const inBox = (pts, m = 80) => pts.some(([x, z]) => x > X0 - m && x < X1 + m && z > Z0 - m && z < Z1 + m);
  const segs = [];
  for (const e of roads.edges) {
    if (!Array.isArray(e.points) || !inBox(e.points)) continue;
    const hw = roadHalfWidth(e), sw = sidewalkWidth(e);
    for (let i = 1; i < e.points.length; i++) segs.push({ a: e.points[i - 1], b: e.points[i], hw, sw });
  }
  const buildings = tiles.flatMap((t) => t.buildings).filter((b) => inBox(b.footprint));
  const groundAt = (x, z) => meshGroundHeight(world, x, z);
  const clear = (x, z) => {
    for (const s of segs) if (segDist(x, z, s.a, s.b) < s.hw + s.sw + 3) return false;
    for (const b of buildings) if (ringDist(b.footprint, x, z) < 6) return false;
    return Math.hypot(x - FORT[0], z - FORT[1]) > 110 && !inPostcardView(x, z);
  };
  const conifer = [], gum = [], scrub = [];
  let n = 0;
  for (let x = X0; x <= X1; x += 9) for (let z = Z0; z <= Z1; z += 9) {
    n++;
    const px = x + (rand(n, 1) - 0.5) * 7.5, pz = z + (rand(n, 2) - 0.5) * 7.5;
    if (!inside(CANOPY_OUTLINE, px, pz) || !clear(px, pz)) continue;
    const y = groundAt(px, pz);
    if (!(y > 6)) { if (y > 2.5 && rand(n, 7) < 0.5) scrub.push([r1(px), r1(y), r1(pz), r1(1.2 + 1.6 * rand(n, 3)), Math.round(rand(n, 4) * 1000)]); continue; }
    const grove = noise2(px / 85 + 4.3, pz / 85 + 1.9);
    if (grove < 0.3) continue; // lawns and clearings
    const h = rand(n, 5);
    if (h < 0.2) gum.push([r1(px), r1(y), r1(pz), r1(25 + 15 * rand(n, 3)), Math.round(rand(n, 4) * 1000)]);
    else conifer.push([r1(px), r1(y), r1(pz), r1((12 + 12 * rand(n, 3)) * (0.75 + 0.35 * grove)), Math.round(rand(n, 4) * 1000)]);
  }
  return {
    description: 'Canopy of the Presidio bluff above Fort Point: Monterey cypress (conifer), blue gum (gum), coyote brush on the shore face (scrub). Each [x, y, z, height m, seed]. Baked by waterfront/gg-air/make-presidio-canopy.mjs.',
    attribution: "Ground, roads and footprints: the game's SF world (public/tiles/sf). Extent from aerial photographs (work/gg-air/SOURCES.md).",
    region: REGION, gum, conifer, garden: [], scrub,
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const data = bakeCanopy();
  writeFileSync(new URL('./presidio-canopy.json', import.meta.url), JSON.stringify(data));
  console.log(`conifer ${data.conifer.length}, gum ${data.gum.length}, scrub ${data.scrub.length}`);
  const at = process.argv.indexOf('--debug');
  if (at > 0) { // plan view: trees green, gum yellow, scrub brown, 1 px = 2 m
    const [X0, Z0, X1, Z1] = REGION, W = (X1 - X0) / 2, H = (Z1 - Z0) / 2, px = new Uint8Array(W * H * 3).fill(40);
    const dot = (list, c) => { for (const [x, , z] of list) { const i = Math.floor((x - X0) / 2), j = Math.floor((z - Z0) / 2); if (i >= 0 && j >= 0 && i < W && j < H) px.set(c, (j * W + i) * 3); } };
    dot(data.conifer, [40, 160, 40]); dot(data.gum, [220, 220, 60]); dot(data.scrub, [150, 100, 50]);
    writeFileSync(process.argv[at + 1], Buffer.concat([Buffer.from(`P6 ${W} ${H} 255\n`), Buffer.from(px)]));
  }
}
