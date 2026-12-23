// The "Lost and found" page of the Career panel (waterfront/lost-found): the item in the cab now (with its waypoint and
// a button to keep it), how many went back and what they paid, and the shelf: thirty slots, the kept ones with the line
// each says, the ones given back but never kept by name, the rest a "?". Built from the blocks in loops/ui.js, drawn
// each time the page is shown (and again after a button on it changed something).
import { addStyle, el, money, count, TONES } from '../loops/ui.js';
import { clockText, distanceText, whereText } from './rules.mjs';

const CSS = `
.lf-page .lf-now{--t:${TONES.blue}}
.lf-page .lf-now .lf-head{display:flex;align-items:center;gap:10px}
.lf-page .lf-glyph{display:inline-grid;place-items:center;flex:none;width:30px;height:30px;border-radius:50%;background:var(--t,${TONES.violet});color:#16272b;font:800 14px/1 system-ui,sans-serif}
.lf-page .lf-now p{margin:8px 0}
.lf-page .lf-acts{display:flex;flex-wrap:wrap;gap:8px;margin-top:6px}
.lf-page .lf-shelf{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:8px}
.lf-page .lf-slot{--t:${TONES.violet};display:flex;flex-direction:column;gap:4px;min-height:74px;padding:9px 11px;border-radius:12px;background:rgba(255,255,255,.055);border:1px solid rgba(255,255,255,.08)}
.lf-page .lf-slot .lf-top{display:flex;align-items:center;gap:8px;font-weight:700}
.lf-page .lf-slot .lf-glyph{width:24px;height:24px;font-size:12px}
.lf-page .lf-slot q{color:#d9e0dc;font-size:12px;line-height:1.35}
.lf-page .lf-slot.kept{border-color:var(--t)}
.lf-page .lf-slot.back{opacity:.7}
.lf-page .lf-slot.back .lf-glyph{background:rgba(255,255,255,.18);color:#f8f1df}
.lf-page .lf-slot.none{align-items:center;justify-content:center;color:#a9b8b4;font:800 20px/1 system-ui,sans-serif;opacity:.55}
.lf-page .lf-slot small{color:#a9b8b4;font-size:11px}
@media (pointer:coarse){.lf-page .lf-acts .lp-btn{min-height:44px;padding:10px 14px}}
`;

/**
 * The page. src: { carried() (a copy of the item in the cab, or null), item(id) (items.mjs), away() (m to the owner, or
 * null), totals(), shelf(), log(), go() (set the waypoint: true when set), keep() (keep it now: true when kept),
 * touch(), paused() (the clock waits: a fare shift) }. Returns { badge(), render(host) }.
 */
export function createPage(src) {
  addStyle('lost-page-css', CSS);

  function nowCard(host, c, redraw) {
    const item = src.item(c.item);
    const away = src.away();
    const way = el('button', { class: 'lp-btn', type: 'button', text: 'Set waypoint' });
    way.addEventListener('click', () => { way.textContent = src.go() ? 'Waypoint set' : 'No waypoint here'; way.disabled = true; });
    const keep = el('button', { class: 'lp-btn', type: 'button', text: 'Keep it for the shelf' });
    keep.addEventListener('click', () => { if (src.keep()) redraw(); });
    host.append(el('div', { class: 'lp-card lf-now' },
      el('div', { class: 'lf-head' }, el('span', { class: 'lf-glyph', text: item.glyph }), el('b', { text: item.name }),
        el('span', { class: 'lp-pill', text: clockText(c.left) + (src.paused?.() ? ' left · waits in your shift' : ' left'), style: { marginLeft: 'auto', '--t': TONES.blue } })),
      el('p', { class: 'lp-muted', text: item.found }),
      el('div', { class: 'lp-row' }, el('span', { text: 'Owner', style: { whiteSpace: 'nowrap' } }), el('b', { text: whereText(c) + (c.district ? ', ' + c.district : ''), style: { textAlign: 'right' } })),
      el('div', { class: 'lp-row' }, el('span', { text: 'Give it back for', style: { whiteSpace: 'nowrap' } }), el('b', { text: money(c.cents) + (away !== null ? ' · ' + distanceText(away) + ' away' : '') })),
      el('div', { class: 'lf-acts' }, way, keep)));
  }

  function render(host) {
    const draw = () => {
      host.replaceChildren();
      const root = el('div', { class: 'lf-page' });
      host.append(root);
      const c = src.carried(), t = src.totals();
      root.append(el('div', { class: 'lp-h', text: 'In the cab now' }));
      if (c && src.item(c.item)) nowCard(root, c, draw);
      else root.append(el('p', { class: 'lp-muted', text: 'Nothing on the back seat. Now and then a rider leaves something behind: take it back to them for a tip, or keep it for your shelf.' }));
      root.append(el('div', { class: 'lp-h', text: 'Given back' }));
      root.append(el('div', { class: 'lp-row' }, el('span', { class: 'lp-big', text: count(t.returns) }),
        el('span', { class: 'lp-muted', text: money(t.paid) + ' in thanks' + (t.keeps ? ' · ' + count(t.keeps) + ' kept' : '') })));
      const log = src.log().slice(0, 4);
      for (const l of log) {
        const item = src.item(l.item);
        root.append(el('div', { class: 'lp-row' }, el('span', { text: (item?.glyph ?? '') + '  ' + (item?.name ?? l.item) }),
          el('b', { text: l.returned ? '+' + money(l.cents) : 'kept', class: l.returned ? '' : 'lp-muted' })));
      }
      root.append(el('div', { class: 'lp-h', text: 'The shelf · ' + t.shelf + ' of ' + t.of }));
      const grid = el('div', { class: 'lf-shelf' });
      for (const s of src.shelf()) {
        if (s.kept) {
          grid.append(el('div', { class: 'lf-slot kept', title: s.kept > 1 ? 'Kept ' + s.kept + ' times' : 'Kept' },
            el('div', { class: 'lf-top' }, el('span', { class: 'lf-glyph', text: s.glyph }), el('span', { text: s.name })), el('q', { text: s.shelf })));
        } else if (s.returned) {
          grid.append(el('div', { class: 'lf-slot back', title: 'Given back, never kept' },
            el('div', { class: 'lf-top' }, el('span', { class: 'lf-glyph', text: s.glyph }), el('span', { text: s.name })), el('small', { text: 'Given back ×' + s.returned })));
        } else grid.append(el('div', { class: 'lf-slot none', text: '?', attrs: { 'aria-label': 'Not found yet' } }));
      }
      root.append(grid);
    };
    draw();
  }

  return {
    badge() {
      const c = src.carried();
      if (c) return clockText(c.left);
      const t = src.totals();
      return t.shelf ? t.shelf + ' of ' + t.of : null;
    },
    render,
  };
}
