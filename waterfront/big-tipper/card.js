// The big tipper's card on the driving HUD (waterfront/big-tipper): the left column, order 9. What the rider does at the drop-off,
// so it shows on the calm screen of a fare or a shift too (data-calm="now", loops/hud.js), where the notes wait until the shift is
// over (loops/quiet.mjs): a surprise nobody sees is no surprise (MacBook test of issue 854: the note never came up in a shift).
// "Big tipper!" with the rider's line, then the amount in mint. It takes no clicks and never holds the keyboard.
// Cheap: it writes to the page only when the step changes.
import { addStyle, el, TONES } from '../loops/ui.js';

const CSS = `
#bigtip-card{--t:${TONES.gold};position:relative;display:block;box-sizing:border-box;width:100%;padding:7px 11px 7px 9px;border-radius:12px;background:rgba(15,26,29,.84);box-shadow:0 4px 18px rgba(0,0,0,.22);color:#f8f1df;font:500 13px/1.3 system-ui,-apple-system,"Segoe UI",sans-serif;pointer-events:none;overflow:hidden}
#bigtip-card[hidden]{display:none}
#bigtip-card.paid{--t:${TONES.mint}}
#bigtip-card .bt-top{display:flex;align-items:center;gap:8px}
#bigtip-card .bt-badge{flex:none;width:22px;height:22px;display:grid;place-items:center;border-radius:50%;background:var(--t);color:#16272b;font:800 13px/1 system-ui,-apple-system,"Segoe UI",sans-serif;font-style:normal}
#bigtip-card .bt-text{flex:1;min-width:0;text-shadow:0 1px 2px rgba(0,0,0,.5)}
#bigtip-card .bt-title{display:block;font-weight:800;font-size:15px;color:var(--t)}
#bigtip-card .bt-line{display:block;color:#d9e0dc}
@media (pointer:coarse) and (max-height:480px) and (orientation:landscape), (pointer:fine) and (max-height:560px){
  #bigtip-card{padding:4px 10px 4px 8px}
  #bigtip-card .bt-line{display:none}
}
`;
const IN = [{ transform: 'scale(.92)', opacity: 0 }, { transform: 'none', opacity: 1 }];

/** Build the card. Returns { node, show(step, words), info() }: step 'first' | 'then' | null (hidden); words = revealWords(). */
export function createBigTipCard() {
  addStyle('bigtip-card-css', CSS);
  const still = Boolean(globalThis.matchMedia?.('(prefers-reduced-motion:reduce)')?.matches);
  const title = el('b', { class: 'bt-title' }), line = el('span', { class: 'bt-line' });
  const node = el('div', { id: 'bigtip-card', hidden: true, attrs: { role: 'status', 'aria-live': 'polite' } },
    el('div', { class: 'bt-top' }, el('i', { class: 'bt-badge', text: '$', attrs: { 'aria-hidden': 'true' } }), el('span', { class: 'bt-text' }, title, line)));
  node.dataset.calm = 'now';
  let shown = null;
  function show(step, words) {
    if (step === shown) return;
    shown = step;
    if (!step) { node.hidden = true; return; }
    const w = words?.[step] ?? {};
    title.textContent = w.title ?? '';
    line.textContent = w.line ?? '';
    node.classList.toggle('paid', step === 'then');
    if (node.hidden) node.hidden = false;
    if (!still) try { node.animate?.(IN, { duration: 260, easing: 'cubic-bezier(.2,1.4,.4,1)' }); } catch { /* an old browser: no pop */ }
  }
  return { node, show, info: () => ({ step: shown, title: title.textContent, line: line.textContent }) };
}
