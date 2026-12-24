// Flow on the HUD: one small card in the right column (where the fare combo sits in a shift, and its
// sibling in look). Nothing at all while no chain is alive. With a chain: the multiplier, the pot, the
// clock as a bar, and the last move by name. When it ends: "Banked $8.40" or "Chain lost" for a moment.
//
// Cheap by construction: a text node is written only when its value changes, the bar moves by a CSS
// transform from a table of strings made once, and nothing here reads the layout. The view's own timers
// (how long a message stays) run on sim ticks, like the rest of flow.
import { addStyle, count, el } from '../loops/ui.js';

/** How long things stay, in sim ticks: an end message, a move's first-time hint, the "flow is off" message. */
export const VIEW = Object.freeze({ result: 150, teach: 330, off: 210 });

const BAR_STEPS = 40;
const BAR = Array.from({ length: BAR_STEPS + 1 }, (_, k) => 'scaleX(' + (k / BAR_STEPS).toFixed(3) + ')');

const CSS = `
#flow-chain{box-sizing:border-box;min-width:172px;max-width:100%;background:rgba(15,26,29,.88);border-radius:14px;padding:10px 14px 11px;box-shadow:0 6px 24px rgba(0,0,0,.35);color:#f8f1df;font:500 13px/1.3 system-ui,-apple-system,"Segoe UI",sans-serif;animation:flow-in .2s ease-out}
#flow-chain[hidden]{display:none}
#flow-chain .fl-msg,#flow-chain:not([data-state=live]) .fl-live{display:none}
#flow-chain:not([data-state=live]) .fl-msg{display:block}
#flow-chain .fl-top{display:flex;justify-content:space-between;align-items:baseline;gap:16px}
#flow-chain .fl-mult{font:800 26px/1 system-ui,sans-serif;color:#f7c774;transform-origin:left center}
#flow-chain .fl-mult.x1{color:#8b9a9a}
#flow-chain .fl-pts{font:700 22px/1 system-ui,sans-serif;font-variant-numeric:tabular-nums;white-space:nowrap}
#flow-chain .fl-pts small{margin-left:4px;color:#a9b6b3;font:600 11px/1 system-ui,sans-serif;letter-spacing:.1em;text-transform:uppercase}
#flow-chain .fl-bar{height:4px;margin-top:8px;border-radius:2px;background:rgba(255,255,255,.14);overflow:hidden}
#flow-chain .fl-bar i{display:block;height:100%;border-radius:2px;background:#f7c774;transform-origin:left center;transition:transform .25s linear,background-color .2s}
#flow-chain.held .fl-bar i{background:#96f3d1}
#flow-chain .fl-move{margin-top:7px;color:#96f3d1;font-weight:600;white-space:nowrap}
#flow-chain .fl-move span{margin-left:6px;color:#d9e0dc;font-weight:500;font-variant-numeric:tabular-nums}
#flow-chain .fl-how{display:none;margin-top:2px;max-width:236px;color:#a9b6b3;font-size:12px}
#flow-chain.teach .fl-how:not(:empty){display:block}
#flow-chain .fl-msg b{display:block;font:800 20px/1.15 system-ui,sans-serif;white-space:nowrap}
#flow-chain .fl-msg span{display:block;margin-top:3px;color:#a9b6b3;font-size:12px}
#flow-chain .fl-msg span:empty{display:none}
#flow-chain[data-state=bank] .fl-msg b{color:#96f3d1}
#flow-chain[data-state=bust] .fl-msg b{color:#ff8a6b}
#flow-chain[data-state=off] .fl-msg b{color:#ff8a6b;font-size:16px}
#flow-chain .pa{animation:flow-pop-a .34s ease-out}#flow-chain .pb{animation:flow-pop-b .34s ease-out}
#flow-chain .ma{animation:flow-move-a .24s ease-out}#flow-chain .mb{animation:flow-move-b .24s ease-out}
@keyframes flow-in{from{opacity:0;transform:translateY(-6px)}to{opacity:1;transform:none}}
@keyframes flow-pop-a{from{transform:scale(1.32)}to{transform:none}}
@keyframes flow-pop-b{from{transform:scale(1.32)}to{transform:none}}
@keyframes flow-move-a{from{opacity:0;transform:translateX(8px)}to{opacity:1;transform:none}}
@keyframes flow-move-b{from{opacity:0;transform:translateX(8px)}to{opacity:1;transform:none}}
@media (prefers-reduced-motion:reduce){#flow-chain,#flow-chain .pa,#flow-chain .pb,#flow-chain .ma,#flow-chain .mb{animation:none}#flow-chain .fl-bar i{transition:none}}
/* Phones: smaller, the multiplier and the pot only. A move's name shows the first time it happens. */
@media (pointer:coarse) and (max-height:480px) and (orientation:landscape),(pointer:coarse) and (max-width:460px) and (orientation:portrait){
  #flow-chain{min-width:118px;padding:7px 10px 8px;border-radius:11px;font-size:12px}
  #flow-chain .fl-top{gap:10px}
  #flow-chain .fl-mult{font-size:19px}
  #flow-chain .fl-pts{font-size:16px}
  #flow-chain .fl-pts small{display:none}
  #flow-chain .fl-bar{height:3px;margin-top:6px}
  #flow-chain .fl-move{display:none;margin-top:5px}
  #flow-chain.teach .fl-move{display:block}
  #flow-chain.teach .fl-how:not(:empty){display:none}
  #flow-chain .fl-msg b{font-size:15px}
  #flow-chain[data-state=off] .fl-msg b{font-size:13px}
  #flow-chain .fl-msg span{font-size:11px}
}
`;

/** `hud`: ctx.hud (the card goes in its right column). */
export function createFlowView(hud) {
  addStyle('flow-css', CSS);
  const mult = el('b', { class: 'fl-mult' });
  const pts = el('b');
  const bar = el('i');
  const moveName = el('b'), moveGain = el('span');
  const move = el('div', { class: 'fl-move' }, moveName, moveGain);
  const how = el('div', { class: 'fl-how' });
  const live = el('div', { class: 'fl-live' },
    el('div', { class: 'fl-top' }, mult, el('span', { class: 'fl-pts' }, pts, el('small', { text: 'pts' }))),
    el('div', { class: 'fl-bar' }, bar), move, how);
  const msgTitle = el('b'), msgSub = el('span');
  const msg = el('div', { class: 'fl-msg' }, msgTitle, msgSub);
  // (the notes say what matters aloud; this card changes too often to be read out)
  const node = el('div', { id: 'flow-chain', hidden: true, attrs: { 'aria-hidden': 'true' } }, live, msg);
  hud.slot('right', node);

  let state = '', shownMult = 0, shownPts = -1, shownBar = -1, shownHeld = false;
  let msgLeft = 0, teachLeft = 0, teaching = false, popFlip = false, moveFlip = false;

  function set(next) {
    if (next === state) return;
    state = next;
    if (next) node.dataset.state = next;
    node.hidden = !next;
  }
  function teach(on) {
    if (on === teaching) return;
    teaching = on;
    node.classList.toggle('teach', on);
  }

  return {
    node,
    /** Once a frame: the chain (chain.mjs), whether its clock is held, and the sim ticks since the last frame. */
    frame(chain, held, ticks) {
      if (chain.live) {
        set('live');
        if (chain.multiplier !== shownMult) { shownMult = chain.multiplier; mult.textContent = '×' + shownMult; mult.classList.toggle('x1', shownMult === 1); }
        if (chain.points !== shownPts) { shownPts = chain.points; pts.textContent = count(shownPts); }
        const k = chain.window > 0 ? Math.max(0, Math.min(BAR_STEPS, Math.ceil(chain.left / chain.window * BAR_STEPS))) : 0;
        if (k !== shownBar) { shownBar = k; bar.style.transform = BAR[k]; }
        if (held !== shownHeld) { shownHeld = held; node.classList.toggle('held', held); }
        if (teachLeft > 0 && (teachLeft -= ticks) <= 0) teach(false);
        return;
      }
      if (state === 'live') set('');
      else if (state && (msgLeft -= ticks) <= 0) set('');
    },
    /**
     * A move happened: its label, the points it added, whether the multiplier rose with it. `first`: the label
     * was never shown before (it stays readable, on a phone too); `hint`: one line on how the move is done.
     */
    move(label, gain, stepped, first = false, hint = '') {
      moveName.textContent = label;
      moveGain.textContent = '+' + count(gain);
      move.classList.remove(moveFlip ? 'ma' : 'mb');
      moveFlip = !moveFlip;
      move.classList.add(moveFlip ? 'ma' : 'mb');
      if (stepped) {
        mult.classList.remove(popFlip ? 'pa' : 'pb');
        popFlip = !popFlip;
        mult.classList.add(popFlip ? 'pa' : 'pb');
      }
      how.textContent = hint;
      teach(first);
      teachLeft = first ? VIEW.teach : 0;
    },
    /** The chain ended, or flow went off: `kind` 'bank', 'bust' or 'off', a title, a quiet second line, for `ticks`. */
    message(kind, title, sub = '', ticks = VIEW.result) {
      msgTitle.textContent = title;
      msgSub.textContent = sub;
      msgLeft = ticks;
      teach(false); teachLeft = 0;
      set(kind);
    },
    /** Take the card away now (a shift's own panel is about to stand here). */
    clear() { set(''); msgLeft = 0; teach(false); teachLeft = 0; },
    info: () => ({ shown: Boolean(state), state, multiplier: mult.textContent, points: pts.textContent, move: moveName.textContent, gain: moveGain.textContent, bar: shownBar / BAR_STEPS, held: shownHeld, teaching, title: msgTitle.textContent, sub: msgSub.textContent }),
  };
}
