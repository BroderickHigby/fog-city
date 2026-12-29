// What the live check (smoke.mjs) asks of the start menu. Since #744 the city loads by itself behind the menu: the menu
// comes first and can be used, then the city loads, with no press and no picture over the menu. With ?bgLoad=0 the game
// waits for the press, as before.

/** Does this address let the city load behind the menu? (waterfront/menu-starts/online.js loadsBehindMenu) */
export const loadsBehindMenu = (address) => new URL(address).searchParams.get('bgLoad') !== '0';

/**
 * What is wrong with the start menu at the first look, or null. s: the page's state (smoke.mjs STATE):
 *   eagerGame   a file of the game was asked for, or its picture is there
 *   menuUsable  the start button can be seen, is not switched off, and a click on its middle reaches it
 *   gameAskedMs the first moment that a file of the game was asked for, or null; pageLoadedMs: when the page itself was loaded, or 0
 *   photo       the loading photo ({ loading }), or null
 */
export function menuFault(s, behind) {
  if (!s.online) return s.eagerGame ? 'The renderer loaded before choosing Play Online' : null;
  if (!s.menuUsable) return 'The start button could not be used when the start menu showed';
  if (!behind) return s.eagerGame ? 'The renderer loaded before choosing Play Online' : null;
  if (s.photo?.loading) return 'The loading photo covered the start menu before a press';
  if (s.gameAskedMs !== null && (!s.pageLoadedMs || s.gameAskedMs < s.pageLoadedMs)) return `The game was asked for before the start menu was loaded (${Math.round(s.gameAskedMs)} ms, menu ${Math.round(s.pageLoadedMs)} ms)`;
  return null;
}
