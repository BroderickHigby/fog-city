// The cold chain's card on the HUD (waterfront/cold-chain): the left column, order 17, at a pickup and in a run. One
// short line at a time, the same on a desktop and on a phone:
//   at a pickup   "Deliver the dough warm", the pay and the button (the key Y, the controller's A, or a tap)
//   in a run      the temperature, large, in its zone's color, with its trend arrow; what to do now ("Slow down") over a
//                 gauge (green where it should be) with a needle; the clock to the par; the ×, which is also the sign of the
//                 key that ends it. A phone's strip is 190 to 270 px wide: there the needle alone tells the temperature, so
//                 that no line is cut
//   at the end    the grade, large, a few words, the pay
// A button does what its key does; the focus never stays on it, so the keys stay with the game.
//
// Cheap by design: the frame builds a few strings and writes to the page only what changed; nothing measures it.
import { addStyle, el } from '../loops/ui.js';

const CSS = `
#cold-card{--t:#96f3d1;--z:#96f3d1;position:relative;container:cold/inline-size;display:flex;align-items:center;gap:10px;width:100%;margin:0;padding:8px 10px 8px 14px;border-radius:12px;background:rgba(15,26,29,.8);color:#f8f1df;font:700 14px/1.2 system-ui,-apple-system,"Segoe UI",sans-serif;box-shadow:0 4px 18px rgba(0,0,0,.22);overflow:hidden;pointer-events:auto;box-sizing:border-box}
#cold-card[hidden]{display:none}
#cold-card::before{content:"";position:absolute;left:0;top:6px;bottom:6px;width:3px;border-radius:0 2px 2px 0;background:var(--t)}
#cold-card .cc-big{flex:none;display:flex;align-items:baseline;gap:3px;color:var(--z);font:800 22px/1 system-ui,-apple-system,"Segoe UI",sans-serif;font-variant-numeric:tabular-nums;text-shadow:0 1px 2px rgba(0,0,0,.5)}
#cold-card.offer .cc-big{display:none}
#cold-card .cc-arrow{width:12px;font-size:9px;letter-spacing:-1px;opacity:.9}
#cold-card.over .cc-arrow{display:none}
#cold-card.over .cc-clock{color:var(--z)}
#cold-card .cc-main{flex:1;min-width:0}
#cold-card .cc-line{display:block;min-width:0;text-wrap:balance;text-shadow:0 1px 2px rgba(0,0,0,.5)}
#cold-card.run .cc-line{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#cold-card.flash .cc-line{color:var(--t)}
#cold-card .cc-side{flex:none;display:flex;align-items:center;gap:8px}
#cold-card .cc-meta{color:#a9b8b4;font-size:12px;font-weight:600;white-space:nowrap;font-variant-numeric:tabular-nums}
#cold-card .cc-clock{color:var(--t);font-weight:800;font-size:14px;font-variant-numeric:tabular-nums}
#cold-card .cc-clock.late{color:#ff8a6b}
#cold-card :is(.cc-meta,.cc-clock):empty{display:none}
#cold-card .cc-btn{appearance:none;min-height:28px;padding:3px 11px;border:0;border-radius:8px;background:var(--t);color:#0f1a1d;font:800 12.5px/1 system-ui,sans-serif;white-space:nowrap;cursor:pointer;-webkit-tap-highlight-color:transparent}
#cold-card .cc-btn:hover{filter:brightness(1.08)}
#cold-card .cc-btn:focus{outline:none}
#cold-card .cc-btn:focus-visible{outline:2px solid #f8f1df;outline-offset:1px}
#cold-card:not(.offer) .cc-btn{display:none}
#cold-card .cc-stop{appearance:none;width:30px;height:30px;margin:-4px -4px -4px 0;padding:0;border:0;border-radius:9px;background:none;color:#c6d0d5;font:700 20px/1 system-ui,sans-serif;cursor:pointer;-webkit-tap-highlight-color:transparent}
#cold-card .cc-stop:is(:hover,:focus-visible){background:rgba(255,255,255,.12);color:#fff;outline:none}
#cold-card:not(.run) .cc-stop{display:none}
#cold-card .cc-scale{position:relative;height:8px;margin:5px 2px 1px;border-radius:4px;background:rgba(255,255,255,.14)}
#cold-card:not(.run) .cc-scale{display:none}
#cold-card .cc-needle{position:absolute;top:-3px;width:4px;height:14px;margin-left:-2px;border-radius:2px;background:#fff;box-shadow:0 0 0 1.5px rgba(15,26,29,.95)}
@media (pointer:coarse){#cold-card .cc-btn{min-height:44px;min-width:44px;padding:0 14px;font-size:13px}#cold-card .cc-stop{width:44px;height:44px;font-size:22px}}
/* Phones: the same line, in a lower strip. */
@media (pointer:coarse) and (max-height:480px) and (orientation:landscape),(pointer:coarse) and (max-width:460px) and (orientation:portrait){
  #cold-card{padding:4px 8px 4px 12px;gap:8px;background:rgba(15,26,29,.86);font-size:13.5px}
  #cold-card:is(.offer,.run){padding-right:5px}
  #cold-card .cc-stop{margin:-2px -5px -2px -6px}
  #cold-card .cc-big{font-size:19px}
  #cold-card.run .cc-big{display:none}
}
/* (a strip with no room for the pay beside the line and the button: the line stays; one too long for it goes on below) */
@container cold (max-width:235px){#cold-card .cc-meta{display:none}#cold-card.run .cc-line{white-space:normal;overflow:visible;font-size:12.5px}}
`;

/**
 * Build the card. `act()`: what the key does at a pickup (start the run); `leave()`: what the × does in a run (end it).
 * Returns { node, frame(view), info() }.
 * view: null (hidden), or
 *   { state: 'offer', tone, line, meta (the pay), button, label (the button's for a screen reader) }
 *   { state: 'run', tone, zone (its colour), temp ('77°F'), arrow, line, flash (the line is news, not an order), urgent
 *     (the player has to act: on a phone no note covers the card then), clock,
 *     late, meta, scale: { key, stops: [[from, to, colour]] (0 to 1) }, needle (0 to 1) }
 *   { state: 'over', tone, zone, temp (the grade: 'A' or '–'), line, clock (the pay or 'No pay') }
 */
export function createCard({ act = () => {}, leave = () => {} } = {}) {
  addStyle('cold-card-css', CSS);
  const temp = el('span', { class: 'cc-temp' }), arrow = el('span', { class: 'cc-arrow' });
  const big = el('b', { class: 'cc-big' }, temp, arrow);
  const line = el('span', { class: 'cc-line' }), clock = el('span', { class: 'cc-clock' }), meta = el('span', { class: 'cc-meta' });
  const btn = el('button', { class: 'cc-btn', type: 'button' });
  btn.addEventListener('click', (e) => { e.preventDefault(); act(); btn.blur(); });
  const stop = el('button', { class: 'cc-stop', type: 'button', text: '×', title: 'End the delivery', attrs: { 'aria-label': 'End the delivery', 'aria-keyshortcuts': 'X' } });
  stop.addEventListener('click', (e) => { e.preventDefault(); stop.blur(); leave(); });
  const needle = el('i', { class: 'cc-needle' });
  const scale = el('div', { class: 'cc-scale', attrs: { 'aria-hidden': 'true' } }, needle);
  const node = el('div', { id: 'cold-card', hidden: true, attrs: { role: 'group', 'aria-label': 'Cold chain' } },
    big, el('div', { class: 'cc-main' }, line, scale), el('div', { class: 'cc-side' }, clock, meta, btn, stop));
  const shown = { hidden: true, calm: '', cls: '', tone: '', zone: '', temp: '', arrow: '', line: '', clock: '', late: false, meta: '', btn: '', label: '', scale: '', needle: -1 };
  const set = (key, value, write) => { if (shown[key] !== value) { shown[key] = value; write(value); } };
  const text = (target) => (t) => { target.textContent = t; };

  function frame(v) {
    set('hidden', !v, (h) => { node.hidden = h; });
    // (a run goes on when the player takes a fare as well: its card, and how it went, stay on the fare's calm screen, loops/hud.js)
    set('calm', v?.state === 'run' || v?.state === 'over' ? 'now' : '', (c) => { node.dataset.calm = c; });
    if (!v) return;
    const offer = v.state === 'offer', run = v.state === 'run';
    set('cls', v.state + (run && v.flash ? ' flash' : '') + (run && v.urgent ? ' urgent' : ''), (c) => { node.className = c; });
    set('tone', v.tone ?? '#96f3d1', (c) => node.style.setProperty('--t', c));
    set('zone', v.zone ?? v.tone ?? '#96f3d1', (c) => node.style.setProperty('--z', c));
    set('temp', offer ? '' : v.temp ?? '', text(temp));
    set('arrow', run ? v.arrow ?? '' : '', text(arrow));
    set('line', v.line ?? '', text(line));
    set('clock', offer ? '' : v.clock ?? '', text(clock));
    set('late', run && Boolean(v.late), (l) => clock.classList.toggle('late', l));
    set('meta', v.meta ?? '', text(meta));
    set('btn', offer ? v.button : '', text(btn));
    if (offer) set('label', v.label ?? v.button, (t) => btn.setAttribute('aria-label', t));
    if (!run || !v.scale) return;
    set('scale', v.scale.key, () => {
      scale.style.background = 'linear-gradient(90deg,' + v.scale.stops.map(([a, b, c]) => c + ' ' + (a * 100).toFixed(1) + '% ' + (b * 100).toFixed(1) + '%').join(',') + ')';
    });
    // (the needle in 200 steps: a write every few frames at most)
    const q = Math.round(Math.min(1, Math.max(0, v.needle ?? 0)) * 200) / 2;
    set('needle', q, (p) => { needle.style.left = p + '%'; });
  }
  return {
    node,
    frame,
    info: () => ({ hidden: shown.hidden, state: shown.cls.split(' ')[0] || null, flash: shown.cls.includes('flash'), big: shown.temp, arrow: shown.arrow, line: shown.line,
      clock: shown.clock, late: shown.late, meta: shown.meta, button: shown.btn, needle: shown.needle }),
  };
}
