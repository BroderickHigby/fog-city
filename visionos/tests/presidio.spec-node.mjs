// The Presidio's Lombard Gate site on the park ride (waterfront/presidio-frontages/site.mjs), as the drive meets it.
//
// main.js makes the site once on the whole city (`const presidio = createPresidioSite({ world, roads, routeCurbs });`);
// its kerbs, curb-cut ramps, planters and store deck come first in the tyres' kerb contact (`const curb =
// presidio.contact(x, z) || pavement.contact(x, z);`) and its welcome sign, deck edge, lot bollards and campus walls
// follow the places' things in nearbyObjects (`...street.nearby(point), ...presidio.nearby(point),`). The core makes the
// same site with the game's own module over the slice's streets, ground and route kerbs; this holds it to the one the
// game makes on the whole city at every point the drive can reach (the drift guard pins the lines above; decks.spec-node.mjs
// puts the contact into the whole tyre height).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createDriveCore } from '../core/drive-core.mjs';
import { waterfrontCurbs } from '../../waterfront/world.mjs';
import { createPresidioSite } from '../../waterfront/presidio-frontages/site.mjs';
import { sliceText, city } from './traffic-city.mjs';

const OUT_M = 112;

test('the Presidio site the drive meets is the one main.js makes on the whole city: its kerbs at every metre, its things every 4 m, along every way', { timeout: 900_000 }, async () => {
  const { world, roads, route } = await city;
  const { routeCurbs } = waterfrontCurbs(route, roads, world, route);
  const game = createPresidioSite({ world, roads, routeCurbs });
  const core = createDriveCore(sliceText, { traffic: false });
  const mine = core.presidio;
  assert.ok(mine, 'the drive has the site');
  assert.deepEqual(mine.info(), game.info(), 'the same stalls, things and curb cuts');
  assert.deepEqual(mine.obstacles, game.obstacles);
  let points = 0, raised = 0, asked = 0, things = 0;
  const near = new Set();
  for (const way of core.ways) for (let s = way.from; s <= way.to; s += 2) {
    const p = way.route.at(s, 0), a = way.route.at(Math.min(s + 1, way.to), 0);
    const heading = Math.atan2(a.x - p.x, -(a.z - p.z));
    for (let u = -OUT_M; u <= OUT_M; u += 1) {
      const x = p.x + Math.cos(heading) * u, z = p.z + Math.sin(heading) * u;
      points++;
      const theirs = game.contact(x, z), ours = mine.contact(x, z);
      if (ours !== theirs) assert.fail(`${way.id}: the site's contact at route metre ${s}, ${u} m off the line: ${ours}, the game's ${theirs}`);
      if (theirs) raised++;
      if (u % 4) continue;
      asked++;
      const g = game.nearby({ x, z }), m = mine.nearby({ x, z });
      if (JSON.stringify(m) !== JSON.stringify(g)) assert.fail(`${way.id}: the site's things near route metre ${s}, ${u} m off the line`);
      things += g.length;
      for (const o of g) near.add(`${o.x},${o.z}`);
    }
  }
  console.log(`# the Presidio site: ${points} points, raised at ${raised}; its things asked at ${asked}, ${near.size} of them within the drive's reach`);
  assert.ok(points > 1e6 && raised > 100 && near.size > 150, `${points} ${raised} ${near.size}`);
});

test('the site\'s raised parts come before the route\'s kerbs under the tyres (main.js curbs.contact)', () => {
  const core = createDriveCore(sliceText, { traffic: false });
  const site = core.presidio;
  // (the highest of the site's raised parts by the store and the lot, found every quarter metre)
  let x = 0, z = 0, top = 0;
  for (let i = -5000; i <= -4750; i += 0.25) for (let j = -1110; j <= -990; j += 0.25) if (site.contact(i, j) > top) { top = site.contact(i, j); x = i; z = j; }
  assert.ok(top > 0.1, `the site's top stands ${top} m over the road`);
  assert.equal(core.kerbContact(x, z), site.contact(x, z), 'the tyres meet the site\'s slab (main.js curbs.contact)');
  assert.equal(core.tireHeight(x, z), site.contact(x, z));
});
