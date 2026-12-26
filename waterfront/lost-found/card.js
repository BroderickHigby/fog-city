// The lost item's line on the driving HUD (waterfront/lost-found): the left column, order 14. While an item is carried it
// makes an offer for a few seconds ("◍ Smart ring +$14 Go") and goes; it is back while the player follows it ("◍ Smart
// ring 4:10") or is near the owner ("◍ Smart ring 0.1 mi Go"; loops/offer.mjs), and 5 s after the end. On a desktop a
// second, quieter line says where the owner is while the car stands (loops/hud.js .lp-more). A click (or a tap, or Tab
// and Enter) sets the waypoint to the owner, whose own line then says how far; the focus never stays on the line, so the
// keys stay with the car.
// The line tells its own news for a few seconds: what was left in the cab, the owner's thanks, what stands on the shelf.
// A note says it only while the line is not on the screen (index.js; owner, 2026-12-24: less text).
//
// Cheap by design: the frame compares a few numbers with the last ones and writes to the page only what changed;
// nothing here measures the page.
import { addStyle, el, money, TONES } from '../loops/ui.js';
import { LATE_TICKS, clockText, distanceText, whereText } from './rules.mjs';

/** The game's two phone layouts (waterfront/style.css, loops/hud.js). */
export const PHONE = '(pointer:coarse) and (max-height:480px) and (orientation:landscape), (pointer:coarse) and (max-width:460px) and (orientation:portrait)';
/** A short desktop window (loops/hud.js): the Playground button stands under the column, so the line keeps to one row. */
export const SHORT = '(pointer:fine) and (max-height:560px)';
const IN = [{ transform: 'translateY(-6px)', opacity: 0 }, { transform: 'none', opacity: 1 }];

const CSS = `
#lost-line{appearance:none;--t:${TONES.blue};position:relative;display:block;box-sizing:border-box;width:100%;margin:0;padding:6px 11px 6px 14px;border:0;border-radius:12px;background:rgba(15,26,29,.78);color:#f8f1df;font:500 13px/1.3 system-ui,-apple-system,"Segoe UI",sans-serif;text-align:left;pointer-events:auto;cursor:pointer;box-shadow:0 4px 18px rgba(0,0,0,.22);-webkit-tap-highlight-color:transparent}
#lost-line[hidden]{display:none}
#lost-line::before{content:"";position:absolute;left:0;top:7px;bottom:7px;width:3px;border-radius:3px 2px 2px 3px;background:var(--t)}
#lost-line:hover,#lost-line:focus-visible{background:rgba(15,26,29,.9)}
#lost-line:focus{outline:none}
#lost-line:focus-visible{outline:2px solid #f7c774;outline-offset:2px}
#lost-line .ll-top{display:flex;align-items:center;gap:7px}
#lost-line .ll-glyph{flex:none;width:16px;text-align:center;font-style:normal;font-weight:700;color:var(--t)}
#lost-line .ll-name{flex:1;min-width:0;font-weight:700;line-height:1.2;text-wrap:balance;text-shadow:0 1px 2px rgba(0,0,0,.5)}
#lost-line .ll-meta{flex:none;color:#d9e0dc;font-weight:600;font-variant-numeric:tabular-nums}
#lost-line .ll-clock{color:var(--t);font-weight:800}
#lost-line.late .ll-clock{color:#ff5a4f;text-shadow:0 0 6px rgba(255,90,79,.45)}
#lost-line.paused .ll-clock{opacity:.55;text-shadow:none}
#lost-line .ll-sub{display:flex;gap:6px;margin-top:1px;padding-left:23px;color:#a9b8b4;font-size:12px;white-space:nowrap}
#lost-line .ll-where{min-width:0;overflow:hidden;text-overflow:ellipsis}
#lost-line.returned{--t:${TONES.mint}}
#lost-line.kept{--t:${TONES.violet}}
#lost-line.over{cursor:default}
#lost-line:is(.over,.news) .ll-sub{white-space:normal;line-height:1.35}
/* A short desktop window, and phones: the name alone. (A long one goes on below: nothing is cut off.) */
@media ${SHORT}{#lost-line .ll-sub{display:none}}
@media ${PHONE}{
  #lost-line{padding:5px 10px 5px 13px;background:rgba(15,26,29,.86);font-size:12.5px}
  #lost-line .ll-sub{display:none}
}
/* (one card shows at a time, and almost every other one goes before this line: loops/front.mjs) */
`;

/**
 * Build the line. `go()`: set the waypoint to the owner (true when it was set).
 * Returns { node, frame(view), info() }: view = null (nothing carried) or { state: 'carry' | 'returned' | 'kept', c (the
 * carried item, rules.mjs fields), item (items.mjs), away (m to the owner, or null), cents (a return's pay), paused (the
 * clock waits: a shift, the menu, the map), news (just left in the cab: the line says so), up (it has something to say
 * now), mine (the waypoint stands at the owner: its line says how far), near (the player is near the owner) }.
 */
export function createCard({ go = () => false } = {}) {
  addStyle('lost-line-css', CSS);
  const still = Boolean(globalThis.matchMedia?.('(prefers-reduced-motion:reduce)').matches);
  const glyph = el('i', { class: 'll-glyph', attrs: { 'aria-hidden': 'true' } });
  const name = el('b', { class: 'll-name' }), meta = el('span'), clock = el('span', { class: 'll-clock' });
  const where = el('span', { class: 'll-where' }), pill = el('span', { class: 'lp-go', text: 'Go' });
  const node = el('button', { id: 'lost-line', class: 'lp-tap', type: 'button', hidden: true, title: 'Set the waypoint to the owner', attrs: { 'aria-label': 'Lost item: set the waypoint to the owner' } },
    el('span', { class: 'll-top' }, glyph, name, el('span', { class: 'll-meta' }, meta, clock), pill),
    el('span', { class: 'll-sub lp-more' }, where));
  node.addEventListener('click', () => {
    // (the keys stay with the car: a click must not leave the focus on the HUD)
    node.blur();
    if (shown === 'carry') go();
  });
  let shown = null, serial = -1;
  const texts = { glyph: '', name: '', meta: '', clock: '', where: '', cls: '', title: '' };
  // (what the line showed last, as numbers: a frame where none moved builds no string)
  const last = { state: '', sec: -1, away: -2, paused: false, news: false, mine: false, near: false };
  const put = (key, nodeOf, text) => { if (texts[key] !== text) { texts[key] = text; nodeOf.textContent = text; } };

  function frame(view) {
    if (!view) {
      if (shown) { shown = null; node.hidden = true; last.state = ''; }
      return;
    }
    const c = view.c, up = view.up !== false;
    shown = view.state;
    if (up === node.hidden) {
      node.hidden = !up; last.state = '';
      // (it slides in: a compositor animation, nothing measured)
      if (up && !still) try { node.animate?.(IN, { duration: 320, easing: 'ease-out' }); } catch { /* an old browser: no slide */ }
    }
    if (!up) return;
    const sec = Math.ceil(c.left / 60), paused = view.state === 'carry' && Boolean(view.paused);
    const away = view.away === null || view.away === undefined ? -1 : view.away < 950 ? Math.round(view.away / 10) : 1000 + Math.round(view.away / 100);
    const news = view.state === 'carry' && Boolean(view.news), mine = Boolean(view.mine), near = Boolean(view.near);
    if (view.state === last.state && c.n === serial && sec === last.sec && away === last.away && paused === last.paused && news === last.news && mine === last.mine && near === last.near) return;
    serial = c.n;
    last.state = view.state; last.sec = sec; last.away = away; last.paused = paused; last.news = news; last.mine = mine; last.near = near;
    // (the way there is offered until the waypoint stands at the owner: far away with what it pays, near with how far; the
    // clock is for a player who took it, or when it is about to run out)
    const go = view.state === 'carry' && !news && !mine, late = view.state === 'carry' && c.left <= LATE_TICKS;
    if (pill.hidden === go) pill.hidden = !go;
    put('glyph', glyph, view.state === 'returned' ? '✓' : view.item.glyph);
    if (news) {
      put('name', name, 'Left behind: ' + view.item.name);
      put('meta', meta, '');
      put('clock', clock, '');
      put('where', where, view.item.found);
    } else if (view.state === 'carry') {
      put('name', name, view.item.name);
      put('meta', meta, mine ? '' : (near ? distanceText(view.away) : '+' + money(c.cents)) + (late ? ' · ' : ''));
      put('clock', clock, mine || late ? clockText(c.left) : '');
      put('where', where, 'Owner: ' + (c.street || 'nearby') + (c.district ? ', ' + c.district : ''));
    } else if (view.state === 'returned') {
      put('name', name, view.item.name);
      put('meta', meta, '');
      put('clock', clock, '+' + money(view.cents ?? c.cents));
      put('where', where, '\u201c' + view.item.thanks + '\u201d');
    } else {
      put('name', name, view.item.name);
      put('meta', meta, '');
      put('clock', clock, 'on your shelf');
      put('where', where, '\u201c' + view.item.shelf + '\u201d');
    }
    const title = view.state === 'carry' ? 'Owner at ' + whereText(c) + ': click to set the waypoint' + (paused ? ' (the clock waits while your shift runs)' : '') : '';
    if (title !== texts.title) { texts.title = title; node.title = title; }
    const cls = view.state + (late ? ' late' : '') + (paused ? ' paused' : '') + (view.state === 'carry' ? '' : ' over') + (news ? ' news' : '') + (view.state === 'carry' && mine ? ' mine' : '');
    if (cls !== texts.cls) {
      texts.cls = cls;
      node.classList.toggle('returned', view.state === 'returned');
      node.classList.toggle('kept', view.state === 'kept');
      node.classList.toggle('over', view.state !== 'carry');
      node.classList.toggle('late', late);
      node.classList.toggle('paused', paused);
      node.classList.toggle('news', news); // (these two: its place in loops/front.mjs)
      node.classList.toggle('mine', view.state === 'carry' && mine);
      node.tabIndex = view.state === 'carry' ? 0 : -1;
    }
  }

  return { node, frame, info: () => ({ shown: !node.hidden, state: shown, glyph: texts.glyph, name: texts.name, meta: texts.meta, clock: texts.clock, go: !pill.hidden, where: texts.where, cls: texts.cls }) };
}
