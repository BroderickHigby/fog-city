// The Cliff House as a house to walk into (../interiors/README.md). It opens the hotel that sutro-baths/site.mjs
// closes for walkers, so its world comes after that one.
import { CLIFF } from '../sutro-baths/site.mjs';
import { createHouse, rect } from '../interiors/house.mjs';
import { CAR, CEILING, DOORS, FLOOR, LIFT, ROOMS, STAIRS, THINGS, TOUR, TOWER, TOWER_CEILING, U, UP, UP_CEILING, V, WAYS, WELL, WINDOWS } from './plan.mjs';

const on = (floor, byName = {}) => {
  for (const r of ROOMS) if (r.floor === floor) r.rings.forEach((ring, i) => { byName[i ? `${r.id}-${i}` : r.id] = ring; });
  for (const w of WAYS) if (w.floor === floor) byName[w.id] = w.ring;
  return byName;
};
const upstairs = on(UP);
WELL.forEach((ring, i) => { upstairs['well-' + i] = ring; }); // (the hall is open to the roof)

const solids = THINGS.map(({ kind, at: [u, v], hu, hv, top, floor }, i) => ({ id: `${kind}-${i}`, ring: rect(u - hu, v - hv, u + hu, v + hv), top: floor + top, ...(floor > FLOOR ? { under: floor - .2 } : {}) }));
// Under each flight nobody walks; a balustrade stands along its open side and along the landing.
for (const { from: [foot], to: [head, v], half } of STAIRS) {
  const s = Math.sign(v), slope = (u) => UP + ((FLOOR - UP) * (u - head)) / (foot - head), inner = v - s * half;
  for (let k = 0; k < 14; k++) {
    const a = head + ((foot - head) * k) / 14, b = head + ((foot - head) * (k + 1)) / 14;
    solids.push({ id: `stair-${s}-${k}`, ring: rect(a, v - half, b, v + half), top: slope(b) - .02 });
    solids.push({ id: `stair-rail-${s}-${k}`, ring: rect(a, Math.min(inner, inner - s * .1), b, Math.max(inner, inner - s * .1)), top: slope(a) + 1 });
  }
  solids.push({ id: 'stair-end-' + s, ring: rect(head - .12, v - half, head, v + half), top: UP - .5 });
}
const rail = STAIRS[0].half - 3.75; // (from flight to flight)
solids.push({ id: 'landing-rail', ring: rect(2.2, rail, 2.3, -rail), top: UP + 1, under: UP - .5 });
for (const t of [-1, 1]) solids.push({ id: 'landing-end-' + t, ring: rect(2.2, Math.min(t * 4.8, t * 5), 2.3, Math.max(t * 4.8, t * 5)), top: UP + 1, under: UP - .5 });
// The lift's cage: three sides and a back, through the landing and up in the tower.
for (const [{ at: [u, v] }, bottom, top] of [[LIFT[0], 0, UP_CEILING], [LIFT[1], TOWER - .3, TOWER_CEILING]]) {
  const e = CAR + .1, more = bottom ? { under: bottom } : {};
  solids.push({ id: 'lift-w' + bottom, ring: rect(u - e, v - e, u - CAR, v + e), top, ...more }, { id: 'lift-e' + bottom, ring: rect(u + CAR, v - e, u + e, v + e), top, ...more }, { id: 'lift-n' + bottom, ring: rect(u - e, v - e, u + e, v - CAR), top, ...more });
}
solids.push({ id: 'lift-shut', ring: rect(-1, -4.95, 1.1, -2.85), under: CEILING - .1, top: UP_CEILING }); // (on the landing the cage only passes)
// The outside walls as they are drawn, for those on the veranda.
for (const s of [-1, 1]) for (const t of [-1, 1]) {
  solids.push({ id: `side-${s}-${t}`, ring: rect(s * U, t * 3.4, s * (U + .35), t * V), top: UP_CEILING }, { id: `end-${s}-${t}`, ring: rect(0, t * V, s * U, t * (V + .35)), top: UP_CEILING });
}
for (const [i, r] of ROOMS.entries()) solids.push({ id: 'ceiling-' + i, ring: r.rings[0], under: r.ceiling, top: r.ceiling + .3 });

const inner = 2.3;
export const cliffHouse = createHouse({
  id: 'cliff-house', at: { x: CLIFF.x, z: CLIFF.z }, heading: (-CLIFF.yaw * 180) / Math.PI, ground: CLIFF.y,
  landmark: 'Cliff House · 1896', reach: 26, wallTop: UP - .3, outside: 'veranda',
  records: ['cliff-house-rooms', 'cliff-house-doors1', 'cliff-house-doors-1'],
  rooms: on(FLOOR), doors: DOORS,
  levels: [
    { rooms: upstairs, floor: UP, thick: .4, wallTop: UP_CEILING, decks: [rect(-1, -5, inner, 5), upstairs.sitting, upstairs['sitting-1'], upstairs['landing-sitting']] },
    { rooms: on(TOWER), floor: TOWER, thick: .3, wallTop: TOWER_CEILING, decks: [rect(-4.6, -4.95, 4.6, 4.95)] },
  ],
  stairs: STAIRS, lift: LIFT, solids, signOut: 1.4, signUp: -.35, // (under the canopy: the hotel's own lettering hangs over it)
 
  plan: { floor: FLOOR, tour: TOUR, windows: WINDOWS },
});
