// A lawn beside a street that is laid level on a hillside (McDowell Avenue at Fort Mason, issue 828) ends at the street's edge.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadRaceCity } from '../race/field-table.mjs';
import { PATCH_LIFT, patchLattice } from './patch.mjs';
import coastal from './surfaces.json' with { type: 'json' };
import meadow from './fort-mason/surfaces.json' with { type: 'json' };
import upper from './fort-mason/upper-surfaces.json' with { type: 'json' };

// (the whole sheet, also where the photograph's outline leaves it clear)
test('no lawn of the game stands over a road beside it', async () => {
  const city = await loadRaceCity(), faults = [];
  let asked = 0;
  for (const spec of [coastal, meadow, upper].flat()) {
    const [x0, z0, x1, z1] = spec.bounds, { top } = patchLattice(spec.bounds, city.ground);
    let most = [0];
    for (const e of city.roads.edges) for (let i = 1; i < e.points.length; i++) {
      const [ax, az] = e.points[i - 1], dx = e.points[i][0] - ax, dz = e.points[i][1] - az, long = Math.hypot(dx, dz);
      if (e.kind === 'freeway' || e.kind === 'ramp') continue;
      for (let s = 0; s < long; s += 2) for (const d of [-.9, -.5, 0, .5, .9]) {
        const x = ax + dx * s / long - dz / long * d * e.widthM / 2, z = az + dz * s / long + dx / long * d * e.widthM / 2;
        if (x < x0 || x > x1 || z < z0 || z > z1) continue;
        asked++;
        const m = top(x, z) - PATCH_LIFT - city.ground(x, z);
        if (m > most[0]) most = [m, e.name, Math.round(x), Math.round(z)];
      }
    }
    if (most[0] > .1) faults.push([spec.id, ...most]);
  }
  assert.ok(asked > 1000, `${asked} points on roads`);
  assert.deepEqual(faults, []);
});
