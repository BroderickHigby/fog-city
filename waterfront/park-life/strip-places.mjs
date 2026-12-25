// Finds strips of open sidewalk for people who do something there (place-town-acts.mjs, place-silly-acts.mjs, both
// offline): behind the walkers' lane, clear of buildings, street props, roads and other groups, and nearly level.
import fs from 'node:fs';
import { loadWorld } from '../world.mjs';
import { createNeighborhoodCurbs } from '../neighborhood-curbs.mjs';
import { sidewalkRuns } from '../street-furniture-plan.mjs';
import { solidAt } from '../promenade/places.mjs';
import { circleBlockedBand } from '../../src/sim/world.ts';
import { propsNear } from '../../src/sim/props.ts';
import { roadHalfWidth } from '../../src/render/roads.ts';

/** The lane that the walkers keep (m from the curb), and the steepest street (rise per m). */
const LANE = 2.25, STEEP = 0.065, CELL = 40;

/** The game's own world and streets, from the committed files. */
export async function gameStreets() {
  const tiles = new URL('../../public/tiles/sf/', import.meta.url), network = globalThis.fetch;
  globalThis.fetch = async (url) => new Response(fs.readFileSync(new URL(String(url).split('/').at(-1), tiles)));
  try {
    const game = await loadWorld();
    game.markings = await game.streetJson('street-markings.json');
    return { ...game, stream: createNeighborhoodCurbs(game.roads, game.world, { route: game.route, markings: game.markings }) };
  } finally { globalThis.fetch = network; }
}

/** `taken`: groups { x, z, radius } that stand already. */
export function stripFinder({ world, roads, stream }, taken) {
  const cells = new Map();
  for (const e of roads.edges) if (!e.tunnel) for (let i = 1; i < e.points.length; i++) {
    const [ax, az] = e.points[i - 1], [bx, bz] = e.points[i], line = [ax, az, bx, bz, roadHalfWidth(e)];
    for (let i = Math.floor((Math.min(ax, bx) - 15) / CELL); i <= Math.floor((Math.max(ax, bx) + 15) / CELL); i++)
      for (let j = Math.floor((Math.min(az, bz) - 15) / CELL); j <= Math.floor((Math.max(az, bz) + 15) / CELL); j++) { const key = i + ',' + j; cells.get(key)?.push(line) ?? cells.set(key, [line]); }
  }
  function roadGap(x, z) {
    let best = Infinity;
    for (const [ax, az, bx, bz, half] of cells.get(Math.floor(x / CELL) + ',' + Math.floor(z / CELL)) ?? []) {
      const dx = bx - ax, dz = bz - az, k = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
      best = Math.min(best, Math.hypot(ax + dx * k - x, az + dz * k - z) - half);
    }
    return best;
  }
  /** Free for a strip { half, deep } in the middle of the curb from p to q, `u` metres behind it? `out` are the new groups, `apart` metres from each other. */
  function open(p, q, u, size, out, apart) {
    const len = Math.hypot(q.x - p.x, q.z - p.z), tx = (q.x - p.x) / len, tz = (q.z - p.z) / len, y = (p.y + q.y) / 2;
    if (Math.abs(q.y - p.y) / len > STEEP) return null;
    const x = (p.x + q.x) / 2 + p.nx * u, z = (p.z + q.z) / 2 + p.nz * u, steps = Math.max(2, Math.ceil(size.half / 1.35));
    if (taken.some((g) => Math.hypot(g.x - x, g.z - z) < g.radius + size.half + 5.3) || out.some((g) => Math.hypot(g.x - x, g.z - z) < apart)) return null;
    for (let i = -steps; i <= steps; i++) for (const b of [-1, 0, 1]) {
      const a = i / steps, px = x + tx * a * size.half + p.nx * b * size.deep, pz = z + tz * a * size.half + p.nz * b * size.deep;
      if (solidAt(world, px, pz, 0.3) || circleBlockedBand(world, px, pz, 0.3, y + 0.15, y + 1.9) || roadGap(px, pz) < 0.6) return null;
      if (propsNear(world, px, pz, 2).some((o) => Math.hypot(o.x - px, o.z - pz) < o.r + 0.4)) return null;
    }
    return { x, z, heading: Math.atan2(-p.nx, p.nz) };
  }
  return {
    /** The first free strip behind a piece of curb, from the walkers' lane to 2 m farther back. */
    behind(seg, size, out, apart = 40) {
      for (let u = LANE + size.deep; u < LANE + size.deep + 2; u += 0.35) { const at = open(seg.a, seg.b, u, size, out, apart); if (at) return at; }
      return null;
    },
    /** Every piece of curb of these streets: visit(street name, segment). */
    along(edges, visit) {
      const nameOf = new Map(edges.map((e) => [e.id, e.name])), chunks = new Set();
      for (const e of edges) for (let i = 1; i < e.points.length; i++) {
        const [ax, az] = e.points[i - 1], [bx, bz] = e.points[i], n = Math.ceil(Math.hypot(bx - ax, bz - az) / 16);
        for (let k = 0; k <= n; k++) for (const dx of [-14, 14]) for (const dz of [-14, 14]) chunks.add(Math.floor((ax + (bx - ax) * k / n + dx) / 64) + ',' + Math.floor((az + (bz - az) * k / n + dz) / 64));
      }
      for (const key of [...chunks].sort()) for (const run of sidewalkRuns(stream.inspectChunk(...key.split(',').map(Number)).segments)) {
        if (nameOf.has(run.edge)) for (const { seg } of run.parts) visit(nameOf.get(run.edge), seg);
      }
    },
  };
}
