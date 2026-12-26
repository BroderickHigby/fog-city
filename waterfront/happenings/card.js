// The happening's card on the driving HUD (waterfront/happenings): the left column, order 15. It makes an offer for a few
// seconds ("Walking meeting +$30 Go") and goes; it is back while the player follows it or is near (loops/offer.mjs), and
// 5 s after it ends. Two lines on a desktop: the title with the pay or the clock, then what to do now ("Get there",
// "62% · 13 mph", "Stop 2 of 3"). One line on a phone. A click (or a tap, or Tab and Enter) sets the waypoint to it,
// whose own line then says how far; the focus never stays on the card, so the keys stay with the car.
// The card tells the news of its happening itself, for a few seconds (news()): a stop made, a slow zone broken. A note
// says it only while the card is not on the screen (index.js; owner, 2026-12-24: less text). The second line shows only
// while the car stands (loops/hud.js .lp-more).
//
// Cheap by design: the frame builds two strings and writes to the page only what changed; nothing measures the page.
import { addStyle, el, money } from '../loops/ui.js';
import { KINDS, MPH, askText, awayOf, clockText, distanceText, lineText } from './kinds.mjs';

/** The clock turns to a warning this near the end (ticks, 30 s). */
export const LATE_TICKS = 1800;
/** The game's two phone layouts (waterfront/style.css, loops/hud.js). */
const PHONE = '(pointer:coarse) and (max-height:480px) and (orientation:landscape), (pointer:coarse) and (max-width:460px) and (orientation:portrait)';
const IN = [{ transform: 'translateY(-6px)', opacity: 0 }, { transform: 'none', opacity: 1 }];

const CSS = `
#hap-card{appearance:none;--t:var(--kind,#ff8a6b);position:relative;display:block;width:100%;margin:0;padding:6px 11px 6px 14px;border:0;border-radius:12px;background:rgba(15,26,29,.78);color:#f8f1df;font:500 13px/1.3 system-ui,-apple-system,"Segoe UI",sans-serif;text-align:left;pointer-events:auto;cursor:pointer;box-shadow:0 4px 18px rgba(0,0,0,.22);-webkit-tap-highlight-color:transparent}
#hap-card[hidden]{display:none}
#hap-card::before{content:"";position:absolute;left:0;top:7px;bottom:7px;width:3px;border-radius:3px 2px 2px 3px;background:var(--t)}
#hap-card:hover,#hap-card:focus-visible{background:rgba(15,26,29,.9)}
#hap-card:focus{outline:none}
#hap-card:focus-visible{outline:2px solid #f7c774;outline-offset:2px}
#hap-card .hc-top{display:flex;align-items:center;gap:8px}
#hap-card .hc-title{flex:1;min-width:0;font-weight:700;line-height:1.2;text-wrap:balance;text-shadow:0 1px 2px rgba(0,0,0,.5)}
#hap-card .hc-meta{flex:none;color:#d9e0dc;font-weight:600;font-variant-numeric:tabular-nums}
#hap-card .hc-clock{color:var(--t);font-weight:800}
#hap-card.late .hc-clock{color:#ff5a4f;text-shadow:0 0 6px rgba(255,90,79,.45)}
#hap-card .hc-sub{display:flex;gap:6px;margin-top:1px;color:#a9b8b4;font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#hap-card .hc-kind{color:var(--t);font-size:10.5px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;line-height:16px}
#hap-card .hc-ask{min-width:0;overflow:hidden;text-overflow:ellipsis}
#hap-card.done{--t:#96f3d1}
#hap-card.done .hc-title::before{content:"\\2713\\00a0";color:#96f3d1}
#hap-card.missed{opacity:.8}
#hap-card.over{cursor:default}
/* (the news: a long line goes on below for its few seconds) */
#hap-card.news .hc-sub{white-space:normal;line-height:1.35}
#hap-card.news .hc-kind{display:none}
#hap-card.bad{--t:#ff8a6b}
#hap-card.bad .hc-title{color:#ffd6c9}
/* Phones: the title (kinds.mjs lineText(); a long one goes on below, nothing is cut off) and the clock; a tap sets the waypoint. */
@media (pointer:coarse) and (max-height:480px) and (orientation:landscape),(pointer:coarse) and (max-width:460px) and (orientation:portrait){
  #hap-card{padding:5px 10px 5px 13px;background:rgba(15,26,29,.86);font-size:12.5px}
  #hap-card .hc-sub{display:none}
}
`;

/**
 * Build the card. `go()`: set the waypoint to the live happening (true when it was set).
 * Returns { node, frame(h, view), news({ title?, line?, bad?, ticks }), info() }. The view of a frame:
 *   up      it has something to say now (loops/offer.mjs, or how it ended); news shows in any case
 *   mine    the waypoint stands at it: the waypoint's line says how far, the card only the clock
 *   near    the player is near: how far; else (an offer) what it pays
 *   car, paused (its clock waits), seen (the sim ticks the card was on the screen: news waits while it is not)
 */
export function createCard({ go = () => false } = {}) {
  addStyle('hap-card-css', CSS);
  const still = Boolean(globalThis.matchMedia?.('(prefers-reduced-motion:reduce)').matches);
  const title = el('b', { class: 'hc-title' }), meta = el('span'), clock = el('span', { class: 'hc-clock' });
  const kind = el('span', { class: 'hc-kind' }), ask = el('span', { class: 'hc-ask' });
  const pill = el('span', { class: 'lp-go', text: 'Go' });
  const node = el('button', { id: 'hap-card', class: 'lp-tap', type: 'button', hidden: true, title: 'Set the waypoint', attrs: { 'aria-label': 'Happening: set the waypoint' } },
    el('span', { class: 'hc-top' }, title, el('span', { class: 'hc-meta' }, meta, clock), pill),
    el('span', { class: 'hc-sub lp-more' }, kind, ask));
  node.addEventListener('click', () => {
    // (the keys stay with the car: a click must not leave the focus on the HUD)
    node.blur();
    if (shown?.state === 'live') go();
  });
  let shown = null, n = -1, texts = { title: '', meta: '', clock: '', kind: '', ask: '', cls: '' };
  // (what just happened, for a few seconds: { title (in place of the happening's), line (in place of the ask), bad, left })
  let said = null, fresh = false;
  // (a phone has one line: nothing to say there without a title)
  const phone = globalThis.matchMedia?.(PHONE) ?? null;
  function news(x) { said = x && (x.title || !phone?.matches) ? { title: x.title ?? null, line: x.line ?? null, bad: Boolean(x.bad), left: x.ticks ?? 180 } : null; fresh = true; }
  // (what the card showed last, as numbers: a frame where none moved builds no string)
  const last = { n: -1, state: '', sec: -1, away: -2, share: -1, mph: -1, paused: false, next: -1, aboard: null, mine: false, near: false };
  const put = (key, nodeOf, text) => { if (texts[key] !== text) { texts[key] = text; nodeOf.textContent = text; } };

  function frame(h, view = null) {
    if (!h) {
      if (shown) { shown = null; node.hidden = true; }
      said = null;
      return;
    }
    const { up = true, mine = false, near = false, car = null, paused = false, seen = 0 } = view ?? {};
    if (said && (said.left -= seen) <= 0) { said = null; fresh = true; }
    if (h.n !== n) { n = h.n; node.style.setProperty('--kind', KINDS[h.kind]?.tone ?? '#ff8a6b'); }
    shown = h;
    if ((up || Boolean(said)) === node.hidden) {
      node.hidden = !node.hidden; fresh = true;
      // (it slides in: a compositor animation, nothing measured)
      if (!node.hidden && !still) try { node.animate?.(IN, { duration: 320, easing: 'ease-out' }); } catch { /* an old browser: no slide */ }
    }
    if (node.hidden) return;
    const live = h.state === 'live', awayNow = live ? awayOf(h, car) : null;
    const sec = Math.ceil(h.left / 60), away = awayNow === null ? -1 : Math.round(awayNow / 10), share = Math.round((h.share ?? 0) * 100);
    const mph = h.kind === 'slow' && car ? Math.round(Math.abs(car.speed ?? 0) * MPH) : 0;
    if (!fresh && h.n === last.n && h.state === last.state && sec === last.sec && away === last.away && share === last.share && mph === last.mph && paused === last.paused && (h.next ?? 0) === last.next && (h.aboard ?? null) === last.aboard && mine === last.mine && near === last.near) return;
    fresh = false;
    last.n = h.n; last.state = h.state; last.sec = sec; last.away = away; last.share = share; last.mph = mph; last.paused = paused; last.next = h.next ?? 0; last.aboard = h.aboard ?? null; last.mine = mine; last.near = near;
    put('title', title, said?.title ?? (phone?.matches ? lineText(h, car) : h.title));
    put('kind', kind, KINDS[h.kind]?.label ?? '');
    put('ask', ask, said?.line ?? askText(h, car, paused));
    // (in a slow zone's pass the share driven stands where the distance was: on a phone it is the one line)
    const inPass = live && h.kind === 'slow' && Boolean(h.pass), aboard = h.kind === 'rush' && Boolean(h.aboard);
    // (news with a title of its own has the whole line; how it ended stands where the clock was; in the area no way to go)
    const go = live && !said?.title && !mine && !inPass && !aboard && awayNow !== 0, late = live && h.left <= LATE_TICKS;
    // (an offer says what it pays, near it how far; the clock is for a player who took it, or when it is about to end)
    const far = awayNow ? distanceText(awayNow) : '';
    const facts = go ? [near ? '' : '+' + money(h.cents), near || !phone?.matches ? far : ''].filter(Boolean).join(' \u00b7 ') : inPass ? share + '%' : '';
    const time = live && !said?.title && !aboard && (!go || late);
    put('meta', meta, facts + (facts && time ? ' \u00b7 ' : ''));
    put('clock', clock, h.state === 'done' ? '+' + money(h.cents) : h.state === 'missed' ? 'Missed' : time ? clockText(h.left) : '');
    if (pill.hidden === go) pill.hidden = !go;
    const cls = h.state + (late ? ' late' : '') + (live ? '' : ' over') + (said ? ' news' : '') + (said?.bad ? ' bad' : '') + (inPass ? ' pass' : '') + (live && (mine || aboard) ? ' mine' : '');
    if (cls !== texts.cls) {
      texts.cls = cls;
      node.classList.toggle('done', h.state === 'done');
      node.classList.toggle('missed', h.state === 'missed');
      node.classList.toggle('over', !live);
      node.classList.toggle('late', late);
      node.classList.toggle('news', Boolean(said));
      node.classList.toggle('bad', Boolean(said?.bad));
      node.classList.toggle('pass', inPass); // (these two: its place in loops/front.mjs)
      node.classList.toggle('mine', live && (mine || aboard));
      node.tabIndex = live ? 0 : -1;
    }
  }

  return { node, frame, news, info: () => ({ shown: !node.hidden, title: texts.title, meta: texts.meta, clock: texts.clock, go: !pill.hidden, kind: texts.kind, ask: texts.ask, cls: texts.cls }) };
}
