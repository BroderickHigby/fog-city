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
 * What a controller's A presses while a message lies over the game: the button "Try again" of "The game could not load" (#game-recovery, index.html) and of
 * "This takes longer than usual" on the loading photo (load-time/stands-still.mjs). Null: the message goes away by itself (the graphics pause for a
 * moment, main.js), and A is the boost. Undefined: there is no message.
 */
export function messageButton(doc) {
  const dialog = doc.getElementById('game-recovery');
  if (dialog?.open) return dialog.classList.contains('goes-on') ? null : doc.getElementById('retry-game');
  const retry = doc.getElementById('load-retry');
  return retry?.closest('#load-dock') ? retry : undefined;
}

/**
 * The cards of the taxi loop (sticky/index.js) that a controller answers: the run's results and the shift's total. The d-pad moves along
 * the buttons, A takes the one with the focus, B the last one, which is always the way back to the road ("Keep driving", "Drive free").
 */
export const CHOICE_CARDS = Object.freeze(['sticky-run-card', 'sticky-shift-card']);
/** What this frame's presses do on such a card with `count` buttons and the focus on number `at`: { focus } or { click }, or null. */
export function cardPress(e, { count, at, takes }) {
  if (!count) return null;
  if (e.up || e.down || e.left || e.right) return { focus: stepIndex(count, at, e.down || e.right ? 1 : -1) };
  if (takes && (e.a || e.b)) return { click: e.a ? at : count - 1 };
  return null;
}
/**
 * The keys that leave the pause menu's name row (its field and "Save name") for the game: Escape closes the
 * menu, the up and down arrows move the focus on. All other keys stay in the row, so typing a name drives
 * nothing. Without the arrows the focus could not leave the row by keys (playthrough menu-pause-keys,
 * 2026-12-14: the down arrow stayed on "Save name").
 */
export const PAUSE_NAME_PASS = Object.freeze(['Escape', 'ArrowUp', 'ArrowDown']);

/** The pause menu's time-and-weather row: the short name of each of the game's weather choices (index.js attachPauseTidy). */
export const PAUSE_TIMES = Object.freeze([['morning', 'Morning'], ['clear', 'Day'], ['golden', 'Golden'], ['dusk', 'Dusk'], ['blue-hour', 'Blue hour'], ['night', 'Night'], ['fog', 'Fog']]);
/**
 * The time-and-weather row's buttons from the Weather picker's choices ([[id, label]], in the picker's order): the short
 * name of PAUSE_TIMES where there is one, the picker's own name for any other. Every choice the picker has gets a button.
 */
export function skyChoices(choices) {
  const short = new Map(PAUSE_TIMES);
  return choices.map(([id, label]) => [id, short.get(id) ?? label]);
}
/**
 * The start menu's keys in a field: up and down leave a line of text and a checkbox for the next choice; every other key, and a field in
 * which the arrows count or slide, keeps its own.
 */
export const staysInField = (key, type) => type !== 'checkbox' && !(type === 'text' && (key === 'ArrowUp' || key === 'ArrowDown'));
/**
 * A press that belongs to a word still being put together: an accent, a language typed with more keys than letters. (Safari sends the
 * Enter that ends the word with isComposing already false. Its keyCode, 229, says what it is.)
 */
export const composing = (e) => Boolean(e.isComposing) || e.keyCode === 229;
/**
 * A key that a box inside the start menu hands on to the menu: up, down and Escape, and left and right on a list of choices. None
 * while a word is still being put together (an accent, a language typed with more keys than letters): those are the box's own.
 */
export const menuKey = (e) => !composing(e) && (PAUSE_NAME_PASS.includes(e.key)
  || e.target?.tagName === 'SELECT' && (e.key === 'ArrowLeft' || e.key === 'ArrowRight'));
