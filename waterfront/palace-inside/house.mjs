// The exhibition hall of the Palace of Fine Arts as a house to walk into (../interiors/README.md).
import site from '../palace/site.json' with { type: 'json' };
import { createHouse } from '../interiors/house.mjs';
import { CEILING, CUTS, DECKS, DOORS, FLOOR, GAP, IN, OUT, PASSAGES, POSTS, ROOMS, ROWS, BLOCKS, STAGE, STAIRS, THINGS, TOUR, WAYS, WINGS, block, disc, on, sector } from './plan.mjs';

const HIGH = 14;
const solids = THINGS.map((t, i) => ({ id: `${t.kind}-${i}`, ring: t.round ? disc(t.at, t.round) : block(t.r, t.deg, t.hx, t.hz), top: t.floor + t.top }));
const put = (id, ring, top, under) => solids.push({ id, ring, top, ...(under === undefined ? {} : { under }) });
POSTS.forEach(([r, deg], i) => put('post-' + i, block(r, deg, .2, .4), HIGH));
for (const w of WAYS) put('over-' + w.id, w.ring, HIGH, FLOOR + w.height);
ROWS.forEach((deg, k) => BLOCKS.forEach(([a, b], j) => put(`row-${k}-${j}`, block((a + b) / 2, deg, .27, (b - a) / 2), FLOOR + 1)));
// The sides of the apron and of the steps to the stage, for those in the front row.
STAIRS.forEach(({ from, to, half }, i) => { for (const s of [-1, 1]) { const l = Math.hypot(to[0] - from[0], to[1] - from[1]), n = [-(to[1] - from[1]) / l, (to[0] - from[0]) / l], p = ([u, v], k) => [u + n[0] * k * s, v + n[1] * k * s]; put(`step-side-${i}-${s}`, [p(from, half), p(from, half + .1), p(to, half + .1), p(to, half)], STAGE); } });
// The outside walls as they are drawn, for those who walk round the building (the rooms' own stand a little inside).
const ring = site.hall.footprint, AT = { x: -4892.39, z: -811.94 }, HEADING = 80.8, a = (HEADING * Math.PI) / 180;
const plan = ring.map(([x, z]) => [(x - AT.x) * Math.cos(a) + (z - AT.z) * Math.sin(a), (z - AT.z) * Math.cos(a) - (x - AT.x) * Math.sin(a)]);
const area = plan.reduce((n, [u, v], i) => { const [p, q] = plan[(i + 1) % plan.length]; return n + u * q - p * v; }, 0);
plan.forEach((p, i) => {
  const q = plan[(i + 1) % plan.length], l = Math.hypot(q[0] - p[0], q[1] - p[1]), n = [-(q[1] - p[1]) / l * .3 * Math.sign(area), (q[0] - p[0]) / l * .3 * Math.sign(area)], at = (t, k) => [p[0] + (q[0] - p[0]) * t + n[0] * k, p[1] + (q[1] - p[1]) * t + n[1] * k];
  // (a door stands in the wall: leave it open)
  const cuts = [0, 1]; for (const d of DOORS) { if (Math.sign(d.at[1]) !== Math.sign((p[1] + q[1]) / 2) || Math.abs(p[1] - d.at[1]) > 3 || Math.abs(q[0] - p[0]) < 1) continue; for (const s of [-1, 1]) { const t = (d.at[0] + s * (d.half + .02) - p[0]) / (q[0] - p[0]); if (t > 0 && t < 1) cuts.push(t); } }
  cuts.sort((x, y) => x - y);
  for (let k = 1; k < cuts.length; k++) { const m = at((cuts[k - 1] + cuts[k]) / 2, 0); if (cuts[k] - cuts[k - 1] < 1e-6 || DOORS.some((d) => Math.abs(m[0] - d.at[0]) < d.half && Math.abs(m[1] - d.at[1]) < 1.5)) continue; put(`outside-${i}-${k}`, [at(cuts[k - 1], 0), at(cuts[k], 0), at(cuts[k], 1), at(cuts[k - 1], 1)], HIGH); }
});

const byId = (list) => Object.fromEntries(list.map((r) => [r.id, r.ring]));
export const palaceHall = createHouse({
  id: 'palace', landmark: 'Palace exhibition gallery', at: AT, heading: HEADING, ground: 2.95,
  reach: 142, wallTop: HIGH, records: [site.hall.id, site.hallTower.id],
  rooms: { ...byId(ROOMS), ...byId(WAYS), ...byId(PASSAGES) }, doors: DOORS,
  decks: DECKS.map((r) => ({ ring: r, floor: STAGE, thick: STAGE })), stairs: STAIRS,
  solids, signOut: 1.6, signUp: 1.5, signs: [0, 1],
  plan: { floor: FLOOR, tour: TOUR },
});
