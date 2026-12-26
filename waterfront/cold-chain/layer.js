// The cold chain on the city map (playground/map.js addLayer): a mark at each pickup. In a run also its drop, a soft
// tint of what each district does to the cargo at a steady speed (blue cools it, mint keeps it right, gold and coral
// warm it) and the breezy streets along the water as light blue dashes: the route choice at a glance. Out of a run the
// map stays plain. A click on a mark, or on its row in the side list, sets the waypoint there. Nothing here runs while
// the map is shut: the map calls a layer only while it is open (base() on a pan or a zoom and when version() changes,
// top() each map frame).
import { addStyle, el } from '../loops/ui.js';

export const LAYER_ID = 'coldchain';
const DARK = '#12171c';
const BLUE = '#62b8ff', MINT = '#96f3d1', GOLD = '#f7c774', CORAL = '#ff8a6b';
const BREEZE_INK = '#bfe6ff';
/** Pixels a metre under which the district names carry the air (the streets layer's own lines start at 0.085). */
const LINE_K = 0.085;

const CSS = `
#pg-map .ccm-sec .ccm-dot{width:10px;height:10px;border-radius:50%;flex:none;box-shadow:0 0 0 2px ${DARK}}
#pg-map .ccm-sec .ccm-n{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#pg-map .ccm-sec .ccm-key{display:flex;gap:10px;flex-wrap:wrap;margin:2px 0 6px;color:#a9b8b4;font-size:11.5px}
#pg-map .ccm-sec .ccm-key i{display:inline-block;width:9px;height:9px;border-radius:2px;margin-right:4px;vertical-align:-1px}
#pg-map:has(.legend button[data-kind="${LAYER_ID}"][aria-pressed="false"]) .ccm-sec{display:none}
`;

/** A mark: a dark disc with a disc of the run's tone, and its unit; a drop is a ring with a dot. */
function mark(g, x, y, r, tone, glyph, drop, ring) {
  g.beginPath(); g.arc(x, y, r + 2.5, 0, Math.PI * 2); g.fillStyle = DARK; g.fill();
  if (ring) { g.lineWidth = 2; g.strokeStyle = '#fff'; g.stroke(); }
  if (drop) {
    g.beginPath(); g.arc(x, y, r - 1, 0, Math.PI * 2); g.lineWidth = 2.6; g.strokeStyle = tone; g.stroke();
    g.beginPath(); g.arc(x, y, r * 0.36, 0, Math.PI * 2); g.fillStyle = tone; g.fill();
    return;
  }
  g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fillStyle = tone; g.fill();
  g.fillStyle = DARK; g.font = `900 ${Math.round(r * 0.95)}px system-ui,sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(glyph, x, y + 0.5);
}

/** The legend's picture, 22 px: a thermometer. */
function swatch() {
  const c = document.createElement('canvas');
  c.width = c.height = 44; c.style.width = c.style.height = '22px';
  const g = c.getContext('2d');
  g.scale(2, 2);
  g.fillStyle = DARK;
  g.beginPath(); g.roundRect(7.5, 2, 7, 13, 3.5); g.fill(); g.beginPath(); g.arc(11, 16, 5, 0, Math.PI * 2); g.fill();
  g.fillStyle = CORAL; g.beginPath(); g.arc(11, 16, 3.3, 0, Math.PI * 2); g.fill(); g.fillRect(9.7, 6, 2.6, 9);
  g.fillStyle = BLUE; g.fillRect(9.7, 4, 2.6, 2.4);
  return el('i', null, c);
}

/** A cargo zone's colour (thermal.mjs zoneOf). */
export const ZONE_COLOUR = Object.freeze({ asleep: BLUE, cold: '#9fd3ff', good: MINT, warm: GOLD, sour: CORAL, ruined: CORAL, cool: MINT, throttle: CORAL });

/**
 * The layer. src: { districts ([{ id, polygons, bbox? }]), breezeLines() ([[x, z], ...] polylines), places() ([{ id,
 * run, kind: 'pickup' | 'drop', x, z, name, area, tone, glyph, kick }]: what to mark now), tint() ({ key, colour(id),
 * line(id), legend } for the districts in a run, null out of one: key changes when the tint does), pick(place) (sets the waypoint), rows() (the side
 * list's rows: [{ id, name, right, tone, place }]), touch() }. Returns the layer for addMapLayer, with info().
 */
export function createLayer(src) {
  addStyle('coldchain-layer-css', CSS);
  const stats = { base: 0, top: 0, drawn: 0, paints: 0 };
  const outlines = new Map();
  let breezePath = null, marks = [];
  function outline(d) {
    let o = outlines.get(d.id);
    if (o) return o;
    const path = new Path2D();
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (const poly of d.polygons ?? []) {
      const rings = Array.isArray(poly?.[0]?.[0]) ? poly : [poly];
      for (const ring of rings) {
        ring.forEach(([x, z], i) => {
          if (i) path.lineTo(x, z); else path.moveTo(x, z);
          if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z;
        });
        path.closePath();
      }
    }
    o = { path, box: Array.isArray(d.bbox) ? d.bbox : [x0, z0, x1, z1] };
    outlines.set(d.id, o);
    return o;
  }
  return {
    id: LAYER_ID,
    label: 'Cold chain',
    title: 'Show or hide the pickups of the cold chain (a click on a mark sets the waypoint)',
    swatch,
    count: () => String(src.places().filter((p) => p.kind === 'pickup').length),
    now: () => Boolean(src.tint()),
    version: () => src.tint()?.key ?? '',
    base(c, { k, box }) {
      const t0 = performance.now();
      const tint = src.tint();
      if (!tint) return;
      c.globalAlpha = 0.16;
      for (const d of src.districts) {
        const o = outline(d), b = o.box;
        if (b[2] < box[0] || b[0] > box[2] || b[3] < box[1] || b[1] > box[3]) continue;
        c.fillStyle = tint.colour(d.id);
        c.fill(o.path, 'evenodd');
      }
      if (!breezePath) {
        breezePath = new Path2D();
        for (const line of src.breezeLines()) line.forEach(([x, z], i) => (i ? breezePath.lineTo(x, z) : breezePath.moveTo(x, z)));
      }
      c.globalAlpha = 0.9; c.strokeStyle = BREEZE_INK; c.lineCap = 'round';
      c.lineWidth = Math.max(2, 9 * k) / k; c.setLineDash([7 / k, 6 / k]);
      c.stroke(breezePath);
      c.setLineDash([]); c.globalAlpha = 1;
      stats.paints++;
      stats.base += (performance.now() - t0 - stats.base) * 0.3;
    },
    district(id, k) {
      const tint = k < LINE_K ? src.tint() : null, text = tint?.line(id);
      return text ? { text, colour: tint.colour(id) } : null;
    },
    top(ink, lv) {
      const t0 = performance.now();
      const { k, W, H } = lv, ox = W / 2 - lv.x * k, oz = H / 2 - lv.z * k;
      const r = Math.max(6, Math.min(9, k * 60));
      marks = [];
      for (const p of src.places()) {
        const px = p.x * k + ox, py = p.z * k + oz;
        if (px < -20 || py < -20 || px > W + 20 || py > H + 20) continue;
        const hot = lv.hover?.layer === LAYER_ID && lv.hover?.id === 'cold-' + p.id;
        mark(ink, px, py, hot ? r + 2 : r, p.tone, p.glyph, p.kind === 'drop', hot);
        marks.push({ p, x: px, y: py });
      }
      stats.drawn = marks.length;
      stats.top += (performance.now() - t0 - stats.top) * 0.1;
    },
    hit(px, py) {
      const pad = src.touch() ? 18 : 11;
      let best = null, bd = pad * pad;
      for (const m of marks) { const d = (m.x - px) ** 2 + (m.y - py) ** 2; if (d <= bd) { bd = d; best = m; } }
      if (!best) return null;
      const p = best.p;
      return { id: 'cold-' + p.id, px: best.x, py: best.y - 10, kick: p.kick, name: p.name + ', ' + p.area, pick: { x: p.x, z: p.z } };
    },
    side(api) {
      const rows = src.rows().map((r) => {
        const row = el('div', { class: 'item', title: 'Set the waypoint here', data: { kind: LAYER_ID } },
          el('span', { class: 'ccm-dot', style: { background: r.tone } }), el('span', { class: 'ccm-n', text: r.name }), el('span', { class: 's', text: r.right }));
        row.onclick = () => { api.pick({ x: r.place.x, z: r.place.z }); api.look(r.place.x, r.place.z, 0.45); };
        return row;
      });
      const tint = src.tint();
      const key = tint && el('div', { class: 'ccm-key' }, ...tint.legend.map(([colour, text]) => el('span', null, el('i', { style: { background: colour } }), text)),
        el('span', null, el('i', { style: { background: BREEZE_INK } }), 'bay breeze'));
      return el('div', { class: 'ccm-sec' }, el('h3', { text: 'Cold chain' }), key, ...rows);
    },
    info: () => ({ base: +stats.base.toFixed(3), top: +stats.top.toFixed(3), drawn: stats.drawn, paints: stats.paints, key: src.tint()?.key ?? '',
      marks: marks.map((m) => [m.p.id, Math.round(m.x), Math.round(m.y)]) }),
  };
}
