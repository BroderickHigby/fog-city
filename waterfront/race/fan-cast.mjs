// Which race fans wear a skinned body this frame, and which body each wears. Pure: no three.js,
// no loading. The view (fans-view.js) hands in the fans in view, nearest first, and what is loaded.
//
// Why it exists (owner's Mac, 2026-12-14): the bodies were asked for only once a fan stood within
// 25 m, all at once, so the grid, the green light and the first seconds of the drive showed 60 jointed
// figures and no people. Now a fan whose own outfit is still loading borrows one that is already in
// memory, whichever came back first, and a fan who has a body keeps it until someone clearly nearer
// needs it. What is asked for, and when, is as it was (outfitsToLoad).

/** A fan this near (m from the eye) may take a body. */
export const NEAR_M = 25;
/** A fan who has a body keeps it out to here, so the edge of the ring does not flicker. */
export const KEEP_M = 30;
/** A fan without a body must be this much nearer than one with a body to take it from them. */
export const HOLD_M = 4;
/** At most this many fans in view share a borrowed outfit. Their heights, builds and poses differ. Three, so the first file back already dresses the three largest fans. */
export const TWINS = 3;

/**
 * The fans to draw as skinned bodies, and the outfit index of each.
 *   visible  fans in view, nearest first: { distance, own (its outfit index), cast (a borrowed index or
 *            undefined), held (drawn as a body last frame) }
 *   max      bodies allowed this frame
 *   ready    (index) => that outfit is loaded
 *   count    outfits in the roster
 * Returns a Map fan -> outfit index, at most `max` entries. Sets nothing on the fans.
 */
export function castFans(visible, max, ready, count) {
  const chosen = new Map();
  if (max <= 0) return chosen;
  const loaded = [];
  for (let i = 0; i < count; i++) if (ready(i)) loaded.push(i);
  if (!loaded.length) return chosen;
  const ranked = [];
  for (const f of visible) {
    if (f.distance < NEAR_M || (f.held && f.distance < KEEP_M)) ranked.push(f);
  }
  const rank = (f) => f.distance - (f.held ? HOLD_M : 0);
  ranked.sort((a, b) => rank(a) - rank(b));
  const worn = new Array(count).fill(0);
  const fixed = (f) => (f.cast !== undefined && ready(f.cast) ? f.cast : ready(f.own) ? f.own : -1);
  const wear = (f, index) => { chosen.set(f, index); worn[index]++; };
  // The loaded outfit fewest of the chosen wear, for a fan whose own is not in yet.
  const borrow = (f) => {
    let best = -1;
    for (let k = 0; k < loaded.length; k++) {
      // (start from a different outfit for each fan, so equal counts do not all pick the first)
      const index = loaded[(k + f.own) % loaded.length];
      if (worn[index] < TWINS && (best < 0 || worn[index] < worn[best])) best = index;
    }
    return best;
  };
  // The nearest `max` first. Those with no choice to make go in before the borrowers, so the count
  // of each outfit is known: their own, or the one they borrowed and are already seen in. A borrowed
  // body is kept while the fan is in view, so nobody changes face in front of the player when their
  // own outfit arrives.
  const front = ranked.slice(0, max);
  for (const f of front) { const index = fixed(f); if (index >= 0) wear(f, index); }
  for (const f of front) {
    if (chosen.has(f)) continue;
    const index = borrow(f);
    if (index >= 0) wear(f, index);
  }
  // Bodies left over (a borrower found every loaded outfit worn twice) go to the next fans out.
  for (let i = max; i < ranked.length && chosen.size < max; i++) {
    const f = ranked[i], own = fixed(f), index = own >= 0 ? own : borrow(f);
    if (index >= 0) wear(f, index);
  }
  return chosen;
}

/**
 * The outfits to ask for now: the own outfit of every fan inside the near ring, nearest first, that
 * nobody has asked for, until `max` of those fans have their own in memory. All at once and in no
 * queue, as the game did before borrowing: which file comes back first is not ours to know (one may
 * already be in the browser's cache, another waits behind the city's own files), and the first one
 * back, whichever it is, dresses the nearest fans. `state(index)` is undefined for an outfit never
 * requested. Returns outfit indexes, each once.
 *
 * (2026-12-14, the first cut of borrowing loaded three at a time from the nearest fan. In the built
 * game those three sat behind the start's other files for 12 to 15 s after the cars moved, nothing
 * else was asked for meanwhile, and no fan had a body; before, one of ten came back within a second.)
 */
export function outfitsToLoad(visible, max, state) {
  const ask = [];
  let dressed = 0;
  for (const f of visible) {
    if (f.distance >= NEAR_M) continue;
    const now = state(f.own);
    if (now === 'ready') { if (++dressed >= max) break; continue; }
    if (now === undefined && !ask.includes(f.own)) ask.push(f.own);
  }
  return ask;
}
