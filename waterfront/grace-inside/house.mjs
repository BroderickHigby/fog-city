// Grace Cathedral as a house to walk into (../interiors/README.md).
import landmarks from '../../content/landmarks.json' with { type: 'json' };
import { toLocal } from '../../src/geo/project.ts';
import { createHouse } from '../interiors/house.mjs';
import { ALTAR, ALTAR_DECK, CHOIR, CHOIR_DECK, CROSS, DOOR, DUG, FLOOR, HALF, MID, PIER, PIERS, ROOMS, STEPS, THINGS, TOP, TOUR, UP, WAYS, box, disc, rect } from './plan.mjs';

const entry = landmarks.landmarks.find((l) => l.id === 'grace-cathedral'), HIGH = TOP - 1;
const solids = THINGS.map((t, i) => ({ id: `${t.kind}-${i}`, ring: t.r ? disc(t.at, t.r, 12) : box(t.at, t.hu, t.hv), top: t.floor + t.top }));
const put = (id, ring, top, under) => solids.push({ id, ring, top, ...(under === undefined ? {} : { under }) });
// The clustered piers: a square turned on its corner.
PIERS.forEach(([u, v], i) => put('pier-' + i, [[u - PIER, v], [u, v + PIER], [u + PIER, v], [u, v - PIER]], HIGH));
for (const w of WAYS) if (w.id !== 'doorway') put('over-' + w.id, w.ring, 12, FLOOR + w.height);
// The sides of the steps, the edge of the choir and of the altar's platform.
for (const s of [-1, 1]) {
  put('altar-side-' + s, rect(MID + s * UP.half - .06, UP.from[1], MID + s * UP.half + .06, 37), ALTAR + .9);
  put('choir-side-' + s, rect(Math.min(MID + s * (HALF - .16), MID + s * HALF), CROSS, Math.max(MID + s * (HALF - .16), MID + s * HALF), STEPS.to[1]), CHOIR + 1);
}

// The outside walls as they are drawn, for those who walk round the building: front, towers, porch, and the outline behind.
const front = MID - DOOR.half;
put('front-n', rect(1.1, -49.95, front, -47.3), HIGH); put('front-s', rect(2 * MID - front, -49.95, 15.1, -47.3), HIGH);
for (const s of [-1, 1]) put('porch-' + s, rect(MID + s * (s < 0 ? 4.25 : 2.5), -54.4, MID + s * (s < 0 ? 2.5 : 4.25), -49.9), 8.6);
for (const [u0, u1] of [[-7.9, 1.1], [15.1, 24.1]]) { put('tower-front-' + u0, rect(u0, -48.2, u1, -47.3), HIGH); put('tower-side-' + u0, u0 < 0 ? rect(u0 - .1, -48.2, u0 + .6, -39.1) : rect(u1 - .6, -48.2, u1 + .1, -39.1), HIGH); }
export const OUTLINE = [[-7.9, -39.1], [-4.95, -39.1], [-4.95, -4.6], [-33, -4.6], [-33, -1.4], [-4.95, -1.4], [-4.95, 7], [-11.2, 7], [-13.3, 6.2], [-14.3, 8.5], [-12.5, 9.5], [-12.5, 18], [-14.3, 18.9], [-14.3, 20.1], [-12.4, 21.1], [-11.7, 39.3], [-20.4, 39.2], [-20.5, 48.1], [-2.9, 48.9], [-2.7, 32.6], [.7, 32.6], [.3, 45.1], [5.4, 49.4], [12.6, 49.6], [17.4, 45.5], [16.8, 43.3], [21.2, 43.3], [21.1, 46.9], [24, 49.6], [28.3, 49.6], [31.2, 47], [31.3, 25.7], [30.2, 20.7], [32, 21.3], [32.9, 20.4], [33, 19], [31.1, 18], [31.1, 9.6], [33, 8.7], [33, 7.3], [32.1, 6.3], [30.8, 6.3], [29.9, 7.1], [23.3, 7.1], [23.3, -39.1], [24.1, -39.1]];
for (let i = 1; i < OUTLINE.length; i++) {
  const [a, b] = [OUTLINE[i - 1], OUTLINE[i]], l = Math.hypot(b[0] - a[0], b[1] - a[1]), n = [-(b[1] - a[1]) / l * .3, (b[0] - a[0]) / l * .3]; // (it runs with the building on its left)
  put('outside-' + i, [a, b, [b[0] - n[0], b[1] - n[1]], [a[0] - n[0], a[1] - n[1]]], 24);
}

const byId = (list) => Object.fromEntries(list.map((r) => [r.id, r.ring]));
export const graceHouse = createHouse({
  id: 'grace-cathedral', landmark: 'landmark:grace-cathedral', at: toLocal(entry.lat, entry.lon), heading: entry.headingDeg,
  reach: 60, wallTop: HIGH, records: entry.replacesBuildingIds, dug: DUG,
  rooms: { ...byId(ROOMS), ...byId(WAYS) }, doors: [DOOR],
  decks: [{ ring: CHOIR_DECK, floor: CHOIR, thick: CHOIR }, { ring: ALTAR_DECK, floor: ALTAR, thick: ALTAR }], stairs: [STEPS, UP],
  solids, signOut: 5.4, signUp: .6,
  plan: { floor: FLOOR, tour: TOUR },
});
