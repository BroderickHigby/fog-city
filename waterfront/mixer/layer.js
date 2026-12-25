// The mixer on the city map (playground/map.js addLayer): a vest mark on the Great Meadow, gold until the player has
// slipped out once, mint after. A click on it, or on its row in the side list, sets the waypoint to the kerb on
// Laguna St where the cab parks (place.mjs PARK). Drawn in the map's top pass; nothing here runs while the map is shut.
import { addStyle, el } from '../loops/ui.js';
import { BAR, PARK, PLACE } from './place.mjs';
import { clockText } from './rules.mjs';

export const LAYER_ID = 'mixer';
const DARK = '#12171c', GOLD = '#f7c774', MINT = '#96f3d1';

const CSS = `
#pg-map .mxm-sec .mxm-dot{width:10px;height:10px;border-radius:50%;flex:none;box-shadow:0 0 0 2px ${DARK}}
#pg-map .mxm-sec .mxm-n{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#pg-map:has(.legend button[data-kind="${LAYER_ID}"][aria-pressed="false"]) .mxm-sec{display:none}
`;

/** A fleece vest: a dark disc and the vest's outline, with its V neck, centred on (x, y); `r` about half its width. */
function vest(g, x, y, r, tone, ring) {
  g.beginPath(); g.arc(x, y, r * 2.1, 0, Math.PI * 2); g.fillStyle = DARK; g.fill();
  if (ring) { g.lineWidth = 2; g.strokeStyle = '#fff'; g.stroke(); }
  g.fillStyle = tone;
  g.beginPath();
  g.moveTo(x - r * 0.55, y - r * 1.15); g.lineTo(x, y - r * 0.2); g.lineTo(x + r * 0.55, y - r * 1.15);
  g.lineTo(x + r * 1.05, y - r * 0.75); g.lineTo(x + r * 0.95, y + r * 1.15); g.lineTo(x - r * 0.95, y + r * 1.15); g.lineTo(x - r * 1.05, y - r * 0.75);
  g.closePath(); g.fill();
  g.fillStyle = DARK; g.fillRect(x - r * 0.06, y - r * 0.2, r * 0.12, r * 1.35);
}

/** The legend's picture, 22 px. */
function swatch() {
  const c = document.createElement('canvas');
  c.width = c.height = 44; c.style.width = c.style.height = '22px';
  const g = c.getContext('2d');
  g.scale(2, 2);
  vest(g, 11, 11, 4.4, GOLD, false);
  return el('i', null, c);
}

/**
 * The layer. src: { done() (slipped out at least once), best() (seconds or null), touch() }. Returns the layer object
 * for addMapLayer, with info() (paint time, marks drawn) for tests, and touch() to draw again after a change.
 */
export function createLayer(src) {
  addStyle('mixer-layer-css', CSS);
  const stats = { top: 0, drawn: 0 };
  const at = { on: false, x: 0, y: 0 };
  let version = 0;
  const target = () => ({ x: PARK.x, z: PARK.z });
  const kick = () => { const b = src.best(); return 'Investor mixer \u00b7 ' + (b === null ? 'park on ' + PLACE.street + ', walk in' : 'best ' + clockText(b)); };
  return {
    id: LAYER_ID,
    label: 'Mixer',
    title: 'Show or hide the investor mixer on the Great Meadow (a click sets the waypoint to where to park)',
    swatch,
    count: () => '1',
    version: () => String(version),
    touch() { version++; },
    top(ink, lv) {
      const t0 = performance.now();
      const { k, W, H } = lv;
      const px = BAR.x * k + W / 2 - lv.x * k, py = BAR.z * k + H / 2 - lv.z * k;
      at.on = px > -20 && py > -20 && px < W + 20 && py < H + 20;
      stats.drawn = 0;
      if (at.on) {
        at.x = px; at.y = py;
        const hot = lv.hover?.layer === LAYER_ID;
        vest(ink, px, py, hot ? 4.4 : 3.7, src.done() ? MINT : GOLD, hot);
        stats.drawn = 1;
      }
      stats.top += (performance.now() - t0 - stats.top) * 0.1;
    },
    hit(px, py) {
      if (!at.on) return null;
      const pad = src.touch() ? 18 : 10;
      if ((at.x - px) ** 2 + (at.y - py) ** 2 > pad * pad) return null;
      return { id: 'mixer-meadow', px: at.x, py: at.y - 9, kick: kick(), name: 'All Fleeced Up \u00b7 ' + PLACE.name, pick: target() };
    },
    side(api) {
      const b = src.best();
      const row = el('div', { class: 'item', title: 'Set the waypoint to where to park for the mixer', data: { kind: LAYER_ID } },
        el('span', { class: 'mxm-dot', style: { background: src.done() ? MINT : GOLD } }), el('span', { class: 'mxm-n', text: 'All Fleeced Up \u00b7 ' + PLACE.name }),
        el('span', { class: 's', text: b === null ? 'not yet' : 'best ' + clockText(b) }));
      row.onclick = () => { api.pick(target()); api.look(BAR.x, BAR.z, 0.45); };
      return el('div', { class: 'mxm-sec' }, el('h3', { text: 'Investor mixer' }), row);
    },
    info: () => ({ top: +stats.top.toFixed(3), drawn: stats.drawn, mark: at.on ? [Math.round(at.x), Math.round(at.y)] : null }),
  };
}
