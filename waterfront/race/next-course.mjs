// The course of the race that starts now (race/index.js 'accept'). Pure: no three.js, no DOM.
// A pick from the course list wins. A rematch (the result card's Rematch button, or the horn on the
// card) races the same course again. Any other start (Dax's offer, Race Dax in the menu) is the
// Ferry Building to the Marina, the first course of the list (`fallback`).
export function nextCourseId({ pick = null, rematch = false, current = null, fallback = null } = {}) {
  if (pick) return pick;
  if (rematch && current) return current;
  return fallback;
}
