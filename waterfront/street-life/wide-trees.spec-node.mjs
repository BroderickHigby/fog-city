// Tree rows on the wide streets of South of Market, South Beach and Mission Bay, planned over the shipped city.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { prepareWorld } from '../world.mjs';
import { createTreeClearance } from '../street-canopy/clearance.mjs';
import { districtLookup, medianEdges, planKerb, pointGrid } from './plan.mjs';

const read = (name) => readFileSync(new URL('../../public/tiles/sf/' + name, import.meta.url)), json = (name) => JSON.parse(read(name));
const { roads } = prepareWorld(read('world.colliders.bin'), json('roads.json'), json('boundary.json'));
const district = districtLookup(json('districts.json')), old = json('street-trees.json').trees.map((t) => [t[1], t[2]]);
const degree = new Map();
for (const e of roads.edges) for (const n of [e.a, e.b]) degree.set(n, (degree.get(n) ?? 0) + 1);
const BOX = [-900, 1300, 700, 3300];
const { trees } = planKerb(BOX, { roads, degree, ground: () => 0, trees: pointGrid(old), district, buildings: [] });
// (where one road's curb lies in the lanes of another there is no sidewalk)
const sidewalk = createTreeClearance(roads, undefined, () => 0);
const middles = medianEdges(roads);
const inside = ([x, z]) => x > BOX[0] && x < BOX[2] && z > BOX[1] && z < BOX[3];

test('half of the bare sidewalk of King, 3rd, 4th and Townsend Street gets a tree within 30 feet', () => {
  const before = pointGrid(old), after = pointGrid(trees.map((t) => [t[1], t[2]]));
  for (const name of ['King St', '3rd St', '4th St', 'Townsend St']) {
    let bare = 0, filled = 0;
    for (const e of roads.edges) if (e.name === name && e.kind !== 'freeway' && e.kind !== 'ramp') for (let i = 1; i < e.points.length; i++) {
      const [ax, az] = e.points[i - 1], [bx, bz] = e.points[i], l = Math.hypot(bx - ax, bz - az), tx = (bx - ax) / l, tz = (bz - az) / l;
      for (let s = 12; s < l - 12; s += 6) for (const dir of middles.has(e.id) ? [1] : [1, -1]) {
        const o = (e.widthM / 2 + 0.85) * dir, x = ax + tx * s - tz * o, z = az + tz * s + tx * o;
        if (!inside([x, z]) || before.near(x, z, 9.1) || !sidewalk(x, z, 7, 0, 0.45)) continue;
        bare++; if (after.near(x, z, 9.1)) filled++;
      }
    }
    assert.ok(bare > 40, name + ' ' + bare);
    assert.ok(filled / bare >= 0.5, `${name}: ${filled} of ${bare}`);
  }
});

test('the new trees keep 6 m from the old ones, and off the Embarcadero, Market Street and middle strips', () => {
  const before = pointGrid(old), byId = new Map(roads.edges.map((e) => [e.id, e]));
  assert.ok(trees.length > 300 && trees.length < 3000, String(trees.length));
  for (const [id, x, z] of trees) {
    assert.ok(!before.near(x, z, 6));
    const [, edge, dir] = id.split(':'), e = byId.get(edge);
    if (e.kind === 'arterial') { assert.ok(!['The Embarcadero', 'Market St'].includes(e.name)); assert.ok(dir === '1' || !middles.has(e.id), e.name + ' middle strip'); }
  }
});
