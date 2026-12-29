// What the game writes on the screen in each frame, at the lowest price for the browser (air-perf, 2026-12-24).
//
// Many modules set what stands on the screen: the place, the speed, the cash, and every card that is put away just now
// ("hidden = true" in each frame). Most of these writes change nothing, some 450 a second in free roam. The browser does
// not look: it takes the text out and puts the same one in, or sets the attribute again, and then works out the styles of
// the whole screen, because the style sheets ask the body and #hud for their hidden parts with :has().
//
// Here, for every module of the page:
// - textContent with the text that is there already, and hidden with the state that is there already, are left out;
// - another text goes into the text node that is there. That is a new layout of the words, but no new styles.
//
// Measured in the full game on a phone's screen (844 x 390, Chromium, the 3D drawing off), styles and layout: 25 ms of
// each second in free roam and 42 ms in a fare before (1.2 and 1.7 ms a frame), 1 and 4 ms a second with it.
//
// Everything else goes on as before: an element that holds more than its text, an empty text (a rule may ask for
// :empty), and hidden="until-found". Off with ?sameWrites=0 (installed from air-perf/governor.js).
const ELEMENT = 1, TEXT = 3;

/** scope: the page's globalThis (the tests give their own Node and HTMLElement, or have none). True when it is on now. */
export function installSameWriteSkip({ scope = globalThis, enabled = true } = {}) {
  if (!enabled || scope.__fcSameWrites || !scope.HTMLElement) return false;
  const { Node, HTMLElement } = scope;
  const text = Object.getOwnPropertyDescriptor(Node.prototype, 'textContent');
  Object.defineProperty(Node.prototype, 'textContent', { ...text, set(value) {
    if (this.nodeType === ELEMENT) {
      const next = value == null ? '' : String(value), only = this.firstChild;
      if (!only) { if (next === '') return; }
      else if (only.nodeType === TEXT && !only.nextSibling && next !== '') { if (only.data !== next) only.data = next; return; }
    }
    text.set.call(this, value);
  } });
  const hidden = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'hidden');
  Object.defineProperty(HTMLElement.prototype, 'hidden', { ...hidden, set(value) {
    // (a string may be "until-found", which is another state than true)
    if (typeof value !== 'string' && hidden.get.call(this) === Boolean(value)) return;
    hidden.set.call(this, value);
  } });
  scope.__fcSameWrites = true;
  return true;
}
