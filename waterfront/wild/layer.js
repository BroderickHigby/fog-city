// The wild surprises on the city map (playground/map.js addLayer): a paw mark in each one's color, at its home or where it
// runs now. A click on a mark, or on its row in the side list, sets the waypoint there. Nothing here runs while the map is shut.
import { addStyle, el } from '../loops/ui.js';

export const LAYER_ID = 'wild';
const DARK = '#12171c';
const CSS = `
#pg-map .wild-sec .wild-dot{width:10px;height:10px;border-radius:50%;flex:none;box-shadow:0 0 0 2px ${DARK}}
#pg-map .wild-sec .wild-n{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#pg-map:has(.legend button[data-kind="${LAYER_ID}"][aria-pressed="false"]) .wild-sec{display:none}
`;

/** A paw with three toes in a round mark of radius r. */
function paw(g, x, y, r, tone, ring) {
  g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fillStyle = DARK; g.fill();
  if (ring) { g.lineWidth = 2; g.strokeStyle = '#fff'; g.stroke(); }
  g.fillStyle = tone;
  g.beginPath(); g.ellipse(x, y + r * 0.3, r * 0.36, r * 0.3, 0, 0, Math.PI * 2); g.fill();
  for (const a of [-0.62, 0, 0.62]) { g.beginPath(); g.ellipse(x + Math.sin(a) * r * 0.62, y + r * 0.22 - Math.cos(a) * r * 0.62, r * 0.13, r * 0.27, a, 0, Math.PI * 2); g.fill(); }
}
function swatch() {
  const c = document.createElement('canvas');
  c.width = c.height = 44; c.style.width = c.style.height = '22px';
  const g = c.getContext('2d'); g.scale(2, 2); paw(g, 11, 11, 9.5, '#ff8a6b', false);
  return el('i', null, c);
}

/** src: { list (table.mjs WILD), at(row): { x, z } where it is now, touch() }. */
export function createWildLayer(src) {
  addStyle('wild-layer-css', CSS);
  const spots = src.list.map(() => ({ on: false, x: 0, y: 0 }));
  const target = (w) => ({ x: w.from.x, z: w.from.z });
  return {
    id: LAYER_ID, label: 'Wild', title: 'Show or hide the wild surprises (a click sets the waypoint)', swatch,
    count: () => String(src.list.length),
    top(ink, lv) {
      const { k, W, H } = lv, ox = W / 2 - lv.x * k, oz = H / 2 - lv.z * k;
      src.list.forEach((w, i) => {
        const p = src.at(w), a = spots[i];
        a.x = p.x * k + ox; a.y = p.z * k + oz; a.on = a.x > -20 && a.y > -20 && a.x < W + 20 && a.y < H + 20;
        if (a.on) paw(ink, a.x, a.y, 13, w.color, lv.hover?.layer === LAYER_ID && lv.hover?.id === 'wild-' + w.id);
      });
    },
    hit(px, py) {
      const pad = src.touch() ? 22 : 14;
      let best = -1, bd = pad * pad;
      spots.forEach((a, i) => { const d = (a.x - px) ** 2 + (a.y - py) ** 2; if (a.on && d <= bd) { bd = d; best = i; } });
      if (best < 0) return null;
      const w = src.list[best];
      return { id: 'wild-' + w.id, px: spots[best].x, py: spots[best].y - 14, kick: 'Wild', name: w.name + ' \u00b7 ' + w.place, pick: target(w) };
    },
    side(api) {
      return el('div', { class: 'wild-sec' }, el('h3', { text: 'Wild' }), ...src.list.map((w) => {
        const row = el('div', { class: 'item', title: 'Set the waypoint there', data: { kind: LAYER_ID } },
          el('span', { class: 'wild-dot', style: { background: w.color } }), el('span', { class: 'wild-n', text: w.name }), el('span', { class: 's', text: w.place }));
        row.onclick = () => { api.pick(target(w)); api.look(w.x, w.z, 0.45); };
        return row;
      }));
    },
  };
}
