import { distanceText } from '../units.mjs';
// Rows of the race result card (race/index.js) that depend on who raced. The "Gap" row is the gap to Dax
// (state.gapM, the duel's own count). In a rival's rematch Dax does not race, so the row is left out: the
// card's own rows give each car's time (playthrough progress-rematch-wes, 2026-12-14: "Gap 2734 m" after a
// rematch won by 20.6 s on a 2.9 km course).
/** The Gap row, or none: `rematch` is { rival } for a rematch, else null. */
export const gapRows = (gapM, rematch = null) => (rematch && rematch.rival !== 'dax' ? [] : [['Gap', distanceText(gapM)]]);

/** The rows of a long order worth showing: the first `top`, and `around` cars each way of the player: [{ place, ...row }]. Eight cars or fewer: all. */
export function orderWindow(rows, { top = 3, around = 2, all = 8 } = {}) {
  const placed = rows.map((r, i) => ({ ...r, place: i + 1 })), me = placed.findIndex((r) => r.player);
  if (placed.length <= all) return placed;
  return placed.filter((r, i) => i < top || (me >= 0 && Math.abs(i - me) <= around));
}
