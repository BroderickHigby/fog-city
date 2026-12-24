// The harbor plan that the game draws: planHarbor() of the shipped world, made ahead of time (placed.mjs).
// placedPlan() gives it back in the planner's own form: decks, boats, piles and gangways, as in plan.mjs.
import { PLACED } from './placed.mjs';
import { PILE_TOP, rectCorners } from './parts.mjs';

const KINDS = ['walkway', 'finger'], CRAFT = ['sail', 'motor'], SIDES = ['left', 'right'];
const mm = (v) => Math.round(v * 1e3) / 1e3, fine = (v) => Math.round(v * 1e5) / 1e5;

/** The plan as short rows of numbers: metres to the millimetre, angles to 0.00001 rad. */
export function packPlan(plan) {
  const docks = [], at = new Map();
  const dock = (d) => { if (!at.has(d.dock)) { at.set(d.dock, docks.length); docks.push([d.dock, d.harbor]); } return at.get(d.dock); };
  const decks = plan.decks.map((d) => [KINDS.indexOf(d.kind), dock(d), mm(d.x), mm(d.z), fine(d.heading), mm(d.length), mm(d.width), mm(d.top - plan.waterY)]);
  const boats = plan.boats.map((b) => [dock(b), SIDES.indexOf(b.side), Number(b.id.split(':')[2]), CRAFT.indexOf(b.kind),
    mm(b.x), mm(b.z), fine(b.heading), mm(b.length), mm(b.beam), b.hull, b.canvas, fine(b.phase), b.flybridge ? 1 : 0]);
  const piles = plan.piles.map((p) => [at.get(p.dock), mm(p.x), mm(p.z)]);
  const gangways = plan.gangways.map((g) => [g.id, at.get(g.dock), ...[...g.a, ...g.b].map(mm), g.width, fine(g.heading), mm(g.length), fine(g.slope)]);
  return { docks, decks, boats, piles, gangways, stats: plan.stats };
}

/** The packed plan as planHarbor() returns it. `waterY` is the drawn water plane. */
export function placedPlan(waterY = 0, placed = PLACED) {
  const { docks } = placed;
  return {
    waterY,
    decks: placed.decks.map(([kind, d, x, z, heading, length, width, top]) => ({
      kind: KINDS[kind], dock: docks[d][0], harbor: docks[d][1], x, z, heading, length, width, top: waterY + top, corners: rectCorners(x, z, heading, length, width),
    })),
    boats: placed.boats.map(([d, side, i, kind, x, z, heading, length, beam, hull, canvas, phase, flybridge]) => ({
      id: `${docks[d][0]}:${SIDES[side]}:${i}`, dock: docks[d][0], harbor: docks[d][1], side: SIDES[side], kind: CRAFT[kind], x, z, heading, length, beam,
      corners: rectCorners(x, z, heading, length, beam), hull, canvas, phase, flybridge: Boolean(flybridge),
    })),
    piles: placed.piles.map(([d, x, z]) => ({ x, z, top: waterY + PILE_TOP, dock: docks[d][0] })),
    gangways: placed.gangways.map(([id, d, ax, ay, az, bx, by, bz, width, heading, length, slope]) => ({
      id, dock: docks[d][0], harbor: docks[d][1], a: [ax, waterY + ay, az], b: [bx, waterY + by, bz], width, heading, length, slope,
    })),
    breakwaters: [], rejected: [], stats: placed.stats,
  };
}
