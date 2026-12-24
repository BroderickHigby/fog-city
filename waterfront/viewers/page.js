// The Viewers page of the Career panel (waterfront/viewers): how to use a coin viewer, then each lookout with its
// best score and the landmarks learned there (named right and seen, or caught and told right). Built from the blocks
// in loops/ui.js, drawn each time it is shown.
import { el, money } from '../loops/ui.js';
import { GUIDE } from './rules.mjs';

/**
 * The page. src: { viewers (places.mjs VIEWERS), marks(viewer) ([landmark]), record (record.mjs), touch(),
 * go(id) (set the waypoint to a viewer: true when set) }. Returns { badge(), render(host) }.
 */
export function createPage(src) {
  function render(host) {
    const t = src.record.totals(), touch = src.touch();
    host.append(el('div', { class: 'lp-h', text: 'How to use' }));
    host.append(el('p', { class: 'lp-muted', style: 'margin:0 0 6px;line-height:1.45', text:
      'Walk up to a coin viewer at a lookout (the binoculars on the map) and ' + (touch ? 'tap Look' : 'press Z') + '. 25\u00a2 buys a minute. '
      + 'Turn the view as you look around on foot' + (touch ? '' : ' (A and D, or drag; C for eye level)') + ': ' + GUIDE + ', the AI guide, names what is in the middle. '
      + 'It is very sure of itself and wrong about one name in 4. ' + (touch ? 'Tap Wrong!' : 'Press Z') + ' within 5 s of a wrong name. Flag a right one and it costs you.' }));
    host.append(el('div', { class: 'lp-row' }, el('span', { class: 'lp-big', text: String(t.learned) }),
      el('span', { class: 'lp-muted', text: 'landmarks learned \u00b7 ' + t.paid + ' look' + (t.paid === 1 ? '' : 's') + (t.cents ? ' \u00b7 ' + money(t.cents) + ' paid' : '') })));
    if (t.caught || t.missed) host.append(el('div', { class: 'lp-row' }, el('span', { text: 'Wrong names' }), el('b', { text: t.caught + ' caught \u00b7 ' + t.missed + ' missed' })));
    host.append(el('div', { class: 'lp-h', text: 'Lookouts' }));
    const grid = el('div', { class: 'lp-grid' });
    for (const v of src.viewers) {
      const s = src.record.viewer(v.id), marks = src.marks(v), learned = new Set(s.learned);
      const names = marks.filter((m) => learned.has(m.id)).map((m) => m.name);
      const go = el('button', { class: 'lp-btn', type: 'button', text: 'Waypoint' });
      go.addEventListener('click', () => { go.textContent = src.go(v.id) ? 'Waypoint set' : 'No waypoint here'; go.disabled = true; });
      grid.append(el('div', { class: 'lp-card' + (s.paid ? ' done' : ''), style: { '--t': s.paid ? '#96f3d1' : '#f7c774' } },
        el('div', { class: 'lp-row', style: 'border:0;padding-top:0' }, el('b', { text: v.place, style: 'text-align:left' }), el('span', { class: 'lp-pill', text: s.paid ? 'best ' + s.best : 'not yet' })),
        el('div', { class: 'lp-row', style: 'border:0' }, el('span', { class: 'lp-muted', text: 'Learned' }), el('b', { text: names.length + ' of ' + marks.length })),
        el('div', { class: 'lp-bar' }, el('i', { style: { width: Math.round(100 * names.length / Math.max(1, marks.length)) + '%' } })),
        el('p', { class: 'lp-muted', style: 'margin:8px 0;font-size:12px;line-height:1.4', text: names.length ? names.join(', ') : 'Nothing learned here yet.' }),
        el('div', { class: 'lp-row', style: 'border:0;padding-bottom:0' }, el('span', { class: 'lp-muted', text: s.looks + ' look' + (s.looks === 1 ? '' : 's') }), go)));
    }
    host.append(grid);
  }
  return {
    badge: () => { const t = src.record.totals(); return t.places ? t.places + ' of ' + src.viewers.length : null; },
    render,
  };
}
