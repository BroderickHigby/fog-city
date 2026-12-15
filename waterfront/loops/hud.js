// Where the loops may draw on the driving HUD. Three places, so five modules never cover each other
// or the road:
//
//   left    a column under the place name and the shift total: the gig tracker, the relic radar, then the
//           notes (hud-notes). Small text lines only: this is the driver's side of the road.
//   right   a column under the Photo and Menu buttons (where the fare combo sits in a shift): the flow chain,
//           only while a chain is alive.
//   chips   inside the HUD's shift-total box (.shift-meter), after the ride count: the rank chip. The box is a
//           flex row; a chip is one small item in it and is hidden with it.
//
//   const box = ctx.hud.slot('left', el('div', { id: 'gigs-tracker' }), { order: 10 });
//
// The two columns are hidden while the game holds the HUD (state.hold: the start screen, a menu, a race,
// a Playground run), with the driving HUD itself, in photo mode and in trailer shots; the notes stay (they
// hold their own queue). A slot child with data-hold="keep" stays shown in a hold. Nothing in the columns
// takes a click unless it sets pointer-events:auto itself. With ?perf=1 the test line sits where the left
// column begins, so the column starts lower (on a desktop only: the phone places win over it).
import { addStyle, el } from './ui.js';

const CSS = `
#loops-hud{position:fixed;inset:0;z-index:31;pointer-events:none;font:500 13px/1.3 system-ui,-apple-system,"Segoe UI",sans-serif;color:#f8f1df}
#loops-hud[hidden]{display:none}
#loops-hud .loops-col{position:absolute;display:flex;flex-direction:column;gap:8px;width:min(300px,calc(100vw - 32px))}
#loops-hud .loops-col[data-slot=left]{left:16px;top:112px;align-items:flex-start}
#loops-hud.perf .loops-col[data-slot=left]{top:138px}
#loops-hud .loops-col[data-slot=right]{right:16px;top:132px;align-items:flex-end}
#loops-hud.hold .loops-col>:not([data-hold=keep]){display:none}
#loops-hud .loops-col>*{max-width:100%}
#loops-hud .loops-col #hud-notes{position:static;width:100%}
#loops-chips{display:contents}
/* Phones. Landscape: the street card fills the left side under the header, so the left column is at the top in the
   middle; the right column is under the Menu, Photo and Playground buttons. Portrait: under the street card. */
@media (pointer:coarse) and (max-height:480px) and (orientation:landscape){
  #loops-hud .loops-col[data-slot=left],#loops-hud.perf .loops-col[data-slot=left]{top:8px;left:50%;transform:translateX(-50%);width:min(270px,38vw);align-items:center}
  #loops-hud .loops-col[data-slot=right]{top:112px;right:max(16px,env(safe-area-inset-right));width:210px}
}
@media (pointer:coarse) and (max-width:460px) and (orientation:portrait){
  #loops-hud .loops-col[data-slot=left],#loops-hud.perf .loops-col[data-slot=left]{top:232px;left:10px;width:min(250px,calc(100vw - 20px))}
  #loops-hud .loops-col[data-slot=right]{top:112px;right:10px;width:min(190px,calc(50vw - 14px))}
}
`;

export function createHud({ $ = (id) => document.getElementById(id), perf = false } = {}) {
  addStyle('loops-hud-css', CSS);
  const cols = { left: el('div', { class: 'loops-col', data: { slot: 'left' } }), right: el('div', { class: 'loops-col', data: { slot: 'right' } }) };
  const layer = el('div', { id: 'loops-hud', class: perf ? 'perf' : '', hidden: true }, cols.left, cols.right);
  document.body.append(layer);
  const chips = el('span', { id: 'loops-chips' });
  const meter = $('hud')?.querySelector('.shift-meter');
  if (meter) meter.append(chips); else layer.append(chips);
  const hosts = { ...cols, chips };
  let hold = null, hidden = null;

  /** Put `node` in a slot ('left', 'right' or 'chips'). Lower `order` comes first; the notes are at 100. Returns the node. */
  function slot(name, node, { order = 50 } = {}) {
    const host = hosts[name];
    if (!host) throw new Error('No HUD slot "' + name + '"');
    node.dataset.order = String(order);
    const after = [...host.children].find((c) => Number(c.dataset.order ?? 50) > order);
    host.insertBefore(node, after ?? null);
    return node;
  }

  /** Once a frame: show or hide the columns with the game's state. */
  function update(state) {
    const hud = $('hud');
    const off = !hud || hud.hidden;
    if (off !== hidden) { hidden = off; layer.hidden = off; }
    const h = Boolean(state?.hold);
    if (h !== hold) { hold = h; layer.classList.toggle('hold', h); }
  }

  return { slot, update, layer, info: () => ({ hidden: layer.hidden, hold: Boolean(hold), left: cols.left.children.length, right: cols.right.children.length, chips: chips.children.length }) };
}
