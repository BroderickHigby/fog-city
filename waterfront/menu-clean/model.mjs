// The clean start menu's plan (owner, 2026-12-01): one big first choice, a short row of the choices
// that matter, and everything else in "More". Nothing is deleted: an item this file does not know
// (a later build's button) goes to More, so the front of the menu stays short.
// Pure: no DOM. index.js reads the menu, asks arrangeMenu() where each item goes, and moves it.

/** The big first choice, in order of preference: the opening race, else free driving. */
export const PRIMARY = ['sticky-intro-race', 'drive'];
/** The short row under it: where to start, which car, graphics quality. */
export const FIELDS = ['intro-location', 'cab-style', 'intro-weather-quality'];
/** The small buttons beside More. */
export const SHORTCUTS = ['intro-garage', 'album-intro'];
/** Shown on the front only when they have something to say (a ?sight= link). */
export const CONTEXT = ['next-sight', 'sight-street-view'];
/** Known items that live in More, in this order; unknown items follow them. */
export const MORE = ['daily-card', 'tour', 'fly-start', 'intro-weather', 'qa-ride-start', 'board-panel', 'help'];

/** The front's labels for items whose own text is long. */
export const LABELS = { 'sticky-intro-race': 'Race', drive: 'Free drive', 'intro-location': 'Start', 'cab-style': 'Car', 'intro-weather-quality': 'Quality' };

/**
 * Where each present item goes. keys: the keys of the items in the menu now (ids, or 'daily-card',
 * 'board-panel', 'help'). Returns { primary, alt, fields, shortcuts, context, more } (lists of keys;
 * primary is one key or null). alt: free driving, when the race is the primary.
 */
export function arrangeMenu(keys) {
  const have = new Set(keys);
  const primary = PRIMARY.find((k) => have.has(k)) ?? null;
  const alt = primary === 'sticky-intro-race' && have.has('drive') ? 'drive' : null;
  const placed = new Set([primary, alt]);
  const take = (list) => list.filter((k) => have.has(k) && !placed.has(k) && placed.add(k));
  const fields = take(FIELDS), shortcuts = take(SHORTCUTS), context = take(CONTEXT), known = take(MORE);
  const more = [...known, ...keys.filter((k) => !placed.has(k))];
  return { primary, alt, fields, shortcuts, context, more };
}

/** The next item for the arrow keys or the d-pad: wraps at the ends; from nothing, the first or last. */
export function stepIndex(count, at, direction) {
  if (!count) return -1;
  if (at < 0) return direction > 0 ? 0 : count - 1;
  return (at + direction + count) % count;
}

/** The gamepad's menu buttons this frame, as presses (edges): { up, down, left, right, a, b }. */
export function padEdges(pad, held) {
  const axis = pad?.axes?.[1] ?? 0, side = pad?.axes?.[0] ?? 0;
  const now = {
    up: !!pad?.buttons?.[12]?.pressed || axis < -0.6, down: !!pad?.buttons?.[13]?.pressed || axis > 0.6,
    left: !!pad?.buttons?.[14]?.pressed || side < -0.6, right: !!pad?.buttons?.[15]?.pressed || side > 0.6,
    a: !!pad?.buttons?.[0]?.pressed, b: !!pad?.buttons?.[1]?.pressed,
  };
  const out = {};
  for (const k of Object.keys(now)) { out[k] = now[k] && !held[k]; held[k] = now[k]; }
  return out;
}

/**
 * A card that comes up over the road (a run's results) takes A and B only after .6 s without a press of them: at the finish line
 * a player still presses A to boost and B to drift. since: when the quiet began, null on the card's first frame.
 */
export const CARD_QUIET_MS = 600;
export function cardQuiet(since, now, pressed) {
  if (since === null) return { since: now, takes: false };
  const takes = now - since >= CARD_QUIET_MS;
  return { since: pressed && !takes ? now : since, takes };
}

/**
 * The keys that leave the pause menu's name row (its field and "Save name") for the game: Escape closes the
 * menu, the up and down arrows move the focus on. All other keys stay in the row, so typing a name drives
 * nothing. Without the arrows the focus could not leave the row by keys (playthrough menu-pause-keys,
 * 2026-12-14: the down arrow stayed on "Save name").
 */
export const PAUSE_NAME_PASS = Object.freeze(['Escape', 'ArrowUp', 'ArrowDown']);
