// The control hints' DOM side (hints.mjs decides when one shows). One small card at the bottom of the screen, in the middle:
// over the notice line (#notice, bottom 28 px) and under the "Y · Get out" prompt (#act-prompt, bottom 118 px). While a Bay FM
// caption stands there (#bayfm-line, bottom 74 px; the prompt then goes up to 176 px) it stands over the prompt, and the
// one-time any-car tip (#act-hint) waits. Clear of the trainer's ride card (trainer/hud.js, right 24 px, bottom 142 px) and the
// race's rocket box (bottom right), and of the touch controls on a phone: "[RB] Hold RB to drift" with the button drawn as a key cap. It names
// the button for what the player holds now (key-names.mjs holding: looked at four times a second). Text only: it takes no
// clicks and never holds the keyboard. main.js calls update() once a sim tick.
import { createHints, hintText, stepHints } from './hints.mjs';
import { holding } from '../key-names.mjs';

const CSS = `
#control-hint{position:fixed;left:50%;bottom:66px;transform:translateX(-50%);z-index:30;pointer-events:none;display:flex;align-items:center;gap:10px;
  padding:8px 16px 8px 9px;border-radius:999px;background:rgba(12,20,22,.84);color:#fff4d7;box-shadow:0 6px 22px rgba(0,0,0,.4);
  font:700 19px/1.1 'Avenir Next',system-ui,sans-serif;letter-spacing:.01em;white-space:nowrap;animation:control-hint-in .22s ease-out}
#control-hint[hidden]{display:none}
body:has(#bayfm-line:not([hidden])) #control-hint{bottom:220px}
body:has(#control-hint:not([hidden])) #act-hint{display:none}
#control-hint .cap{display:inline-flex;align-items:center;justify-content:center;min-width:36px;height:32px;padding:0 9px;border-radius:9px;
  background:#ffd23a;color:#1a1406;font:800 16px/1 'Avenir Next',system-ui,sans-serif;box-shadow:0 3px 0 #a8831a}
#control-hint .cap.pad{border-radius:16px 16px 9px 9px}
#control-hint .cap:empty{display:none}
#control-hint b{font-weight:800;color:#ffd23a}
@keyframes control-hint-in{from{opacity:0;transform:translate(-50%,8px)}to{opacity:1;transform:translate(-50%,0)}}
@media (prefers-reduced-motion:reduce){#control-hint{animation:none}}
/* Phones held sideways: above the steering and gas thumbs, which take the bottom corners, and small. */
@media (pointer:coarse) and (max-height:480px){#control-hint{bottom:auto;top:58%;font-size:15px;padding:6px 12px 6px 7px}#control-hint .cap{height:26px;min-width:30px;font-size:13px}}
`;

export function createControlHints({ parent = globalThis.document?.body, device = () => holding() } = {}) {
  let h = createHints(), el = null, cap = null, line = null, lastKey = '', shown = null, kindShown = null;
  const counts = { drift: 0, reverse: 0, used: { drift: 0, reverse: 0 } };
  const doc = parent?.ownerDocument ?? null;
  function build() {
    if (el || !doc) return el;
    if (!doc.getElementById('control-hint-style')) {
      const style = doc.createElement('style');
      style.id = 'control-hint-style';
      style.textContent = CSS;
      doc.head.append(style);
    }
    el = doc.createElement('div');
    el.id = 'control-hint';
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');
    el.hidden = true;
    cap = doc.createElement('span');
    cap.className = 'cap';
    cap.setAttribute('aria-hidden', 'true');
    line = doc.createElement('span');
    el.append(cap, line);
    parent.append(el);
    return el;
  }
  function draw(kind, held) {
    const key = kind ? kind + '|' + held : '';
    if (key === lastKey) return;
    lastKey = key;
    if (!build()) return;
    el.hidden = !kind; // (written only on a change: the frame-cost check counts every write)
    if (!kind) { shown = null; return; }
    const t = hintText(kind, held);
    cap.textContent = t.key ?? '';
    cap.className = 'cap' + (held === 'pad' ? ' pad' : '');
    line.textContent = '';
    line.append(t.verb + ' ');
    if (t.key) { const b = doc.createElement('b'); b.textContent = t.key; line.append(b, ' '); }
    line.append(t.words);
    shown = (t.verb + ' ' + (t.key ? t.key + ' ' : '') + t.words);
  }
  return {
    /** Once a sim tick: see hints.mjs stepHints for the fields of `s`. */
    update(s) {
      const r = stepHints(h, s);
      h = r.h;
      if (r.used) counts.used[r.used]++;
      if (r.show && r.show !== kindShown) counts[r.show]++;
      kindShown = r.show;
      draw(r.show, r.show ? device() : null);
    },
    hide() { h = createHints(); kindShown = null; draw(null, null); },
    info: () => ({ kind: kindShown, text: shown, counts: { drift: counts.drift, reverse: counts.reverse, used: { ...counts.used } },
      rect: el && !el.hidden ? (({ left, top, right, bottom }) => ({ left, top, right, bottom }))(el.getBoundingClientRect()) : null }),
  };
}
