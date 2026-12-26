// The paved yard of Fort Mason Center: the lot between Building A, the four storehouses, the road
// and the seawall that carries the three pier sheds. One flat frame holds it all: `s` runs along the
// seawall toward the east, `t` runs inland from it. The frame starts at the surveyed north end of
// Building A's lean-to; in it the south walls of all three pier sheds stand 5 to 7 m off the wall and
// every storehouse is square to it, so the seawall line follows from the DataSF outlines.
//
// The city's ground is a 10 m lattice that slopes into the bay under this edge. The yard is drawn
// level to the wall, and `yardTop` / `yardEdge` give shoes and tires the same height.
// The stall rows are an estimate (sizes of a normal lot, no survey of the paint).
import { makeCar } from '../../src/sim/car.ts';
import { streetVehicles } from '../street-vehicles.mjs';
import { CURB_BASE_LIFT } from '../curbs.mjs';
import { pointInRing } from './geometry.js';
import { PIER_SHEDS } from './sites.mjs';
import { rectFrame } from './parts.js';

const O = [-3403.03, -1302.71], U = [.98671, -.16250], N = [.16250, .98671];
export const yardAt = (s, t) => [O[0] + U[0] * s + N[0] * t, O[1] + U[1] * s + N[1] * t];
export const yardLocal = (x, z) => [(x - O[0]) * U[0] + (z - O[1]) * U[1], (x - O[0]) * N[0] + (z - O[1]) * N[1]];
/** The seawall ends where the shore road's bank begins. */
export const WALL_END = 215.5;

/** The paved outline in [s, t]: seawall, back of the shore road's sidewalk, Building A, its lean-to. */
export const YARD_LOCAL = Object.freeze([
  [0, 0], [WALL_END, 0], [178.7, 84.4], [167.1, 104.1], [14, 171.5], [11.1, 146.7], [11.3, 30.9], [0, 30.7],
]);
export const YARD = Object.freeze(YARD_LOCAL.map(([s, t]) => yardAt(s, t)));
const xs = YARD.map((p) => p[0]), zs = YARD.map((p) => p[1]);
const BOX = [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)];
export const inYard = (x, z) => x > BOX[0] && x < BOX[2] && z > BOX[1] && z < BOX[3] && pointInRing(x, z, YARD);

/** The paving lies as high over the ground as the streets round it. */
export const YARD_LIFT = .15;

/**
 * Deck top for the piers and the level of the yard at the wall: the drawn ground's median over the
 * lot between the pier heads and the storehouses, clamped to a plausible range.
 */
export function pierDeckTop(ground) {
  const h = [];
  for (let x = -3370; x <= -3220; x += 10) for (let z = -1306; z <= -1288; z += 6) h.push(ground(x, z));
  h.sort((p, q) => p - q);
  return Math.min(6, Math.max(3, h[Math.floor(h.length / 2)]));
}

/** Heights of the yard over the ground `ground(x, z)`. */
export function createYard(ground) {
  const deck = pierDeckTop(ground);
  const level = (x, z) => Math.max(ground(x, z) + YARD_LIFT, deck);
  return {
    deck, level,
    /** The paving under a shoe, or null outside the yard. */
    top: (x, z) => (inYard(x, z) ? level(x, z) : null),
    /** The level edge by the seawall, where the ground falls away under the paving; null elsewhere. */
    edge: (x, z) => (inYard(x, z) && ground(x, z) < deck - CURB_BASE_LIFT ? deck : null),
  };
}

/** Metres from a pier shed's south wall to the seawall, where its deck ends. */
export function deckToWall(def) {
  const f = rectFrame(def);
  return -Math.max(yardLocal(...f.at(0, 0))[1], yardLocal(...f.at(f.W, 0))[1]);
}
export const PIER_DOORS = Object.freeze(PIER_SHEDS.map((def) => {
  const a = yardLocal(...def.sw)[0], b = yardLocal(...def.se)[0];
  return [Math.min(a, b) - def.apron[0], Math.max(a, b) + def.apron[1]];
}));

const WIDTH = 2.65, DEPTH = 5.3;
/** Stall rows: `along` the seawall or inland, starting at `at`, from..to, stalls toward `side`. */
const ROWS = [
  { id: 'bay-west', along: 's', at: 3.2, from: 24, to: 80, side: 1 },
  { id: 'bay-east', along: 's', at: 3.2, from: 124, to: 178, side: 1 },
  { id: 'mid-c', along: 't', at: 80.4, from: 32, to: 92, side: 1 },
  { id: 'mid-1', along: 't', at: 99.4, from: 32, to: 92, side: -1 },
  { id: 'mid-2', along: 't', at: 99.4, from: 32, to: 92, side: 1 },
  { id: 'mid-d', along: 't', at: 118.4, from: 32, to: 92, side: -1 },
  { id: 'south-1', along: 's', at: 111.5, from: 22, to: 112, side: -1 },
  { id: 'south-2', along: 's', at: 111.5, from: 22, to: 112, side: 1 },
  { id: 'south-3', along: 's', at: 131.5, from: 22, to: 68, side: -1 },
  { id: 'south-4', along: 's', at: 131.5, from: 22, to: 68, side: 1 },
];

/** { stalls: [{ id, x, z, heading, corners }], lines: [[a, b]] } in world metres. */
export function yardStalls() {
  const stalls = [], lines = [];
  for (const row of ROWS) {
    const p = (u, v) => (row.along === 's' ? yardAt(u, row.at + row.side * v) : yardAt(row.at + row.side * v, u));
    const count = Math.floor((row.to - row.from) / WIDTH);
    for (let i = 0; i <= count; i++) {
      const u = row.from + i * WIDTH;
      lines.push([p(u, 0), p(u, DEPTH)]);
      if (i === count) break;
      const a = p(u + WIDTH / 2, 0), b = p(u + WIDTH / 2, DEPTH);
      stalls.push({ id: `${row.id}:${i}`, x: (a[0] + b[0]) / 2, z: (a[1] + b[1]) / 2, heading: Math.atan2(a[0] - b[0], b[1] - a[1]),
        corners: [p(u, 0), p(u + WIDTH, 0), p(u + WIDTH, DEPTH), p(u, DEPTH)] });
    }
  }
  return { stalls, lines };
}

/** Share of the stalls with a car. */
const OCCUPANCY = .3;
/** The yard's parked cars in the form of parked.mjs: they can be hit, pushed and driven like any other. */
export function yardParkedCars(ground) {
  const yard = createYard(ground);
  return yardStalls().stalls.flatMap((stall, i) => {
    const seed = Math.imul(i + 1, 2654435761) >>> 0;
    if ((seed % 1000) / 1000 >= OCCUPANCY) return [];
    const model = streetVehicles[(seed >>> 13) % streetVehicles.length];
    const { x, z } = stall;
    // Some drivers back in.
    const state = makeCar(x, z, stall.heading + ((seed >>> 9) % 5 ? 0 : Math.PI), yard.edge(x, z) ?? ground(x, z));
    return [{ id: 'fort-mason-yard:' + stall.id, model, mass: model.mass, seed, state, home: state, drawRange: 230, awake: false,
      rideSurface: (base, px, pz) => { const h = yard.edge(px, pz); return h !== null && h > base.h ? { h, slopeF: 0, slopeR: 0 } : base; } }];
  });
}
