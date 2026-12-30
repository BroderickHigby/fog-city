// The ground beside the highway is cut and filled while the game runs, a tile at a time: quickly, and with the same numbers as the plain rule below.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { openColliderPack } from '../../src/sim/pack.ts';
import { latticeOf } from '../road-level/surface.mjs';
import { DECK, TUNNEL, gradeHighway, gradesTile, tilePieces } from './index.mjs';
import { BESIDE, CROSSED } from './lines.mjs';
import { COVER_M, DECK_M } from './plan.mjs';

const N = 201, M = 2.5, { tiles } = openColliderPack(new Uint8Array(readFileSync(new URL('../../public/tiles/sf/world.colliders.bin', import.meta.url))));
const toLine = (px, pz, dx, dz) => { const t = Math.max(0, Math.min(1, (px * dx + pz * dz) / (dx * dx + dz * dz || 1))); return Math.hypot(px - dx * t, pz - dz * t); };

/**
 * What the highway asks of the ground at (x, z): no higher than `hi`, no lower than `lo`, and over a tunnel's roof `roof`. The ground falls away from a road's edge
 * no steeper than .55 m a metre (.22 where a street crosses), and rises no steeper than .9; a tunnel keeps its cover; a street beside the highway keeps its ground.
 */
function plain(list, x, z) {
  let lo = -1e9, hi = 1e9, roof = -1e9;
  const street = BESIDE.some(([half, ...at]) => at.some(([bx, bz], i) => i && toLine(x - at[i - 1][0], z - at[i - 1][1], bx - at[i - 1][0], bz - at[i - 1][1]) < half + 2.6));
  const fill = CROSSED.some(([cx, cz, far]) => Math.hypot(x - cx, z - cz) < far) ? .22 : .55, f = Math.fround;
  for (const p of list) {
    const px = x - p.x, pz = z - p.z, s = px * p.dx + pz * p.dz, side = pz * p.dx - px * p.dz, past = Math.max(0, -s, s - p.l);
    if (past > 0 && (p.kind === TUNNEL && past > 1.5 || s < 0 && p.mouthA || s > p.l && p.mouthB)) continue;
    const out = Math.max(0, side < 0 ? -side - p.left - 1 : side - p.right - 1), r = past ? Math.hypot(out, past) : out;
    if (r > (p.kind === TUNNEL ? 40 : 32) || r >= 1.2 && street && p.kind !== TUNNEL) continue;
    const y = p.y + p.rise * Math.max(0, Math.min(p.l, s));
    if (p.kind === TUNNEL) { const top = y + COVER_M - .12 * Math.max(0, r - 1); lo = f(Math.max(lo, top)); if (r <= 1) roof = f(Math.max(roof, top)); }
    else if (p.kind === DECK) hi = f(Math.min(hi, y - DECK_M - 1 + .9 * r));
    else {
      if (!p.dip && !(street && (side < .5 - p.left || side > p.right - .5))) lo = f(Math.max(lo, y - fill * r));
      hi = f(Math.min(hi, y + .9 * Math.max(0, r - 1.6)));
    }
  }
  return (was) => Math.max(roof, Math.min(hi, Math.max(was, lo)));
}

test('the cuts and banks beside the highway are those of the plain rule, to the last bit', () => {
  const beside = tiles.filter((tile) => tile.ground && gradesTile(tile.tileId));
  assert.ok(beside.length > 10, `${beside.length} tiles`);
  let moved = 0;
  for (const { tileId, ground: { x0, z0 }, ground } of beside) {
    const was = latticeOf(ground, x0, z0), now = was.slice(), nodes = gradeHighway(tileId, now, x0, z0, N, M), list = tilePieces(tileId);
    for (let j = tileId.length % 11; j < was.length; j += 11) { // (one node in eleven: the plain rule is slow)
      const y = plain(list, x0 + j % N * M, z0 + Math.floor(j / N) * M)(was[j]), moves = Math.abs(y - was[j]) > .002;
      if (now[j] !== (moves ? y : was[j]) || nodes[j] !== Number(moves)) assert.fail(`${tileId}, node ${j}: ${now[j]} and ${y}, before ${was[j]}`);
      moved += moves;
    }
  }
  assert.ok(moved > 1500, `${moved} nodes moved`);
});
