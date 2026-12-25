// The names of keys in what the game says (no three.js, no DOM). At a keyboard "Sound on · 0" tells the player that 0
// does the same. A touch screen has no 0: there the same button says "Sound on". Every label that ends in the name of a
// key is made here (key-names.spec-node.mjs looks for one that is not). In index.html the key stands in a
// <span class="key-name">, which style.css hides on a touch screen.
const coarse = globalThis.matchMedia?.('(pointer: coarse)') ?? null;

/** Is this a touch screen, with no keys to name? */
export const onTouch = () => Boolean(coarse?.matches);

// A controller that is plugged in and a keyboard: the game names what the player used last (issue 561). A page starts with the
// controller when there is one. Nobody presses a key for a prompt that names a button, and the other way round.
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
// (looked at four times a second, however often it is asked)
const HOLD_MS = 250;
let held = null, heldAt = -Infinity;
/** deviceInHand() for what asks every frame. */
export const holding = (now = performance.now()) => { if (!(now - heldAt < HOLD_MS)) { heldAt = now; held = deviceInHand(globalThis, now); } return held; };

// With a controller in the hand the same labels name its buttons (pad-buttons.mjs). main.js says so as the player takes it up or puts it away.
const BUTTONS = Object.freeze({ F: 'Y', Space: 'A', 'R now': 'D-pad ↑ now' }); // (Space: the jump on foot)
let pad = false;
/** The player holds a controller, or no longer. True when that changed: the labels that are written once are written again. */
export const nameButtons = (on) => { const changed = pad !== Boolean(on); pad = Boolean(on); return changed; };
/** The controller's button for a key, or the key where the controller has none of its own. */
export const keyName = (key, button = BUTTONS[key]) => (pad && button ? button : key);

// Letters that are buttons of a controller too: with one in the hand "Join · Y" names the wrong button.
const LETTERS = /^[ABXY]$/;
/** `text` with the key that does the same (or the controller's button); `text` alone on a touch screen, and with a controller where the key's letter is another button of it. */
export const withKey = (text, key, touch = onTouch(), button = BUTTONS[key]) => (touch || (pad && !button && LETTERS.test(key)) ? text : text + ' · ' + keyName(key, button));
/** A prompt that begins with its key, such as "F · Get out" or "Space · Jump on": with a controller "Y · Get out", "A · Jump on". */
export const promptKeys = (label) => (pad ? label.replace(/^(F|Space) · /, (all, key) => BUTTONS[key] + ' · ') : label);

/** What does a thing, by the name on what the player holds: the key, the controller's button (`button`, where it is another one than
 *  BUTTONS has for that key), or '' on a touch screen: there the player presses the label itself. */
export const nameOf = (key, button = BUTTONS[key], device = holding()) => (device === 'touch' ? '' : (device === 'pad' ? button : key) ?? '');
/** `text` with that name: "Go · Y", "Go · A", "Go". */
export const withName = (text, key, button, device) => { const name = nameOf(key, button, device); return name ? text + ' · ' + name : text; };
