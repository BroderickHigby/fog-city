// The mixer's card on the HUD (waterfront/mixer): the left column, order 21, at the bar and during a run. Two lines
// on a desktop. At the bar: "All Fleeced Up · Great Meadow" over the offer, with the Start button (it does what Z
// does). During the run: the call clock and the corners left over how the room sees you (unseen, someone looking,
// spotted). Cornered: who has you and their pitch, with a bar for the pitch. At the end: the last line and the pay.
// One line on a phone: the clock, the corners left and the state (or who has the player). The button never keeps the
// focus, so the keys stay with the game.
//
// On a touch screen the pitch itself shows over the walking controls (#mixer-hold): the player stands and listens, as a
// desktop player does while their walking keys are taken (index.js). It takes the touches that start on it.
//
// Cheap by design: frame() builds a few strings and writes to the page only what changed.
import { addStyle, el, money } from '../loops/ui.js';
import { CAB_MAX_M, CORNERS_MAX, clockText } from './rules.mjs';
import { withinText } from '../units.mjs';

const CSS = `
#mixer-card{--t:#c9d8ff;position:relative;display:flex;align-items:center;gap:10px;width:100%;margin:0;padding:6px 8px 7px 14px;border-radius:12px;background:rgba(15,26,29,.8);color:#f8f1df;font:500 13px/1.3 system-ui,-apple-system,"Segoe UI",sans-serif;box-shadow:0 4px 18px rgba(0,0,0,.22);overflow:hidden;pointer-events:auto;box-sizing:border-box}
#mixer-card[hidden]{display:none}
#mixer-card::before{content:"";position:absolute;left:0;top:6px;bottom:6px;width:3px;border-radius:0 2px 2px 0;background:var(--t)}
#mixer-card.looking{--t:#f7c774}
#mixer-card.spotted,#mixer-card.cornered{--t:#ff8a6b}
#mixer-card.over.paid{--t:#96f3d1}
#mixer-card .mx-main{flex:1;min-width:0}
#mixer-card .mx-kind{display:block;color:var(--t);font-size:10.5px;font-weight:800;letter-spacing:.12em;line-height:15px;text-transform:uppercase}
#mixer-card .mx-kind:empty{display:none}
#mixer-card :is(.mx-line,.mx-short){display:block;font-weight:700;line-height:1.2;text-wrap:balance;text-shadow:0 1px 2px rgba(0,0,0,.5)}
#mixer-card .mx-short{display:none}
#mixer-card .mx-side{flex:none;display:flex;flex-direction:column;align-items:flex-end;gap:3px}
#mixer-card .mx-meta{color:#a9b8b4;font-size:12px;font-weight:600;white-space:nowrap;font-variant-numeric:tabular-nums}
#mixer-card .mx-clock{color:var(--t);font-weight:800}
/* (the title says the time left, unless a guest has the player: "Call in 1:33") */
#mixer-card:is(.unseen,.looking,.spotted) .mx-meta{display:none}
#mixer-card .mx-meta:empty,#mixer-card .mx-dots:empty{display:none}
#mixer-card .mx-dots{display:flex;gap:4px}
#mixer-card .mx-dots i{width:8px;height:8px;border-radius:50%;background:#96f3d1;box-shadow:0 0 0 1px rgba(0,0,0,.35)}
#mixer-card .mx-dots i.gone{background:transparent;box-shadow:inset 0 0 0 1.5px #ff8a6b}
#mixer-card .mx-btn{appearance:none;min-height:26px;padding:3px 10px;border:1px solid rgba(255,255,255,.25);border-radius:8px;background:rgba(255,255,255,.1);color:#f8f1df;font:700 12px/1 system-ui,sans-serif;white-space:nowrap;cursor:pointer;-webkit-tap-highlight-color:transparent}
#mixer-card .mx-btn:hover,#mixer-card .mx-btn:focus-visible{background:rgba(255,255,255,.2)}
#mixer-card .mx-btn:focus{outline:none}
#mixer-card .mx-btn:focus-visible{outline:2px solid #f7c774;outline-offset:1px}
#mixer-card .mx-btn:empty{display:none}
#mixer-card .mx-bar{position:absolute;left:14px;right:8px;bottom:2px;height:2px;border-radius:1px;background:#ff8a6b;transform-origin:left center;transform:scaleX(0)}
@media (pointer:coarse){#mixer-card .mx-btn{min-height:44px;min-width:44px;padding:0 14px;font-size:13px}}
/* Phones: one line: the clock, the corners left and the state. (What a guest says stands on #mixer-hold.) */
@media (pointer:coarse) and (max-height:480px) and (orientation:landscape),(pointer:coarse) and (max-width:460px) and (orientation:portrait){
  #mixer-card{padding:3px 5px 3px 12px;gap:8px;background:rgba(15,26,29,.86);font-size:12.5px}
  #mixer-card .mx-kind,#mixer-card .mx-line{display:none}
  #mixer-card .mx-short{display:block}
  #mixer-card.run .mx-meta{display:inline}
  #mixer-card .mx-side{flex-direction:row;align-items:center;gap:8px}
  #mixer-card .mx-btn{padding:0 10px}
}
#mixer-hold{position:fixed;left:0;right:0;bottom:0;height:min(46vh,260px);z-index:34;display:flex;align-items:flex-start;justify-content:center;padding:14px 18px;box-sizing:border-box;background:linear-gradient(to top,rgba(15,26,29,.82),rgba(15,26,29,.55) 70%,rgba(15,26,29,0));color:#f8f1df;font:600 15px/1.35 system-ui,-apple-system,"Segoe UI",sans-serif;pointer-events:auto;touch-action:none;user-select:none;-webkit-user-select:none}
#mixer-hold[hidden]{display:none}
#mixer-hold .mh-in{max-width:520px;text-align:center}
#mixer-hold .mh-who{display:block;color:#ff8a6b;font-size:11px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;margin-bottom:4px}
#mixer-hold .mh-line{font-weight:700;text-shadow:0 1px 2px rgba(0,0,0,.5)}
`;

/** The body's class while a guest has the player on a touch screen: the walking controls are away (loops/hud.js). */
const HELD = 'mixer-held';
const STATE_LINE = Object.freeze({
  unseen: 'Unseen. Keep to the fog and the cover.',
  looking: 'Someone is looking\u2026 get out of sight.',
  spotted: 'Spotted! Break their line of sight.',
});
const STATE_SHORT = Object.freeze({ unseen: 'Unseen', looking: 'Looking\u2026', spotted: 'Spotted!' });

/**
 * Build the card. `act()`: what the key does now (start a run at the bar). Returns { node, hold, frame(view), info() }.
 * view: null (hidden), or { state: 'offer' | 'far' | 'run' | 'over', touch, key, clock (s, at the offer),
 * left (s), status ('unseen' | 'looking' | 'spotted' | 'cornered'), cornersLeft, pitch ({ name, role, line, share }) or
 * null, line, short, cents, xp, paid, title }.
 */
export function createCard({ act = () => {} } = {}) {
  addStyle('mixer-card-css', CSS);
  const kind = el('span', { class: 'mx-kind' }), line = el('span', { class: 'mx-line' }), short = el('span', { class: 'mx-short' });
  const clock = el('span', { class: 'mx-clock' }), meta = el('span', { class: 'mx-meta' }, clock);
  const dots = el('span', { class: 'mx-dots', attrs: { 'aria-hidden': 'true' } });
  const btn = el('button', { class: 'mx-btn', type: 'button' });
  btn.addEventListener('click', (e) => { e.preventDefault(); act(); btn.blur(); });
  const bar = el('i', { class: 'mx-bar' });
  const node = el('div', { id: 'mixer-card', hidden: true, attrs: { role: 'group', 'aria-label': 'All Fleeced Up' } },
    el('div', { class: 'mx-main' }, kind, line, short), el('div', { class: 'mx-side' }, el('span', { style: 'display:flex;gap:8px;align-items:center' }, dots, meta), btn), bar);
  const holdWho = el('span', { class: 'mh-who' }), holdLine = el('span', { class: 'mh-line' });
  const hold = el('div', { id: 'mixer-hold', hidden: true, attrs: { role: 'status', 'aria-live': 'polite' } },
    el('div', { class: 'mh-in' }, holdWho, holdLine));
  // (a touch that starts on the hold stays there: the walking controls under it never see it)
  for (const type of ['pointerdown', 'touchstart']) hold.addEventListener(type, (e) => { e.stopPropagation(); if (e.cancelable) e.preventDefault(); }, { passive: false });
  document.body.append(hold);

  const shown = { hidden: true, cls: '', kind: '', line: '', short: '', clock: '', dots: '', btn: '', label: '', bar: -1, hold: true, who: '', say: '' };
  const set = (key, value, write) => { if (shown[key] !== value) { shown[key] = value; write(value); } };
  const text = (target) => (t) => { target.textContent = t; };
  const dotsText = (left) => (left < 0 ? '' : '\u25cf'.repeat(left) + '\u25cb'.repeat(Math.max(0, CORNERS_MAX - left)));
  const writeDots = (d) => {
    dots.replaceChildren(...[...d].map((c) => el('i', { class: c === '\u25cf' ? '' : 'gone' })));
    dots.setAttribute('aria-label', d ? (d.split('\u25cf').length - 1) + ' corners left' : '');
  };

  function frame(v) {
    set('hidden', !v, (h) => { node.hidden = h; });
    const holding = Boolean(v && v.state === 'run' && v.pitch && v.touch);
    set('hold', !holding, (h) => { hold.hidden = h; document.body.classList.toggle(HELD, !h); });
    if (!v) return;
    const st = v.state === 'run' ? v.status : v.state;
    set('cls', v.state + (v.state === 'run' ? ' ' + v.status : '') + (v.state === 'over' && v.paid ? ' paid' : ''), (c) => { node.className = c; });
    if (v.state === 'offer' || v.state === 'far') {
      set('kind', 'All Fleeced Up', text(kind));
      set('line', v.state === 'far' ? 'Park within ' + withinText(CAB_MAX_M) + ' of the meadow, then walk in to the bar.'
        : 'Back to your cab before your ' + clockText(v.clock) + ' call. Don\u2019t get cornered.', text(line));
      set('short', v.state === 'far' ? 'Park within ' + withinText(CAB_MAX_M) + ' first' : 'Back to the cab in ' + clockText(v.clock), text(short));
      set('clock', '', text(clock));
      set('dots', '', writeDots);
      set('btn', v.state === 'far' ? '' : v.touch ? 'Start' : v.key + ' \u00b7 Start', text(btn));
      set('label', 'Start: walk back to your cab unseen', (t) => btn.setAttribute('aria-label', t));
      set('bar', 0, () => { bar.style.transform = 'scaleX(0)'; });
    } else if (v.state === 'run') {
      const p = v.pitch;
      set('kind', p ? 'Cornered by ' + p.name + ', ' + p.role : 'Call in ' + clockText(v.left), text(kind));
      set('line', p ? '\u201c' + p.line + '\u201d' : STATE_LINE[st] ?? STATE_LINE.unseen, text(line));
      set('short', p ? 'Cornered by ' + p.name : STATE_SHORT[st] ?? STATE_SHORT.unseen, text(short));
      set('clock', clockText(v.left), text(clock));
      set('dots', dotsText(v.cornersLeft), writeDots);
      set('btn', '', text(btn));
      set('bar', p ? Math.round(p.share * 40) / 40 : 0, (q) => { bar.style.transform = 'scaleX(' + q + ')'; });
      if (p) {
        set('who', p.name + ', ' + p.role, text(holdWho));
        set('say', '\u201c' + p.line + '\u201d', text(holdLine));
      }
    } else {
      set('kind', v.title, text(kind));
      set('line', v.line, text(line));
      set('short', (v.paid ? '+' + money(v.cents) + ' \u00b7 ' : '') + v.short, text(short));
      set('clock', v.paid ? '+' + money(v.cents) : 'No pay', text(clock));
      set('dots', '', writeDots);
      set('btn', '', text(btn));
      set('bar', 0, () => { bar.style.transform = 'scaleX(0)'; });
    }
  }
  return {
    node,
    hold,
    frame,
    info: () => ({ hidden: shown.hidden, state: shown.cls.split(' ')[0] || null, cls: shown.cls, kind: shown.kind, line: shown.line, short: shown.short, meta: shown.clock, dots: shown.dots, button: shown.btn, bar: shown.bar, hold: !shown.hold }),
    dispose() { hold.remove(); node.remove(); document.body.classList.remove(HELD); },
  };
}
