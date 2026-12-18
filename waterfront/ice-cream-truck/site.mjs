// The ice cream truck at Alamo Square (park-polish, 2026-11-30): parked at the north curb of Hayes Street,
// 30 m west of the Steiner corner (the park's south-east corner, a short walk from the Painted Ladies), its
// serving window to the park sidewalk. Pure: no three.js.
// (followups-1, 2026-11-30: it first stood on Steiner Street, which is on the Alamo race lap: the truck sat in
// the lap's lane and its queue within 6 m of the course. Hayes Street between Steiner and Scott is on no course.)
// The model is public/models/props/ice-cream-truck.glb (assets/blender/models/ice_cream_truck.py): front
// toward -z, the window on +x, 1.05 m behind the middle.

/** Centreline nodes of Hayes Street at Steiner and at Scott (roads.json edge c6822000). */
export const STEINER_NODE = [-3446.4, 2205.9];
export const SCOTT_NODE = [-3592.0, 2229.1];
const L = Math.hypot(SCOTT_NODE[0] - STEINER_NODE[0], SCOTT_NODE[1] - STEINER_NODE[1]);
/** Unit vector along Hayes, east to west, and the unit vector toward the park (north). */
export const WEST = [(SCOTT_NODE[0] - STEINER_NODE[0]) / L, (SCOTT_NODE[1] - STEINER_NODE[1]) / L];
export const NORTH = [-WEST[1], WEST[0]];
/** World [x, z] of a point s metres west along Hayes from the Steiner node and n metres north of the centre line. */
export function hayesPoint(s, n) {
  return [STEINER_NODE[0] + WEST[0] * s + NORTH[0] * n, STEINER_NODE[1] + WEST[1] * s + NORTH[1] * n];
}
/** Metres west along Hayes from the Steiner node, and north of the centre line (the westbound curb lane). */
export const TRUCK_S = 30, TRUCK_D = 4.4;
/** Facing west, down Hayes toward Scott: the curb side (+x of the model) is then the park side (north). */
export const TRUCK_HEADING = Math.atan2(WEST[0], -WEST[1]);
export const TRUCK_AT = hayesPoint(TRUCK_S, TRUCK_D);
/** Axles in the model (z, metres) and the serving window's middle. */
export const AXLES = Object.freeze([-2.2, 1.95]);
export const WINDOW_Z = 1.05;
/** The head of the queue on the park sidewalk, a pace from the window, and the bearing it faces (the window). */
export const QUEUE_AT = hayesPoint(TRUCK_S - WINDOW_Z, 6.35);
export const QUEUE_HEADING = TRUCK_HEADING - Math.PI / 2;
/** World [x, z] of a point in the truck's model frame (x right, z back). */
export function truckPoint(mx, mz) {
  const c = Math.cos(TRUCK_HEADING), s = Math.sin(TRUCK_HEADING);
  // rotation.y = -heading: x' = x cos h - z sin h ... with three's convention for -heading
  return [TRUCK_AT[0] + mx * c - mz * s, TRUCK_AT[1] + mx * s + mz * c];
}
