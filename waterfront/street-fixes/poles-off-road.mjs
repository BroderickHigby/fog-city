// Poles that stand in the road: signal poles, stop signs and street-name posts that the street detail
// (pipeline/build-street-detail.ts) sets down where the game has asphalt. Two cases:
// - in a street: the pole's foot is past a curb line, in a carriageway or the middle of a junction;
// - on a sliver: between two streets that lie on either side of it, with less room between their curb
//   lines than a sidewalk takes. Where two streets meet at a narrow angle (Duboce Avenue into Market Street
//   by Dolores) the game paves that strip: it has no curb and no sidewalk, and the pole stands on asphalt.
// Such a pole is drawn and stops a car (src/sim/props.ts), so it is left out of both.
import { medianBlocks } from '../marina-boulevard/median.mjs';
import { groundStreets } from './road-depth.mjs';
import { medianIslands } from './great-highway-median.mjs';
import { runSteps } from '../air-perf/steps.mjs';

const CELL = 50;
/** Metres of room between the two curb lines that a pole needs to stand on its own sidewalk. */
export const SLIVER_M = 2.5;
/** A pole this far past a curb line is in the street (the curb's own width and the pole's foot are less). */
export const PAST_CURB_M = 0;
/** Two streets lie on either side of a place when the directions to them are this far apart (cosine). */
const OPPOSITE = -0.5;

/** (x, z) => { why: 'street' | 'sliver', streets: [names] } where a pole there stands in the road, or null. */
export const createPoleCheck = (roads) => runSteps(poleCheckSteps(roads));
/** Streets laid into the grid between two pauses. */
const STEP_STREETS = 1000;
/** The same in steps (air-perf/steps.mjs): the grid of the whole city's streets takes a twentieth of a second. */
export function* poleCheckSteps(roads) {
  const grid = new Map(), reach = SLIVER_M + 1, streets = groundStreets(roads);
  const lay = (e) => {
    for (let i = 1; i < e.points.length; i++) {
      const [ax, az] = e.points[i - 1], [bx, bz] = e.points[i], h = e.widthM / 2, r = h + reach, s = [ax, az, bx - ax, bz - az, h, e];
      for (let x = Math.floor((Math.min(ax, bx) - r) / CELL); x <= Math.floor((Math.max(ax, bx) + r) / CELL); x++)
        for (let z = Math.floor((Math.min(az, bz) - r) / CELL); z <= Math.floor((Math.max(az, bz) + r) / CELL); z++) {
          const k = x + ',' + z, list = grid.get(k);
          if (list) list.push(s); else grid.set(k, [s]);
        }
    }
  };
  for (let i = 0; i < streets.length; i++) { if (i && i % STEP_STREETS === 0) yield; lay(streets[i]); }
  return (x, z) => {
    // per street: how far past its curb line (positive: inside), and the direction to it
    const near = new Map();
    for (const [ax, az, dx, dz, h, e] of grid.get(Math.floor(x / CELL) + ',' + Math.floor(z / CELL)) ?? []) {
      const l2 = dx * dx + dz * dz, t = l2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)) : 0;
      const px = ax + dx * t - x, pz = az + dz * t - z, d = Math.hypot(px, pz), depth = h - d;
      if (depth < -reach) continue;
      const was = near.get(e);
      if (!was || depth > was.depth) near.set(e, { e, depth, ux: d ? px / d : 0, uz: d ? pz / d : 0 });
    }
    const list = [...near.values()];
    const inside = list.filter((n) => n.depth > PAST_CURB_M);
    if (inside.length) return { why: 'street', streets: inside.map((n) => n.e.name) };
    for (const a of list) for (const b of list)
      if (a.e.name !== b.e.name && a.ux * b.ux + a.uz * b.uz < OPPOSITE && -(a.depth + b.depth) < SLIVER_M) return { why: 'sliver', streets: [a.e.name, b.e.name] };
    return null;
  };
}

/** Every pole id taken out so far: the renderer fills in no signal head for these (src/render/signal-placement.ts `takenOut`). */
export const TAKEN_OUT = new Set();

/** (x, z) => true on an island the game builds between two carriageways (Marina Boulevard, the Great Highway): a pole there keeps its place. */
export function createIslandCheck(blocks = medianBlocks(), islands = medianIslands()) {
  const marina = blocks.filter((b) => b.island);
  return (x, z) => marina.some((b) => {
    const dx = x - b.origin[0], dz = z - b.origin[1], s = dx * b.along[0] + dz * b.along[1], t = dx * b.across[0] + dz * b.across[1];
    return s > -1 && s < b.length + 1 && Math.abs(t) < b.free / 2 + .5;
  }) || islands.some((i) => i.sections.some((q) => Math.hypot(x - q.x, z - q.z) < 6 && Math.abs((x - q.x) * q.nx + (z - q.z) * q.nz) < q.half + .5));
}

/** The street detail without the poles that stand in the road: { furniture, signs, removed: [{ id, why, streets }] }. Every street in the city
 * since issue 753 (Market Street alone in issue 733); `streets` limits it to the streets named. A pole on a built island stays. */
export const clearPolesOffRoad = (...args) => runSteps(clearPolesSteps(...args));
/** Poles looked at between two pauses. */
const STEP_POLES = 1000;
/** The same in steps (air-perf/steps.mjs): the whole city's poles take a twentieth of a second. */
export function* clearPolesSteps({ furniture, signs }, roads, streets = null) {
  const inRoad = yield* poleCheckSteps(roads), onIsland = createIslandCheck(), removed = [], named = streets && new Set(streets);
  function* keep(list) {
    if (!list) return list;
    const stands = [];
    for (const [i, p] of list.entries()) {
      if (i % STEP_POLES === 0) yield;
      const found = inRoad(p.x, p.z), out = found && (!named || found.streets.some((n) => named.has(n))) && !onIsland(p.x, p.z);
      if (out) { removed.push({ id: p.id, ...found }); TAKEN_OUT.add(p.id); } else stands.push(p);
    }
    return stands;
  }
  const out = { furniture: furniture && { ...furniture, signals: yield* keep(furniture.signals), stopSigns: yield* keep(furniture.stopSigns) }, signs: signs?.corners ? { ...signs, corners: yield* keep(signs.corners) } : signs };
  return { ...out, removed };
}
