// The coin viewer's card on the HUD (waterfront/viewers): the left column, order 16, at a viewer and while looking.
// Two lines on a desktop. At a viewer: "Coin viewer · Twin Peaks" over the offer, with the Look button. While
// looking: the guide's line (two lines at most) beside the score and the clock over the Wrong! button, with a thin
// bar for the 5 s to flag the name just said. At the end: what was caught and missed, and the pay. One line on a phone:
// the guide's line, the clock and a 44 px button. The button does what the key does; the focus never stays on it,
// so the keys stay with the game.
//
// Cheap by design: the frame builds a few strings and writes to the page only what changed; nothing measures it.
// A phone's line too long for its one line slides once to show its end (the end of a wrong name is often the lie:
// "the Golden Gate Bridge, second edition"): an animation on the line itself, with no measuring (container units).
import { addStyle, el, money } from '../loops/ui.js';
import { withName } from '../key-names.mjs';

const CSS = `
#viewer-card{--t:#96f3d1;position:relative;display:flex;align-items:center;gap:10px;width:100%;margin:0;padding:6px 8px 7px 14px;border-radius:12px;background:rgba(15,26,29,.8);color:#f8f1df;font:500 13px/1.3 system-ui,-apple-system,"Segoe UI",sans-serif;box-shadow:0 4px 18px rgba(0,0,0,.22);overflow:hidden;pointer-events:auto;box-sizing:border-box}
#viewer-card[hidden]{display:none}
#viewer-card::before{content:"";position:absolute;left:0;top:6px;bottom:6px;width:3px;border-radius:0 2px 2px 0;background:var(--t)}
#viewer-card .vw-main{flex:1;min-width:0}
#viewer-card .vw-kind{display:block;color:var(--t);font-size:10.5px;font-weight:800;letter-spacing:.12em;line-height:15px;text-transform:uppercase;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#viewer-card .vw-kind:empty{display:none}
#viewer-card .vw-line{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;font-weight:700;text-shadow:0 1px 2px rgba(0,0,0,.5)}
#viewer-card .vw-box{display:none;min-width:0;overflow:hidden;container-type:inline-size}
#viewer-card .vw-short{display:inline-block;white-space:nowrap;font-weight:700;text-shadow:0 1px 2px rgba(0,0,0,.5)}
#viewer-card .vw-side{flex:none;display:flex;flex-direction:column;align-items:flex-end;gap:3px}
#viewer-card .vw-meta{color:#a9b8b4;font-size:12px;font-weight:600;white-space:nowrap;font-variant-numeric:tabular-nums}
#viewer-card .vw-clock{color:var(--t);font-weight:800}
#viewer-card .vw-meta:empty{display:none}
#viewer-card .vw-btn{appearance:none;min-height:26px;padding:3px 10px;border:1px solid rgba(255,255,255,.25);border-radius:8px;background:rgba(255,255,255,.1);color:#f8f1df;font:700 12px/1 system-ui,sans-serif;white-space:nowrap;cursor:pointer;-webkit-tap-highlight-color:transparent}
#viewer-card .vw-btn:hover,#viewer-card .vw-btn:focus-visible{background:rgba(255,255,255,.2)}
#viewer-card .vw-btn:focus{outline:none}
#viewer-card .vw-btn:focus-visible{outline:2px solid #f7c774;outline-offset:1px}
#viewer-card.look .vw-btn{border-color:#ff8a6b;color:#ffd6c9}
#viewer-card.over .vw-btn{display:none}
#viewer-card .vw-bar{position:absolute;left:14px;right:8px;bottom:2px;height:2px;border-radius:1px;background:#f7c774;transform-origin:left center;transform:scaleX(0)}
#viewer-card.right{--t:#96f3d1}
#viewer-card.wrong{--t:#ff8a6b}
#viewer-card.claim :is(.vw-line,.vw-short){color:#fff}
@media (pointer:coarse){#viewer-card .vw-btn{min-height:44px;min-width:44px;padding:0 14px;font-size:13px}}
/* Phones: one line, the guide's line, the clock and the button. */
@media (pointer:coarse) and (max-height:480px) and (orientation:landscape),(pointer:coarse) and (max-width:460px) and (orientation:portrait){
  #viewer-card{padding:3px 5px 3px 12px;gap:8px;background:rgba(15,26,29,.86);font-size:12.5px}
  #viewer-card .vw-kind{display:none}
  #viewer-card .vw-line{display:none}
  #viewer-card .vw-box{display:block}
  #viewer-card .vw-side{flex-direction:row;align-items:center;gap:8px}
  #viewer-card .vw-btn{padding:0 10px}
  #viewer-card .vw-score{display:none}
}
`;

/** Longer than this (characters), a phone's line slides to its end. */
const SLIDE_AFTER = 15;
const SLIDE = [
  { transform: 'translateX(0)' }, { transform: 'translateX(0)', offset: 0.2 },
  { transform: 'translateX(min(0px, calc(100cqw - 100%)))', offset: 0.7 }, { transform: 'translateX(min(0px, calc(100cqw - 100%)))' },
];
const clockText = (s) => Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');

/**
 * Build the card. `act()`: what the key does now (start a look, or flag the name). Returns { node, frame(view),
 * info() }. view: null (hidden), or { state: 'offer' | 'look' | 'over', place, line, short (a phone's), tone, seconds, score, flag (0..1:
 * the part of the 5 s left), cents, xp, paid }.
 */
export function createCard({ act = () => {} } = {}) {
  addStyle('viewer-card-css', CSS);
  const kind = el('span', { class: 'vw-kind' }), line = el('span', { class: 'vw-line' }), short = el('span', { class: 'vw-short' });
  const score = el('span', { class: 'vw-score' }), clock = el('span', { class: 'vw-clock' });
  const meta = el('span', { class: 'vw-meta' }, score, clock);
  const btn = el('button', { class: 'vw-btn', type: 'button' });
  btn.addEventListener('click', (e) => { e.preventDefault(); act(); btn.blur(); });
  const bar = el('i', { class: 'vw-bar' });
  const node = el('div', { id: 'viewer-card', hidden: true, attrs: { role: 'group', 'aria-label': 'Coin viewer' } },
    el('div', { class: 'vw-main' }, kind, line, el('span', { class: 'vw-box' }, short)), el('div', { class: 'vw-side' }, meta, btn), bar);
  const shown = { hidden: true, cls: '', kind: '', line: '', short: '', score: '', clock: '', btn: '', label: '', bar: -1 };
  const set = (key, value, write) => { if (shown[key] !== value) { shown[key] = value; write(value); } };
  const text = (target) => (t) => { target.textContent = t; };
  let slide = null;
  const shortText = (t) => {
    short.textContent = t;
    slide?.cancel(); slide = null;
    if (t.length > SLIDE_AFTER && typeof short.animate === 'function') {
      try { slide = short.animate(SLIDE, { duration: 3200, easing: 'ease-in-out', fill: 'forwards' }); } catch { slide = null; }
    }
  };

  function frame(v) {
    set('hidden', !v, (h) => { node.hidden = h; });
    if (!v) return;
    const tone = v.state === 'look' && (v.tone === 'right' || v.tone === 'wrong' || v.tone === 'claim') ? ' ' + v.tone : '';
    set('cls', v.state + tone, (c) => { node.className = c; });
    if (v.state === 'offer') {
      set('kind', 'Coin viewer \u00b7 ' + v.place, text(kind));
      set('line', '25\u00a2 a look', text(line));
      set('short', v.place + ' \u00b7 25\u00a2', shortText);
      set('score', '', text(score));
      set('clock', '', text(clock));
      set('btn', withName('Look', 'Y', 'X'), text(btn));
      set('label', 'Look through the viewer, 25 cents', (t) => btn.setAttribute('aria-label', t));
      set('bar', 0, () => { bar.style.transform = 'scaleX(0)'; });
    } else if (v.state === 'look') {
      set('kind', '', text(kind));
      set('line', '\u201c' + v.line + '\u201d', text(line));
      set('short', v.short, shortText);
      set('score', v.score + ' pts \u00b7 ', text(score));
      set('clock', clockText(v.seconds), text(clock));
      set('btn', withName('Wrong!', 'Y', 'A'), text(btn));
      set('label', 'That name is wrong', (t) => btn.setAttribute('aria-label', t));
      // (the bar in 60 steps: a write every few frames at most)
      set('bar', Math.round(v.flag * 60) / 60, (q) => { bar.style.transform = 'scaleX(' + q + ')'; });
    } else {
      set('kind', 'Coin viewer \u00b7 ' + v.place, text(kind));
      set('line', v.line, text(line));
      set('short', v.short, shortText);
      set('score', v.paid ? v.xp + ' XP \u00b7 ' : '', text(score));
      set('clock', v.paid ? '+' + money(v.cents) : 'No pay', text(clock));
      set('btn', '', text(btn));
      set('bar', 0, () => { bar.style.transform = 'scaleX(0)'; });
    }
  }
  return {
    node,
    frame,
    info: () => ({ hidden: shown.hidden, state: shown.cls.split(' ')[0] || null, kind: shown.kind, line: shown.line, short: shown.short, meta: shown.score + shown.clock, button: shown.btn, bar: shown.bar }),
  };
}
