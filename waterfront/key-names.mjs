// The names of keys in what the game says (no three.js, no DOM). At a keyboard "Sound on · M" tells the player that M
// does the same. A touch screen has no M: there the same button says "Sound on". Every label that ends in the name of a
// key is made here (key-names.spec-node.mjs looks for one that is not). In index.html the key stands in a
// <span class="key-name">, which style.css hides on a touch screen.
const coarse = globalThis.matchMedia?.('(pointer: coarse)') ?? null;

/** Is this a touch screen, with no keys to name? */
export const onTouch = () => Boolean(coarse?.matches);

// With a controller the same labels name its buttons (pad-buttons.mjs). main.js says so as one comes and goes.
const BUTTONS = Object.freeze({ F: 'Y', Space: 'A', 'R now': 'D-pad ↑ now' }); // (Space: the jump on foot)
let pad = false;
/** A controller is connected, or no longer. True when that changed: the labels that are written once are written again. */
export const nameButtons = (on) => { const changed = pad !== Boolean(on); pad = Boolean(on); return changed; };
/** The controller's button for a key, or the key where the controller has none of its own. */
export const keyName = (key, button = BUTTONS[key]) => (pad && button ? button : key);

// Letters that are buttons of a controller too: with one in the hand "Join · Y" names the wrong button.
const LETTERS = /^[ABXY]$/;
/** `text` with the key that does the same (or the controller's button); `text` alone on a touch screen, and with a controller where the key's letter is another button of it. */
export const withKey = (text, key, touch = onTouch(), button = BUTTONS[key]) => (touch || (pad && !button && LETTERS.test(key)) ? text : text + ' · ' + keyName(key, button));
/** A prompt that begins with its key, such as "F · Get out" or "Space · Jump on": with a controller "Y · Get out", "A · Jump on". */
export const promptKeys = (label) => (pad ? label.replace(/^(F|Space) · /, (all, key) => BUTTONS[key] + ' · ') : label);
