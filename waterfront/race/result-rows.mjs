// Rows of the race result card (race/index.js). At most ten, so that with the place and the prize above them the card
// is no longer than twelve lines (owner, 2026-12-24: "way too much text"): the money, the time, and the cars round the
// player. The gap to Dax, the drifts, the boost and the moves were rows too; the order's own times say the gap.
export const CARD_ROWS = 10;

/** The card's rows. `money`, `best`, `news` (the rivals' lines, a rematch offer: the first two): rows [label, text]; `order`: orderWindow()'s. */
export function resultCardRows({ money, balance, time, best = [], order = [], news = [] }) {
  const head = [...money, ['Balance', balance], ['Time', time], ...best], said = news.slice(0, 2);
  return [...head, ...order.slice(0, Math.max(0, CARD_ROWS - head.length - said.length)), ...said].slice(0, CARD_ROWS);
}

/** The rows of a long order worth showing: the first `top`, and `around` cars each way of the player: [{ place, ...row }]. Eight cars or fewer: all. */
export function orderWindow(rows, { top = 3, around = 2, all = 8 } = {}) {
  const placed = rows.map((r, i) => ({ ...r, place: i + 1 })), me = placed.findIndex((r) => r.player);
  if (placed.length <= all) return placed;
  return placed.filter((r, i) => i < top || (me >= 0 && Math.abs(i - me) <= around));
}
