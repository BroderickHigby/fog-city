// Long, flat races for a smart trainer (owner on the trainer, 2026-12-29: "some of these races are too hard ... with the
// trainer. So there should be a lot longer races with maybe less curves"). Pure: no three.js, no DOM.
//  - The courses with `long` (courses.mjs) are 10 to 25 km on the flattest wide streets of the west side, with few corners.
//  - While a trainer is connected the race list puts them first, in their order in courses.mjs (the gentlest first); the
//    others follow nearest first. Without a trainer the list is nearest first, as before.

/** The car's speed at a trainer rider's hard watts, the speed a long race is timed at (m/s: 100 mph). */
export const TRAINER_PACE = 44.7;

/** About how many minutes `course` takes at TRAINER_PACE, whole minutes, at least 1. */
export const raceMinutes = (course) => Math.max(1, Math.round(course.length / TRAINER_PACE / 60));

/**
 * The race list's rows, `items` ({ course, dist } nearest first, courses.mjs coursesByDistance), for a rider:
 * with `trainer` the long courses first in `order` (their ids in courses.mjs order), then the rest as they came.
 */
export function trainerOrder(items, { trainer = false, order = [] } = {}) {
  if (!trainer) return items;
  const rank = (it) => { const i = order.indexOf(it.course.id); return i < 0 ? Infinity : i; };
  const long = items.filter((it) => it.course.long).sort((a, b) => rank(a) - rank(b));
  return [...long, ...items.filter((it) => !it.course.long)];
}

/** The lap the player is on, 1 to `course.laps`, on a closed course of more than one lap; 0 on any other. */
export const lapOf = (course, best) => {
  if (!course?.closed || !(course.laps > 1) || !(course.lapLength > 0)) return 0;
  return Math.min(course.laps, Math.max(1, Math.floor((best - course.start) / course.lapLength) + 1));
};
