// The Happenings page of the Career panel (waterfront/happenings): the one live now (with its waypoint), what was
// done and missed of each kind, and the last few. Built from the blocks in loops/ui.js, drawn each time it is shown.
import { el, money } from '../loops/ui.js';
import { KINDS, KIND_IDS, clockText } from './kinds.mjs';

/**
 * The page. `live()`: the live happening or null; `totals()`: the record's counts and log (rules.mjs totals());
 * `go()`: set the waypoint to the live one (true when it was set). Returns { badge(), render(host) }.
 */
export function createPage({ live, totals, go }) {
  function render(host) {
    const h = live(), t = totals();
    host.append(el('div', { class: 'lp-h', text: 'Now' }));
    if (h && h.state === 'live') {
      const k = KINDS[h.kind];
      const btn = el('button', { class: 'lp-btn', type: 'button', text: 'Set waypoint' });
      btn.addEventListener('click', () => { btn.textContent = go() ? 'Waypoint set' : 'No waypoint here'; btn.disabled = true; });
      host.append(el('div', { class: 'lp-card', style: { '--t': k.tone } },
        el('div', { class: 'lp-row' }, el('b', { text: h.title, style: 'text-align:left' }), el('span', { class: 'lp-pill', text: k.label })),
        el('p', { class: 'lp-muted', text: h.line, style: 'margin:8px 0' }),
        el('div', { class: 'lp-row' }, el('span', { text: clockText(h.left) + ' left · pays ' + money(h.cents) }), btn)));
    } else {
      host.append(el('p', { class: 'lp-muted', text: 'Nothing on right now. Something comes up every few minutes of driving, near the cab: a card shows on the left with its clock.' }));
    }
    host.append(el('div', { class: 'lp-h', text: 'Done in time' }));
    host.append(el('div', { class: 'lp-row' }, el('span', { class: 'lp-big', text: String(t.done) }), el('span', { class: 'lp-muted', text: money(t.paidCents) + ' paid' + (t.missed ? ' · ' + t.missed + ' missed' : '') })));
    for (const id of KIND_IDS) {
      const c = t.counts[id] ?? { done: 0, missed: 0 };
      host.append(el('div', { class: 'lp-row' }, el('span', { text: KINDS[id].label }), el('b', { text: c.done + ' done' + (c.missed ? ' · ' + c.missed + ' missed' : '') })));
    }
    if (t.log.length) {
      host.append(el('div', { class: 'lp-h', text: 'Lately' }));
      for (const l of t.log) host.append(el('div', { class: 'lp-row' }, el('span', { text: l.title }), el('b', { text: l.done ? '+' + money(l.cents) : 'missed', class: l.done ? '' : 'lp-muted' })));
    }
  }
  return { badge: () => { const h = live(); return h && h.state === 'live' ? clockText(h.left) : null; }, render };
}
