// The garage hides the gamepad from the game while it is open (B would get out of the taxi, A would honk)
// and gives it back when it closes. It gives it back only once every button is up: the press that closed
// the garage (B, or A on "Park it" or "Rematch") is still down for some frames, and the game, which did not
// see it go down, would take it as a new press (playthrough scenario shop-first-purchase, 2026-12-14: B
// closed the garage and the player got out of the taxi). Pure: the navigator and the frame clock are passed in.

/** The triggers (6, 7) are the pedals: the game reads how far they are down, not a press, so they need no wait. */
export const PEDALS = Object.freeze([6, 7]);
/** Is any button of any connected pad down (the pedals aside)? */
export const padsPressed = (pads) => Array.from(pads ?? []).some((p) => p && p.connected !== false && Array.from(p.buttons ?? []).some((b, i) => b?.pressed && !PEDALS.includes(i)));

/**
 * hide(): the game's getGamepads gives no pads; returns the real one (for the garage's own polling).
 * release(): the real pads go back to the game once no button is down (at most `maxMs` later).
 * real(): the real getGamepads while hidden, else null.
 */
export function createPadHold(nav, { frame = (f) => requestAnimationFrame(f), cancel = (id) => cancelAnimationFrame(id), now = () => performance.now(), maxMs = 2000 } = {}) {
  let real = null, raf = 0, since = 0, releasing = false;
  const giveBack = () => { delete nav.getGamepads; real = null; releasing = false; };
  function step() {
    raf = 0;
    if (!real || !releasing) return;
    if (padsPressed(real()) && now() - since < maxMs) { raf = frame(step); return; }
    giveBack();
  }
  return {
    hide() {
      releasing = false;
      if (raf) { cancel(raf); raf = 0; }
      if (real || typeof nav?.getGamepads !== 'function') return real;
      real = nav.getGamepads.bind(nav);
      nav.getGamepads = () => [];
      return real;
    },
    release() {
      if (!real) return;
      if (raf) cancel(raf);
      since = now();
      releasing = true;
      step();
    },
    real: () => real,
  };
}
