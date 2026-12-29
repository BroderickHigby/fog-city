// Bakes waterfront/wharf-streetcar/overhead.json: where the Wharf loop's overhead poles stand
// (node waterfront/wharf-streetcar/make-overhead.mjs). Placement is ../streetcar/overhead.mjs; this script gives it
// the ground that may take a pole: off the asphalt (street-fixes/poles-off-road.mjs, as PR 771 cleared the signal
// poles), out of buildings, 1.2 m from street furniture and 3.5 m from street trees. Run again after the roads,
// the buildings, the street furniture or the loop change.
import fs from 'node:fs';
import { prepareWorld } from '../world.mjs';
import { createPoleCheck } from '../street-fixes/poles-off-road.mjs';
import { placePoles } from '../streetcar/overhead.mjs';
import { buildLoop, pathAt, bendAt } from './route.mjs';
import { BOX } from './site.mjs';

const root = new URL('../../public/tiles/sf/', import.meta.url);
const tile = (n) => fs.readFileSync(new URL(n, root)), file = (n) => JSON.parse(tile(n + '.json'));
const roads = file('roads');
const { world } = prepareWorld(tile('world.colliders.bin'), roads, file('boundary'));

export function wharfPoleGround() {
  const [x0, z0, x1, z1] = BOX, pad = 40, near = (x, z) => x > x0 - pad && x < x1 + pad && z > z0 - pad && z < z1 + pad;
  const inRoad = createPoleCheck(roads);
  const buildings = world.tiles.flatMap((t) => t.buildings).filter((b) => b.footprint.some(([x, z]) => near(x, z))).map((b) => b.footprint);
  const furniture = Object.values(file('street-furniture')).flat().filter((o) => o && typeof o.x === 'number' && near(o.x, o.z));
  const trees = file('street-trees').trees.filter(([, x, z]) => near(x, z));
  const inPoly = (x, z, P) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const [xi, zi] = P[i], [xj, zj] = P[j]; if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c; } return c; };
  const byBuilding = (x, z) => buildings.some((P) => inPoly(x, z, P) || [[0.4, 0], [-0.4, 0], [0, 0.4], [0, -0.4]].some(([dx, dz]) => inPoly(x + dx, z + dz, P)));
  return {
    free: (x, z) => !inRoad(x, z) && !byBuilding(x, z) && !furniture.some((o) => Math.hypot(o.x - x, o.z - z) < 1.2) && !trees.some(([, tx, tz]) => Math.hypot(tx - x, tz - z) < 3.5),
    inRoad, byBuilding, furniture, trees,
  };
}

export function wharfTrack(path = buildLoop()) {
  return { length: path.length, at: (s) => pathAt(path, s), bend: (s) => bendAt(path, s) };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { free } = wharfPoleGround(), poles = placePoles(wharfTrack(), free, { side: 1, closed: true });
  const r = (v) => Math.round(v * 100) / 100;
  const out = { about: 'Wharf loop overhead poles (make-overhead.mjs): foot x, z, offset u right of travel, arc length s, and the point over the track hx, hz', poles: poles.map((p) => [r(p.s), r(p.x), r(p.z), r(p.u), r(p.hx), r(p.hz)]) };
  fs.writeFileSync(new URL('./overhead.json', import.meta.url), JSON.stringify(out) + '\n');
  const gaps = poles.map((p, i) => (i ? p.s - poles[i - 1].s : p.s));
  console.log(poles.length, 'poles; largest gap', Math.max(...gaps).toFixed(1), 'm; farthest', Math.max(...poles.map((p) => Math.abs(p.u))).toFixed(2), 'm');
}
