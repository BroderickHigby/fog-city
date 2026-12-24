// The relic radar: one small line in the HUD's left column (loops/hud.js, order 20), shown only while a relic not yet
// found is close (rules.mjs RADAR_M). Five bars and a word that get warmer as the player closes in: no arrow and
// no metres, because the last hundred metres are the hunt (with ?relics=show it stays up at any distance and adds
// the metres to the nearest one, for checks).
// The DOM is written only when the band changes (in the show mode: the metres, four times a second).
import { addStyle, el } from '../loops/ui.js';
import { BAND_WORDS, RELIC_LIGHT } from './rules.mjs';
import { distanceText } from '../units.mjs';

const CSS = `
#relic-radar{display:flex;align-items:center;gap:8px;padding:5px 12px 6px 9px;border-radius:10px;background:rgba(15,26,29,.84);border-left:3px solid ${RELIC_LIGHT};box-shadow:0 4px 16px rgba(0,0,0,.3);font:600 13px/1.2 system-ui,-apple-system,"Segoe UI",sans-serif;color:#f8f1df;white-space:nowrap}
#relic-radar[hidden]{display:none}
#relic-radar small{color:${RELIC_LIGHT};font:700 10.5px/1 system-ui,-apple-system,"Segoe UI",sans-serif;letter-spacing:.13em;text-transform:uppercase}
#relic-radar .rr-bars{display:inline-flex;align-items:flex-end;gap:2px;height:13px}
#relic-radar .rr-bars i{display:block;width:4px;border-radius:1px;background:rgba(255,255,255,.2)}
#relic-radar .rr-bars i:nth-child(1){height:5px}#relic-radar .rr-bars i:nth-child(2){height:7px}#relic-radar .rr-bars i:nth-child(3){height:9px}
#relic-radar .rr-bars i:nth-child(4){height:11px}#relic-radar .rr-bars i:nth-child(5){height:13px}
#relic-radar[data-band="1"] .rr-bars i:nth-child(-n+1),#relic-radar[data-band="2"] .rr-bars i:nth-child(-n+2),
#relic-radar[data-band="3"] .rr-bars i:nth-child(-n+3),#relic-radar[data-band="4"] .rr-bars i:nth-child(-n+4),
#relic-radar[data-band="5"] .rr-bars i{background:${RELIC_LIGHT};box-shadow:0 0 6px rgba(255,236,190,.55)}
#relic-radar[data-band="5"] .rr-bars i{animation:relic-radar-pulse .7s ease-in-out infinite alternate}
#relic-radar em{font-style:normal;color:#a9b8b4;font-variant-numeric:tabular-nums}
@keyframes relic-radar-pulse{from{opacity:.5}to{opacity:1}}
@media (prefers-reduced-motion:reduce){#relic-radar .rr-bars i{animation:none!important}}
`;

/** `showAll`: ?relics=show (the metres too). Returns { node, update(band, metres, ticks), info() }. */
export function createRadar({ showAll = false } = {}) {
  addStyle('relic-radar-css', CSS);
  const word = el('b', { text: '' });
  const metres = showAll ? el('em', { text: '' }) : null;
  const node = el('div', { id: 'relic-radar', hidden: true, attrs: { 'aria-label': 'Relic radar' } },
    el('small', { text: 'Relic' }),
    el('span', { class: 'rr-bars', attrs: { 'aria-hidden': 'true' } }, el('i'), el('i'), el('i'), el('i'), el('i')),
    word, metres);
  const calm = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  let shown = -1, lastM = '', wait = 0, updates = 0; // (-1: nothing written yet)

  /** Once a frame: `band` 0 (hide) to 5, `m` the distance (show mode only), `ticks` sim ticks since the last frame. */
  function update(band, m = Infinity, ticks = 0) {
    if (band !== shown) {
      const warmer = band > shown && shown >= 0;
      shown = band;
      updates++;
      node.hidden = band === 0 && !showAll;
      if (!node.hidden) {
        const w = BAND_WORDS[band] || 'Cold';
        node.dataset.band = String(band);
        word.textContent = w;
        node.setAttribute('aria-label', 'Relic radar: ' + w);
        // (a small nudge when it gets warmer: the eye catches the change without reading)
        if (warmer && !calm && node.animate) node.animate([{ transform: 'scale(1.07)' }, { transform: 'none' }], { duration: 240, easing: 'ease-out' });
      }
    }
    if (metres && (wait -= ticks) <= 0) {
      wait = 15;
      const text = Number.isFinite(m) ? distanceText(m) : '';
      if (text !== lastM) { lastM = text; metres.textContent = text; }
    }
  }
  return { node, update, info: () => ({ band: Math.max(0, shown), word: node.hidden ? '' : word.textContent, hidden: node.hidden, updates }) };
}
