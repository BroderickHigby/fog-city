// The pause menu by pad while it pauses a race. main.js reads the pad for the menu (menuPad: the d-pad moves,
// A chooses, B and Start close) on each sim step. In a race the open menu stops the sim (race/pause.mjs), so
// no step ran and the pad could not move in the menu or close it: a pad player who pressed Start in a race had
// to reach for the keyboard or the mouse (playthrough menu-pause-pad, 2026-12-14). The frame reads the pad for
// the menu itself while the sim does not step.

/** True when this drawn frame reads the pad for the menu: the menu is open and the sim does not step. */
export function menuPadThisFrame({ mode, menuOpen, simSteps }) {
  return Boolean(menuOpen) && !simSteps && mode !== 'intro' && mode !== 'flight';
}
