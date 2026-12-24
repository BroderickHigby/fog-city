// The names of keys in what the game says (no three.js, no DOM). At a keyboard "Sound on · M" tells the player that M
// does the same. A touch screen has no M: there the same button says "Sound on". Every label that ends in the name of a
// key is made here (key-names.spec-node.mjs looks for one that is not). In index.html the key stands in a
// <span class="key-name">, which style.css hides on a touch screen.
const coarse = globalThis.matchMedia?.('(pointer: coarse)') ?? null;

/** Is this a touch screen, with no keys to name? */
export const onTouch = () => Boolean(coarse?.matches);

/** `text` with the key that does the same, or on a touch screen `text` alone. */
export const withKey = (text, key, touch = onTouch()) => (touch ? text : text + ' · ' + key);
