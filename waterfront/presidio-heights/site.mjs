// Presidio Heights and the gate of Presidio Terrace: where things stand. Pure (node specs run it).
//
// Presidio Terrace (1905, Baldwin & Howell; gates by Albert Pissis) is one private street off the west side of
// Arguello Boulevard at Washington Street: a short entrance road between stone piers, then a one-way oval of large
// houses. A guard watches the entrance from a booth inside the gate.
//
// The gate's frame: u metres along the entrance road from its mouth on Arguello (DataSF edge c10771000, the first
// point past the junction node n27575000), t metres to its north side. Arguello itself (its curb, sidewalks and
// the buildings facing it) is the Arguello task's: nothing here reaches east of u = 6.

import { housesIn, tileWithMore } from '../../src/sim/pack.ts';

/** The entrance road's mouth (DataSF c10771000's second point) and its direction (to the oval, about west). */
export const MOUTH = Object.freeze({ x: -5793.06, z: 801.13 });
const DX = -5867.21 - MOUTH.x, DZ = 803.95 - MOUTH.z, LEN = Math.hypot(DX, DZ);
export const ALONG = Object.freeze([DX / LEN, DZ / LEN]);
/** North side of the road (t > 0). */
export const ACROSS = Object.freeze([-ALONG[1], ALONG[0]]);
/** Turn of the frame for a three.js group: local +x runs along the road, local +z to its north side. */
export const GATE_TURN = Math.atan2(-ALONG[1], ALONG[0]);

/** World [x, z] of a point (u, t) in the gate's frame. */
export function gatePoint(u, t) {
  return [MOUTH.x + ALONG[0] * u + ACROSS[0] * t, MOUTH.z + ALONG[1] * u + ACROSS[1] * t];
}
/** (u, t) of a world point. */
export function gateLocal(x, z) {
  const dx = x - MOUTH.x, dz = z - MOUTH.z;
  return [dx * ALONG[0] + dz * ALONG[1], dx * ACROSS[0] + dz * ACROSS[1]];
}

/** The roadway between the curbs (DataSF width 6.5 m). Nothing solid stands in it. */
export const ROAD_HALF = 3.25;
/** Where the gate stands along the road. */
export const PIER_U = 10;

// The parts of the gate in its frame: [u0, u1, t0, t1] plans, heights in metres above the ground.
/** The two tall piers of the roadway, with a cap and a lantern. */
export const MAIN_PIERS = Object.freeze([-1, 1].map((s) => ({ side: s, plan: [PIER_U - 0.55, PIER_U + 0.55, s > 0 ? 3.45 : -4.55, s > 0 ? 4.55 : -3.45], height: 3.3 })));
/** The smaller piers past the sidewalk openings. */
export const SIDE_PIERS = Object.freeze([-1, 1].map((s) => ({ side: s, plan: [PIER_U - 0.4, PIER_U + 0.4, s > 0 ? 6.1 : -6.9, s > 0 ? 6.9 : -6.1], height: 2.25 })));
/** Low walls from the small piers out toward the lots. */
export const WALLS = Object.freeze([-1, 1].map((s) => ({ side: s, plan: [PIER_U - 0.24, PIER_U + 0.24, s > 0 ? 6.9 : -10.4, s > 0 ? 10.4 : -6.9], height: 1.05 })));
/** The iron gate leaves, swung open and standing along the curbs inside the gate: [u0, u1, t]. Not solid. */
export const LEAVES = Object.freeze([-1, 1].map((s) => ({ side: s, u0: PIER_U + 0.6, u1: PIER_U + 3.55, t: s * 3.42, height: 2.1 })));
/** The guard booth, north side, just inside the gate. */
export const BOOTH = Object.freeze({ plan: [14.8, 17.2, 4.5, 6.3], height: 2.55 });
/** Where the guard stands (beside the booth's door, facing the road) and his solid ground: a car can not reach him. */
export const GUARD = Object.freeze({ u: 14.45, t: 4.85, facing: -1 });
export const BOOTH_SOLID = Object.freeze([14.05, BOOTH.plan[1], 4.45, BOOTH.plan[3]]);

/** The tile the gate stands in. */
export const GATE_TILE = 't-12_1';

const ring = ([u0, u1, t0, t1]) => [gatePoint(u0, t0), gatePoint(u1, t0), gatePoint(u1, t1), gatePoint(u0, t1)];

/** The solid parts as building records (static collision): piers, walls and the booth with the guard's place. */
export function gateRecords(ground) {
  const parts = [
    ...MAIN_PIERS.map((p, i) => ['pier-' + i, p.plan, p.height + 0.9]),
    ...SIDE_PIERS.map((p, i) => ['side-pier-' + i, p.plan, p.height + 0.3]),
    ...WALLS.map((p, i) => ['wall-' + i, p.plan, p.height]),
    ['booth', BOOTH_SOLID, BOOTH.height + 0.7],
  ];
  return parts.map(([id, plan, height]) => {
    const footprint = ring(plan);
    const base = Math.min(...footprint.map(([x, z]) => ground(x, z)));
    return { id: 'presidio-terrace:' + id, footprint, baseY: base - 0.2, topY: base + height };
  });
}

const BOOTH_ID = new Set(['presidio-terrace:booth']);

/** world.mjs: the gate's solid parts join their tile (once; the packed houses of the tile stay packed, src/sim/pack.ts). `height(field, x, z)` reads the tile's ground. */
export function addPresidioTerraceGate(tile, height) {
  if (tile.tileId !== GATE_TILE || !tile.ground || housesIn(tile, BOOTH_ID).length) return tile;
  return tileWithMore(tile, gateRecords((x, z) => height(tile.ground, x, z)));
}

// ------------------------------------------------------------------ the neighborhood
// The area test lives with the wall finishes (src/render/facade-finish.ts), which the renderer reads without the game.
export { inPresidioHeights, inPresidioTerrace } from '../../src/render/facade-finish.ts';
