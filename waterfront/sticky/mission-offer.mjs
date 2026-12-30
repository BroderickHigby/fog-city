// The results card at Fort Point offers the first mission (owner, 2026-12-24: the missions "to the demo as well",
// "really easy" to start). One press puts the player at its ring and starts it. The missions are the loops' module
// (waterfront/missions/, `globalThis.__fogMissions`), so each call here is safe when they are off or not loaded yet.
// Nothing of a mission shows during the loop itself.

import { deviceInHand } from '../key-names.mjs';
import { SECOND } from './second-game.mjs';

const ask = (missions, call, ...args) => {
  try { return missions?.[call]?.(...args) ?? null; } catch { return null; }
};

/** The mission for the card, `{ id, name }`, or null: then the card keeps its two buttons. */
export function cardMission(missions, at) {
  const o = ask(missions, 'offer', { x: at.x, z: at.z });
  return o?.id && o.name ? { id: o.id, name: o.name } : null;
}

/** Start it at once; if that cannot be now, the arrow leads there. Gives 'play', 'guide' or null. */
export function takeMission(missions, id) {
  if (ask(missions, 'play', id)) return 'play';
  return ask(missions, 'guide', id) ? 'guide' : null;
}

/** Does a mission run now (its start card to the end of its result)? Fares, the shift and the tips wait for it. */
export const missionLive = (missions) => Boolean(ask(missions, 'live'));

/** The story's next chapter (waterfront/story/) as the one next thing at the map: { x, z, label, key, color, offered, story }, or null. */
export function nextChapter(missions, touch = false, pad = deviceInHand() === 'pad') {
  const c = ask(missions, 'chapter');
  return c ? { x: c.x, z: c.z, label: touch ? c.brief ?? c.name : c.name, key: touch ? null : pad ? 'D-pad ↓' : 'Y', color: c.color, offered: Boolean(c.offered), story: c.id } : null;
}

/** Does the line under the map (`#sticky-next`) name the story's next chapter now? Its key counts only then: with a rider booked, or with
 *  the player's own goal on the map, the line is gone, and Y at the marker of a jump took the player to a mission across the city (issue
 *  573). Without that line in the page the key counts as ever. */
export const storyTold = (line) => !line || (!line.hidden && Boolean(line.dataset?.story) && line.checkVisibility?.() !== false);

/** Does the getaway follow the race by itself? Not for a player who is further in the story: then the offer names their next chapter. */
export function secondWanted(missions) {
  const c = ask(missions, 'chapter');
  return !c || c.id === SECOND.id;
}
