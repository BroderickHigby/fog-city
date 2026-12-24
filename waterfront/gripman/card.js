// The run card on the HUD (left column, order 13), only while the player holds the grip of a cable car. Two short lines
// on a desktop: the next goal and how far it is ("Ring (H) for Pacific Ave · 30 m"), then the score so far and the
// line of ClampMind, the cable car's AI ("96 · AI Keeping the grip. Confidence: 99%."). One line on a phone and on a
// short desktop window. On a touch screen a lever button (44 px) takes
// and drops the grip: the game reads the grip from the W and S keys only, so the lever presses them (index.js).
// Cheap: show() compares the words with the last ones written and touches the page only for a change.
import { addStyle, el, TONES } from '../loops/ui.js';

/** The game's two phone layouts (waterfront/style.css, loops/hud.js). */
export const PHONE = '(pointer:coarse) and (max-height:480px) and (orientation:landscape), (pointer:coarse) and (max-width:460px) and (orientation:portrait)';
/** A short desktop window (loops/hud.js SHORT). */
export const SHORT = '(pointer:fine) and (max-height:560px)';

const CSS = `
#grip-card{--t:${TONES.gold};position:relative;display:flex;align-items:center;gap:8px;box-sizing:border-box;width:100%;padding:6px 8px 6px 13px;border-radius:12px;background:rgba(15,26,29,.8);box-shadow:0 4px 18px rgba(0,0,0,.22);color:#f8f1df;font:500 13px/1.3 system-ui,-apple-system,"Segoe UI",sans-serif;pointer-events:none;overflow:hidden}
#grip-card[hidden]{display:none}
#grip-card::before{content:"";position:absolute;left:0;top:6px;bottom:6px;width:3px;border-radius:0 2px 2px 0;background:var(--t)}
#grip-card .gc-text{flex:1;min-width:0}
#grip-card .gc-top{display:flex;align-items:baseline;gap:8px}
#grip-card .gc-glyph{flex:none;width:16px;text-align:center;font-style:normal;color:var(--t)}
#grip-card .gc-title{flex:1;min-width:0;font-weight:700;line-height:1.2;text-wrap:balance;text-shadow:0 1px 2px rgba(0,0,0,.5)}
#grip-card .gc-short{display:none}
#grip-card .gc-value{flex:none;font-weight:700;font-variant-numeric:tabular-nums;color:var(--t)}
#grip-card .gc-sub{color:#a9b8b4;font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#grip-card .gc-sub b{color:#f8f1df;font-weight:700;font-variant-numeric:tabular-nums}
#grip-card .gc-ai{font-style:normal;font-weight:800;font-size:10.5px;letter-spacing:.06em;color:var(--t);margin-right:4px}
#grip-card .gc-ai:empty{display:none}
#grip-card.now .gc-title{color:${TONES.coral}}
#grip-card .gc-lever{flex:none;appearance:none;min-width:64px;min-height:44px;padding:0 10px;border:1px solid rgba(255,255,255,.28);border-radius:10px;background:rgba(255,255,255,.1);color:#f8f1df;font:700 13px/1 system-ui,sans-serif;pointer-events:auto;touch-action:manipulation;-webkit-tap-highlight-color:transparent;cursor:pointer}
#grip-card .gc-lever[hidden]{display:none}
#grip-card .gc-lever.on{background:${TONES.coral};border-color:${TONES.coral};color:#16272b}
#grip-card .gc-lever:focus{outline:none}
#grip-card .gc-lever:focus-visible{outline:2px solid #f7c774;outline-offset:2px}
@media ${PHONE}, ${SHORT}{
  #grip-card{padding:3px 4px 3px 12px;background:rgba(15,26,29,.88)}
  #grip-card::before{top:4px;bottom:4px}
  #grip-card .gc-sub{display:none}
  #grip-card .gc-long{display:none}
  #grip-card .gc-short{display:inline}
}
/* (the lever takes its place) */
@media ${PHONE}{#grip-card .gc-glyph{display:none}}
`;
const POP = [{ transform: 'scale(1.04)' }, { transform: 'none' }];

/** onLever(): the lever was pressed (touch screens). */
export function createCard({ onLever = () => {} } = {}) {
  addStyle('grip-card-css', CSS);
  const glyph = el('i', { class: 'gc-glyph', attrs: { 'aria-hidden': 'true' } });
  const long = el('span', { class: 'gc-long' }), brief = el('span', { class: 'gc-short' });
  const title = el('span', { class: 'gc-title' }, long, brief), value = el('span', { class: 'gc-value' });
  const score = el('b', { title: 'Score so far' }), dot = el('span'), who = el('i', { class: 'gc-ai', title: 'ClampMind, the line\'s "autonomous" AI' }), said = el('span');
  const sub = el('div', { class: 'gc-sub' }, score, dot, who, said);
  const lever = el('button', { class: 'gc-lever', type: 'button', hidden: true, tabIndex: -1, text: 'Grip', attrs: { 'aria-label': 'Take the grip' } });
  // (a tap: pointerdown, so the lever answers at once and the focus never leaves the game)
  lever.addEventListener('pointerdown', (e) => { e.preventDefault(); onLever(); });
  lever.addEventListener('click', (e) => { if (e.detail === 0) onLever(); });
  const node = el('div', { id: 'grip-card', hidden: true, attrs: { role: 'group', 'aria-label': 'Cable car run' } },
    el('div', { class: 'gc-text' }, el('div', { class: 'gc-top' }, glyph, title, value), sub), lever);
  let shown = false;
  const last = { glyph: null, title: null, short: null, value: null, tone: null, score: null, said: null, lever: null, grip: null, now: null, dot: null, who: null };

  /**
   * Show a frame: { glyph, title, value, tone } (text.mjs cueText); score: the "96 · 24 s late" part, or '' for none;
   * said: the AI's line; line: a plain second line instead of both (the result); lever: null (no lever) or the grip
   * state (true: the lever says Let go).
   */
  function show(cue, { score: sc = '', said: words = '', line = null, lever: grip = null } = {}) {
    if (!cue) return hide();
    if (!shown) { node.hidden = false; shown = true; }
    if (cue.glyph !== last.glyph) { glyph.textContent = cue.glyph; last.glyph = cue.glyph; }
    if (cue.title !== last.title) { long.textContent = cue.title; last.title = cue.title; }
    const sh = cue.short ?? cue.title;
    if (sh !== last.short) { brief.textContent = sh; last.short = sh; }
    if (cue.value !== last.value) { value.textContent = cue.value; last.value = cue.value; }
    if (cue.tone !== last.tone) {
      node.style.setProperty('--t', TONES[cue.tone] ?? TONES.gold);
      const now = cue.tone === 'coral';
      if (now !== last.now) { node.classList.toggle('now', now); if (now) try { node.animate?.(POP, { duration: 260, easing: 'ease-out' }); } catch { /* no pop */ } last.now = now; }
      last.tone = cue.tone;
    }
    const s2 = line === null ? sc : '', w2 = line === null ? words : line, ai = line === null && words ? 'AI' : '', d2 = s2 && w2 ? ' · ' : '';
    if (s2 !== last.score) { score.textContent = s2; last.score = s2; }
    if (d2 !== last.dot) { dot.textContent = d2; last.dot = d2; }
    if (ai !== last.who) { who.textContent = ai; last.who = ai; }
    if (w2 !== last.said) { said.textContent = w2; last.said = w2; }
    const has = grip !== null;
    if (has !== last.lever) { lever.hidden = !has; last.lever = has; }
    if (has && grip !== last.grip) {
      lever.textContent = grip ? 'Let go' : 'Grip';
      lever.classList.toggle('on', Boolean(grip));
      lever.setAttribute('aria-label', grip ? 'Let go of the cable' : 'Take the grip');
      last.grip = grip;
    }
    return true;
  }
  function hide() {
    if (shown) { node.hidden = true; shown = false; }
    return false;
  }
  return {
    node, show, hide, lever,
    isShown: () => shown,
    info: () => ({ shown, glyph: last.glyph, title: last.title, short: last.short, value: last.value, tone: last.tone, score: last.score, said: last.said, ai: Boolean(last.who), lever: last.lever ? (last.grip ? 'Let go' : 'Grip') : null }),
  };
}
