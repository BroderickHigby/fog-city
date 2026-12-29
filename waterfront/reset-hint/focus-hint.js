// The keys go somewhere else: Spotlight, a notification or another window is in front of the game (owner's play, 2026-12-24:
// the Mac's search box stood over the street with his "ddssdwa" typed in it, and the car did not turn). The game cannot
// take the keys back by itself, so it says how: one short line until the page has the keyboard again.

/** Seconds without the keyboard before the line shows. */
export const FOCUS_HINT_AFTER = .7;

export function createFocusHint({ parent = globalThis.document?.body, hasFocus = () => globalThis.document?.hasFocus?.() ?? true } = {}) {
  let el = null, away = 0, shown = false, times = 0;
  function show(on) {
    if (on === shown) return;
    shown = on;
    if (on) times++;
    const doc = parent?.ownerDocument;
    if (!el && on && doc) {
      el = doc.createElement('div');
      el.id = 'focus-hint';
      el.setAttribute('role', 'status');
      Object.assign(el.style, { position: 'absolute', top: '45%', left: '50%', transform: 'translateX(-50%)', zIndex: '6', padding: '12px 20px', borderRadius: '10px',
        background: 'rgba(12, 20, 22, .82)', borderBottom: '3px solid #ffd23a', color: '#fff4d7', font: "800 24px/1.1 'Avenir Next', system-ui, sans-serif", pointerEvents: 'none' });
      el.textContent = 'Click here to drive';
      parent.append(el);
    }
    if (el) el.hidden = !on;
  }
  return {
    /** Once a sim tick. Returns true while the page does not have the keyboard. */
    update({ driving = false, touch = false, pad = false, dt = 0 } = {}) {
      const lost = !hasFocus();
      away = lost && driving && !touch && !pad ? away + dt : 0;
      show(away > FOCUS_HINT_AFTER);
      return lost;
    },
    info: () => ({ shown, times }),
  };
}
