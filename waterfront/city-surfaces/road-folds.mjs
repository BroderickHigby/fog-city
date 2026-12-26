// node waterfront/city-surfaces/road-folds.mjs [--write]
// Finds streets whose ground folds across the lanes, as no real street does: the hill beside the
// street carried over the pavement by the 10 m survey (road-bench.mjs). Prints them, worst first.
// --write renews road-folds.json, the list of streets still to repair, which the test only lets shrink.
import fs from 'node:fs';
import { makePath, pathPoint } from '../../src/sim/roads.ts';

/** Fall from curb to curb, and between two points a sixth of the half-width apart, in metres per metre. */
export const LIMIT = Object.freeze({ across: .25, local: .35 });
const STEP = 4, CORNER = 20; // (near a corner the lanes take the cross street's own hill)

/** Metres of folded street per street id: {id, name, metres, worst, x, z}, worst first. */
export function findFolds(roads, ground) {
  const found = [];
  for (const e of roads.edges) {
    if (e.pedestrian || e.tunnel || e.bridge || e.gradeSeparated || e.kind === 'freeway' || e.kind === 'ramp' || /steps|stair|tunl/i.test(e.name ?? '')) continue;
    const path = makePath(e.points.map(p => p[0]), e.points.map(p => p[1])), half = e.widthM / 2 - .3, d = half / 6;
    let metres = 0, worst = 0, at = null;
    for (let s = CORNER; s <= path.len - CORNER; s += STEP) {
      const p = pathPoint(path, s), a = pathPoint(path, s - 1), b = pathPoint(path, s + 1);
      const l = Math.hypot(b.x - a.x, b.z - a.z) || 1, nx = -(b.z - a.z) / l, nz = (b.x - a.x) / l;
      let first = 0, last = 0, local = 0;
      for (let i = -6; i <= 6; i++) {
        const h = ground(p.x + nx * d * i, p.z + nz * d * i);
        if (i === -6) first = h; else local = Math.max(local, Math.abs(h - last) / d);
        last = h;
      }
      const across = Math.abs(last - first) / (2 * half);
      if (across <= LIMIT.across && local <= LIMIT.local) continue;
      metres += STEP;
      if (local > worst) { worst = local; at = p; }
    }
    if (metres) found.push({ id: e.id, name: e.name, metres, worst: +worst.toFixed(2), x: Math.round(at.x), z: Math.round(at.z) });
  }
  return found.sort((a, b) => b.metres * b.worst - a.metres * a.worst);
}

if (process.argv[1] && import.meta.url === new URL(process.argv[1], 'file://').href) {
  const { loadRaceCity } = await import('../race/field-table.mjs');
  const { roads, ground } = await loadRaceCity(), folds = findFolds(roads, ground);
  for (const f of folds.slice(0, 40)) console.log(`${f.metres} m at up to ${Math.round(f.worst * 100)}%  ${f.name} ${f.id}  (${f.x}, ${f.z})`);
  console.log(folds.length, 'streets,', folds.reduce((s, f) => s + f.metres, 0), 'm');
  if (process.argv.includes('--write')) {
    const list = Object.fromEntries(folds.map(f => [f.id, f.metres]).sort(([a], [b]) => a < b ? -1 : 1));
    fs.writeFileSync(new URL('./road-folds.json', import.meta.url), JSON.stringify(list).replaceAll(',', ',\n') + '\n');
  }
}
