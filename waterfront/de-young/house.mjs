// The de Young Museum as a house to walk into. plan.json comes from the script that draws the rooms
// (assets/blender/models/de_young_inside.py), so walls, floors and pictures are one plan.
import landmarks from '../../content/landmarks.json' with { type: 'json' };
import plan from './plan.json' with { type: 'json' };
import { toLocal } from '../../src/geo/project.ts';
import { createHouse, rect } from '../interiors/house.mjs';

const entry = landmarks.landmarks.find((l) => l.id === 'de-young');
const SLAB = .7, OVERHANG = 5.6, ROOF = 14.4; // the floor between the storeys, the copper's lower edge, its top
const upstairs = (r) => r.floor === plan.up, byId = (all) => Object.fromEntries(all.map((r) => [r.id, r.ring]));

/** A way between two rooms, pushed a little into both, so the plan has no wall across it. */
function way({ between, ring }) {
  const u = ring.map((p) => p[0]), v = ring.map((p) => p[1]), u0 = Math.min(...u), u1 = Math.max(...u), v0 = Math.min(...v), v1 = Math.max(...v);
  if (between[0] === 'door') return rect(u0, plan.door.at[1], u1, v1 + .3);
  return u1 - u0 < v1 - v0 ? rect(u0 - .3, v0, u1 + .3, v1) : rect(u0, v0 - .3, u1, v1 + .3);
}
export const WAYS = plan.ways.map((w) => ({ id: w.between.join('-') + '@' + w.ring[0].join(','), floor: w.floor, height: w.height, ring: way(w) }));
const up = plan.rooms.filter(upstairs), upWays = WAYS.filter(upstairs), ground = plan.rooms.filter((r) => r.floor === plan.floor), groundWays = WAYS.filter((w) => w.floor === plan.floor);
const deck = plan.rooms.find((r) => r.lift);

/** The balcony round the open court: its outline less the opening and the stairs, in pieces. */
function balcony() {
  const [a, b, c, d, e] = plan.rooms.find((r) => r.id === 'balcony').ring, [open, steps] = plan.holes.map((h) => [Math.min(...h.map((p) => p[0])), Math.min(...h.map((p) => p[1])), Math.max(...h.map((p) => p[0])), Math.max(...h.map((p) => p[1]))]);
  return [rect(a[0], a[1], b[0], open[1]), rect(a[0], open[1], open[0], open[3]), [[a[0], open[3]], [b[0], open[3]], c, d, e],
    rect(open[2], open[1], b[0], steps[1]), rect(open[2], steps[3], b[0], open[3]), rect(steps[2], steps[1], b[0], steps[3])];
}

const solids = plan.solids.map((s) => ({ ...s }));
/** A thin wall from a to b, `deep` meters to its left. */
const slab = (id, a, b, deep, top, under) => {
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]), nx = (-(b[1] - a[1]) / l) * deep, nz = ((b[0] - a[0]) / l) * deep;
  solids.push({ id, ring: [a, b, [b[0] + nx, b[1] + nz], [a[0] + nx, a[1] + nz]], top, under });
};
const [du, dv] = plan.door.at, back = dv - .3;
plan.skin.forEach((a, i) => {
  const b = plan.skin[(i + 1) % plan.skin.length];
  // (the copper; behind the street door stands the bronze front with its opening)
  if (Math.abs(a[1] - back) < .02 && Math.abs(b[1] - back) < .02) {
    const [lo, hi] = [Math.min(a[0], b[0]), Math.max(a[0], b[0])];
    solids.push({ id: 'front-left', ring: rect(lo, back, du - plan.door.half, dv), top: OVERHANG }, { id: 'front-right', ring: rect(du + plan.door.half, back, hi, dv), top: OVERHANG });
  } else slab('copper-' + i, a, b, .3, OVERHANG);
});
plan.skinUp.forEach((a, i) => slab('copper-up-' + i, a, plan.skinUp[(i + 1) % plan.skinUp.length], .3, ROOF, OVERHANG));
// Over the rooms, for the camera: the ceilings of the upper floor.
for (const r of up) solids.push({ id: 'ceiling-' + r.id, ring: r.ring, under: r.ceiling, top: r.ceiling + .5 });
solids.push({ id: 'ceiling-deck', ring: deck.ring, under: deck.ceiling, top: deck.ceiling + 1 });

export const deYoung = createHouse({
  id: 'de-young', landmark: 'landmark:de-young', at: toLocal(entry.lat, entry.lon), heading: entry.headingDeg,
  model: 'models/de-young-inside.glb', budget: { bytes: 4e6 }, reach: 92, wallTop: plan.up - SLAB + .1,
  records: entry.replacesBuildingIds,
  rooms: byId([...ground, ...groundWays]),
  doors: [{ at: plan.door.at, out: [0, -1], half: plan.door.half, height: plan.door.height, steps: [] }],
  levels: [
    { rooms: byId([...up, ...upWays]), floor: plan.up, thick: SLAB, wallTop: ROOF, decks: [...balcony(), ...up.filter((r) => r.id !== 'balcony').map((r) => r.ring), ...upWays.map((w) => w.ring)] },
    { rooms: { deck: deck.ring }, floor: plan.deck, thick: .5, wallTop: deck.ceiling, decks: [plan.deckFloor] },
  ],
  stairs: [plan.stair], lift: plan.lift,
  hide: ['light_office_glass.004', 'light_office_glass.003', 'de_young_door_frame'],
  signOut: 12, signUp: 1.6, // (at the mouth of the entrance)
  solids, plan,
});
