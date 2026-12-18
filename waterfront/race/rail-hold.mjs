// Race Dax: the rails held for a race (drive notes 2026-11-29: "hold the streetcars and cable cars that
// would enter the race course: they wait at a stop before the course and go on after the race").
// held(x, z) is true on a course's carriageway and RAIL_HOLD.margin m past its kerbs; the streetcar and
// cable car steps (streetcar/service.mjs, cable-car/service.mjs) stop a car short of such a point, at
// its platform or stop when it is there. Pure: no three.js, no DOM.
export const RAIL_HOLD = Object.freeze({ margin: 3, cell: 4, step: 2, ends: 30 });

/** held(x, z) for `course` (courses.mjs): a grid of RAIL_HOLD.cell m cells over its carriageway, built once. */
export function railHoldFor(course) {
  const r = course.route, C = RAIL_HOLD.cell, cells = new Set();
  const from = Math.max(0, course.start - RAIL_HOLD.ends), to = course.closed ? course.start + course.lapLength : Math.min(r.length, course.finish + RAIL_HOLD.ends);
  for (let s = from; s <= to; s += RAIL_HOLD.step) {
    const half = r.street(s).width / 2 + RAIL_HOLD.margin;
    for (let o = -half; o <= half + 1e-9; o += RAIL_HOLD.step) { const p = r.at(s, o); cells.add(Math.floor(p.x / C) + ',' + Math.floor(p.z / C)); }
  }
  const held = (x, z) => cells.has(Math.floor(x / C) + ',' + Math.floor(z / C));
  held.cells = cells.size;
  return held;
}
