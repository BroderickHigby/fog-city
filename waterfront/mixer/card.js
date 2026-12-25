// The mixer's card on the HUD (waterfront/mixer): the left column, order 21, at the bar and during a run. One short
// line at a time, the same on a desktop and on a phone. At the bar: "Sneak back to your car" and the Start button (the key Y,
// the controller's A). During the run: the clock, how the room sees you ("Unseen", "Hide!", "Run!"), the corners left as
// dots, and the ×, which is also the sign of the key that ends it. Cornered: a bar for how long the pitch takes; the pitch
// itself stands over the guest's head (crowd.js). At the end: a few words and the pay. A button never keeps the focus, so
// the keys stay with the game.
//
// On a touch screen the pitch itself shows over the walking controls (#mixer-hold): the player stands and listens, as a
// desktop player does while their walking keys are taken (index.js). It takes the touches that start on it.
//
// Cheap by design: frame() builds a few strings and writes to the page only what changed.
import { addStyle, el, money } from '../loops/ui.js';
import { withName } from '../key-names.mjs';
import { CORNERS_MAX, PAY_MOST, clockText } from './rules.mjs';

const CSS = `
#mixer-card{--t:#c9d8ff;position:relative;container:mixer/inline-size;display:flex;align-items:center;gap:10px;width:100%;margin:0;padding:8px 10px 8px 14px;border-radius:12px;background:rgba(15,26,29,.8);color:#f8f1df;font:700 14px/1.2 system-ui,-apple-system,"Segoe UI",sans-serif;box-shadow:0 4px 18px rgba(0,0,0,.22);overflow:hidden;pointer-events:auto;box-sizing:border-box}
#mixer-card[hidden]{display:none}
#mixer-card::before{content:"";position:absolute;left:0;top:6px;bottom:6px;width:3px;border-radius:0 2px 2px 0;background:var(--t)}
#mixer-card.unseen{--t:#96f3d1}
#mixer-card.looking{--t:#f7c774}
#mixer-card.spotted,#mixer-card.cornered{--t:#ff8a6b}
#mixer-card.over.paid{--t:#96f3d1}
#mixer-card .mx-line{flex:1;min-width:0;text-wrap:balance;text-shadow:0 1px 2px rgba(0,0,0,.5)}
#mixer-card.run .mx-line{color:var(--t)}
#mixer-card.cornered .mx-line{color:#f8f1df}
#mixer-card .mx-clock{color:#f8f1df;font-weight:800;font-size:20px;font-variant-numeric:tabular-nums;white-space:nowrap}
#mixer-card.over .mx-clock{order:2;color:var(--t);font-size:14px}
#mixer-card.offer .mx-clock{order:1;color:#a9b8b4;font-size:12px;font-weight:600}
#mixer-card .mx-clock.late{color:#ff8a6b}
#mixer-card :is(.mx-clock,.mx-dots,.mx-btn):empty{display:none}
#mixer-card .mx-dots{display:flex;gap:4px;padding-right:2px}
#mixer-card .mx-dots i{width:8px;height:8px;border-radius:50%;background:#96f3d1;box-shadow:0 0 0 1px rgba(0,0,0,.35)}
#mixer-card .mx-dots i.gone{background:transparent;box-shadow:inset 0 0 0 1.5px #ff8a6b}
#mixer-card .mx-btn{order:2;appearance:none;min-height:28px;padding:3px 11px;border:0;border-radius:8px;background:var(--t);color:#0f1a1d;font:800 12.5px/1 system-ui,sans-serif;white-space:nowrap;cursor:pointer;-webkit-tap-highlight-color:transparent}
#mixer-card .mx-btn:hover{filter:brightness(1.08)}
#mixer-card .mx-btn:focus{outline:none}
#mixer-card .mx-btn:focus-visible{outline:2px solid #f8f1df;outline-offset:1px}
#mixer-card .mx-stop{appearance:none;width:30px;height:30px;margin:-4px -4px -4px -6px;padding:0;border:0;border-radius:9px;background:none;color:#c6d0d5;font:700 20px/1 system-ui,sans-serif;cursor:pointer;-webkit-tap-highlight-color:transparent}
#mixer-card .mx-stop:is(:hover,:focus-visible){background:rgba(255,255,255,.12);color:#fff;outline:none}
#mixer-card:not(.run) .mx-stop{display:none}
#mixer-card .mx-bar{position:absolute;left:14px;right:8px;bottom:2px;height:3px;border-radius:2px;background:#ff8a6b;transform-origin:left center;transform:scaleX(0)}
@media (pointer:coarse){#mixer-card .mx-btn{min-height:44px;min-width:44px;padding:0 14px;font-size:13px}#mixer-card .mx-stop{width:44px;height:44px;font-size:22px}}
/* Phones: the same line, in a lower strip. */
@media (pointer:coarse) and (max-height:480px) and (orientation:landscape),(pointer:coarse) and (max-width:460px) and (orientation:portrait){
  #mixer-card{padding:4px 8px 4px 12px;gap:8px;background:rgba(15,26,29,.86);font-size:13.5px}
  #mixer-card:is(.offer,.run){padding-right:5px}
  #mixer-card .mx-stop{margin:-2px -5px -2px -8px}
  #mixer-card.run .mx-clock{font-size:18px}
}
/* (a strip with no room for the pay beside the line and the button: the line stays) */
@container mixer (max-width:235px){#mixer-card.offer .mx-clock{display:none}}
#mixer-hold{position:fixed;left:0;right:0;bottom:0;height:min(46vh,260px);z-index:34;display:flex;align-items:flex-start;justify-content:center;padding:14px 18px;box-sizing:border-box;background:linear-gradient(to top,rgba(15,26,29,.82),rgba(15,26,29,.55) 70%,rgba(15,26,29,0));color:#f8f1df;font:700 20px/1.25 system-ui,-apple-system,"Segoe UI",sans-serif;pointer-events:auto;touch-action:none;user-select:none;-webkit-user-select:none}
#mixer-hold[hidden]{display:none}
#mixer-hold .mh-in{max-width:520px;text-align:center}
#mixer-hold .mh-line{text-shadow:0 1px 3px rgba(0,0,0,.6)}
`;

/** The body's class while a guest has the player on a touch screen: the walking controls are away (loops/hud.js). */
const HELD = 'mixer-held';
const STATE_LINE = Object.freeze({ unseen: 'Unseen', looking: 'Hide!', spotted: 'Run!' });
/** With this much of the clock left (s) it turns red. */
const LATE_S = 15;

/**
 * Build the card. `act()`: what the key does now (start a run at the bar); `leave()`: what the × does (end the run). Returns
 * { node, hold, frame(view), info() }. view: null (hidden), or { state: 'offer' | 'far' | 'run' | 'over', touch, left (s),
 * status ('unseen' | 'looking' | 'spotted' | 'cornered'), cornersLeft, pitch ({ line, share }) or null, line, cents, paid }.
 */
export function createCard({ act = () => {}, leave = () => {} } = {}) {
  addStyle('mixer-card-css', CSS);
  const line = el('span', { class: 'mx-line' }), clock = el('span', { class: 'mx-clock' });
  const dots = el('span', { class: 'mx-dots', attrs: { role: 'img' } });
  const btn = el('button', { class: 'mx-btn', type: 'button', attrs: { 'aria-label': 'Start: sneak back to your car' } });
  btn.addEventListener('click', (e) => { e.preventDefault(); act(); btn.blur(); });
  const stop = el('button', { class: 'mx-stop', type: 'button', text: '×', title: 'Stay at the party', attrs: { 'aria-label': 'Stay at the party', 'aria-keyshortcuts': 'X' } });
  stop.addEventListener('click', (e) => { e.preventDefault(); stop.blur(); leave(); });
  const bar = el('i', { class: 'mx-bar' });
  const node = el('div', { id: 'mixer-card', hidden: true, attrs: { role: 'group', 'aria-label': 'All Fleeced Up' } }, clock, line, dots, btn, stop, bar);
  const holdLine = el('span', { class: 'mh-line' });
  const hold = el('div', { id: 'mixer-hold', hidden: true, attrs: { role: 'status', 'aria-live': 'polite' } }, el('div', { class: 'mh-in' }, holdLine));
  // (a touch that starts on the hold stays there: the walking controls under it never see it)
  for (const type of ['pointerdown', 'touchstart']) hold.addEventListener(type, (e) => { e.stopPropagation(); if (e.cancelable) e.preventDefault(); }, { passive: false });
  document.body.append(hold);

  const shown = { hidden: true, calm: '', cls: '', line: '', clock: '', late: false, dots: '', btn: '', bar: 0, hold: true, say: '' };
  const set = (key, value, write) => { if (shown[key] !== value) { shown[key] = value; write(value); } };
  const text = (target) => (t) => { target.textContent = t; };
  const dotsText = (left) => (left < 0 ? '' : '\u25cf'.repeat(left) + '\u25cb'.repeat(Math.max(0, CORNERS_MAX - left)));
  const writeDots = (d) => {
    dots.replaceChildren(...[...d].map((c) => el('i', { class: c === '\u25cf' ? '' : 'gone' })));
    dots.setAttribute('aria-label', d ? (d.split('\u25cf').length - 1) + ' corners left' : '');
  };

  function frame(v) {
    set('hidden', !v, (h) => { node.hidden = h; });
    // (a run goes on, and says how it ended, on a fare's calm screen as well: loops/hud.js)
    set('calm', v?.state === 'run' || v?.state === 'over' ? 'now' : '', (c) => { node.dataset.calm = c; });
    const holding = Boolean(v && v.state === 'run' && v.pitch && v.touch);
    set('hold', !holding, (h) => { hold.hidden = h; document.body.classList.toggle(HELD, !h); });
    if (!v) return;
    const run = v.state === 'run', offer = v.state === 'offer', p = run ? v.pitch : null;
    set('cls', v.state + (run ? ' ' + v.status : '') + (v.state === 'over' && v.paid ? ' paid' : ''), (c) => { node.className = c; });
    // (the pitch itself: over the guest's head, or large over the walking controls of a touch screen)
    set('line', offer ? 'Sneak back to your car' : v.state === 'far' ? 'Park closer first' : !run ? v.line : p ? 'Cornered!' : STATE_LINE[v.status] ?? STATE_LINE.unseen, text(line));
    set('clock', offer ? 'up to ' + money(PAY_MOST) : run ? clockText(v.left) : v.state === 'over' ? (v.paid ? '+' + money(v.cents) : 'No pay') : '', text(clock));
    set('late', run && v.left < LATE_S, (l) => clock.classList.toggle('late', l));
    set('dots', run ? dotsText(v.cornersLeft) : '', writeDots);
    set('btn', offer ? withName('Start', 'Y', 'X') : '', text(btn));
    set('bar', p ? Math.round(p.share * 40) / 40 : 0, (q) => { bar.style.transform = 'scaleX(' + q + ')'; });
    if (p) set('say', '\u201c' + p.line + '\u201d', text(holdLine));
  }
  return {
    node,
    hold,
    frame,
    info: () => ({ hidden: shown.hidden, state: shown.cls.split(' ')[0] || null, cls: shown.cls, line: shown.line, clock: shown.clock, dots: shown.dots, button: shown.btn, bar: shown.bar, hold: !shown.hold, say: shown.say }),
    dispose() { hold.remove(); node.remove(); document.body.classList.remove(HELD); },
  };
}
