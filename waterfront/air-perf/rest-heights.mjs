// The ground heights of the city are lists in the page only while somebody asks for them (src/sim/pack.ts restGrounds,
// road-level/index.mjs restLevels): the start asks for every tile, a drive for the few round the car. Every BEAT_MS a few lists
// are looked through, and what nobody asked for goes; the next question makes a list again (.03 ms, a level tile 3 ms on a slow
// computer), so the level tiles wait longer. The tiles round the player are asked for at each beat: they stay, and the next level
// street is laid before the car is on it. window.__airPerf.info().heights has the counts. Off with ?heightRest=0.
import { restGrounds } from '../../src/sim/pack.ts';
import { restLevels, stats } from '../road-level/index.mjs';

export const BEAT_MS = 2500, LISTS_A_BEAT = 60, LEVEL_BEATS = 6, ROUND_M = 600;

/** The grounds that begin within r m of a point, the nearest first. */
function groundsRound(tiles, { x, z }, r) {
  const found = [];
  for (const { ground: g } of tiles) {
    const far = g ? Math.hypot(Math.max(g.x0 - x, 0, x - g.x0 - (g.nx - 1) * g.cellSizeM), Math.max(g.z0 - z, 0, z - g.z0 - (g.nz - 1) * g.cellSizeM)) : Infinity;
    if (far < r) found.push([far, g]);
  }
  return found.sort((a, b) => a[0] - b[0]).map(([, g]) => g);
}

/**
 * `ready()`: false while the city is still being put together, which asks for the same tiles in one pass after another. `tiles`: the city's,
 * and `at()`: where the player is ({ x, z }).
 */
export function createHeightRest({ tiles = [], at = () => null, ready = () => true, every = setInterval, now = () => performance.now(), off = false } = {}) {
  const count = { beats: 0, let: 0, levels: 0, ms: 0, mostMs: 0 };
  function beat() {
    if (!ready()) return;
    const t = now(), here = at(), { laid } = stats;
    if (here) for (const ground of groundsRound(tiles, here, ROUND_M)) if (stats.laid === laid) void ground.heights; // (one level tile a beat)
    count.let += restGrounds(LISTS_A_BEAT);
    if (++count.beats % LEVEL_BEATS === 0) count.levels += restLevels();
    const ms = now() - t;
    count.ms += ms;
    count.mostMs = Math.max(count.mostMs, ms);
  }
  if (!off) every(beat, BEAT_MS);
  return { beat, info: () => ({ ...count, laid: stats.laid, laidMs: stats.ms }) };
}
