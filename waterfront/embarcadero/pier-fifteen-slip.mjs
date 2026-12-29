// The water between Piers 15 and 17 (owner, voice ride 2026-12-29: "The Exploratorium near Pier 15
// needs to be fixed"; issue 727). The 2010 survey still has the asphalt truck dock and parking lot
// that filled the slip: the shed record 201006.0000005 is a U round it, closed at the bay end by the
// connector building, and the ground inside was land. For the Exploratorium (2013) the Port took the
// deck out: open water now reaches from a plaza on the Embarcadero to the connector, crossed by two
// footbridges between the piers (SPUR, "Exploratorium at Piers 15 & 17"; Port of SF term sheet,
// 2008; Exploratorium press office, "Pier 15 project highlights").
//
// The ring below follows the shed's inner walls (its footprint, 201006.0000005) and stops at the
// plaza, PLAZA_DEPTH metres in from the Embarcadero. Collider ground and drawn ground take the same
// grade (landscape/north-grades.mjs): inside the ring the lattice drops under the bay.
import { pointInPolygon } from '../../src/sim/world.ts';

export const SLIP_TILE = 't-1_-2';
/** The shed's inner walls: Pier 15's north wall, the connector, Pier 17's south wall. */
const PIER15_WALL = [[-435, -634], [-276, -747]];
const PIER17_WALL = [[-468, -655], [-296, -775]];
/** Unit vector along the piers, out into the bay. */
const AXIS = [0.8165, -0.5772];
export const PLAZA_DEPTH = 16;
export const SLIP_FLOOR = -2.4;
const inward = ([x, z], d) => [x + AXIS[0] * d, z + AXIS[1] * d];

/** The open water, plaza edge first: Pier 15 side, out to the connector, back along Pier 17. */
export const SLIP_WATER = Object.freeze([
  inward(PIER15_WALL[0], PLAZA_DEPTH), PIER15_WALL[1], PIER17_WALL[1], inward(PIER17_WALL[0], PLAZA_DEPTH),
]);
/** The plaza between the slip and the Embarcadero promenade (paved, not lawn). */
export const SLIP_PLAZA = Object.freeze([PIER15_WALL[0], SLIP_WATER[0], SLIP_WATER[3], PIER17_WALL[0]]);
/** The plaza's water edge, Pier 15 to Pier 17. */
export const PLAZA_EDGE = Object.freeze([SLIP_WATER[0], SLIP_WATER[3]]);

const BOX = SLIP_WATER.reduce((b, [x, z]) => [Math.min(b[0], x), Math.min(b[1], z), Math.max(b[2], x), Math.max(b[3], z)], [Infinity, Infinity, -Infinity, -Infinity]);
export function inSlip(x, z) {
  return x >= BOX[0] && x <= BOX[2] && z >= BOX[1] && z <= BOX[3] && pointInPolygon(x, z, SLIP_WATER);
}

/** The ground at a lattice vertex: under the bay inside the slip, as surveyed elsewhere. */
export function slipGrade(x, z, height) {
  return inSlip(x, z) ? Math.min(height, SLIP_FLOOR) : height;
}

/**
 * The collider tile with the slip open: its lattice graded and marked as water. `heights: false`
 * marks the water only (the city's drawn tiles take the grade through their authored height).
 */
export function openSlipTile(tile, { heights: grade = true } = {}) {
  const field = tile?.ground;
  if (!field || tile.tileId !== SLIP_TILE) return tile;
  const heights = grade ? field.heights.slice() : field.heights;
  const water = field.water ? field.water.slice() : new Uint8Array(field.nx * field.nz);
  for (let j = 0; j < field.nz; j++) for (let i = 0; i < field.nx; i++) {
    const x = field.x0 + i * field.cellSizeM, z = field.z0 + j * field.cellSizeM;
    if (!inSlip(x, z)) continue;
    const k = j * field.nx + i;
    if (grade) heights[k] = Math.min(heights[k], SLIP_FLOOR);
    water[k] = 1;
  }
  return { ...tile, ground: { ...field, heights, water } };
}

/**
 * The slip's shore for the boundary walls: a closed ring round the water, so the car meets the
 * plaza edge as a quay wall and the water inside counts as open water (land rings run the other way).
 */
export function slipShore(boundary) {
  if (!boundary?.shore) return boundary;
  return { ...boundary, shore: [...boundary.shore, { closed: true, points: SLIP_WATER.map(p => [...p]).reverse() }] };
}
