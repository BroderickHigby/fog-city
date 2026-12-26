// A waving rider is booked when the cab stands by them: after a run over 2.2 m/s (main.js `pullOverArmed`),
// within 5.4 m of their stop, under 0.45 m/s, for HAIL_DWELL s. Not while the pause menu is open: the player
// opened it on purpose, and a booking then closed it under them (playthrough keyboard crew, finding 6,
// 2026-12-15: menu-pause-pad, menu open on "Morning", then closed 0.85 s later). The wait starts again at 0
// when the menu closes. Pure: no DOM.

/** Seconds the cab stands by a waving rider before the rider is booked. */
export const HAIL_DWELL = .85;

/**
 * The time the cab has stood by the rider after one step of `dt` s. `dwell`: the time before the step;
 * at: { armed, close, speed (m/s), waitingFor (a wait that holds the cab), menuOpen }.
 */
export function hailDwell(dwell, { armed, close, speed, waitingFor, menuOpen }, dt) {
  return armed && close && Math.abs(speed) < .45 && !waitingFor && !menuOpen ? dwell + dt : 0;
}
