// The Fourth Street Bridge (Peter R. Maloney Bridge) over Mission Creek, between Berry St
// and Channel St. A Strauss vertical overhead counterweight bascule of 1917: one pony-truss
// leaf of 28.7 m, 62.5 m end to end, its bridge seats and counterweight towers on the north
// bank (Structurae; HistoricBridges.org; the HMDB marker "Operation of the Fourth Street
// Bridge"). It carries two traffic lanes, the T Third light rail and a walk on each side.
//
// The ten-metre DEM has open water across the whole crossing, so without a deck a cab on
// 4th St drove into the creek and the water crash put it back on the bank (owner's ride,
// Dec 28 2026). Here the deck is a collider like the Lefty O'Doul deck (streets.mjs): the
// tyres, the walkers and the water test all find it.
import { pointInPolygon } from '../../src/sim/world.ts';

export const FOURTH_EDGES = ['c270002', 'c271000'];
export const FOURTH_HEIGHT = 3.68;
/** Half width of the deck to the outside of the walks. */
export const FOURTH_HALF_WIDTH = 9.6;
/** The pony trusses stand between the carriageway and the walks. */
export const FOURTH_TRUSS = 7.25;

// DataSF 4th St centreline (c270002, c271000) from Berry St south to Channel St.
const alignment = [[30.38, 2187.96], [119.24, 2272.37], [157.52, 2310.83]];
const directions = alignment.slice(1).map(([x, z], i) => {
  const dx = x - alignment[i][0], dz = z - alignment[i][1], length = Math.hypot(dx, dz);
  return { nx: -dz / length, nz: dx / length, ux: dx / length, uz: dz / length, length };
});
const stations = [0];
for (const { length } of directions) stations.push(stations.at(-1) + length);
const normals = alignment.map((_, i) => {
  const a = directions[Math.max(0, i - 1)], b = directions[Math.min(i, directions.length - 1)];
  const den = 1 + a.nx * b.nx + a.nz * b.nz;
  return [(a.nx + b.nx) / den, (a.nz + b.nz) / den];
});

/** Stations (metres south from Berry St) of the parts of the crossing. */
export const FOURTH = {
  deckFrom: 80,       // north abutment: the street is still at its own grade here
  towers: 96.5,       // the counterweight towers and the bridge seats on the north bank
  leafFrom: 99.5,     // the heel of the bascule leaf
  leafTo: 128.2,      // its toe on the south rest pier (28.7 m)
  deckTo: 166,        // south abutment by Channel St
};

/** The point `across` metres right of the centreline (looking south) at `station`. */
export function fourthXZ(station, across = 0) {
  const i = Math.max(0, Math.min(directions.length - 1, stations.findLastIndex(s => s <= station)));
  const t = (station - stations[i]) / directions[i].length;
  const at = (j, axis) => alignment[j][axis] + across * normals[j][axis];
  return [at(i, 0) + (at(i + 1, 0) - at(i, 0)) * t, at(i, 1) + (at(i + 1, 1) - at(i, 1)) * t];
}
/** Station and offset of a point (nearest piece of the centreline). */
export function fourthStation(x, z) {
  let best = null;
  directions.forEach((d, i) => {
    const [ax, az] = alignment[i];
    const along = Math.max(0, Math.min(d.length, (x - ax) * d.ux + (z - az) * d.uz));
    const across = (x - ax) * d.nx + (z - az) * d.nz;
    const px = ax + d.ux * along, pz = az + d.uz * along, gap = Math.hypot(x - px, z - pz);
    if (!best || gap < best.gap) best = { s: stations[i] + along, d: across, gap };
  });
  return best;
}
/** A strip of the crossing from station a to b, between offsets inner and outer, as a polygon. */
export function fourthRing(a, b, inner, outer) {
  const cuts = [a, ...stations.filter(s => s > a && s < b), b];
  return [...cuts.map(s => fourthXZ(s, inner)), ...cuts.toReversed().map(s => fourthXZ(s, outer))];
}
const footprint = fourthRing(FOURTH.deckFrom, FOURTH.deckTo, -FOURTH_HALF_WIDTH, FOURTH_HALF_WIDTH);
const box = footprint.reduce((b, [x, z]) => [Math.min(b[0], x), Math.min(b[1], z), Math.max(b[2], x), Math.max(b[3], z)], [Infinity, Infinity, -Infinity, -Infinity]);

export function onFourthDeck(x, z) {
  return x >= box[0] && x <= box[2] && z >= box[1] && z <= box[3] && pointInPolygon(x, z, footprint);
}
/** The deck's height where it is, else null (water-crash.mjs: no water under a deck). */
export function fourthDeckHeight(x, z) {
  return onFourthDeck(x, z) ? FOURTH_HEIGHT : null;
}

// The colliders: the deck slab, the pony trusses beside the carriageway, the walks' outer
// handrails and the two counterweight towers. A cab that leaves the lanes meets steel, not water.
function solid(id, ring, baseY, topY) {
  return { id, footprint: ring, baseY, underY: baseY, topY };
}
export const fourthSolids = [
  solid('fourth-street-deck', footprint, FOURTH_HEIGHT - .7, FOURTH_HEIGHT),
  ...[-1, 1].flatMap(side => [
    solid('fourth-street-truss-' + side, fourthRing(FOURTH.leafFrom, FOURTH.leafTo, side * (FOURTH_TRUSS - .18), side * (FOURTH_TRUSS + .18)), FOURTH_HEIGHT, FOURTH_HEIGHT + 2.75),
    solid('fourth-street-rail-' + side, fourthRing(FOURTH.deckFrom + 2, FOURTH.deckTo - 2, side * (FOURTH_HALF_WIDTH - .3), side * (FOURTH_HALF_WIDTH - .05)), FOURTH_HEIGHT, FOURTH_HEIGHT + 1.15),
    solid('fourth-street-tower-' + side, fourthRing(FOURTH.towers - 1.1, FOURTH.towers + 1.1, side * (FOURTH_TRUSS - .55), side * (FOURTH_TRUSS + .85)), FOURTH_HEIGHT, FOURTH_HEIGHT + 15.2),
  ]),
];

// The terrain under the abutments: the tyres meet the deck at its own height, with no lip,
// where the mapped grade sags towards the banks. Only dry lattice samples change; the creek
// keeps its water, so the ground mesh still leaves the channel open under the deck.
export function fourthApproachGrade(x, z, height) {
  if (x < 20 || x > 175 || z < 2178 || z > 2325) return height;
  const at = fourthStation(x, z);
  if (!at || Math.abs(at.d) > FOURTH_HALF_WIDTH + 6) return height;
  const w = Math.max(0, Math.min(1, (FOURTH_HALF_WIDTH + 6 - Math.abs(at.d)) / 6,
    Math.min((at.s - (FOURTH.deckFrom - 14)) / 14, ((FOURTH.deckTo + 14) - at.s) / 14)));
  return height + Math.max(FOURTH_HEIGHT - height, 0) * w * w * (3 - 2 * w);
}
