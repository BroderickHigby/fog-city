// What the cab meets by the Ferry Building off the road, as the web game has it:
//
// - The south waterfront's circles (waterfront/south-waterfront/index.js `nearby`): the lamp posts,
//   benches, pier bollards and railings its plan stands on the decks and promenade strips
//   (plan.mjs `collide`), binned by index.js in cells of BUDGET.colliderCell under its own hash of
//   the cell, the 3 x 3 cells round the car read in that order. A lamp post is a breakable prop of
//   the module's own breakables (index.js: `createBreakableProps(lampFalls)`), which `impact` updates
//   after the step (main.js: `southWaterfront.impact(DT, contacts)` after the roadside's update),
//   and its fall is index.js's falling-lamps view, which the app draws.
// - The Ferry Plaza market's tables (promenade/ferry-stalls.js `ferryStallContacts`: only the
//   table fronts are solid), at the tents of the promenade's crowd as the game made it.
//
// main.js nearbyObjects lists them after the roadside, in that order (the south waterfront, then
// the stalls), before the public art. visionos/tools/export-slice.mjs carries the circles whose
// cells the drive can reach (`southContacts`) and fails unless what this gives equals the game's own
// nearby along the course and out to where the drive turns the cab back; the few lines copied here
// are pinned by visionos/tests/drift-guard.spec-node.mjs.
import { createBreakableProps } from '../../waterfront/breakable-props.mjs';
import { PROP_SPECS } from '../../src/sim/props.ts';

/** index.js's cell key, word for word: `const key = (cx, cz) => cx * 73856093 ^ cz * 19349663;` */
const key = (cx, cz) => cx * 73856093 ^ cz * 19349663;

/** The market's tables (promenade/ferry-stalls.js ferryStallContacts and its `tableZ`). */
export const STALLS = Object.freeze({
  /** A tent is asked for when the point is within this of it on each axis. */
  reach: 10,
  /** The table's front, this far along the tent's own z. */
  tableZ: -0.85,
  /** Five circles across it, at these offsets along the tent's own x, each this big. */
  across: Object.freeze([-0.88, -0.44, 0, 0.44, 0.88]),
  r: 0.39,
});

/**
 * ferry-stalls.js ferryStallContacts over `tents` ({ x, z, heading }), as it answers with no knockables (`knocks` null): the
 * game's stalls come apart when the car strikes them (stallSource among its knocks, view.js `ferryStalls(tents,surface,knocks)`);
 * the headset draws its market whole, so its tables stay solid (the README's gap list).
 */
export function stallContacts(tents, point) {
  const hits = [];
  for (const t of tents ?? []) {
    if (Math.abs(t.x - point.x) > STALLS.reach || Math.abs(t.z - point.z) > STALLS.reach) continue;
    const c = Math.cos(t.heading), s = Math.sin(t.heading);
    for (const x of STALLS.across) {
      hits.push({ x: t.x + x * c - STALLS.tableZ * s, z: t.z + x * s + STALLS.tableZ * c, r: STALLS.r });
    }
  }
  return hits;
}

/**
 * The south waterfront's circles of a slice's record (`southContacts`: { cellM, circles: [[x, z, r,
 * lamp]], lamps: [{ id, x, y, z }] }, `lamp` the place in `lamps` of the lamp post the circle is, or
 * -1). `topple(lamp, nx, nz)` is told of each lamp post that goes over, as index.js's falling lamps
 * are (true when it falls). Returns { nearby(car), standing(point), impact(contacts), reset(),
 * fallen(), lamps }.
 */
export function createSouthContacts(record, { topple = () => true } = {}) {
  const cell = record.cellM, bins = new Map();
  const lamps = record.lamps.map((l) => Object.freeze({ ...l }));
  // (index.js: the falling lamps' topple, which a lamp with no push sideways does not take)
  const falls = {
    topple({ index }, dx, dz) {
      const foot = lamps[index];
      if (!foot || !Math.hypot(dx, dz)) return false;
      return topple(foot, dx, dz);
    },
    reset() {},
  };
  const breakables = createBreakableProps(falls);
  // (index.js: each of the plan's colliders in its cell's list, in the plan's order; a lamp post's
  // as the roadside's breakable lamp, with its own circle)
  for (const [x, z, r, lamp] of record.circles) {
    const k = key(Math.floor(x / cell), Math.floor(z / cell));
    if (!bins.has(k)) bins.set(k, []);
    const shape = { x, z, r, person: false };
    bins.get(k).push(lamp < 0 ? shape : { ...PROP_SPECS.lamp, ...shape, kind: 'lamp', id: 'south:' + lamps[lamp].id, index: lamp });
  }
  function around(car, each) {
    const x = car?.x, z = car?.z;
    if (!Number.isFinite(x) || !Number.isFinite(z)) return [];
    const cx = Math.floor(x / cell), cz = Math.floor(z / cell), out = [];
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
      const list = bins.get(key(cx + dx, cz + dz));
      if (list) for (const shape of list) {
        const hit = shape.kind === 'lamp' ? each(shape) : shape;
        if (hit) out.push(hit);
      }
    }
    return out;
  }
  // (what a rival meets: the posts still standing, each solid, as the core's roadside gives them)
  const STANDING = Object.freeze({ speed: 0, lateral: 0 });
  return {
    lamps,
    /** index.js nearby(car): the circles of the cells round the car, a lamp post as the breakable prop. */
    nearby(car) {
      breakables.begin();
      return around(car, (shape) => breakables.obstacle(shape, car));
    },
    /** The same circles round a point, each lamp post still standing a solid one. */
    standing(point) {
      return around(point, (shape) => breakables.obstacle(shape, STANDING));
    },
    /** index.js impact: the lamp posts the car struck hard enough go over. */
    impact(contacts) { breakables.update(contacts); },
    /** index.js resetLamps. */
    reset() { breakables.reset(); },
    /** index.js fallenLamps. */
    fallen: () => breakables.count(),
  };
}
