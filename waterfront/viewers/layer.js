// The coin viewers on the city map (playground/map.js addLayer): a binoculars mark at each lookout, gold until a look
// there has paid, mint after. A click on a mark, or on its row in the side list, sets the waypoint there. Drawn in
// the map's top pass (pixels); nothing here runs while the map is shut.
import { addStyle, el } from '../loops/ui.js';

export const LAYER_ID = 'viewers';
const DARK = '#12171c', GOLD = '#f7c774', MINT = '#96f3d1';

const CSS = `
#pg-map .vwm-sec .vwm-dot{width:10px;height:10px;border-radius:50%;flex:none;box-shadow:0 0 0 2px ${DARK}}
#pg-map .vwm-sec .vwm-n{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#pg-map:has(.legend button[data-kind="${LAYER_ID}"][aria-pressed="false"]) .vwm-sec{display:none}
@media (pointer:coarse){#pg-map .vwm-sec .item{min-height:44px}}
`;

/** Binoculars: two lenses and a bridge, centred on (x, y), `r` the lens radius. */
function glasses(g, x, y, r, tone, ring) {
  g.beginPath(); g.arc(x, y, r * 2.35, 0, Math.PI * 2); g.fillStyle = DARK; g.fill();
  if (ring) { g.lineWidth = 2; g.strokeStyle = '#fff'; g.stroke(); }
  g.fillStyle = tone;
  g.beginPath(); g.arc(x - r * 0.95, y + r * 0.25, r, 0, Math.PI * 2); g.arc(x + r * 0.95, y + r * 0.25, r, 0, Math.PI * 2); g.fill();
  g.fillRect(x - r * 0.6, y - r * 0.75, r * 1.2, r * 0.8);
}

/** The legend's picture, 22 px. */
function swatch() {
  const c = document.createElement('canvas');
  c.width = c.height = 44; c.style.width = c.style.height = '22px';
  const g = c.getContext('2d');
  g.scale(2, 2);
  glasses(g, 11, 11, 3.6, GOLD, false);
  return el('i', null, c);
}

/**
 * The layer. src: { viewers (places.mjs VIEWERS), done(id) (a look there has paid), learned(id) ([n, of]),
 * touch() }. Returns the layer object for addMapLayer, with info() (paint time, marks drawn) for tests.
 */
export function createLayer(src) {
  addStyle('viewers-layer-css', CSS);
  const stats = { top: 0, drawn: 0 };
  const at = src.viewers.map(() => ({ on: false, x: 0, y: 0 }));
  let version = 0;
  const target = (v) => ({ x: v.x, z: v.z });
  return {
    id: LAYER_ID,
    label: 'Coin viewers',
    title: 'Show or hide the coin viewers at the lookouts (a click sets the waypoint)',
    swatch,
    count: () => String(src.viewers.length),
    version: () => String(version),
    /** Something the marks show changed (a look paid): draw again. */
    touch() { version++; },
    top(ink, lv) {
      const t0 = performance.now();
      const { k, W, H } = lv, ox = W / 2 - lv.x * k, oz = H / 2 - lv.z * k;
      let drawn = 0;
      src.viewers.forEach((v, i) => {
        const px = v.x * k + ox, py = v.z * k + oz, a = at[i];
        a.on = px > -20 && py > -20 && px < W + 20 && py < H + 20;
        if (!a.on) return;
        a.x = px; a.y = py;
        const hot = lv.hover?.layer === LAYER_ID && lv.hover?.id === 'viewer-' + v.id;
        glasses(ink, px, py, hot ? 3.6 : 3, src.done(v.id) ? MINT : GOLD, hot);
        drawn++;
      });
      stats.drawn = drawn;
      stats.top += (performance.now() - t0 - stats.top) * 0.1;
    },
    hit(px, py) {
      const pad = src.touch() ? 18 : 10;
      let best = null, bd = pad * pad;
      src.viewers.forEach((v, i) => {
        const a = at[i];
        if (!a.on) return;
        const d = (a.x - px) ** 2 + (a.y - py) ** 2;
        if (d <= bd) { bd = d; best = i; }
      });
      if (best === null) return null;
      const v = src.viewers[best], [n, of] = src.learned(v.id);
      return { id: 'viewer-' + v.id, px: at[best].x, py: at[best].y - 9, kick: 'Coin viewer \u00b7 ' + n + ' of ' + of + ' landmarks learned', name: v.place, pick: target(v) };
    },
    side(api) {
      const rows = src.viewers.map((v) => {
        const [n, of] = src.learned(v.id);
        const row = el('div', { class: 'item', title: 'Set the waypoint to this coin viewer', data: { kind: LAYER_ID } },
          el('span', { class: 'vwm-dot', style: { background: src.done(v.id) ? MINT : GOLD } }), el('span', { class: 'vwm-n', text: v.place }), el('span', { class: 's', text: n + ' of ' + of }));
        row.onclick = () => { api.pick(target(v)); api.look(v.x, v.z, 0.45); };
        return row;
      });
      return el('div', { class: 'vwm-sec' }, el('h3', { text: 'Coin viewers' }), ...rows);
    },
    info: () => ({ top: +stats.top.toFixed(3), drawn: stats.drawn, marks: at.filter((a) => a.on).map((a) => [Math.round(a.x), Math.round(a.y)]) }),
  };
}
