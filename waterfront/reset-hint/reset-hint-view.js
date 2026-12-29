// The reset prompt's DOM side (reset-hint.mjs decides when it shows). One element in the middle of the
// screen, above the car and under the race's count (#race-count, top 34%), clear of the race line at the
// top, Dax's caption, the Start race pop-up (top right) and the notice and touch controls at the bottom.
// (Measured at 1280 x 760 and 390 x 844: no overlap with #race-status, #race-caption, #race-count, #race-start and its
// pop-up, #notice, #touch or the meter; work/reset-hint/frames.)
// It names the reset for the device: R on a keyboard, d-pad up on a gamepad, a Reset button to tap on a
// touch screen. The gamepad's d-pad up resets here too (reset-hint.mjs RESET_HINT.padButton).
// main.js calls update() once a sim tick.
import { hintDevice } from '../race/nos-hint-view.js';
import { createResetHint, readResetHint, resetHintText, stepResetHint, writeResetHint, RESET_HINT } from './reset-hint.mjs';
import { padUp } from '../pad-buttons.mjs';

export function createResetHintView({ parent = globalThis.document?.body, storage = null, env = globalThis, onReset = null } = {}) {
  let hint = createResetHint(readResetHint(storage));
  let device = hintDevice(env), lookedAt = 0, padWas = false, padResets = 0, taps = 0, shown = false, text = null, lastKey = '';
  let el = null, title = null, detail = null, tip = null, tap = null;
  const doc = parent?.ownerDocument ?? null;
  function build() {
    if (el || !doc) return el;
    el = doc.createElement('div');
    el.id = 'reset-hint';
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');
    el.hidden = true;
    Object.assign(el.style, {
      position: 'absolute', top: '45%', left: '50%', transform: 'translateX(-50%)', zIndex: '6',
      display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '6px', maxWidth: 'min(460px, calc(100vw - 48px))',
      padding: '12px 20px 13px', borderRadius: '10px', background: 'rgba(12, 20, 22, .82)', borderBottom: '3px solid #ffd23a',
      boxShadow: '0 8px 26px rgba(0, 0, 0, .45)', textAlign: 'center', pointerEvents: 'none', color: '#fff4d7',
    });
    tap = Object.assign(doc.createElement('button'), { type: 'button', textContent: 'Reset' });
    tap.setAttribute('aria-label', 'Reset the car');
    tap.tabIndex = -1;
    Object.assign(tap.style, {
      pointerEvents: 'auto', touchAction: 'manipulation', minWidth: '132px', minHeight: '52px', padding: '10px 26px',
      border: '0', borderRadius: '9px', background: '#ffd23a', color: '#1a1406', font: "800 22px/1 'Avenir Next', system-ui, sans-serif",
      letterSpacing: '.03em', cursor: 'pointer', boxShadow: '0 3px 0 #a8831a',
    });
    const press = (e) => { e.preventDefault(); e.stopPropagation(); if (!shown) return; taps++; onReset?.(); };
    tap.addEventListener('pointerdown', press);
    tap.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); });
    title = doc.createElement('strong');
    Object.assign(title.style, { font: "800 26px/1.1 'Avenir Next', system-ui, sans-serif", letterSpacing: '.02em', textShadow: '0 2px 10px rgba(0, 0, 0, .6)' });
    detail = doc.createElement('small');
    Object.assign(detail.style, { font: "600 14px/1.25 'Avenir Next', system-ui, sans-serif", letterSpacing: '.05em', color: '#c3d1c2', fontVariantNumeric: 'tabular-nums' });
    tip = doc.createElement('small');
    Object.assign(tip.style, { font: "500 12px/1.3 'Avenir Next', system-ui, sans-serif", color: '#e6d9a8', marginTop: '2px' });
    el.append(tap, title, detail, tip);
    parent.append(el);
    return el;
  }
  function draw(reason, countdown, racing, withTip) {
    const words = resetHintText(reason, { device, racing, countdown });
    text = words;
    const key = reason ? [reason, device, racing, words.detail, withTip].join('|') : '';
    if (key === lastKey) return;
    lastKey = key;
    if (!build()) return;
    el.hidden = !reason;
    if (!reason) return;
    tap.hidden = device !== 'touch';
    // (its top edge just under the race's count, "3, 2, 1, Go", which stands centred at 34%: 120 px digits, 84 px on a phone)
    el.style.top = device === 'touch' ? 'calc(34% + 52px)' : 'calc(34% + 70px)';
    // (on a touch screen the button carries the action; the line under it says what is wrong)
    title.hidden = device === 'touch'; // (the button says it)
    title.textContent = words.title;
    detail.textContent = words.detail;
    tip.textContent = words.tip;
    tip.hidden = !withTip;
  }
  return {
    /**
     * Once a sim tick. s: { car, tumble, resetIn, throttle, driving, held, race, racing, menuOpen, dt }
     * (reset-hint.mjs stepResetHint; racing: a race runs, so the reset rejoins it; menuOpen: no pad reset; kinds: the gun in
     * hand has the d-pad's up, until the prompt here asks for it; gears: so has a riding trainer's gears; onFoot: the player
     * walks, with no gun in his hands).
     */
    update(s = {}) {
      const dt = s.dt ?? 0;
      lookedAt += dt;
      if (lookedAt > 1) { lookedAt = 0; device = hintDevice(env); }
      // The gamepad's d-pad up: the same as R, at the wheel and on foot (it brings him back to a car that rolled away), while the menu is closed.
      let pad = null;
      try { pad = [...(env.navigator?.getGamepads?.() ?? [])].find((p) => p?.connected) ?? null; } catch { pad = null; }
      const down = Boolean(pad?.buttons?.[RESET_HINT.padButton]?.pressed);
      const edge = down && !padWas;
      padWas = down;
      const r = stepResetHint(hint, s);
      hint = r.hint;
      if (r.save) writeResetHint(storage, r.save);
      shown = r.show;
      draw(r.reason, r.countdown, Boolean(s.racing), r.tip);
      if (edge && (s.driving || s.onFoot) && !s.menuOpen && padUp({ kinds: s.kinds, asked: shown, gears: s.gears }) === 'reset' && onReset) { padResets++; onReset(); }
    },
    /** The prompt is on the screen. */
    get shown() { return shown; },
    hide() { hint = createResetHint(hint.saved); shown = false; draw(null, null, false, false); },
    info: () => ({ shown, reason: hint.reason, device, text: shown ? text : null, tip: shown && hint.tip, saved: { ...hint.saved },
      padResets, taps, rect: el && !el.hidden ? (({ left, top, right, bottom }) => ({ left, top, right, bottom }))(el.getBoundingClientRect()) : null }),
  };
}
