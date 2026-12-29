// S3, the start-menu card of the daily shift: when it must be built again. Pure: no DOM.
// The card's countdown ("New shift in 4:05:09") changes each second. Building the whole card again each
// second took the keyboard and pad focus off its buttons, so a keyboard or pad player could not press
// "Start today's shift" (playthrough daily-shift, 2026-12-14). Now only the countdown's text changes,
// and the card is built again only when something else on it changes.

/** What the card shows apart from its countdown. Two equal keys: the same card. */
export function menuCardKey(d) {
  return JSON.stringify([d.day, d.rule?.id ?? null, d.streak ?? 0, d.best ?? 0, Boolean(d.ready), Boolean(d.running), Boolean(d.online), Boolean(d.boardOn), d.stepsDone ?? 0]);
}

/** The button to focus in a new card: the same place as the focused one in the old card, or -1. */
export function focusIndexAfter(oldIndex, newCount) {
  return Number.isInteger(oldIndex) && oldIndex >= 0 && newCount > 0 ? Math.min(oldIndex, newCount - 1) : -1;
}

/**
 * Where an arrow key moves the focus inside the card: right and left go between its two buttons, which stand side by side. Up and down
 * are the start menu's own: they go through all its items (menu-clean/index.js). Until 2026-12-29 the card kept them too, and neither
 * the keys nor a controller got past it in the menu's More view (issue 772).
 */
export function cardStep(key) {
  return key === 'ArrowRight' ? 1 : key === 'ArrowLeft' ? -1 : 0;
}
