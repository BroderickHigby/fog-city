// The lost item's owner on the city map (playground/map.js addLayer): a ring at the owner's spot with the item's glyph
// in it, and a tag above it with the name and the clock, while an item is carried. Drawn each map frame (top, in
// pixels), so the clock runs on the map too. A click on the ring or the tag, or on the row in the side list, sets the
// waypoint. Nothing here runs while the map is shut.
import { addStyle, el, TONES } from '../loops/ui.js';
import { clockText, whereText } from './rules.mjs';

export const LAYER_ID = 'lostfound';
const DARK = '#12171c', TONE = TONES.blue;

const CSS = `
#pg-map .lf-sec .lf-line{margin:2px 4px 8px;color:#8fa1ae;font-size:12px;line-height:1.35}
#pg-map .lf-sec .lf-dot{display:inline-grid;place-items:center;width:18px;height:18px;border-radius:50%;flex:none;background:${TONE};color:${DARK};font:800 11px/1 system-ui,sans-serif;box-shadow:0 0 0 2px ${DARK}}
#pg-map .lf-sec .lf-n{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#pg-map:has(.legend button[data-kind="${LAYER_ID}"][aria-pressed="false"]) .lf-sec{display:none}
@media (pointer:coarse){#pg-map .lf-sec .item{min-height:44px}}
`;

/** The legend's picture: a ring with a dot in it, 22 px. */
function swatch() {
  const c = document.createElement('canvas');
  c.width = c.height = 44; c.style.width = c.style.height = '22px';
  const g = c.getContext('2d');
  g.scale(2, 2);
  g.beginPath(); g.arc(11, 11, 8, 0, Math.PI * 2); g.lineWidth = 4; g.strokeStyle = DARK; g.stroke();
  g.lineWidth = 2.4; g.strokeStyle = TONE; g.stroke();
  g.beginPath(); g.arc(11, 11, 3, 0, Math.PI * 2); g.fillStyle = '#f8f1df'; g.fill();
  return el('i', null, c);
}

/**
 * The layer. src: { carried() (the live carried item or null), item(id) (items.mjs), pick() (the waypoint target),
 * touch() }. Returns the layer object for addMapLayer, with info() (paint times) for tests.
 */
export function createLayer(src) {
  addStyle('lost-layer-css', CSS);
  const stats = { top: 0, drawn: 0 };
  const tag = { on: false, x0: 0, y0: 0, w: 0, cx: 0, cy: 0, r: 0 };
  let widthOf = new Map();
  const textWidth = (ink, text) => {
    let w = widthOf.get(text);
    if (w === undefined) { ink.font = '800 11px system-ui,sans-serif'; w = ink.measureText(text).width; if (widthOf.size > 64) widthOf = new Map(); widthOf.set(text, w); }
    return w;
  };

  const layer = {
    id: LAYER_ID,
    label: 'Lost item',
    title: 'Show or hide the owner of the item left in your cab (a click on it sets the waypoint)',
    swatch,
    count: () => (src.carried() ? '1' : '0'),
    version() { const c = src.carried(); return c ? 'lost:' + c.n : 'none'; },
    top(ink, lv) {
      const c = src.carried();
      tag.on = false;
      if (!c) return;
      const t0 = performance.now();
      const item = src.item(c.item);
      const { k, W, H } = lv, px = c.x * k + W / 2 - lv.x * k, py = c.z * k + H / 2 - lv.z * k;
      const hot = lv.hover?.layer === LAYER_ID, r = 11;
      if (px < -80 || py < -80 || px > W + 80 || py > H + 80) { stats.top += (performance.now() - t0 - stats.top) * 0.1; return; }
      // the ring, with a slow pulse round it, and the item's glyph in it
      const pulse = ((lv.now / 1400) % 1 + 1) % 1;
      ink.beginPath(); ink.arc(px, py, r + 4 + pulse * 14, 0, Math.PI * 2);
      ink.globalAlpha = 0.55 * (1 - pulse); ink.lineWidth = 2; ink.strokeStyle = TONE; ink.stroke(); ink.globalAlpha = 1;
      ink.beginPath(); ink.arc(px, py, r, 0, Math.PI * 2);
      ink.fillStyle = TONE; ink.fill(); ink.lineWidth = hot ? 4 : 3; ink.strokeStyle = hot ? '#fff' : DARK; ink.stroke();
      ink.font = '800 12px system-ui,sans-serif'; ink.textAlign = 'center'; ink.textBaseline = 'middle'; ink.fillStyle = DARK;
      ink.fillText(item?.glyph ?? '?', px, py + 0.5);
      // the tag over the ring: the name and the clock
      const text = (item?.name ?? 'Lost item') + ' · ' + clockText(c.left);
      const w = textWidth(ink, text) + 16, y0 = py - r - 27;
      tag.on = true; tag.x0 = px - w / 2; tag.y0 = y0; tag.w = w; tag.cx = px; tag.cy = py; tag.r = r;
      ink.beginPath(); ink.moveTo(px - 5, y0 + 17); ink.lineTo(px, y0 + 23); ink.lineTo(px + 5, y0 + 17); ink.closePath(); ink.roundRect(tag.x0, y0, w, 18, 9);
      ink.lineWidth = hot ? 5 : 3; ink.strokeStyle = hot ? '#fff' : DARK; ink.stroke();
      ink.fillStyle = TONE; ink.fill();
      ink.font = '800 11px system-ui,sans-serif'; ink.fillStyle = DARK;
      ink.fillText(text, px, y0 + 9.5);
      stats.drawn++;
      stats.top += (performance.now() - t0 - stats.top) * 0.1;
    },
    hit(px, py) {
      const c = src.carried();
      if (!c || !tag.on) return null;
      const pad = src.touch() ? 11 : 3;
      const onTag = px >= tag.x0 - pad && px <= tag.x0 + tag.w + pad && py >= tag.y0 - pad && py <= tag.y0 + 24 + pad;
      const onRing = Math.hypot(px - tag.cx, py - tag.cy) <= tag.r + pad + 2;
      if (!onTag && !onRing) return null;
      const item = src.item(c.item);
      return { id: 'lostfound-' + c.n, px: tag.cx, py: tag.y0, kick: 'Lost item · ' + (item?.name ?? '') + ' · ' + clockText(c.left), name: 'Owner at ' + whereText(c), pick: src.pick() };
    },
    side(api) {
      const c = src.carried();
      if (!c) return null;
      const item = src.item(c.item);
      const row = el('div', { class: 'item', title: 'Set the waypoint to the owner', data: { kind: LAYER_ID } },
        el('span', { class: 'lf-dot', text: item?.glyph ?? '?' }), el('span', { class: 'lf-n', text: item?.name ?? 'Lost item' }), el('span', { class: 's', text: clockText(c.left) }));
      row.onclick = () => { const p = src.pick(); if (p) api.pick(p); api.look(c.x, c.z, 0.45); };
      return el('div', { class: 'lf-sec' }, el('h3', { text: 'Lost item' }), row,
        el('p', { class: 'lf-line', text: 'Owner at ' + whereText(c) + (c.district ? ', ' + c.district : '') + '. Stop by them before the clock runs out.' }));
    },
    info: () => ({ top: +stats.top.toFixed(3), drawn: stats.drawn, tag: tag.on ? { x: Math.round(tag.cx), y: Math.round(tag.y0 + 9) } : null }),
  };
  return layer;
}
