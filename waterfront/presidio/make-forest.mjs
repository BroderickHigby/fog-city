// Bakes forest.json: the planted forest of the Presidio, [x, z, species index, height m] per tree
// (species as in ../ggp-ground/tree-plan.mjs SPECIES).
//
//   node waterfront/presidio/make-forest.mjs
//
// The Army planted the ridges and slopes from the 1880s with blue gum eucalyptus, Monterey cypress and
// Monterey pine, in blocks of one kind. No tree-by-tree record of it is used here: the outline is the
// district polygon of districts.json, and the open grounds below (parade grounds, cemetery, fairways, Crissy Field, the
// west bluffs) are drawn by hand from the game's own roads and terrain. So it is a plausible forest in
// the right places, not a survey. Trunks keep off roads, paths, buildings and the trees already on the map.
import { readFileSync, writeFileSync } from 'node:fs';
import { loadWorld } from '../world.mjs';
import { meshGroundHeight } from '../../src/sim/world.ts';
import { roadHalfWidth } from '../../src/render/roads.ts';
import { hash } from '../ggp-ground/tree-plan.mjs';

const STEP = 17, JITTER = 6;
/** Open or thinly planted ground: [part of the forest's density kept, ring]. */
const OPEN = [
  // Crissy Field and the shore, below the bluff and Doyle Drive
  [0, [[-6760, -1500], [-6640, -1130], [-6520, -930], [-6400, -850], [-6000, -790], [-5800, -760], [-5300, -870], [-5000, -790], [-4760, -640], [-4700, -1700], [-6700, -1700]]],
  // Fort Point and the toll plaza
  [0.1, [[-7440, -1750], [-7250, -1750], [-7200, -1330], [-7090, -1240], [-7180, -1150], [-7440, -1200]]],
  // the west bluffs: coastal scrub
  [0, [[-7900, -1800], [-7430, -1700], [-7430, -1000], [-7480, -700], [-7560, -350], [-7650, 1000], [-7900, 1000]]],
  // Fort Winfield Scott's parade ground
  [0, [[-7215, -890], [-7050, -880], [-7020, -760], [-7040, -560], [-7200, -540]]],
  // Main Post
  [0.12, [[-5960, -700], [-5700, -790], [-5330, -790], [-5330, -400], [-5560, -170], [-5800, -260], [-5950, -480]]],
  // San Francisco National Cemetery
  [0.06, [[-6215, -690], [-5990, -590], [-6300, -240], [-6440, -350], [-6440, -420]]],
  // Letterman
  [0.15, [[-5290, -790], [-4760, -720], [-4720, -330], [-5180, -430], [-5290, -500]]],
  // the golf course: fairways between tree lines
  [0.34, [[-6660, 230], [-6500, 120], [-6200, 170], [-5960, 260], [-5760, 370], [-5760, 580], [-6200, 690], [-6560, 800], [-6640, 640]]],
  // homes above Baker Beach
  [0.2, [[-7700, 120], [-7320, 120], [-7270, 560], [-7330, 860], [-7800, 860]]],
];

/**
 * Views the trees leave open: from this stretch of Lincoln Boulevard the drive looks at both towers of the Golden Gate
 * Bridge. No tree stands in front of a tower, from its deck (67 m) up, for a driver anywhere on the stretch.
 */
const TOWERS = [[-7415, -2049], [-7540, -3323]], DECK_Y = 67, TOWER_HALF_M = 20;
const VIEW_ROAD = { name: 'Lincoln Blvd', x: [-6740, -6540], z: [-960, -820] };

const inside = (ring, x, z) => {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i], b = ring[j];
    if ((a[1] > z) !== (b[1] > z) && x < (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]) + a[0]) hit = !hit;
  }
  return hit;
};
const lineDistance = (points, x, z, closed) => {
  let best = Infinity;
  for (let i = closed ? 0 : 1, j = closed ? points.length - 1 : 0; i < points.length; j = i++) {
    const [ax, az] = points[j], [bx, bz] = points[i], dx = bx - ax, dz = bz - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
  }
  return best;
};
/** Smooth noise, 0 to 1, over cells of `size` metres. */
const noise = (x, z, size, salt) => {
  const u = x / size, v = z / size, i = Math.floor(u), j = Math.floor(v), s = (t) => t * t * (3 - 2 * t), a = s(u - i), b = s(v - j);
  const at = (p, q) => hash(p * 7919 + q * 104729, salt);
  return (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b;
};

/** Eyes every 10 m or so along the view stretch, and whether a tree hides a tower from one of them. */
export function viewEyes(roads, ground) {
  const eyes = [], { name, x: [x0, x1], z: [z0, z1] } = VIEW_ROAD;
  for (const e of roads) if (e.name === name) for (let i = 1; i < e.points.length; i++) {
    const [ax, az] = e.points[i - 1], [bx, bz] = e.points[i], n = Math.ceil(Math.hypot(bx - ax, bz - az) / 10);
    for (let k = 0; k < n; k++) { const x = ax + (bx - ax) * k / n, z = az + (bz - az) * k / n; if (x > x0 && x < x1 && z > z0 && z < z1) eyes.push([x, ground(x, z) + 2.5, z]); }
  }
  return eyes;
}
export const hidesTower = (eyes, x, z, top, crown) => eyes.some(([ex, ey, ez]) => TOWERS.some(([tx, tz]) => {
  const dx = tx - ex, dz = tz - ez, L = Math.hypot(dx, dz), along = ((x - ex) * dx + (z - ez) * dz) / L;
  if (along <= 0 || along >= L) return false;
  const off = Math.abs((x - ex) * dz - (z - ez) * dx) / L;
  return off < crown + TOWER_HALF_M * along / L && top > ey + (DECK_Y - ey) * along / L;
}));

export function growForest({ outline, ground, roads, buildings, trees, clearTreeSite }) {
  const eyes = viewEyes(roads, ground);
  const CELL = 40, grid = new Map(), key = (x, z) => Math.floor(x / CELL) + ',' + Math.floor(z / CELL);
  const put = (item, points, pad) => {
    const xs = points.map((p) => p[0]), zs = points.map((p) => p[1]);
    for (let i = Math.floor((Math.min(...xs) - pad) / CELL); i <= Math.floor((Math.max(...xs) + pad) / CELL); i++)
      for (let j = Math.floor((Math.min(...zs) - pad) / CELL); j <= Math.floor((Math.max(...zs) + pad) / CELL); j++) { const k = i + ',' + j; if (!grid.has(k)) grid.set(k, []); grid.get(k).push(item); }
  };
  for (const e of roads) for (let i = 1; i < e.points.length; i++) { const seg = [e.points[i - 1], e.points[i]], reach = e.pedestrian ? 3 : roadHalfWidth(e) + 5; put({ seg, reach }, seg, reach); }
  for (const b of buildings) put({ ring: b.footprint, reach: 6 }, b.footprint, 6);
  for (const t of trees) put({ at: [t[1], t[2]], reach: 8 }, [[t[1], t[2]]], 8);
  const free = (x, z) => !(grid.get(key(x, z)) ?? []).some((o) => o.at ? Math.hypot(x - o.at[0], z - o.at[1]) < o.reach
    : o.seg ? lineDistance(o.seg, x, z, false) < o.reach : inside(o.ring, x, z) || lineDistance(o.ring, x, z, true) < o.reach);
  const xs = outline.map((p) => p[0]), zs = outline.map((p) => p[1]), out = [];
  for (let j = Math.floor(Math.min(...zs) / STEP); j <= Math.max(...zs) / STEP; j++) for (let i = Math.floor(Math.min(...xs) / STEP); i <= Math.max(...xs) / STEP; i++) {
    const id = i * 4099 + j;
    const x = Math.round((i + 0.5) * STEP + (hash(id, 1) - 0.5) * 2 * JITTER), z = Math.round((j + 0.5) * STEP + (hash(id, 2) - 0.5) * 2 * JITTER);
    if (!inside(outline, x, z)) continue;
    let density = 0.86;
    for (const [keep, ring] of OPEN) if (inside(ring, x, z)) density = Math.min(density, 0.86 * keep);
    if (density === 0) continue;
    // Groves and clearings: thin ground gathers its trees into rows and clumps.
    density *= Math.max(0, Math.min(1.35, 0.1 + 1.9 * noise(x, z, 95, 11)));
    if (hash(id, 3) > density || ground(x, z) < 6 || !free(x, z)) continue;
    // Blocks of one kind, with a few strangers.
    const block = 0.86 * noise(x, z, 170, 12) + 0.14 * hash(id, 4);
    const species = hash(id, 5) < 0.05 ? 3 : block < 0.43 ? 0 : block < 0.6 ? 1 : 2;
    const [low, high] = [[24, 38], [14, 24], [16, 28], [10, 16]][species];
    const height = Math.round(low + (high - low) * (0.6 * noise(x, z, 130, 13) + 0.4 * hash(id, 6)));
    if (hidesTower(eyes, x, z, ground(x, z) + height, height * 0.3)) continue;
    if (clearTreeSite(x, z, height, 0, 2)) out.push([x, z, species, height]);
  }
  return out;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const root = new URL('../../public/', import.meta.url);
  const W = await loadWorld(async (u) => new Response(readFileSync(new URL('tiles/' + String(u).split('tiles/')[1].split('?')[0], root))));
  const outline = W.districts.districts.find((d) => d.name === 'Presidio').polygons[0][0], near = ([x, z]) => x > -8200 && x < -4300 && z > -2000 && z < 1500;
  const forest = growForest({
    outline, ground: (x, z) => meshGroundHeight(W.world, x, z), clearTreeSite: W.clearTreeSite,
    roads: (await W.streetJson('roads.json')).edges.filter((e) => !e.tunnel && e.points?.some(near)),
    buildings: [...W.world.tiles.values()].flatMap((t) => t.buildings).filter((b) => near(b.footprint[0])),
    trees: (await W.streetJson('street-trees.json')).trees.filter((t) => near([t[1], t[2]])),
  });
  writeFileSync(new URL('forest.json', import.meta.url), JSON.stringify(forest.map((row) => row.join(',')).join(' ')) + '\n');
  console.log(forest.length, 'trees', [0, 1, 2, 3].map((s) => forest.filter((t) => t[2] === s).length));
}
