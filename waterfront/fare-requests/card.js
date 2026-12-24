// The request card on the driving HUD (left column, order 12, under the gig tracker): only while a rider with a
// request is aboard. Two short lines on a desktop: the request and its live state ("Scenic way · 420 m ↗"), then
// what the rider wants ("Pass the Painted Ladies"). One line on a phone and on a short desktop window. Text only:
// no clicks, no focus. On the calm screen of a fare it shows for a moment only (now(), rules.mjs createMoments).
// Cheap: show() compares the words with the last ones written and touches the page only for a change.
import { addStyle, el, TONES } from '../loops/ui.js';

/** The game's two phone layouts (waterfront/style.css, loops/hud.js). */
export const PHONE = '(pointer:coarse) and (max-height:480px) and (orientation:landscape), (pointer:coarse) and (max-width:460px) and (orientation:portrait)';
/**
 * A short desktop window (loops/hud.js SHORT): the Playground button stands 214 px above the bottom, just under the
 * gig tracker, so the card keeps to one line there too.
 */
export const SHORT = '(pointer:fine) and (max-height:560px)';

const CSS = `
#request-card{--t:${TONES.gold};position:relative;display:block;box-sizing:border-box;width:100%;padding:6px 11px 6px 13px;border-radius:12px;background:rgba(15,26,29,.78);box-shadow:0 4px 18px rgba(0,0,0,.22);color:#f8f1df;font:500 13px/1.3 system-ui,-apple-system,"Segoe UI",sans-serif;pointer-events:none;overflow:hidden}
#request-card[hidden]{display:none}
#request-card::before{content:"";position:absolute;left:0;top:6px;bottom:6px;width:3px;border-radius:0 2px 2px 0;background:var(--t)}
#request-card .rq-top{display:flex;align-items:baseline;gap:8px}
#request-card .rq-glyph{flex:none;width:16px;text-align:center;font-style:normal;color:var(--t)}
#request-card .rq-title{flex:1;min-width:0;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-shadow:0 1px 2px rgba(0,0,0,.5)}
#request-card .rq-value{flex:none;font-weight:700;font-variant-numeric:tabular-nums;color:var(--t)}
#request-card .rq-goal{padding-left:24px;color:#a9b8b4;font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#request-card.met{--t:${TONES.mint}}
#request-card.missed .rq-value{color:${TONES.coral}}
#request-card.missed .rq-title,#request-card.missed .rq-goal{opacity:.7}
@media ${PHONE}, ${SHORT}{
  #request-card{padding:3px 10px 3px 12px;background:rgba(15,26,29,.86)}
  #request-card::before{top:4px;bottom:4px}
  #request-card .rq-goal{display:none}
}
`;
const POP = [{ transform: 'scale(1.05)' }, { transform: 'none' }];

export function createCard() {
  addStyle('request-card-css', CSS);
  const glyph = el('i', { class: 'rq-glyph', attrs: { 'aria-hidden': 'true' } });
  const title = el('span', { class: 'rq-title' }), value = el('span', { class: 'rq-value' });
  const goal = el('div', { class: 'rq-goal' });
  const node = el('div', { id: 'request-card', hidden: true, attrs: { role: 'status', 'aria-live': 'polite' } }, el('div', { class: 'rq-top' }, glyph, title, value), goal);
  let shown = false, lastTitle = null, lastValue = null, lastGoal = null, lastState = null, lastTone = null, lastGlyph = null, lastNow = null;

  /** Show the words of rules.mjs cardText() in the kind's tone. Writes only what changed. */
  function show(text, tone = 'gold', mark = '') {
    if (!text) return hide();
    if (!shown) { node.hidden = false; shown = true; }
    if (text.title !== lastTitle) { title.textContent = text.title; lastTitle = text.title; }
    if (text.value !== lastValue) { value.textContent = text.value; lastValue = text.value; }
    if (text.goal !== lastGoal) { goal.textContent = text.goal; lastGoal = text.goal; }
    if (mark !== lastGlyph) { glyph.textContent = mark; lastGlyph = mark; }
    if (tone !== lastTone) { node.style.setProperty('--t', TONES[tone] ?? TONES.gold); lastTone = tone; }
    if (text.state !== lastState) {
      const popped = lastState === 'open' && text.state === 'met';
      node.classList.toggle('met', text.state === 'met');
      node.classList.toggle('missed', text.state === 'missed');
      lastState = text.state;
      if (popped) try { node.animate?.(POP, { duration: 320, easing: 'ease-out' }); } catch { /* no Web Animations: no pop */ }
    }
    return true;
  }
  function hide() {
    if (shown) { node.hidden = true; shown = false; }
    return false;
  }
  /** Is this a moment the calm screen of a fare shows the card (loops/hud.js data-calm)? */
  function now(on) { if (on !== lastNow) { lastNow = on; node.dataset.calm = on ? 'now' : ''; } }
  return { node, show, hide, now, isShown: () => shown, info: () => ({ shown, now: Boolean(lastNow), title: lastTitle, value: lastValue, goal: lastGoal, state: lastState }) };
}
