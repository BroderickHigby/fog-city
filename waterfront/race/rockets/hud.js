// The rocket HUD: three rocket pips and a reload bar beside the boost pips, and the key to press (Y on a controller).
// Its own element and small style sheet (as hud-boost.js). The touch button is in index.html
// (data-key="rocket", main.js shows it in a race).
import { hintDevice } from '../nos-hint-view.js';

const CSS = `
#race-rockets { position: absolute; right: 196px; bottom: 24px; display: flex; align-items: center; gap: 7px; padding: 4px 9px 4px 7px;
  border-radius: 5px; background: rgba(15, 26, 29, .72); pointer-events: none; font: 700 12px/1 'Avenir Next', 'Helvetica Neue', sans-serif;
  letter-spacing: .06em; color: #ffe6d2; }
#race-rockets[hidden] { display: none; }
#race-rockets .pips { display: flex; gap: 4px; }
#race-rockets .pips i { display: block; width: 7px; height: 20px; border-radius: 4px 4px 1px 1px; background: #ffffff22; box-shadow: inset 0 0 0 1px #ff8a5c55; }
#race-rockets .pips i.on { background: linear-gradient(#d9442f 0 5px, #ece6da 5px); box-shadow: 0 0 7px #ff7a3c99; }
#race-rockets .bar { width: 34px; height: 4px; border-radius: 2px; background: #ffffff22; overflow: hidden; }
#race-rockets .bar b { display: block; height: 100%; width: 0; background: #ff9a5c; }
#race-rockets kbd { font: 700 11px/1 Menlo, monospace; padding: 2px 4px; border-radius: 3px; background: #ffffff1f; color: #fff; }
/* (phones: the count is on the Rocket button itself, which stands over the gas stick, out of the touch row's grid:
   in the grid it took the middle cell over the speed, and a box at the top lay over the place and time) */
@media (pointer: coarse) { #race-rockets { display: none !important; } }
#touch [data-key="rocket"] { position: absolute; right: 0; bottom: calc(100% + var(--pad-gap, 8px)); width: max(96px, calc(var(--primary-height, 96px) * 1.05));
  height: var(--utility-size, 52px); min-height: 44px; white-space: nowrap; pointer-events: auto; }
#touch [data-key="rocket"] i { display: inline-block; width: 4px; height: 11px; margin-left: 3px; border-radius: 2px 2px 1px 1px; background: #ffffff33; vertical-align: -1px; }
#touch [data-key="rocket"] i.on { background: linear-gradient(#d9442f 0 3px, #ece6da 3px); }

`;

export function createRocketHud({ parent = globalThis.document?.body } = {}) {
  const doc = parent?.ownerDocument;
  if (!doc) return { show() {}, update() {}, dispose() {} };
  if (!doc.getElementById('race-rockets-css')) {
    const style = Object.assign(doc.createElement('style'), { id: 'race-rockets-css', textContent: CSS });
    doc.head.append(style);
  }
  const el = doc.createElement('div');
  el.id = 'race-rockets';
  el.hidden = true;
  el.setAttribute('aria-label', 'Rockets');
  el.innerHTML = '<span>ROCKETS</span><span class="pips"><i></i><i></i><i></i></span><span class="bar"><b></b></span><kbd>X</kbd>';
  parent.append(el);
  const pips = [...el.querySelectorAll('.pips i')], bar = el.querySelector('.bar b');
  // (the touch button shows the rounds too)
  const button = doc.querySelector('#touch [data-key="rocket"]');
  let buttonPips = [];
  if (button) { button.textContent = 'Rocket'; buttonPips = [0, 1, 2].map(() => button.appendChild(doc.createElement('i'))); }
  const cap = el.querySelector('kbd');
  let shown = false, last = '', looks = 0;
  return {
    show(on) { if (on !== shown) { shown = on; el.hidden = !on; } },
    /** h: launcherHud(); racing: the race is on. */
    update(h, racing) {
      if (!shown) return;
      // (the button in the player's hands: Y on a controller, X at the keys; asked for every two seconds or so)
      if (looks++ % 120 === 0) { const name = hintDevice() === 'pad' ? 'Y' : 'X'; if (cap.textContent !== name) cap.textContent = name; }
      const key = h.rounds + ':' + Math.round(h.reload * 20) + ':' + racing;
      if (key === last) return;
      last = key;
      pips.forEach((p, i) => p.classList.toggle('on', i < h.rounds));
      buttonPips.forEach((p, i) => p.classList.toggle('on', i < h.rounds));
      button?.setAttribute('aria-label', 'Rocket, ' + h.rounds + ' left');
      bar.style.width = (h.rounds >= h.most ? 100 : Math.round(h.reload * 100)) + '%';
      el.style.opacity = racing ? '1' : '.55';
    },
    dispose() { el.remove(); },
  };
}
