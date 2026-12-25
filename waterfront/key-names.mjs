// The names of keys in what the game says (no three.js, no DOM). At a keyboard "Sound on · 0" tells the player that 0
// does the same. A touch screen has no 0: there the same button says "Sound on". Every label that ends in the name of a
// key is made here (key-names.spec-node.mjs looks for one that is not). In index.html the key stands in a
// <span class="key-name">, which style.css hides on a touch screen.
const coarse = globalThis.matchMedia?.('(pointer: coarse)') ?? null;

/** Is this a touch screen, with no keys to name? */
export const onTouch = () => Boolean(coarse?.matches);

// A controller that is plugged in and a keyboard: the game names what the player used last. (A page starts with the
// controller when there is one.) Nobody presses a key for a prompt that names a button, and the other way round.
const used = { keys: 0, pad: 0 };
/** A key was pressed (`at`: ms). */
export const usedKeys = (at = performance.now()) => { used.keys = at; };
globalThis.addEventListener?.('keydown', () => usedKeys(), true);

/** What the player holds: 'pad', 'touch' or 'keys'. Also looks at the controllers: ask it a few times a second. */
export function deviceInHand(env = globalThis, now = performance.now()) {
  try {
    let plugged = false;
    for (const p of env.navigator?.getGamepads?.() ?? []) {
      if (!p?.connected) continue;
      plugged = true;
      if (p.buttons?.some((b) => b?.pressed || b?.value > 0.3) || p.axes?.slice(0, 4).some((a) => Math.abs(a) > 0.4)) used.pad = now;
    }
    if (plugged && used.pad >= used.keys) return 'pad';
  } catch { /* (no gamepad access) */ }
  if (env.matchMedia?.('(pointer: coarse)')?.matches || env.document?.body?.classList?.contains?.('touch')) return 'touch';
  return 'keys';
}
/** Is a controller plugged in, used or not? */
export function padPlugged(env = globalThis) {
  try { return [...(env.navigator?.getGamepads?.() ?? [])].some((p) => p && p.connected); } catch { return false; }
}

/** The controller's button for a key (main.js, start-menu.js fillControlGuide). A key that is not here has none: then the words stand alone. */
const PAD = { E: 'X', F: 'B', T: 'View', R: 'D-pad ↑', 'R now': 'D-pad ↑ now', Space: 'Y', G: 'LB', Esc: 'Start' };
/** Another button for a key: with guns the jump is on A. */
export const padNames = (more) => { Object.assign(PAD, more); };

/** `text` with the key or the controller's button that does the same, or on a touch screen `text` alone. */
export const withKey = (text, key, touch = onTouch(), pad = !touch && deviceInHand() === 'pad') => {
  const name = touch ? null : pad ? PAD[key] : key;
  return name ? text + ' · ' + name : text;
};
/** A prompt that begins with its key ("F · Get in"), with what the player holds: "B · Get in". */
export const inHand = (label, pad = !onTouch() && deviceInHand() === 'pad') =>
  (pad ? label.replace(/(^|   )(E|F|G|R|T|C|Space) · /g, (_, before, key) => before + (PAD[key] ? PAD[key] + ' · ' : '')) : label);

// (what the player holds, for a label that is up: looked at four times a second, however often it is asked)
const HOLD_MS = 250;
let held = null, heldAt = -Infinity;
/** deviceInHand() for what asks every frame. */
export const holding = (now = performance.now()) => { if (!(now - heldAt < HOLD_MS)) { heldAt = now; held = deviceInHand(globalThis, now); } return held; };
/** What does a thing, by the name on what the player holds: the key, the controller's button (`button`, where it is another one than
 *  PAD has for that key), or '' on a touch screen: there the player presses the label itself. */
export const nameOf = (key, button = PAD[key], device = holding()) => (device === 'touch' ? '' : (device === 'pad' ? button : key) ?? '');
/** `text` with that name: "Go · Y", "Go · A", "Go". */
export const withName = (text, key, button, device) => { const name = nameOf(key, button, device); return name ? text + ' · ' + name : text; };
