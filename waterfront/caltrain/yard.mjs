// The Caltrain terminal at 4th and King: twelve station tracks ending at buffer stops by the
// 4th St head house, six island platforms, and the yard and main line running south-west to
// 7th St and 16th St (yard.json, scripts/data/caltrain-yard-osm.mjs, © OpenStreetMap
// contributors, ODbL). The tracks lie flush with the ground; the platforms are low colliders.
import { housesIn, tileWithMore } from '../../src/sim/pack.ts';
import yard from './yard.json' with { type: 'json' };

export const caltrainTracks = yard.tracks;
export const caltrainPlatforms = yard.platforms;
export const caltrainBuffers = yard.buffers;
/** Platform top over the rail head (Caltrain's 4th and King platforms are low, about 0.5 m). */
export const PLATFORM_RISE = .55;
export const GAUGE = 1.435;

/** The pieces of a track's centreline at most `step` metres long: [x, z, heading, length]. */
export function trackPieces(points, step = 6) {
  const out = [];
  for (let i = 1; i < points.length; i++) {
    const [ax, az] = points[i - 1], [bx, bz] = points[i], length = Math.hypot(bx - ax, bz - az);
    if (length < 1e-3) continue;
    const n = Math.max(1, Math.ceil(length / step));
    for (let k = 0; k < n; k++) out.push([ax + (bx - ax) * k / n, az + (bz - az) * k / n, ax + (bx - ax) * (k + 1) / n, az + (bz - az) * (k + 1) / n]);
  }
  return out;
}

const tileOf = ([x, z]) => 't' + Math.floor(x / 500) + '_' + Math.floor(z / 500);
const centre = ring => ring.reduce(([sx, sz], [x, z]) => [sx + x / ring.length, sz + z / ring.length], [0, 0]);
const platformIds = new Set(caltrainPlatforms.map(p => 'caltrain-platform-' + p.ref));
/** The platforms as colliders in the tiles that hold their middles, on the tile's ground. (The tile's own houses stay packed: src/sim/pack.ts) */
export function addCaltrainTile(tile, heightAt) {
  const mine = caltrainPlatforms.filter(p => tileOf(centre(p.ring)) === tile.tileId);
  if (!mine.length || housesIn(tile, platformIds).length) return tile;
  return tileWithMore(tile, mine.map(p => {
    const ground = Math.max(...p.ring.map(([x, z]) => heightAt(tile, x, z)));
    return { id: 'caltrain-platform-' + p.ref, footprint: p.ring, baseY: ground - .6, underY: ground - .6, topY: ground + PLATFORM_RISE };
  }));
}
