// The happening's card on the driving HUD (waterfront/happenings): the left column, order 15, only while one is
// live (and 5 s after it ends). Two lines on a desktop: the title with the distance and the clock, then what to do
// now ("Get there", "62% · 13 mph", "Stop 2 of 3"). One line on a phone. A click (or a tap, or Tab and Enter) sets
// the waypoint to it; the focus never stays on the card, so the keys stay with the car.
//
// Cheap by design: the frame builds two strings and writes to the page only what changed; nothing measures the page.
import { addStyle, el, money } from '../loops/ui.js';
import { KINDS, SLOW_MPS, clockText, distanceText, withinText } from './kinds.mjs';

/** The clock turns to a warning this near the end (ticks, 30 s). */
export const LATE_TICKS = 1800;
const MPH = 2.23694;
const IN = [{ transform: 'translateY(-6px)', opacity: 0 }, { transform: 'none', opacity: 1 }];

const CSS = `
#hap-card{appearance:none;--t:#ff8a6b;position:relative;display:block;width:100%;margin:0;padding:6px 11px 6px 14px;border:0;border-radius:12px;background:rgba(15,26,29,.78);color:#f8f1df;font:500 13px/1.3 system-ui,-apple-system,"Segoe UI",sans-serif;text-align:left;pointer-events:auto;cursor:pointer;box-shadow:0 4px 18px rgba(0,0,0,.22);-webkit-tap-highlight-color:transparent;overflow:hidden}
#hap-card[hidden]{display:none}
#hap-card::before{content:"";position:absolute;left:0;top:6px;bottom:6px;width:3px;border-radius:0 2px 2px 0;background:var(--t)}
#hap-card:hover,#hap-card:focus-visible{background:rgba(15,26,29,.9)}
#hap-card:focus{outline:none}
#hap-card:focus-visible{outline:2px solid #f7c774;outline-offset:2px}
#hap-card .hc-top{display:flex;align-items:baseline;gap:8px}
#hap-card .hc-title{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:700;text-shadow:0 1px 2px rgba(0,0,0,.5)}
#hap-card .hc-meta{flex:none;color:#d9e0dc;font-weight:600;font-variant-numeric:tabular-nums}
#hap-card .hc-clock{color:var(--t);font-weight:800}
#hap-card.late .hc-clock{color:#ff5a4f;text-shadow:0 0 6px rgba(255,90,79,.45)}
#hap-card .hc-sub{display:flex;gap:6px;margin-top:1px;color:#a9b8b4;font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#hap-card .hc-kind{color:var(--t);font-size:10.5px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;line-height:16px}
#hap-card .hc-ask{min-width:0;overflow:hidden;text-overflow:ellipsis}
#hap-card .hc-go{margin-left:auto;opacity:0;transition:opacity .15s;color:#f8f1df}
#hap-card:hover .hc-go,#hap-card:focus-visible .hc-go{opacity:.8}
#hap-card.done{--t:#96f3d1}
#hap-card.done .hc-title::before{content:"\\2713\\00a0";color:#96f3d1}
#hap-card.missed{opacity:.8}
#hap-card.over{cursor:default}
#hap-card.over .hc-go{display:none}
/* Phones: one line, the title and the clock; a tap sets the waypoint. */
@media (pointer:coarse) and (max-height:480px) and (orientation:landscape),(pointer:coarse) and (max-width:460px) and (orientation:portrait){
  #hap-card{padding:5px 10px 5px 13px;background:rgba(15,26,29,.86);font-size:12.5px}
  #hap-card .hc-sub{display:none}
}
`;

/** What the second line says now, from the live happening and the car. */
export function askText(h, car, paused) {
  const k = KINDS[h.kind];
  if (h.state === 'done') return money(h.cents) + ' · ' + h.xp + ' XP';
  if (h.state === 'missed') return 'Missed. Another comes soon.';
  if (paused) return h.kind === 'rush' && h.aboard ? 'Rider aboard: bonus at the drop-off' : 'Paused while you are busy';
  switch (h.kind) {
    case 'slow': return h.pass ? Math.round(Math.abs(car?.speed ?? 0) * MPH) + ' mph' + (Math.abs(car?.speed ?? 0) > SLOW_MPS ? ': slow down' : ': keep it under 15') : 'Drive the blocks under 15 mph';
    case 'convoy': return 'Stop ' + Math.min(3, (h.next ?? 0) + 1) + ' of 3';
    case 'photo': return car && Math.hypot(car.x - h.x, car.z - h.z) <= h.r ? 'In range: take the photo' : 'Get within ' + withinText(h.r) + ', take a photo';
    case 'rush': return h.aboard ? 'Rider aboard: bonus at the drop-off' : car && Math.hypot(car.x - h.x, car.z - h.z) <= h.r ? 'Pick up a rider here' : 'Pick up a rider in ' + (h.district?.name ?? 'the area');
    case 'hotspot': return 'Double XP for a run';
    default: return k?.ask ?? '';
  }
}

/** How far the player is from what to do next (m), or null when the place is not the point now. */
export function awayOf(h, car) {
  if (!car || h.state !== 'live') return null;
  if (h.kind === 'rush' && h.aboard) return null;
  if (h.kind === 'slow') return h.pass ? null : Math.max(0, h.off ?? Math.hypot(car.x - h.x, car.z - h.z));
  if (h.kind === 'photo' || h.kind === 'rush') return Math.max(0, Math.hypot(car.x - h.x, car.z - h.z) - h.r);
  const t = h.kind === 'convoy' ? h.stops[h.next] ?? h.target : h;
  return Math.hypot(car.x - t.x, car.z - t.z);
}

/**
 * Build the card. `go()`: set the waypoint to the live happening (true when it was set).
 * Returns { node, frame(h, car, paused), info() }.
 */
export function createCard({ go = () => false } = {}) {
  addStyle('hap-card-css', CSS);
  const still = Boolean(globalThis.matchMedia?.('(prefers-reduced-motion:reduce)').matches);
  const title = el('b', { class: 'hc-title' }), meta = el('span'), clock = el('span', { class: 'hc-clock' });
  const kind = el('span', { class: 'hc-kind' }), ask = el('span', { class: 'hc-ask' });
  const node = el('button', { id: 'hap-card', type: 'button', hidden: true, title: 'Set the waypoint', attrs: { 'aria-label': 'Happening: set the waypoint' } },
    el('span', { class: 'hc-top' }, title, el('span', { class: 'hc-meta' }, meta, clock)),
    el('span', { class: 'hc-sub' }, kind, ask, el('span', { class: 'hc-go', text: 'Set waypoint' })));
  node.addEventListener('click', () => {
    // (the keys stay with the car: a click must not leave the focus on the HUD)
    node.blur();
    if (shown?.state === 'live') go();
  });
  let shown = null, n = -1, texts = { title: '', meta: '', clock: '', kind: '', ask: '', cls: '' };
  // (what the card showed last, as numbers: a frame where none moved builds no string)
  const last = { state: '', sec: -1, away: -2, share: -1, mph: -1, paused: false, next: -1, aboard: null };
  const put = (key, nodeOf, text) => { if (texts[key] !== text) { texts[key] = text; nodeOf.textContent = text; } };

  function frame(h, car, paused) {
    if (!h) {
      if (shown) { shown = null; node.hidden = true; }
      return;
    }
    if (h.n !== n) {
      n = h.n; shown = h;
      node.style.setProperty('--t', KINDS[h.kind]?.tone ?? '#ff8a6b');
      node.hidden = false;
      // (a new one slides in: a compositor animation, nothing measured)
      if (!still) try { node.animate?.(IN, { duration: 320, easing: 'ease-out' }); } catch { /* an old browser: no slide */ }
    }
    shown = h;
    const awayNow = h.state === 'live' ? awayOf(h, car) : null;
    const sec = Math.ceil(h.left / 60), away = awayNow === null ? -1 : Math.round(awayNow / 10), share = Math.round((h.share ?? 0) * 100);
    const mph = h.kind === 'slow' && car ? Math.round(Math.abs(car.speed ?? 0) * MPH) : 0;
    if (h.state === last.state && sec === last.sec && away === last.away && share === last.share && mph === last.mph && Boolean(paused) === last.paused && (h.next ?? 0) === last.next && (h.aboard ?? null) === last.aboard && texts.title === h.title) return;
    last.state = h.state; last.sec = sec; last.away = away; last.share = share; last.mph = mph; last.paused = Boolean(paused); last.next = h.next ?? 0; last.aboard = h.aboard ?? null;
    put('title', title, h.title);
    put('kind', kind, KINDS[h.kind]?.label ?? '');
    put('ask', ask, askText(h, car, paused));
    // (in a slow zone's pass the share driven stands where the distance was: on a phone it is the one line)
    const inPass = h.state === 'live' && h.kind === 'slow' && h.pass;
    put('meta', meta, inPass ? share + '% · ' : awayNow === null ? '' : distanceText(awayNow) + ' · ');
    put('clock', clock, h.state === 'live' ? (h.kind === 'rush' && h.aboard ? '' : clockText(h.left)) : '');
    const cls = h.state + (h.state === 'live' && h.left <= LATE_TICKS ? ' late' : '') + (h.state === 'live' ? '' : ' over');
    if (cls !== texts.cls) {
      texts.cls = cls;
      node.classList.toggle('done', h.state === 'done');
      node.classList.toggle('missed', h.state === 'missed');
      node.classList.toggle('over', h.state !== 'live');
      node.classList.toggle('late', h.state === 'live' && h.left <= LATE_TICKS);
      node.tabIndex = h.state === 'live' ? 0 : -1;
    }
  }

  return { node, frame, info: () => ({ shown: !node.hidden, title: texts.title, meta: texts.meta, clock: texts.clock, kind: texts.kind, ask: texts.ask, cls: texts.cls }) };
}
