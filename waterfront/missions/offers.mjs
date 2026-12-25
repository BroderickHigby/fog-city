// Which mission a player is offered, and which one comes next. Pure: the table's rows, what has been done, where the player is.

/** Every place where a mission starts, one object each: { id, spot (its number in the row), x, z, heading, place, row }. */
export const attachRowSpots = (rows) => rows.flatMap((row) => row.spots.map((s, spot) => Object.freeze({ id: row.id, spot, x: s.x, z: s.z, heading: s.heading, place: s.place, row })));

/** The spot of a row that is nearest to { x, z }: { spot (its number), x, z, meters }. */
export function nearestSpot(row, at) {
  let best = null;
  row.spots.forEach((s, i) => { const meters = Math.hypot(s.x - at.x, s.z - at.z); if (!best || meters < best.meters) best = { spot: i, x: s.x, z: s.z, meters }; });
  return best;
}

/**
 * The best mission to offer a player at `at`: one they have not done comes before one they have; of those the nearest; and of the ones
 * they have done the one with the fewest stars. `done(id)`: { done, stars } or null. `not`: ids to leave out. `within` (m): no further.
 */
export function bestOffer(rows, done, at, { not = [], within = Infinity } = {}) {
  let best = null;
  rows.forEach((row, order) => {
    if (not.includes(row.id)) return;
    const near = nearestSpot(row, at), record = done(row.id);
    if (!near || near.meters > within) return;
    // (a mission not done: how far; one done: after all of those, by its stars, then how far)
    const rank = (record?.done ? 1e6 * (1 + (record.stars ?? 0)) : 0) + near.meters + order / 100;
    if (!best || rank < best.rank) best = { row, rank, ...near };
  });
  return best;
}

/** What "Next" on the result of `id` starts: the next in the table that has not been done, else as bestOffer() says. */
export function nextAfter(rows, done, id, at) {
  const from = rows.findIndex((r) => r.id === id), n = rows.length;
  for (let k = 1; k < n; k++) {
    const row = rows[(from + k) % n];
    if (row.id !== id && !done(row.id)?.done) return { row, ...nearestSpot(row, at) };
  }
  return bestOffer(rows, done, at, { not: [id] });
}

/** What the player has done: { [id]: { done, stars (the most), best (cents, the most), plays } }, kept in the browser. */
export function createRecord(store, key = 'fogcity.missions.v1') {
  let all = {};
  try { const read = JSON.parse(store?.getItem(key) ?? '{}'); if (read && typeof read === 'object') all = read; } catch { /* damaged, or a private window */ }
  const num = (v) => (Number.isFinite(v) ? v : 0);
  const of = (id) => { const r = all[id]; return r && typeof r === 'object' ? { done: Boolean(r.done), stars: num(r.stars), best: num(r.best), plays: num(r.plays) } : null; };
  const write = () => { try { store?.setItem(key, JSON.stringify(all)); } catch { /* this session only */ } };
  return {
    of,
    /** A mission has ended. Returns { first (done for the first time), best (more pay than ever before, and not the first) }. */
    add(id, { won, stars = 0, cents = 0 }) {
      const was = of(id) ?? { done: false, stars: 0, best: 0, plays: 0 };
      all[id] = { done: was.done || won, stars: Math.max(was.stars, won ? stars : 0), best: Math.max(was.best, won ? cents : 0), plays: was.plays + 1 };
      write();
      return { first: won && !was.done, best: won && was.done && cents > was.best };
    },
    count: () => Object.keys(all).filter((id) => of(id)?.done).length,
  };
}
