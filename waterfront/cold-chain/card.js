// The cold chain's card on the HUD (waterfront/cold-chain): the left column, order 17, at a pickup and in a run.
// Two short lines on a desktop:
//   at a pickup   "Mother Dough Run" over "Keep it 75–80 °F to Dogpatch", the pay beside the button (Z, or a tap)
//   in a run      the temperature, large, in its zone's colour, with its trend arrow; "To Brioche Labs · 2.4 km" over
//                 the zone ("In its band"), the clock to the par beside them; a thin scale along the foot of the card
//                 (the zones in their colours) with a needle at the temperature. A threshold crossed shows its line
//                 (two lines at most) in place of the two for a few seconds.
//   at the end    the grade, large, the grade's line, the pay and the XP (or "No pay").
// One line on a phone: the temperature, the zone, the clock (in a run); the run's short line and a 44 px button (at a
// pickup). The button does what the key does; the focus never stays on it, so the keys stay with the game.
//
// Cheap by design: the frame builds a few strings and writes to the page only what changed; nothing measures it.
import { addStyle, el } from '../loops/ui.js';

const CSS = `
#cold-card{--t:#96f3d1;--z:#96f3d1;position:relative;display:flex;align-items:center;gap:10px;width:100%;margin:0;padding:6px 8px 10px 14px;border-radius:12px;background:rgba(15,26,29,.8);color:#f8f1df;font:500 13px/1.3 system-ui,-apple-system,"Segoe UI",sans-serif;box-shadow:0 4px 18px rgba(0,0,0,.22);overflow:hidden;pointer-events:auto;box-sizing:border-box}
#cold-card[hidden]{display:none}
#cold-card.offer{padding-bottom:7px}
#cold-card::before{content:"";position:absolute;left:0;top:6px;bottom:6px;width:3px;border-radius:0 2px 2px 0;background:var(--t)}
#cold-card .cc-big{flex:none;display:flex;flex-direction:column;align-items:center;min-width:52px;color:var(--z);font:800 21px/1 system-ui,-apple-system,"Segoe UI",sans-serif;font-variant-numeric:tabular-nums;text-shadow:0 1px 2px rgba(0,0,0,.5)}
#cold-card .cc-big:empty,#cold-card.offer .cc-big{display:none}
#cold-card .cc-arrow{margin-top:2px;font-size:10px;letter-spacing:-1px;opacity:.9}
#cold-card .cc-arrow:empty{display:none}
#cold-card .cc-main{flex:1;min-width:0}
#cold-card .cc-kind{display:block;color:var(--t);font-size:10.5px;font-weight:800;letter-spacing:.12em;line-height:15px;text-transform:uppercase}
#cold-card .cc-kind:empty{display:none}
#cold-card :is(.cc-line,.cc-short){display:block;min-width:0;font-weight:700;line-height:1.2;text-wrap:balance;text-shadow:0 1px 2px rgba(0,0,0,.5)}
#cold-card.flash .cc-line{color:#fff}
#cold-card .cc-short{display:none}
#cold-card .cc-side{flex:none;display:flex;flex-direction:column;align-items:flex-end;gap:3px}
#cold-card .cc-meta{color:#a9b8b4;font-size:12px;font-weight:600;white-space:nowrap;font-variant-numeric:tabular-nums}
#cold-card .cc-clock{color:var(--t);font-weight:800;font-size:13px}
#cold-card .cc-clock.late{color:#ff8a6b}
#cold-card :is(.cc-meta,.cc-clock):empty{display:none}
#cold-card .cc-btn{appearance:none;min-height:26px;padding:3px 10px;border:1px solid rgba(255,255,255,.25);border-radius:8px;background:rgba(255,255,255,.1);color:#f8f1df;font:700 12px/1 system-ui,sans-serif;white-space:nowrap;cursor:pointer;-webkit-tap-highlight-color:transparent}
#cold-card .cc-btn:hover,#cold-card .cc-btn:focus-visible{background:rgba(255,255,255,.2)}
#cold-card .cc-btn:focus{outline:none}
#cold-card .cc-btn:focus-visible{outline:2px solid #f7c774;outline-offset:1px}
#cold-card:not(.offer) .cc-btn{display:none}
#cold-card .cc-scale{position:absolute;left:14px;right:8px;bottom:3px;height:3px;border-radius:2px;background:rgba(255,255,255,.14)}
#cold-card:not(.run) .cc-scale{display:none}
#cold-card .cc-needle{position:absolute;top:-3px;width:3px;height:9px;margin-left:-1.5px;border-radius:1.5px;background:#fff;box-shadow:0 0 0 1px rgba(15,26,29,.9)}
@media (pointer:coarse){#cold-card .cc-btn{min-height:44px;min-width:44px;padding:0 14px;font-size:13px}}
/* Phones: one line. */
@media (pointer:coarse) and (max-height:480px) and (orientation:landscape),(pointer:coarse) and (max-width:460px) and (orientation:portrait){
  #cold-card{padding:3px 5px 3px 12px;gap:8px;background:rgba(15,26,29,.86);font-size:12.5px}
  #cold-card.run{padding-bottom:8px;min-height:30px}
  #cold-card .cc-big{flex-direction:row;align-items:baseline;gap:3px;min-width:0;font-size:17px}
  #cold-card .cc-arrow{margin:0;font-size:9px}
  #cold-card .cc-kind,#cold-card .cc-line{display:none}
  #cold-card .cc-short{display:block}
  #cold-card .cc-side{flex-direction:row;align-items:center;gap:8px}
  #cold-card .cc-btn{padding:0 10px}
  #cold-card .cc-meta{display:none}
  #cold-card .cc-scale{bottom:2px}
}
`;

/**
 * Build the card. `act()`: what the key does at a pickup (start the run). Returns { node, frame(view), info() }.
 * view: null (hidden), or
 *   { state: 'offer', tone, kind, line, short (a phone's), meta, button, label (the button's for a screen reader) }
 *   { state: 'run', tone, zone (its colour), temp ('77°F'), arrow, kind, line, short, flash (a line or ''), clock,
 *     late, meta, scale: { key, stops: [[from, to, colour]] (0 to 1) }, needle (0 to 1) }
 *   { state: 'over', tone, zone, grade ('A' or '–'), line, short, clock (the pay or 'No pay'), meta (the XP) }
 */
export function createCard({ act = () => {} } = {}) {
  addStyle('cold-card-css', CSS);
  const temp = el('span', { class: 'cc-temp' }), arrow = el('span', { class: 'cc-arrow' });
  const big = el('b', { class: 'cc-big' }, temp, arrow);
  const kind = el('span', { class: 'cc-kind' }), line = el('span', { class: 'cc-line' }), short = el('span', { class: 'cc-short' });
  const clock = el('span', { class: 'cc-clock' }), meta = el('span', { class: 'cc-meta' });
  const btn = el('button', { class: 'cc-btn', type: 'button' });
  btn.addEventListener('click', (e) => { e.preventDefault(); act(); btn.blur(); });
  const needle = el('i', { class: 'cc-needle' });
  const scale = el('div', { class: 'cc-scale', attrs: { 'aria-hidden': 'true' } }, needle);
  const node = el('div', { id: 'cold-card', hidden: true, attrs: { role: 'group', 'aria-label': 'Cold chain' } },
    big, el('div', { class: 'cc-main' }, kind, line, short), el('div', { class: 'cc-side' }, clock, meta, btn), scale);
  const shown = { hidden: true, calm: '', cls: '', tone: '', zone: '', temp: '', arrow: '', kind: '', line: '', short: '', clock: '', late: false, meta: '', btn: '', label: '', scale: '', needle: -1 };
  const set = (key, value, write) => { if (shown[key] !== value) { shown[key] = value; write(value); } };
  const text = (target) => (t) => { target.textContent = t; };

  function frame(v) {
    set('hidden', !v, (h) => { node.hidden = h; });
    // (a run goes on when the player takes a fare as well: its card, and how it went, stay on the fare's calm screen, loops/hud.js)
    set('calm', v?.state === 'run' || v?.state === 'over' ? 'now' : '', (c) => { node.dataset.calm = c; });
    if (!v) return;
    const flash = v.state === 'run' && Boolean(v.flash);
    set('cls', v.state + (flash ? ' flash' : ''), (c) => { node.className = c; });
    set('tone', v.tone ?? '#96f3d1', (c) => node.style.setProperty('--t', c));
    set('zone', v.zone ?? v.tone ?? '#96f3d1', (c) => node.style.setProperty('--z', c));
    if (v.state === 'offer') {
      set('temp', '', text(temp));
      set('arrow', '', text(arrow));
      set('kind', v.kind, text(kind));
      set('line', v.line, text(line));
      set('short', v.short, text(short));
      set('clock', '', text(clock));
      set('meta', v.meta ?? '', text(meta));
      set('btn', v.button, text(btn));
      set('label', v.label ?? v.button, (t) => btn.setAttribute('aria-label', t));
    } else if (v.state === 'run') {
      set('temp', v.temp, text(temp));
      set('arrow', v.arrow ?? '', text(arrow));
      set('kind', flash ? '' : v.kind, text(kind));
      set('line', flash ? v.flash : v.line, text(line));
      set('short', v.short, text(short));
      set('clock', v.clock, text(clock));
      set('late', Boolean(v.late), (l) => clock.classList.toggle('late', l));
      set('meta', v.meta ?? '', text(meta));
      set('btn', '', text(btn));
      if (v.scale) {
        set('scale', v.scale.key, () => {
          scale.style.background = 'linear-gradient(90deg,' + v.scale.stops.map(([a, b, c]) => c + ' ' + (a * 100).toFixed(1) + '% ' + (b * 100).toFixed(1) + '%').join(',') + ')';
        });
      }
      // (the needle in 200 steps: a write every few frames at most)
      const q = Math.round(Math.min(1, Math.max(0, v.needle ?? 0)) * 200) / 2;
      set('needle', q, (p) => { needle.style.left = p + '%'; });
    } else {
      set('temp', v.grade ?? '', text(temp));
      set('arrow', '', text(arrow));
      set('kind', '', text(kind));
      set('line', v.line, text(line));
      set('short', v.short, text(short));
      set('clock', v.clock ?? '', text(clock));
      set('late', false, (l) => clock.classList.toggle('late', l));
      set('meta', v.meta ?? '', text(meta));
      set('btn', '', text(btn));
    }
  }
  return {
    node,
    frame,
    info: () => ({ hidden: shown.hidden, state: shown.cls.split(' ')[0] || null, flash: shown.cls.includes('flash'), big: shown.temp, arrow: shown.arrow, kind: shown.kind, line: shown.line,
      short: shown.short, clock: shown.clock, late: shown.late, meta: shown.meta, button: shown.btn, needle: shown.needle }),
  };
}
