// San Francisco City Hall as a house to walk into (../interiors/README.md).
import landmarks from '../../content/landmarks.json' with { type: 'json' };
import { toLocal } from '../../src/geo/project.ts';
import { createHouse } from '../interiors/house.mjs';
import { BAY, CHAMBER_CEILING, COURT_CEILING, DOOR, EDGE, ENTRY_CEILING, FLOOR, H, HIGH, LOW, RING, ROOMS, SECOND, SIDES, STAIR, THINGS, TOUR, VOID, WALL, WAYS, WEST, piers, rect } from './plan.mjs';

const entry = landmarks.landmarks.find((l) => l.id === 'city-hall'), RAIL = SECOND + 1.02, ATTIC = 26.4;
const on = (floor) => Object.fromEntries([...ROOMS, ...WAYS].filter((r) => r.floor === floor).map((r) => [r.id, r.ring]));
const solids = THINGS.map(({ kind, at: [u, v], hu, hv, top, floor, turn }, i) => ({ id: `${kind}-${i}`, top: floor + top, ...(floor > FLOOR ? { under: floor - .2 } : {}),
  ring: [[-hu, -hv], [-hu, hv], [hu, hv], [hu, -hv]].map(([a, b]) => (kind === 'desk' ? [u + a * Math.cos(turn) - b * Math.sin(turn), v + a * Math.sin(turn) + b * Math.cos(turn)] : [u + a, v + b])) }));
const over = (name, ring, under, top) => solids.push({ id: name, ring, under, top });

// The arches round the open space, on both floors: piers from floor to ceiling, a balustrade in each bay upstairs.
const strip = (side, a, b, d0, d1) => [side.at(a, d0), side.at(b, d0), side.at(b, d1), side.at(a, d1)];
for (const side of SIDES) {
  piers(side, side.id === 'e' ? H : EDGE).forEach(([a, b], i) => solids.push({ id: `pier-${side.id}-${i}`, ring: strip(side, a, b, 0, WALL), top: LOW + .3 }));
  piers(side).forEach(([a, b], i) => over(`pier-up-${side.id}-${i}`, strip(side, a, b, 0, WALL), SECOND - .2, HIGH));
  for (const b of side.bays) if (b < EDGE) over(`rail-${side.id}-${b}`, strip(side, b - BAY, b + BAY, .1, .5), LOW, RAIL);
  over('wall-over-' + side.id, strip(side, side.from, side.to, 0, WALL), HIGH - .6, 27);
}
for (const s of [-1, 1]) over('rail-landing-' + s, rect(Math.min(s * STAIR.half, s * H), EDGE - .1, Math.max(s * STAIR.half, s * H), EDGE + .3), LOW, RAIL);

// The grand staircase: nobody walks under it, and a stone rail runs up each side.
const [, foot] = STAIR.from, [, head] = STAIR.to, PIECES = 24;
for (let k = 0; k < PIECES; k++) {
  const a = foot + ((head - foot) * k) / PIECES, b = foot + ((head - foot) * (k + 1)) / PIECES, y = (v) => FLOOR + ((SECOND - FLOOR) * (v - foot)) / (head - foot);
  solids.push({ id: 'stair-' + k, ring: rect(-STAIR.half, a, STAIR.half, b), top: y(a) - .02 });
  for (const s of [-1, 1]) solids.push({ id: `stair-rail-${s}-${k}`, ring: rect(Math.min(s * STAIR.half, s * (STAIR.half + .4)), a, Math.max(s * STAIR.half, s * (STAIR.half + .4)), b), top: y(b) + .95 });
}

// Over the rooms, for the camera.
over('ceiling-entry', ROOMS[0].ring, ENTRY_CEILING, LOW + .3);
for (const [i, r] of [ROOMS[2], ROOMS[3]].entries()) over('ceiling-court-' + i, r.ring, COURT_CEILING, COURT_CEILING + .4);
over('ceiling-chamber', ROOMS[5].ring, CHAMBER_CEILING, CHAMBER_CEILING + .5);
const ringPieces = (v1) => [rect(-RING, -RING, -H, v1), rect(H, -RING, RING, v1), rect(-H, -RING, H, -H)];
ringPieces(WEST).forEach((ring, i) => over('ceiling-gallery-' + i, ring, HIGH, HIGH + .5));
for (const w of WAYS) over('head-' + w.id, w.ring, w.floor + w.height, w.floor === FLOOR ? LOW + .3 : HIGH);

// The outside walls as they are drawn, for those who walk round the building.
const HALF = [[12.3, -48], [12.3, -45.3], [15.3, -45.3], [15.3, -42.8], [48, -42.8], [48, -43.7], [63.6, -43.7], [63.6, -21.5], [62, -21.5], [62, 21.5], [63.6, 21.5], [63.6, 43.7], [48, 43.7], [48, 42.8], [15.3, 42.8], [15.3, 44.5], [12.3, 44.5], [12.3, 50.2]];
const outline = [...HALF, ...HALF.map(([u, v]) => [-u, v]).reverse()];
outline.forEach((a, i) => {
  const b = outline[(i + 1) % outline.length], [u0, u1] = [Math.min(a[0], b[0]), Math.max(a[0], b[0])], [v0, v1] = [Math.min(a[1], b[1]), Math.max(a[1], b[1])], front = v0 === -48 && v1 === -48, in_ = .55;
  if (front) solids.push({ id: 'front-n', ring: rect(u0, v0, -DOOR.half, DOOR.at[1]), top: ATTIC }, { id: 'front-s', ring: rect(DOOR.half, v0, u1, DOOR.at[1]), top: ATTIC });
  else if (u0 === u1) solids.push({ id: 'outside-' + i, ring: rect(u0 > 0 ? u0 - in_ : u0, v0, u0 > 0 ? u0 : u0 + in_, v1), top: ATTIC });
  else solids.push({ id: 'outside-' + i, ring: rect(u0, v0 > 0 ? v0 - in_ : v0, u1, v0 > 0 ? v0 : v0 + in_), top: ATTIC });
});

export const cityHallHouse = createHouse({
  id: 'city-hall', landmark: 'landmark:city-hall', at: toLocal(entry.lat, entry.lon), heading: entry.headingDeg,
  reach: 66, wallTop: LOW + .3, records: entry.replacesBuildingIds,
  rooms: on(FLOOR), doors: [DOOR],
  levels: [{ rooms: on(SECOND), floor: SECOND, thick: SECOND - LOW, wallTop: 27, decks: [...ringPieces(WEST), rect(-H, EDGE, H, WEST), ROOMS[5].ring, WAYS[3].ring] }],
  stairs: [STAIR], solids, signOut: 1.6, signUp: 1.1,
  plan: { floor: FLOOR, tour: TOUR, open: VOID },
});
