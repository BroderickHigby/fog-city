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
// A point is dropped on or beside a road (half width + sidewalk + 3 m), within 11 m of the Welcome Center's path to the
// bridge, within 6 m of a building,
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
/** The path from the Golden Gate Bridge Welcome Center up to the bridge's west sidewalk (the Hawk Hill ride,
 * hawk-hill/route.json from OpenStreetMap, every 10 m): kept clear 11 m each side, so no crown hangs over it and the
 * chase camera behind a rider never sits inside one (MacBook test 2026-12-30, the screen filled with leaves at 330 m). */
export const WELCOME_PATH = Object.freeze([
  [-7195.8, -1358.0], [-7188.2, -1352.0], [-7182.2, -1345.5], [-7177.4, -1337.9], [-7175.2, -1330.9], [-7172.2, -1328.5], [-7167.6, -1329.2], [-7169.4, -1325.4], [-7176.3, -1319.1], [-7183.9, -1312.6], [-7191.5, -1306.1], [-7199.0, -1299.5], [-7206.6, -1292.9], [-7214.1, -1286.3], [-7221.5, -1279.6], [-7228.8, -1272.8], [-7236.3, -1266.8], [-7244.8, -1264.8], [-7252.6, -1268.7], [-7259.3, -1275.8], [-7265.8, -1283.5], [-7272.2, -1291.1], [-7278.4, -1298.9], [-7284.0, -1307.1], [-7288.8, -1315.4], [-7289.2, -1323.5], [-7284.5, -1331.0], [-7282.4, -1339.2], [-7285.2, -1348.2], [-7289.3, -1357.3], [-7293.8, -1366.2], [-7298.7, -1374.9], [-7303.6, -1383.6], [-7308.8, -1392.1], [-7314.1, -1400.6], [-7319.4, -1409.1], [-7324.7, -1417.6], [-7330.0, -1426.1], [-7335.3, -1434.6], [-7340.4, -1443.1], [-7345.4, -1451.8], [-7350.1, -1460.7], [-7354.4, -1469.7], [-7358.5, -1478.8], [-7362.3, -1488.0], [-7365.8, -1497.4], [-7369.1, -1506.8], [-7372.0, -1516.4], [-7374.4, -1526.1], [-7376.1, -1535.9], [-7377.2, -1545.8], [-7378.2, -1555.8], [-7379.1, -1565.8], [-7380.1, -1575.7], [-7381.1, -1585.7], [-7382.1, -1595.6], [-7383.0, -1605.6], [-7384.0, -1615.5], [-7385.0, -1625.5], [-7386.0, -1635.4], [-7386.9, -1645.4], [-7387.9, -1655.3], [-7388.9, -1665.3], [-7389.9, -1675.2], [-7390.9, -1685.2], [-7391.8, -1695.1], [-7392.8, -1705.1], [-7393.8, -1715.0],
]);
const PATH_CLEAR = 11;
/** The Welcome Center's plaza (hawk-hill/welcome.json, OpenStreetMap): the Round House and its paved apron, and the
 * paved circle of Joseph Strauss's statue, kept clear as the real plaza is (Commons photos 2013, 2019; coordinator's
 * review 2026-12-30: the statue stood in a thicket). [x, z, clear m]. */
export const WELCOME_PLAZA = Object.freeze([[-7219.7, -1363.4, 17], [-7196.2, -1384.3, 10]]);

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
    for (let i = 1; i < WELCOME_PATH.length; i++) if (segDist(x, z, WELCOME_PATH[i - 1], WELCOME_PATH[i]) < PATH_CLEAR) return false;
    for (const [px, pz, r] of WELCOME_PLAZA) if (Math.hypot(x - px, z - pz) < r) return false;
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
