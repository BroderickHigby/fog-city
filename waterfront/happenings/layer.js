// The happening on the city map (playground/map.js addLayer): its ring and its clock, while one is live. A slow
// zone's blocks and a convoy's way are drawn into the ground picture (base, in metres); the ring, a convoy's numbered
// stops and the clock tag are drawn each map frame (top, in pixels), so the clock runs on the map too. A click on the
// tag, or on the row in the side list, sets the waypoint. Nothing here runs while the map is shut.
import { addStyle, el } from '../loops/ui.js';
import { KINDS, clockText } from './kinds.mjs';

export const LAYER_ID = 'happenings';
const DARK = '#12171c';
const DASH = [6, 5], NO_DASH = [];

const CSS = `
#pg-map .hm-sec .hm-line{margin:2px 4px 8px;color:#8fa1ae;font-size:12px;line-height:1.35}
#pg-map .hm-sec .lm-dot,#pg-map .hm-dot{width:10px;height:10px;border-radius:50%;flex:none;box-shadow:0 0 0 2px ${DARK}}
#pg-map .hm-sec .hm-n{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#pg-map:has(.legend button[data-kind="${LAYER_ID}"][aria-pressed="false"]) .hm-sec{display:none}
@media (pointer:coarse){#pg-map .hm-sec .item{min-height:44px}}
`;

/** The legend's picture: a ring with a clock hand, 22 px. */
function swatch() {
  const c = document.createElement('canvas');
  c.width = c.height = 44; c.style.width = c.style.height = '22px';
  const g = c.getContext('2d');
  g.scale(2, 2); g.lineCap = 'round';
  g.beginPath(); g.arc(11, 11, 8, 0, Math.PI * 2); g.lineWidth = 4; g.strokeStyle = DARK; g.stroke();
  g.lineWidth = 2.2; g.strokeStyle = '#ff8a6b'; g.setLineDash([3.2, 2.2]); g.stroke(); g.setLineDash([]);
  g.beginPath(); g.moveTo(11, 11); g.lineTo(11, 6.5); g.moveTo(11, 11); g.lineTo(14, 12.5); g.lineWidth = 1.8; g.strokeStyle = '#f8f1df'; g.stroke();
  return el('i', null, c);
}

/**
 * The layer. src: { live() (the live happening or null), pick() (the waypoint target of the live one), touch() }.
 * Returns the layer object for addMapLayer, with info() (paint times) for tests.
 */
export function createLayer(src) {
  addStyle('hap-layer-css', CSS);
  const stats = { base: 0, top: 0 };
  const tag = { on: false, x0: 0, y0: 0, w: 0, cx: 0 };
  let widthOf = new Map();
  const textWidth = (ink, text) => {
    let w = widthOf.get(text);
    if (w === undefined) { ink.font = '800 11px system-ui,sans-serif'; w = ink.measureText(text).width; if (widthOf.size > 64) widthOf = new Map(); widthOf.set(text, w); }
    return w;
  };
  const shown = () => { const h = src.live(); return h && h.state === 'live' ? h : null; };

  function line(c, pts, k, tone, width, alpha) {
    c.beginPath();
    pts.forEach(([x, z], i) => (i ? c.lineTo(x, z) : c.moveTo(x, z)));
    c.lineCap = c.lineJoin = 'round';
    c.globalAlpha = 0.9; c.strokeStyle = DARK; c.lineWidth = (width + 3) / k; c.stroke();
    c.globalAlpha = alpha; c.strokeStyle = tone; c.lineWidth = width / k; c.stroke();
    c.globalAlpha = 1;
  }

  const layer = {
    id: LAYER_ID,
    label: 'Happening',
    title: 'Show or hide the happening now: its ring and its clock (a click on the clock sets the waypoint)',
    swatch,
    count: () => (shown() ? '1' : '0'),
    version() { const h = shown(); return h ? h.n + ':' + (h.next ?? 0) : 'none'; },
    base(c, { k }) {
      const h = shown();
      if (!h) return;
      const t0 = performance.now(), tone = KINDS[h.kind]?.tone ?? '#ff8a6b';
      if (h.kind === 'slow') line(c, h.zone.points, k, tone, 9, 0.85);
      else if (h.kind === 'convoy') line(c, h.way.points, k, tone, 4.5, 0.75);
      stats.base = performance.now() - t0;
    },
    top(ink, lv) {
      const h = shown();
      tag.on = false;
      if (!h) return;
      const t0 = performance.now();
      const { k, W, H } = lv, ox = W / 2 - lv.x * k, oz = H / 2 - lv.z * k, tone = KINDS[h.kind]?.tone ?? '#ff8a6b';
      const hot = lv.hover?.layer === LAYER_ID;
      // the ring: the place to reach (a rush's and a photo op's ring is the whole area: a soft fill under it)
      const at = h.kind === 'convoy' ? h.stops[h.next] ?? h.stops[0] : h;
      const px = at.x * k + ox, py = at.z * k + oz, r = Math.max(13, (h.r ?? 30) * k);
      if (px > -r - 40 && py > -r - 40 && px < W + r + 40 && py < H + r + 40) {
        if (h.kind === 'photo' || h.kind === 'rush') { ink.beginPath(); ink.arc(px, py, r, 0, Math.PI * 2); ink.globalAlpha = 0.12; ink.fillStyle = tone; ink.fill(); ink.globalAlpha = 1; }
        ink.beginPath(); ink.arc(px, py, r, 0, Math.PI * 2);
        ink.setLineDash(NO_DASH); ink.lineWidth = hot ? 6.5 : 5.5; ink.strokeStyle = 'rgba(18,23,28,.85)'; ink.stroke();
        ink.lineDashOffset = -(lv.now / 60) % 11; ink.setLineDash(DASH); ink.lineWidth = hot ? 3.4 : 2.6; ink.strokeStyle = tone; ink.stroke();
        ink.setLineDash(NO_DASH); ink.lineDashOffset = 0;
        ink.beginPath(); ink.arc(px, py, 4.5, 0, Math.PI * 2); ink.fillStyle = tone; ink.fill(); ink.lineWidth = 2; ink.strokeStyle = DARK; ink.stroke();
      }
      // a convoy's stops: numbered dots, the ones passed dim
      if (h.kind === 'convoy') {
        ink.font = '900 10px system-ui,sans-serif'; ink.textAlign = 'center'; ink.textBaseline = 'middle';
        h.stops.forEach((s, i) => {
          const sx = s.x * k + ox, sy = s.z * k + oz;
          ink.globalAlpha = i < h.next ? 0.45 : 1;
          ink.beginPath(); ink.arc(sx, sy, 8, 0, Math.PI * 2); ink.fillStyle = i === h.next ? tone : '#e9e4f7'; ink.fill(); ink.lineWidth = 2.5; ink.strokeStyle = DARK; ink.stroke();
          ink.fillStyle = DARK; ink.fillText(String(i + 1), sx, sy + 0.5);
        });
        ink.globalAlpha = 1;
      }
      // the clock tag over the ring
      const text = KINDS[h.kind].glyph + '  ' + clockText(h.left);
      const w = textWidth(ink, text) + 16, cx = px, y0 = py - r - 24;
      tag.on = cx > -60 && cx < W + 60 && y0 > -30 && y0 < H + 10;
      if (tag.on) {
        tag.x0 = cx - w / 2; tag.y0 = y0; tag.w = w; tag.cx = cx;
        ink.beginPath(); ink.moveTo(cx - 5, y0 + 17); ink.lineTo(cx, y0 + 23); ink.lineTo(cx + 5, y0 + 17); ink.closePath(); ink.roundRect(tag.x0, y0, w, 18, 9);
        ink.lineWidth = hot ? 5 : 3; ink.strokeStyle = hot ? '#fff' : DARK; ink.stroke();
        ink.fillStyle = tone; ink.fill();
        ink.font = '800 11px system-ui,sans-serif'; ink.textAlign = 'center'; ink.textBaseline = 'middle'; ink.fillStyle = DARK;
        ink.fillText(text, cx, y0 + 9.5);
      }
      stats.top += (performance.now() - t0 - stats.top) * 0.1;
    },
    hit(px, py) {
      const h = shown();
      if (!h || !tag.on) return null;
      const pad = src.touch() ? 11 : 3;
      if (px < tag.x0 - pad || px > tag.x0 + tag.w + pad || py < tag.y0 - pad || py > tag.y0 + 24 + pad) return null;
      return { id: 'happening-' + h.n, px: tag.cx, py: tag.y0, kick: 'Happening · ' + KINDS[h.kind].label + ' · ' + clockText(h.left), name: h.title, pick: src.pick() };
    },
    side(api) {
      const h = shown();
      if (!h) return null;
      const tone = KINDS[h.kind]?.tone ?? '#ff8a6b';
      const row = el('div', { class: 'item', title: 'Set the waypoint for this happening', data: { kind: LAYER_ID } },
        el('span', { class: 'hm-dot', style: { background: tone } }), el('span', { class: 'hm-n', text: h.title }), el('span', { class: 's', text: KINDS[h.kind].label }));
      row.onclick = () => { const p = src.pick(); if (p) api.pick(p); api.look(h.x, h.z, 0.45); };
      return el('div', { class: 'hm-sec' }, el('h3', { text: 'Happening now' }), row, el('p', { class: 'hm-line', text: h.line }));
    },
    info: () => ({ base: +stats.base.toFixed(3), top: +stats.top.toFixed(3), tag: tag.on ? { x: Math.round(tag.cx), y: Math.round(tag.y0 + 9) } : null }),
  };
  return layer;
}
