// Site data for assets/blender/models/oracle_park.py, read from the code-built ballpark
// (waterfront/ballpark): the field level, the outline, the bowl stations, the towers, the scoreboard,
// the fan lot, the plaza palms and the ground at the places the model stands on. Run it after a
// change to waterfront/ballpark/plan.mjs, shell.mjs, site.mjs or fan-lot.mjs:
//   LC_ALL=C node assets/blender/tools/oracle_park_site.mjs      (writes assets/blender/data/oracle-park-site.json)
import { readFileSync, writeFileSync } from 'node:fs';
import { decodeColliderPack } from '../../../src/sim/pack.ts';
import { buildWorld, meshGroundHeight } from '../../../src/sim/world.ts';
import { replaceLandmarkWorld } from '../../../src/io/landmark-world.ts';
import * as plan from '../../../waterfront/ballpark/plan.mjs';
import { buildBowl } from '../../../waterfront/ballpark/bowl.mjs';
import { buildShell, SHELL } from '../../../waterfront/ballpark/shell.mjs';
import { SITE, plazaPalms, sealsPlazaPalms } from '../../../waterfront/ballpark/site.mjs';
import { FAN_LOT } from '../../../waterfront/ballpark/fan-lot.mjs';
import { fieldOutline } from '../../../waterfront/ballpark/field.js';
import { pointInRing } from '../../../waterfront/ballpark/geometry.mjs';

const root = new URL('../../../', import.meta.url);
const baked = replaceLandmarkWorld(decodeColliderPack(new Uint8Array(readFileSync(new URL('public/tiles/sf/world.colliders.bin', root)))).tiles, 'sf').tiles;
const world = buildWorld(baked);
const ground = (x, z) => meshGroundHeight(world, x, z);
// The field level, as waterfront/ballpark/index.js fieldLevel() finds it.
const ring = fieldOutline();
let top = -Infinity;
const xs = plan.FOOTPRINT.map((p) => p[0]), zs = plan.FOOTPRINT.map((p) => p[1]);
for (let x = Math.min(...xs); x <= Math.max(...xs); x += 2) for (let z = Math.min(...zs); z <= Math.max(...zs); z += 2) {
  const [u, v] = plan.toField(x, z);
  const open = pointInRing(plan.FOOTPRINT, x, z) && u > 40 && v > -75;
  if (open || pointInRing(ring, x, z)) top = Math.max(top, ground(x, z));
}
const y0 = +(top + 0.06).toFixed(3);
const bowl = buildBowl(y0);
const shell = buildShell({ y0, ground, bowl });
const r2 = (v) => +v.toFixed(2);
const g = (p) => +ground(p[0], p[1]).toFixed(3);
const out = {
  made: 'assets/blender/tools/oracle_park_site.mjs',
  y0, groundHome: g(plan.HOME), home: plan.HOME, bearingDeg: (plan.BEARING * 180) / Math.PI,
  shell: SHELL, marquee: SITE.marquee, fanLot: { ...FAN_LOT, ...shell.sites.fanLot }, sites: shell.sites, rimTop: r2(bowl.info.rimTop),
  stations: bowl.stations.map((s) => [r2(s.x), r2(s.z), +s.nx.toFixed(4), +s.nz.toFixed(4), r2(s.depth)]),
  rim: bowl.rim.map((p) => p.map(r2)),
  palms: plazaPalms().map((t) => [t[1], t[2], t[4], g([t[1], t[2]])]),
  sealsPalms: sealsPlazaPalms().map((t) => [t[1], t[2], t[4], g([t[1], t[2]])]),
  ground: { plinth: g([plan.PLINTH.x, plan.PLINTH.z]), marquee: g([SITE.marquee.x, SITE.marquee.z]), plazaTower: g([250.6, 1898.6]), kingTower: g([386.0, 1759.4]) },
  footprint: plan.FOOTPRINT, footprintGround: plan.FOOTPRINT.map(g), outfieldWall: plan.OUTFIELD_WALL, seatFront: plan.SEAT_FRONT,
  coveEdge: plan.COVE_EDGE, plaza: plan.PLAZA, plinth: plan.PLINTH, portwalk: plan.PORTWALK, portwalkY: plan.PORTWALK_Y,
  fieldOutline: ring.map((p) => p.map(r2)),
};
writeFileSync(new URL('assets/blender/data/oracle-park-site.json', root), JSON.stringify(out) + '\n');
console.log(`oracle-park-site.json: field level ${y0}, ground at home ${out.groundHome}, ${out.stations.length} bowl stations, ${out.palms.length} plaza palms`);
