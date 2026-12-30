// Race Dax: the Start race button's DOM side beyond the button itself (owner, 2026-11-30). The
// pop-up under the button the first times (start-hint.mjs decides when), the device the button and
// the pop-up name (keyboard T, touch, gamepad View), and the gamepad's View button (8), which presses
// the Start race button. index.js calls update() once per drawn frame.
import { hintDevice } from './nos-hint-view.js';
import { START } from './start.mjs';
import { MENU_PAD, padEdges } from './menu-pad.mjs';
import { createStartHint, readStartHint, startHintText, stepStartHint, writeStartHint } from './start-hint.mjs';

/** A gamepad button's rising edge: { pressed, edge }. */
export function padEdge(was, pressed) {
  return { pressed: Boolean(pressed), edge: Boolean(pressed) && !was };
}

export function createStartHintView({ doc = globalThis.document, storage = null, env = globalThis } = {}) {
  let hint = createStartHint(readStartHint(storage));
  const touchLayout = env.matchMedia?.('(pointer: coarse)');
  let device = hintDevice(env), lookedAt = 0, last = null, shown = false, padWas = false, padPresses = 0, padMoves = 0;
  const dpadWas = new Map();
  let pop = null;
  function popUp() {
    if (pop || !doc) return pop;
    const btn = doc.getElementById('race-start');
    const host = btn?.closest?.('header, section') ?? doc.body;
    if (!host) return null;
    pop = doc.createElement('div');
    pop.id = 'race-start-hint';
    pop.setAttribute('role', 'status');
    pop.hidden = true;
    // (its own look: under the top-right buttons, the race pink, never in the way of a click)
    Object.assign(pop.style, {
      position: 'fixed', top: 'calc(env(safe-area-inset-top, 0px) + 58px)', right: 'calc(env(safe-area-inset-right, 0px) + 14px)',
      maxWidth: 'min(320px, calc(100vw - 28px))', padding: '9px 13px', borderRadius: '10px', border: '1px solid #d4127a',
      background: '#2a0f1ff2', color: '#ffe0f0', font: '600 14px/1.3 system-ui, sans-serif', pointerEvents: 'none',
      boxShadow: '0 6px 18px #0008', zIndex: '30',
    });
    host.appendChild(pop);
    return pop;
  }
  return {
    /** The device the button names now. */
    device: () => device,
    /**
     * Once per drawn frame. button: startButton() for this frame; raced: a race is under way (the phase
     * is past 'offered'); menuOpen: the game menu is open; listOpen: the course list is open (no pop-up). onPadStart(): the View button was pressed
     * while the button could be pressed. Returns true when the pad pressed it this frame.
     */
    update({ button = null, raced = false, menuOpen = false, listOpen = false, onPadStart = null, onPadMove = null, now = env.performance?.now?.() ?? 0 } = {}) {
      const dt = last === null ? 0 : Math.min(0.25, Math.max(0, (now - last) / 1000));
      last = now;
      lookedAt += dt;
      if (lookedAt > 2) { lookedAt = 0; device = hintDevice(env); }
      // The gamepad's View button: the same as a press of the Start race button.
      let pad = null;
      try { pad = [...(env.navigator?.getGamepads?.() ?? [])].find((p) => p?.connected) ?? null; } catch { pad = null; }
      const e = padEdge(padWas, pad?.buttons?.[START.padButton]?.pressed);
      padWas = e.pressed;
      let pressed = false;
      // The d-pad on the course list: up and down move the highlight (in driving the d-pad does nothing).
      const d = padEdges(dpadWas, pad, [MENU_PAD.up, MENU_PAD.down]);
      if (listOpen && !menuOpen && onPadMove && (d[MENU_PAD.up] || d[MENU_PAD.down])) { padMoves++; onPadMove(d[MENU_PAD.down] ? 1 : -1); }
      if (e.edge && !menuOpen && ((button?.shown && button.enabled) || globalThis.__fogRaceEnd?.up?.()) && onPadStart) { padPresses++; onPadStart(); pressed = true; }
      // The touch HUD already has a Race button. A tutorial would cover the map.
      const ready = !touchLayout?.matches && device !== 'touch'
        && Boolean(button?.shown && button.enabled) && !menuOpen && !listOpen;
      const r = stepStartHint(hint, { ready, raced, dt });
      hint = r.hint;
      if (r.save) writeStartHint(storage, r.save);
      if (r.show !== shown || (r.show && pop && pop.textContent !== startHintText(device))) {
        shown = r.show;
        const p = popUp();
        if (p) {
          // Keyboard layouts hide the race button, so anchor to the visible nav.
          const r = doc.getElementById('race-start')?.closest('nav')?.getBoundingClientRect(), w = env.innerWidth;
          if (shown && r && r.width && w) { p.style.top = Math.round(r.bottom + 8) + 'px'; p.style.right = Math.max(8, Math.round(w - r.right)) + 'px'; }
          p.textContent = startHintText(device);
          p.hidden = !shown;
        }
      }
      return pressed;
    },
    info: () => ({ shown, device, text: shown ? startHintText(device) : null, saved: { ...hint.saved }, padPresses, padMoves }),
  };
}
