// The road that rushes past (owner, 2026-12-25: 97 mph felt like 55 to 60; issue 540). Smooth asphalt shows the eye nothing that moves,
// so the lower half of the picture stood still at 100 mph. At speed the grit on the road shows as short streaks: each lies at one place
// on the street and passes at the car's true speed. Pure: no three.js, no DOM, no clock, no Math.random (road-rush-view.js draws it).
import { stream } from './speed-lines.mjs';

export const ROAD_RUSH = Object.freeze({
  count: 150,
  from: 20, to: 50, // m/s: none in town, whole at 112 mph
  most: .34, // how strong (alpha) at the most
  ahead: 34, behind: 9, side: 10, // metres of street round the car that carry it
  shutter: 1 / 34, // s: a streak is as long as the way the car goes in this time
  up: .035, // m over the road
});
/** How strong the streaks are at `v` m/s, 0 to 1. */
export const rushAt = (v) => { const t = Math.max(0, Math.min(1, (v - ROAD_RUSH.from) / (ROAD_RUSH.to - ROAD_RUSH.from))); return t * t * (3 - 2 * t); };

export function createRoadRush(seed = 5, count = ROAD_RUSH.count) {
  return { rand: stream(seed), marks: Array.from({ length: count }, () => ({ x: Infinity, y: 0, z: Infinity, size: 1 })), fresh: true };
}

/**
 * One drawn frame: `at` { x, z } the car, `way` { x, z } the unit vector it goes along, `ground` (x, z) the road's height. A mark that fell
 * behind, or off to the side, lies down again further on. Calls `moved(i, mark)` for each of those; the others stay where they are.
 */
export function stepRoadRush(state, at, way, ground, moved = () => {}) {
  const R = ROAD_RUSH, { marks, rand } = state; let lost = 0;
  const along = (m) => (m.x - at.x) * way.x + (m.z - at.z) * way.z, across = (m) => (m.z - at.z) * way.x - (m.x - at.x) * way.z;
  const gone = marks.map((m) => { const a = along(m), out = !(a > -R.behind && a < R.ahead + 4 && Math.abs(across(m)) < R.side + 2); lost += out ? 1 : 0; return out; });
  // (after a jump to another place they lie over the whole length at once, not all at its far end)
  const anew = state.fresh || lost > marks.length / 2;
  for (let i = 0; i < marks.length; i++) {
    if (!gone[i]) continue;
    const m = marks[i], a = anew ? -R.behind + rand() * (R.ahead + R.behind) : R.ahead - rand() * 3, c = (rand() * 2 - 1) * R.side;
    m.x = at.x + way.x * a - way.z * c; m.z = at.z + way.z * a + way.x * c; m.y = ground(m.x, m.z); m.size = .5 + rand();
    moved(i, m);
  }
  state.fresh = false;
  return state;
}
