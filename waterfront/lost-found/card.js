// The lost item's line on the driving HUD (waterfront/lost-found): the left column, order 14, only while an item is
// carried (and 5 s after it ends). One line: the glyph, the short name, the distance to the owner and the clock
// ("◍ Smart ring · 1.1 km · 4:10"); on a desktop a second, quieter line says where the owner is. A click (or a tap, or
// Tab and Enter) sets the waypoint to the owner; the focus never stays on the line, so the keys stay with the car.
//
// Cheap by design: the frame compares a few numbers with the last ones and writes to the page only what changed;
// nothing here measures the page.
import { addStyle, el, money, TONES } from '../loops/ui.js';
import { LATE_TICKS, clockText, distanceText, whereText } from './rules.mjs';

/** The game's two phone layouts (waterfront/style.css, loops/hud.js). */
export const PHONE = '(pointer:coarse) and (max-height:480px) and (orientation:landscape), (pointer:coarse) and (max-width:460px) and (orientation:portrait)';
/** A short desktop window (loops/hud.js): the Playground button stands under the column, so the line keeps to one row. */
export const SHORT = '(pointer:fine) and (max-height:560px)';
const LANDSCAPE = '(pointer:coarse) and (max-height:480px) and (orientation:landscape)';
const IN = [{ transform: 'translateY(-6px)', opacity: 0 }, { transform: 'none', opacity: 1 }];

const CSS = `
#lost-line{appearance:none;--t:${TONES.blue};position:relative;display:block;box-sizing:border-box;width:100%;margin:0;padding:6px 11px 6px 14px;border:0;border-radius:12px;background:rgba(15,26,29,.78);color:#f8f1df;font:500 13px/1.3 system-ui,-apple-system,"Segoe UI",sans-serif;text-align:left;pointer-events:auto;cursor:pointer;box-shadow:0 4px 18px rgba(0,0,0,.22);-webkit-tap-highlight-color:transparent;overflow:hidden}
#lost-line[hidden]{display:none}
#lost-line::before{content:"";position:absolute;left:0;top:6px;bottom:6px;width:3px;border-radius:0 2px 2px 0;background:var(--t)}
#lost-line:hover,#lost-line:focus-visible{background:rgba(15,26,29,.9)}
#lost-line:focus{outline:none}
#lost-line:focus-visible{outline:2px solid #f7c774;outline-offset:2px}
#lost-line .ll-top{display:flex;align-items:baseline;gap:7px}
#lost-line .ll-glyph{flex:none;width:16px;text-align:center;font-style:normal;font-weight:700;color:var(--t)}
#lost-line .ll-name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:700;text-shadow:0 1px 2px rgba(0,0,0,.5)}
#lost-line .ll-meta{flex:none;color:#d9e0dc;font-weight:600;font-variant-numeric:tabular-nums}
#lost-line .ll-clock{color:var(--t);font-weight:800}
#lost-line.late .ll-clock{color:#ff5a4f;text-shadow:0 0 6px rgba(255,90,79,.45)}
#lost-line.paused .ll-clock{opacity:.55;text-shadow:none}
#lost-line .ll-sub{display:flex;gap:6px;margin-top:1px;padding-left:23px;color:#a9b8b4;font-size:12px;white-space:nowrap}
#lost-line .ll-where{min-width:0;overflow:hidden;text-overflow:ellipsis}
#lost-line .ll-go{margin-left:auto;flex:none;opacity:0;transition:opacity .15s;color:#f8f1df}
#lost-line:hover .ll-go,#lost-line:focus-visible .ll-go{opacity:.8}
#lost-line.returned{--t:${TONES.mint}}
#lost-line.kept{--t:${TONES.violet}}
#lost-line.over{cursor:default}
#lost-line.over .ll-go{display:none}
@media (prefers-reduced-motion:reduce){#lost-line .ll-go{transition:none}}
/* A short desktop window, and phones: one line. On a touch screen the line is a tap target 44 px high. */
@media ${SHORT}{#lost-line .ll-sub{display:none}}
@media (pointer:coarse){#lost-line{display:flex;align-items:center;min-height:44px}#lost-line .ll-top{flex:1;min-width:0}}
@media ${PHONE}{
  #lost-line{padding:5px 10px 5px 13px;background:rgba(15,26,29,.86);font-size:12.5px}
  #lost-line .ll-sub{display:none}
}
/* A phone held sideways shows one thing at a time in its strip (loops/hud.js): the line steps aside for a note, a
   regular's card, a rider's request and the cable car card. */
@media ${LANDSCAPE}{
  #loops-hud .loops-col[data-slot=left]:has(>#hud-notes .note)>#lost-line,
  #loops-hud .loops-col[data-slot=left]:has(>:is([data-order="11"],[data-order="12"],[data-order="13"]):not([hidden]):not(:empty))>#lost-line{display:none}
}
`;

/**
 * Build the line. `go()`: set the waypoint to the owner (true when it was set).
 * Returns { node, frame(view), info() }: view = null (nothing carried) or { state: 'carry' | 'returned' | 'kept', c (the
 * carried item, rules.mjs fields), item (items.mjs), away (m to the owner, or null), cents (a return's pay), paused (the
 * clock waits: a shift, the menu, the map) }.
 */
export function createCard({ go = () => false } = {}) {
  addStyle('lost-line-css', CSS);
  const still = Boolean(globalThis.matchMedia?.('(prefers-reduced-motion:reduce)').matches);
  const glyph = el('i', { class: 'll-glyph', attrs: { 'aria-hidden': 'true' } });
  const name = el('b', { class: 'll-name' }), meta = el('span'), clock = el('span', { class: 'll-clock' });
  const where = el('span', { class: 'll-where' });
  const node = el('button', { id: 'lost-line', type: 'button', hidden: true, title: 'Set the waypoint to the owner', attrs: { 'aria-label': 'Lost item: set the waypoint to the owner' } },
    el('span', { class: 'll-top' }, glyph, name, el('span', { class: 'll-meta' }, meta, clock)),
    el('span', { class: 'll-sub' }, where, el('span', { class: 'll-go', text: 'Set waypoint' })));
  node.addEventListener('click', () => {
    // (the keys stay with the car: a click must not leave the focus on the HUD)
    node.blur();
    if (shown === 'carry') go();
  });
  let shown = null, serial = -1;
  const texts = { glyph: '', name: '', meta: '', clock: '', where: '', cls: '', title: '' };
  // (what the line showed last, as numbers: a frame where none moved builds no string)
  const last = { state: '', sec: -1, away: -2, paused: false };
  const put = (key, nodeOf, text) => { if (texts[key] !== text) { texts[key] = text; nodeOf.textContent = text; } };

  function frame(view) {
    if (!view) {
      if (shown) { shown = null; node.hidden = true; last.state = ''; }
      return;
    }
    const c = view.c;
    if (c.n !== serial) {
      serial = c.n;
      node.hidden = false;
      // (a new one slides in: a compositor animation, nothing measured)
      if (!still) try { node.animate?.(IN, { duration: 320, easing: 'ease-out' }); } catch { /* an old browser: no slide */ }
    } else if (!shown) node.hidden = false;
    shown = view.state;
    const sec = Math.ceil(c.left / 60), paused = view.state === 'carry' && Boolean(view.paused);
    const away = view.away === null || view.away === undefined ? -1 : view.away < 950 ? Math.round(view.away / 10) : 1000 + Math.round(view.away / 100);
    if (view.state === last.state && sec === last.sec && away === last.away && paused === last.paused && texts.name !== '') return;
    last.state = view.state; last.sec = sec; last.away = away; last.paused = paused;
    put('glyph', glyph, view.state === 'returned' ? '✓' : view.item.glyph);
    if (view.state === 'carry') {
      put('name', name, view.item.name);
      put('meta', meta, view.away === null || view.away === undefined ? '' : distanceText(view.away) + ' · ');
      put('clock', clock, clockText(c.left));
      put('where', where, 'Owner: ' + (c.street || 'nearby') + (c.district ? ', ' + c.district : ''));
    } else if (view.state === 'returned') {
      put('name', name, view.item.name + ' given back');
      put('meta', meta, '');
      put('clock', clock, '+' + money(view.cents ?? c.cents));
      put('where', where, 'The owner says thanks');
    } else {
      put('name', name, view.item.name + ' kept');
      put('meta', meta, '');
      put('clock', clock, 'on your shelf');
      put('where', where, 'See it on the Career page');
    }
    const title = view.state === 'carry' ? 'Owner at ' + whereText(c) + ': click to set the waypoint' + (paused ? ' (the clock waits while your shift runs)' : '') : '';
    if (title !== texts.title) { texts.title = title; node.title = title; }
    const cls = view.state + (view.state === 'carry' && c.left <= LATE_TICKS ? ' late' : '') + (paused ? ' paused' : '') + (view.state === 'carry' ? '' : ' over');
    if (cls !== texts.cls) {
      texts.cls = cls;
      node.classList.toggle('returned', view.state === 'returned');
      node.classList.toggle('kept', view.state === 'kept');
      node.classList.toggle('over', view.state !== 'carry');
      node.classList.toggle('late', view.state === 'carry' && c.left <= LATE_TICKS);
      node.classList.toggle('paused', paused);
      node.tabIndex = view.state === 'carry' ? 0 : -1;
    }
  }

  return { node, frame, info: () => ({ shown: !node.hidden, state: shown, glyph: texts.glyph, name: texts.name, meta: texts.meta, clock: texts.clock, where: texts.where, cls: texts.cls }) };
}
