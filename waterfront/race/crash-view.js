// The crash banner (suspension.mjs TUMBLE): "Reset" while a flipped car waits to be put back, with
// the seconds left and the R key. Also the decision itself: crashReset(suspension) is true on the tick
// the game should put the car back. DOM only for the banner; the rule is in suspension.mjs.
import { TUMBLE } from '../suspension.mjs';

/** True when a tumbling car is due to be put back (on its side or roof at rest TUMBLE.resetAfter s, or TUMBLE.most s in all). */
export const crashReset = (suspension) => Boolean(suspension?.tumble?.reset);

/** Seconds left before the reset, or null when no reset is coming (no tumble, or still rolling, or back on its wheels). */
export function resetIn(suspension) {
  const t = suspension?.tumble;
  if (!t || !t.flipped || !t.settled) return null;
  return Math.max(0, Math.min(TUMBLE.resetAfter - t.still, TUMBLE.most - t.t));
}

/** The banner: one element over the road, shown while a flipped car waits. `parent`: the HUD layer (document.body by default). */
export function createCrashBanner(parent = globalThis.document?.body) {
  if (!parent) return { update() {}, hide() {} };
  const el = parent.ownerDocument.createElement('div');
  el.id = 'crash-reset';
  el.setAttribute('role', 'status');
  el.hidden = true;
  Object.assign(el.style, {
    position: 'absolute', top: '30%', left: '50%', transform: 'translate(-50%, -50%)', pointerEvents: 'none', textAlign: 'center',
    color: '#fff4d7', font: "800 54px/1 'Avenir Next', sans-serif", letterSpacing: '.04em', textShadow: '0 3px 18px rgba(0, 0, 0, .75)',
  });
  const word = Object.assign(parent.ownerDocument.createElement('div'), { textContent: 'Reset' });
  const hint = parent.ownerDocument.createElement('small');
  Object.assign(hint.style, { display: 'block', marginTop: '8px', font: "600 15px/1.2 'Avenir Next', sans-serif", letterSpacing: '.08em', color: '#c3d1c2' });
  el.append(word, hint);
  parent.append(el);
  let last = '';
  return {
    /** Each tick or frame: the player's suspension. */
    update(suspension) {
      const left = resetIn(suspension);
      el.hidden = left === null || crashReset(suspension); // (the tick it is put back the banner goes)
      if (left === null) return;
      const text = `in ${left.toFixed(1)} s · R now`;
      if (text !== last) { hint.textContent = text; last = text; }
    },
    hide() { el.hidden = true; },
  };
}
