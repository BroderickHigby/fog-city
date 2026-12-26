// The cars parked along the curbs of the lab's streets: the plan of the game itself (waterfront/street-life/plan.mjs), a tile at a time as the
// player comes near, and they are hit and pushed as there. Driveways and mapped lots are not known here, so a few more stand than in the game.
//
//   const parked = createParked({ roads, world, ground, json, clear, level });   clear: circles { x, z, r } where none is parked; level 0 to 1
//   parked.circles(p)       what a car near `p` meets: three circles each, with the body that it can push
//   parked.step(contacts)   a tick: the blows of `contacts`, and those that still slide
//   parked.near(x, z, reach)   the cars themselves (plan.mjs planKerb)
import { planKerb, pointGrid, footprintsNear } from '../../../../waterfront/street-life/plan.mjs';
import { createKerbCars } from '../../../../waterfront/street-life/kerb-cars.mjs';
import { DT } from '../../../../waterfront/journey.mjs';

const TILE = 500, CELL = 20;

export async function createParked({ roads, world, ground, json, clear = [], level = 1 }) {
  const rules = new Map(), degree = new Map(), tiles = new Set(), cells = new Map(), curb = createKerbCars();
  for (const { edge, side, kind } of (await json('parking.json')).rules) { const k = edge + '/' + side; if (!rules.has(k)) rules.set(k, new Set()); rules.get(k).add(kind); }
  for (const e of roads.edges) for (const n of [e.a, e.b]) degree.set(n, (degree.get(n) ?? 0) + 1);
  const hydrants = pointGrid((await json('hydrants.json')).hydrants.map((h) => [h.x, h.z]));
  const buildings = [...world.cells.values()].flatMap((cell) => cell.buildings ?? cell).filter((b) => b?.footprint);
  const cellOf = (x, z) => Math.floor(x / CELL) + ',' + Math.floor(z / CELL);

  function plan(ix, iz) {
    const box = [ix * TILE, iz * TILE, (ix + 1) * TILE, (iz + 1) * TILE];
    const { cars } = planKerb(box, { roads, rules, degree, ground, hydrants, buildings: footprintsNear(box, buildings), level });
    for (const c of cars) {
      if (clear.some((o) => Math.hypot(o.x - c.x, o.z - c.z) < o.r + c.half)) continue;
      const k = cellOf(c.x, c.z);
      if (!cells.has(k)) cells.set(k, []);
      cells.get(k).push(c);
    }
  }
  /** The tiles within a block or two of the player are planned. */
  function around(p, reach = 160) {
    for (let ix = Math.floor((p.x - reach) / TILE); ix <= Math.floor((p.x + reach) / TILE); ix++) for (let iz = Math.floor((p.z - reach) / TILE); iz <= Math.floor((p.z + reach) / TILE); iz++) {
      if (tiles.has(ix + ',' + iz)) continue;
      tiles.add(ix + ',' + iz); plan(ix, iz);
    }
  }
  function near(x, z, reach) {
    const out = [];
    for (let i = Math.floor((x - reach) / CELL); i <= Math.floor((x + reach) / CELL); i++) for (let k = Math.floor((z - reach) / CELL); k <= Math.floor((z + reach) / CELL); k++)
      for (const c of cells.get(i + ',' + k) ?? []) if (Math.abs(c.x - x) <= reach && Math.abs(c.z - z) <= reach) out.push(c);
    return out;
  }
  return {
    near, around,
    circles(p, reach = 11) {
      around(p);
      return near(p.x, p.z, reach).flatMap((c) => {
        const fx = Math.sin(c.angle), fz = Math.cos(c.angle), along = c.half - c.r, body = curb.body(c);
        return [-along, 0, along].map((a) => ({ x: c.x + fx * a, z: c.z + fz * a, r: c.r, person: false, body }));
      });
    },
    step(contacts) {
      curb.hit(contacts);
      if (!curb.moving()) return;
      for (const c of curb.step(world, DT, (o) => near(o.x, o.z, 7))) { // (one that slid into another cell)
        const k = cellOf(c.x, c.z);
        if (cells.get(k)?.includes(c)) continue;
        for (const list of cells.values()) { const i = list.indexOf(c); if (i >= 0) { list.splice(i, 1); break; } }
        if (!cells.has(k)) cells.set(k, []);
        cells.get(k).push(c);
      }
    },
  };
}
