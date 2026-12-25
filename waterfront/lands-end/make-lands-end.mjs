// Bakes data.mjs (the trees) and scrub.bin (the bushes): node waterfront/lands-end/make-lands-end.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { loadWorld } from '../world.mjs';
import { meshGroundHeight, circleBlocked, groundWater } from '../../src/sim/world.ts';
import { roadHalfWidth } from '../../src/render/roads.ts';
import { hash } from '../wild-hill/rules.mjs';
import { groundNoise } from '../landscape/park-noise.mjs';
import { bushOf } from '../golden-gate-park/undergrowth.mjs';
import { FRAME, SCRUB_FRAME, OUTLINE, GOLF, MUSEUM, density, inside, treeOf, treesOf } from './plan.mjs';

const root = new URL('../../public/', import.meta.url);
const W = await loadWorld(async (u) => new Response(readFileSync(new URL('tiles/' + String(u).split('tiles/')[1].split('?')[0], root))));
const ground = (x, z) => meshGroundHeight(W.world, x, z), near = ([x, z]) => x > -10700 && x < -8600 && z > 600 && z < 1800;
const roads = (await W.streetJson('roads.json')).edges.filter((e) => e.points?.some(near));
const street = (x, z) => { let best = Infinity; for (const e of roads) for (let i = 1; i < e.points.length; i++) { const [ax, az] = e.points[i - 1], dx = e.points[i][0] - ax, dz = e.points[i][1] - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1))); best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t) - roadHalfWidth(e)); } return best; };
const standing = (await W.streetJson('street-trees.json')).trees.filter((t) => near([t[1], t[2]]) && !(t[0] >= 850000000 && t[0] < 850100000));
const dry = (x, z, r, low) => [0, 1, 2, 3].every((q) => { const px = x + Math.cos(q * 1.571) * r, pz = z + Math.sin(q * 1.571) * r; return !groundWater(W.world, px, pz) && ground(px, pz) > low; });
const put = (bits, n) => { bits[n >> 3] |= 1 << (n & 7); };

const trees = new Uint8Array(Math.ceil(FRAME.columns * FRAME.rows / 8));
for (let k = 0; k < FRAME.rows; k++) for (let i = 0; i < FRAME.columns; i++) {
  const t = treeOf(i, k), y = ground(t.x, t.z);
  if (hash(i, k, 107) >= density(t.x, t.z, y) || !dry(t.x, t.z, 6, 12) || street(t.x, t.z) < 5.5 || circleBlocked(W.world, t.x, t.z, 5)) continue;
  if (standing.some((s) => Math.hypot(s[1] - t.x, s[2] - t.z) < 7) || !W.clearTreeSite(t.x, t.z, t.height, 0, 1.2)) continue;
  put(trees, k * FRAME.columns + i);
}
const list = treesOf(trees), cells = new Map();
for (const t of list) { const k = Math.floor(t.x / 20) + ',' + Math.floor(t.z / 20); (cells.get(k) ?? cells.set(k, []).get(k)).push(t); }
const woods = (x, z) => { let n = 0; const c = Math.floor(x / 20), r = Math.floor(z / 20); for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const t of cells.get((c + a) + ',' + (r + b)) ?? []) { const d = Math.hypot(t.x - x, t.z - z); if (d < 1.6) return -1; if (d < 16) n++; } return n; };
const scrub = new Uint8Array(Math.ceil(SCRUB_FRAME.columns * SCRUB_FRAME.rows / 8));
let bushes = 0;
for (let k = 0; k < SCRUB_FRAME.rows; k++) for (let i = 0; i < SCRUB_FRAME.columns; i++) {
  const b = bushOf(i, k, SCRUB_FRAME);
  if (!inside(OUTLINE, b.x, b.z) || Math.hypot(b.x - MUSEUM.x, b.z - MUSEUM.z) < MUSEUM.r) continue;
  const n = woods(b.x, b.z), drift = groundNoise(i * 0.12 + 3, k * 0.12 + 29);
  // Scrub covers the coast side, also between the trees; on the golf course it stays inside the rows.
  const want = n < 0 ? 0 : inside(GOLF, b.x, b.z) ? (n > 1 ? 0.3 : 0) : Math.max(0, Math.min(0.4, (drift - 0.36) * 3));
  if (hash(i, k, 78) >= want || !dry(b.x, b.z, b.wide, 8) || street(b.x, b.z) < b.wide + 3.6 || circleBlocked(W.world, b.x, b.z, b.wide + 1)) continue;
  put(scrub, k * SCRUB_FRAME.columns + i); bushes++;
}
writeFileSync(new URL('./data.mjs', import.meta.url), `// Made by make-lands-end.mjs: one bit a square of plan.mjs, base64.\nexport default '${Buffer.from(trees).toString('base64')}';\n`);
writeFileSync(new URL('./scrub.bin', import.meta.url), scrub);
console.log(list.length, 'trees', bushes, 'bushes', scrub.length, 'bytes');
