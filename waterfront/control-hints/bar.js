// The controls row's DOM side (bar.mjs says which buttons). One row of chips, "[RB] Drift", at the bottom of the screen in the middle,
// between the map (bottom left) and the speed and the trainer's card (bottom right). The notice line, the Bay FM caption, the
// prompts, the drift hint and the box of Dax's chase move up over it while it shows (body.control-bar-on). The gun's own line (#gun-hint,
// robot-uprising/hud.js: "Pull a gun", "Reload") is moved into the row, at its end. A chip whose hint shows (control-hints:
// "Hold RB to drift") lights up. Written only when something in it changes: the frame-cost check counts every write.
import { barChips, gunLineWaits } from './bar.mjs';
import { buttonCap } from './button-cap.js';

const CSS = `
#control-bar{position:fixed;left:50%;bottom:16px;transform:translateX(-50%);z-index:29;pointer-events:none;display:flex;align-items:center;justify-content:center;
  flex-wrap:wrap;gap:4px 4px;box-sizing:border-box;width:max-content;max-width:min(900px,calc(100vw - 500px));padding:5px 8px;border-radius:14px;
  background:rgba(12,20,22,.72);box-shadow:0 4px 16px rgba(0,0,0,.35);color:#fff4d7;font:650 13px/1 'Avenir Next',system-ui,sans-serif;white-space:nowrap}
#control-bar[hidden]{display:none}
#control-bar .cb-chip{display:inline-flex;align-items:center;gap:3px;padding:2px 4px;border-radius:8px}
#control-bar .cb-chip .btn-cap{font-size:12px;margin:0}
#control-bar .cb-chip.hot{background:#f2c14e;color:#1a1406;box-shadow:0 0 0 2px #ffe39a;animation:cb-hot 1s ease-in-out infinite}
@keyframes cb-hot{50%{box-shadow:0 0 0 5px #ffe39a80}}
#control-bar #gun-hint{margin:0 0 0 2px;padding:2px 6px 2px 3px;gap:4px;font-size:13px;white-space:nowrap}
#control-bar #gun-hint kbd{font-size:11px;padding:2px 6px}
#control-bar :is(#gun-hint[hidden],.waits~#gun-hint){display:none}
@media (prefers-reduced-motion:reduce){#control-bar .cb-chip.hot{animation:none}}
@media (max-width:900px){#control-bar{max-width:calc(100vw - 280px);font-size:12px}}
body:has(#options:not([hidden])) #control-bar{display:none}
/* Everything that stood at the bottom in the middle goes up by the row's height. */
/* (a race: the row names the button that fires, so the rockets' count drops its own; in a window where the row reaches it, the count stands
   over the row and the notice, clear of the speed and the trainer's card. How to fire stands over the small map: race/rockets/hud.js) */
body.control-bar-on #race-rockets :is(kbd,.fire){display:none}
body.control-bar-on #race-rockets{right:224px}body.control-bar-on #race-rockets-tip{right:auto;left:24px;bottom:212px}
@media (max-width:1700px){body.control-bar-on #race-rockets{right:290px;bottom:108px}}
body.control-bar-on #notice{bottom:76px}
body.control-bar-on #bayfm-line{bottom:122px}
body.control-bar-on #act-prompt,body.control-bar-on #move-prompt{bottom:166px}
body.control-bar-on #move-prompt{bottom:208px}
body.control-bar-on #act-hint{bottom:214px}
body.control-bar-on:has(#bayfm-line:not([hidden])) #act-prompt{bottom:224px}
body.control-bar-on:has(#bayfm-line:not([hidden])) #act-hint{bottom:272px}
body.control-bar-on #control-hint{bottom:114px}
body.control-bar-on:has(#bayfm-line:not([hidden])) #control-hint{bottom:268px}
/* (the box of Dax's chase, race/story.js. On a touch screen it stands at the top right: style.css) */
@media (pointer:fine){body.control-bar-on #race-chase{bottom:76px}}
/* (while a passenger speaks the messages stand in one stack under those words, 28px from the bottom: style.css, #ride-stack. The stack goes up too, and the words stay where they are.
   In a window up to 540px wide it stands far over the row anyway) */
@media (pointer:fine) and (min-width:541px){body.control-bar-on #ride-stack:has(#sticky-take:not([hidden]),#lively-caption:not(:empty)){padding-bottom:76px}
  body.control-bar-on #ride-stack:has(#sticky-take:not([hidden]),#lively-caption:not(:empty)) #hud-messages{min-height:44px}}
`;

export function createControlBar({ parent = globalThis.document?.body } = {}) {
  const doc = parent?.ownerDocument ?? null;
  let el = null, chipsBox = null, lastKey = '', hotKey = '', shownChips = [], adoptAt = 0, hiddenBy = null, lastState = null;
  function build() {
    if (el || !doc) return el;
    if (!doc.getElementById('control-bar-style')) {
      const style = doc.createElement('style');
      style.id = 'control-bar-style';
      style.textContent = CSS;
      doc.head.append(style);
    }
    el = doc.createElement('div');
    el.id = 'control-bar';
    el.setAttribute('aria-label', 'Controls');
    el.hidden = true;
    chipsBox = doc.createElement('span');
    chipsBox.style.display = 'contents';
    el.append(chipsBox);
    parent.append(el);
    return el;
  }
  /** The gun's line, moved into the row once it exists (the guns load later than the row). */
  function adopt() {
    const g = doc.getElementById('gun-hint');
    if (g && g.parentElement !== el) el.append(g);
    return g;
  }
  return {
    /** Once a sim tick. s: bar.mjs barNames's fields (gunLine is read here); device: 'pad', 'keys' or 'touch'; hint: the control hint shown ('drift', 'reverse', 'drift-how' or null). */
    update(s, device, hint = null) {
      if (!build()) return;
      hiddenBy = s.show ? null : s.hiddenBy ?? 'show:false'; lastState = s;
      if (--adoptAt <= 0) { adoptAt = 60; adopt(); }
      const g = el.querySelector('#gun-hint');
      const gunLine = g && !g.hidden ? g.textContent : '';
      const chips = barChips({ ...s, gunLine }, device), waits = gunLineWaits({ ...s, gunLine }, device), line = Boolean(s.show && gunLine && !waits);
      const key = chips.map((c) => c.id + ':' + c.cap).join(' ') + '|' + device + '|' + line + waits;
      if (key !== lastKey) {
        lastKey = key; shownChips = chips;
        const on = chips.length > 0 || line; // (the gun's line shows on its own on a touch screen, as it did at the top left)
        if (el.hidden === on) { el.hidden = !on; doc.body.classList.toggle('control-bar-on', on); }
        chipsBox.classList.toggle('waits', waits); // (the gun's line steps back: the list has the D-pad)
        chipsBox.textContent = '';
        for (const c of chips) {
          const span = doc.createElement('span');
          span.className = 'cb-chip';
          span.dataset.id = c.id;
          if (c.cap) span.append(buttonCap(doc, c.cap, device), ' ');
          span.append(c.label);
          chipsBox.append(span);
        }
        hotKey = '';
      }
      const hot = hint === 'reverse' ? 'brake' : hint ? 'drift' : '';
      if (hot !== hotKey) { hotKey = hot; for (const c of chipsBox.children) c.classList.toggle('hot', c.dataset.id === hot); }
    },
    hide() { hiddenBy = 'outing'; if (el && !el.hidden) { el.hidden = true; doc.body.classList.remove('control-bar-on'); lastKey = ''; } },
    /** Whether the row shows now with this chip (a bar.mjs chip name: 'door' for Get out, 'get-in' for Get in): no layout read, once a frame is fine. */
    shows: (id) => Boolean(el && !el.hidden) && shownChips.some((c) => c.id === id),
    info: () => ({ shown: Boolean(el && !el.hidden), hiddenBy: el && !el.hidden ? null : hiddenBy ?? 'no-chips', onFoot: Boolean(lastState?.onFoot), chips: shownChips.map((c) => (c.cap ? `${c.cap} ${c.label}` : c.label)), hot: hotKey || null,
      gun: el?.querySelector('#gun-hint:not([hidden])')?.textContent.replace(/\s+/g, ' ').trim() ?? null,
      rect: el && !el.hidden ? (({ left, top, right, bottom }) => ({ left, top, right, bottom }))(el.getBoundingClientRect()) : null }),
  };
}
