// Steiner Street in front of Postcard Row (postcard pass, 2026-11-30): the apartment house on the Hayes corner,
// the cobra street lamps on the park curb, and the parked cars on both curbs. Pure: no three.js.
//
// Street frame (site.mjs): s metres along Steiner from the Grove node toward Hayes (the Hayes node is 104 m on),
// d metres east of the centre line (negative: the park side). The carriageway is 11 m wide.
// Photographs (Wikimedia Commons, SOURCES.md): 2022 row series (Dietmar Rabich) and the September view from the
// park lawn: cars park along both curbs, most along the park curb; the cobra lamps stand on the park sidewalk
// with their arms over the street; the corner apartment house is cream, eight storeys over a tan garage storey,
// with a column of stacked balconies at its north end next to 710.
import { streetPoint, ALONG } from './site.mjs';

/** The apartment house on the Hayes corner: the city footprint it replaces and its extent in the street frame. */
export const CORNER_APARTMENTS = Object.freeze({
  footprint: '201006.0008586',
  s0: 61.2, s1: 93.4, // along Steiner (the footprint), north end 0.8 m from 710
  back: 21.8, // rear wall, metres east of the centre line
  top: 94.5, // roof height (city footprint topY)
  paint: { body: '#e8dfc6', band: '#cdb88f', trim: '#f4efe2', base: '#bba77f', cornice: '#efe7d3', sash: '#f1eee6', rail: '#3b3d3f', roof: '#6c6a66', door: '#5c544a' },
});

/** Cobra lamps on the park sidewalk, 0.5 m behind the curb, arms reaching east over the street. */
export const STEINER_LAMPS = Object.freeze([6, 28, 50, 75, 97].map((s) => ({ s, d: -6.0 })));
/** Lamp head height above the sidewalk (the mast model at scale LAMP_SCALE) and the arm's reach. */
export const LAMP_SCALE = 1.2;
// The lens of public/models/street/lamp-cobra.glb sits 1.82 m out along the arm (model -z).
export const LAMP_REACH = 1.82 * LAMP_SCALE;

/** Model yaw for a lamp whose arm (model -z) points east across Steiner, toward the row. */
export function lampYaw() {
  // The arm points along -TOWARD (east); model -z maps to (-sin y, -cos y).
  const ex = ALONG[1], ez = -ALONG[0]; // -TOWARD = (ALONG[1], -ALONG[0])
  return Math.atan2(-ex, -ez);
}

/** World [x, z] of a lamp's foot and of its lens (the head over the street). */
export function lampPoints(l) {
  const foot = streetPoint(l.s, l.d), lens = streetPoint(l.s, l.d + LAMP_REACH);
  return { foot, lens };
}

/** FNV-1a: a stable seed per slot (the same hash as parked.mjs). */
export function slotHash(text) {
  let value = 2166136261;
  for (const c of text) value = Math.imul(value ^ c.charCodeAt(0), 16777619);
  return value >>> 0;
}

/**
 * Parking slots on both curbs. Park curb (west, side 'W'): every 6.2 m from Grove to the Hayes crosswalk, less the
 * ice cream truck's spot (s 59 to 73) and about one slot in five left empty. Row curb (east, side 'E'): only in
 * front of the corner apartments (the houses' garage driveways keep the rest of the curb clear).
 * Heading: cars face the way traffic runs on their side (park curb southbound, row curb northbound).
 */
export function parkingSlots({ truck = [59, 73] } = {}) {
  const out = [];
  for (let s = 9.5, i = 0; s <= 96; s += 6.2, i++) {
    if (s > truck[0] && s < truck[1]) continue;
    const id = 'alamo-parked:W:' + i, h = slotHash(id);
    if (h % 5 === 0) continue;
    out.push({ id, s, side: 'W', seed: h });
  }
  for (const [i, s] of [[0, 66.5], [1, 73.2], [2, 86.8]].map(([i, s]) => [i, s])) {
    const id = 'alamo-parked:E:' + i;
    out.push({ id, s, side: 'E', seed: slotHash(id) });
  }
  return out;
}

/** Centre [x, z] and heading of a car of the given width in a slot (0.22 m from the curb, like parked.mjs). */
export function slotPose(slot, widthM) {
  const off = 5.5 - widthM / 2 - 0.22;
  const d = slot.side === 'W' ? -off : off;
  const [x, z] = streetPoint(slot.s, d);
  const heading = slot.side === 'W' ? Math.atan2(ALONG[0], -ALONG[1]) : Math.atan2(-ALONG[0], ALONG[1]);
  return { x, z, heading };
}
