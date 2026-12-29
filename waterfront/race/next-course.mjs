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
 * going from race to race to race"). The course after this one: the next level that a podium earned (`next`, records.mjs
 * nextUp), else this course again when it is on the ladder, else (the opening race, Race Dax) the ladder's first. `ladder`:
 * the ladder's courses in order (ladder.mjs ladderOf).
 */
export function followOnId({ next = null, current = null, ladder = [] } = {}) {
  if (next) return next;
  if (current && ladder.some((c) => c.id === current)) return current;
  return ladder[0]?.id ?? current ?? null;
}
