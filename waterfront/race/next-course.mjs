// The course of the race that starts now (race/index.js 'accept'). Pure: no three.js, no DOM.
// A pick from the course list wins. A rematch (the result card's Rematch button, or the horn on the
// card) races the same course again. Any other start (Dax's offer, Race Dax in the menu) is the
// Ferry Building to the Marina, the first course of the list (`fallback`).
export function nextCourseId({ pick = null, rematch = false, current = null, fallback = null } = {}) {
  if (pick) return pick;
  if (rematch && current) return current;
  return fallback;
}

/**
 * Race to race (owner, 2026-12-29, riding the trainer: "once they finish a race, have them go on to the next race ... keep
 * going from race to race to race"; 2026-12-30: "have the option to finish another race or do another race"). The "Next race"
 * after this one, which is never this one again ("Race again" is that): the next level that a podium earned (`next`,
 * records.mjs nextUp), else the ladder's course after this one (round to the first), else (the opening race, Race Dax) the
 * ladder's first. `ladder`: the ladder's courses in order (ladder.mjs ladderOf). A ladder of one races that one.
 */
export function followOnId({ next = null, current = null, ladder = [] } = {}) {
  if (next) return next;
  const at = ladder.findIndex((c) => c.id === current);
  if (at < 0) return ladder[0]?.id ?? current ?? null;
  return ladder[(at + 1) % ladder.length].id;
}

/**
 * A trainer rider's "Next race" (owner, 2026-12-30: "there should be a lot longer races with maybe less curves"): the long
 * courses (`long: true`, PR 850), the one after this one, round to the first; null when there are none (then followOnId).
 */
export function longOnId({ current = null, longs = [] } = {}) {
  if (!longs.length) return null;
  const at = longs.findIndex((c) => c.id === current);
  return longs[(at + 1) % longs.length].id;
}

/**
 * The "Next race" after `current` (race/index.js followOnCourse, the list after a race and its count all go by this one id): for a
 * trainer rider (`long`) the next long course, longOnId; for anyone else, or with no long courses, the ladder's next (`fieldNext`,
 * the result's own next, first), followOnId. `listed`: the courses of the list. After the opening race a player without a trainer
 * goes on to Level 1, a trainer rider to a long course (issue 833).
 */
export function nextAfter({ current = null, listed = [], long = false, fieldNext = null, ladderOf = (cs) => cs } = {}) {
  return (long ? longOnId({ current, longs: listed.filter((c) => c.long) }) : null)
    ?? followOnId({ next: fieldNext, current, ladder: ladderOf(listed) });
}
