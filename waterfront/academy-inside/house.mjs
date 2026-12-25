// The California Academy of Sciences as a house to walk into (../interiors/README.md).
import landmarks from '../../content/landmarks.json' with { type: 'json' };
import { toLocal } from '../../src/geo/project.ts';
import { createHouse } from '../interiors/house.mjs';
import { BEDS, CAR, DECK, DOMES, DOME_DOOR, DOOR, FLOOR, FOOT_IN, FOOT_OUT, GLASS, HIGH, LIFT, PLATFORM, RAMP, ROOMS, ROWS, AISLE, SHAFT, THINGS, TOP_DECK, TOUR, TREETOPS, WAYS, disc, platform, rect } from './plan.mjs';

const entry = landmarks.landmarks.find((l) => l.id === 'california-academy-of-sciences'), TAU = 2 * Math.PI;
const solids = [], put = (id, ring, top, under) => solids.push({ id, ring, top, ...(under === undefined ? {} : { under }) });
/** A piece of a ring round `at`. */
const arc = ([u, v], r0, r1, a0, a1) => [[r0, a0], [r1, a0], [r1, a1], [r0, a1]].map(([r, a]) => [u + r * Math.cos(a), v + r * Math.sin(a)]);
const arcs = (id, at, r0, r1, a0, a1, step, top, under) => { const n = Math.max(1, Math.round((a1 - a0) / step)); for (let k = 0; k < n; k++) put(`${id}-${k}`, arc(at, r0, r1, a0 + ((a1 - a0) * k) / n, a0 + ((a1 - a0) * (k + 1)) / n), top, under); };

for (const [i, t] of THINGS.entries()) {
  if (t.r) { put(`${t.kind}-${i}`, disc(t.at, t.r, t.r > 2 ? 24 : 12), FLOOR + t.top); continue; }
  const turned = Math.abs(Math.sin(t.turn)) > .7, [a, b] = turned ? [t.hv, t.hu] : [t.hu, t.hv];
  put(`${t.kind}-${i}`, rect(t.at[0] - a, t.at[1] - b, t.at[0] + a, t.at[1] + b), FLOOR + t.top);
}
// The spheres: a ring round each, open at its door.
for (const [id, d] of Object.entries(DOMES)) {
  const gap = Math.asin(DOME_DOOR / FOOT_IN);
  arcs(id, d.at, FOOT_IN, FOOT_OUT, d.door + gap, d.door + TAU - gap, .18, 15);
  arcs(id + '-head', d.at, FOOT_IN, FOOT_OUT, d.door - gap, d.door + gap, .2, 15, FLOOR + 2.9);
}
// Rows of seats, with an aisle to the door, one across and one on each side.
for (const [k, r] of ROWS.entries()) for (let q = 0; q < 4; q++) { const cut = AISLE / r; arcs(`seats-${k}-${q}`, DOMES.planetarium.at, r - .35, r + .35, q * Math.PI / 2 + cut, (q + 1) * Math.PI / 2 - cut, .35, FLOOR + .95); }
// The ramp: its underside, and a railing on each side.
{
  const n = 44, step = RAMP.sweep / n;
  for (let k = 0; k < n; k++) {
    const a = RAMP.start + step * k, b = a + step, y = RAMP.from + ((RAMP.to - RAMP.from) * k) / n, next = RAMP.from + ((RAMP.to - RAMP.from) * (k + 1)) / n, low = y < 2.7;
    put('ramp-' + k, arc(RAMP.at, RAMP.r0, RAMP.r1, a, b), y - .02, low ? undefined : y - .3);
    for (const [side, r0, r1] of [['in', RAMP.r0 - .12, RAMP.r0], ['out', RAMP.r1, RAMP.r1 + .12]]) put(`railing-${side}-${k}`, arc(RAMP.at, r0, r1, a - .01, b + .01), next + 1.05, low ? undefined : y - .3);
  }
  arcs('platform-out', RAMP.at, RAMP.r1, RAMP.r1 + .12, PLATFORM.a0, PLATFORM.a1, .15, TREETOPS + 1.05, TREETOPS - .3);
  arcs('platform-in', RAMP.at, PLATFORM.r0 - .12, PLATFORM.r0, PLATFORM.a0, PLATFORM.a1, .3, TREETOPS + 1.05, TREETOPS - .3);
  put('platform-end', arc(RAMP.at, PLATFORM.r0, RAMP.r1, PLATFORM.a1, PLATFORM.a1 + .015), TREETOPS + 1.05, TREETOPS - .3);
  put('platform-start', arc(RAMP.at, PLATFORM.r0, RAMP.r0, PLATFORM.a0 - .03, PLATFORM.a0), TREETOPS + 1.05, TREETOPS - .3);
}
BEDS.forEach((b, i) => arcs('bed-' + i, RAMP.at, b.r0, b.r1, b.a0, b.a1, .3, FLOOR + .8));
// The lift: three sides of glass at each stop, open toward `out`.
for (const [i, { at: [u, v], floor, out }] of LIFT.entries()) {
  const top = floor + 2.6, under = i ? floor - .3 : undefined, sides = { w: rect(u - SHAFT, v - SHAFT, u - CAR, v + SHAFT), e: rect(u + CAR, v - SHAFT, u + SHAFT, v + SHAFT), n: rect(u - SHAFT, v - SHAFT, u + SHAFT, v - CAR), s: rect(u - SHAFT, v + CAR, u + SHAFT, v + SHAFT) };
  delete sides[out[0] < 0 ? 'w' : out[0] > 0 ? 'e' : out[1] < 0 ? 'n' : 's'];
  for (const [k, ring] of Object.entries(sides)) put(`lift-${i}-${k}`, ring, top, under);
}
for (const w of WAYS) put('over-' + w.id, w.ring, HIGH, FLOOR + w.height);
const [[u0, v0], , [u1, v1]] = TOP_DECK;
for (const [k, ring] of [rect(u0 - .15, v0, u0, v1), rect(u1, v0, u1 + .15, v1), rect(u0, v0 - .15, u1, v0), rect(u0, v1, u1, v1 + .15)].entries()) put('roof-railing-' + k, ring, DECK + 1.1, DECK - .3);

const byId = (list) => Object.fromEntries(list.map((r) => [r.id, r.ring]));
export const academyHouse = createHouse({
  id: 'academy', landmark: 'landmark:california-academy-of-sciences', at: toLocal(entry.lat, entry.lon), heading: entry.headingDeg,
  reach: 82, wallTop: HIGH, records: entry.replacesBuildingIds, hide: ['academy_interior', 'academy_planetarium_sphere', 'academy_rainforest_sphere', 'academy_clear_glass', 'light_office_glass.004',
    // (its visitors are boxes, made to be seen from far)
    ...Array.from({ length: 7 }, (_, k) => 'academy_visitor_' + k), ...Array.from({ length: 3 }, (_, k) => 'academy_skin_' + k)],
  rooms: { ...byId(ROOMS), ...byId(WAYS) }, doors: [DOOR],
  levels: [
    { rooms: { treetops: disc(DOMES.rainforest.at, FOOT_IN) }, floor: TREETOPS, thick: .3, wallTop: 15, decks: [platform()] },
    { rooms: { roof: TOP_DECK }, floor: DECK, thick: .3, wallTop: DECK + 1.1, decks: [TOP_DECK] },
  ],
  decks: [{ ring: rect(-76, -50.4, 77.5, GLASS - .1), floor: 0 }], // (the paved porch as it is drawn)
  spirals: [RAMP], lift: LIFT, solids, signOut: 1.8, signUp: .75,
  plan: { floor: FLOOR, tour: TOUR },
});
