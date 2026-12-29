// The Happenings page of the Career panel (waterfront/happenings): the one live now (with its waypoint), how many of each
// kind were done in time and what they paid, and the last few. Built from the blocks in loops/ui.js, drawn each time it
// is shown.
import { el, fold, money, row, rowIf, wayBtn } from '../loops/ui.js';
import { KINDS, KIND_IDS, clockText } from './kinds.mjs';

/**
 * The page. `live()`: the live happening or null; `totals()`: the record's counts and log (rules.mjs totals());
 * `go()`: set the waypoint to the live one (true when it was set). Returns { badge(), render(host) }.
 */
export function createPage({ live, totals, go }) {
  const now = () => { const h = live(); return h?.state === 'live' ? h : null; };
  function card(h) {
    const k = KINDS[h.kind];
    return el('div', { class: 'lp-card', style: { '--t': k.tone, marginBottom: '14px' } },
      el('div', { class: 'lp-row' }, el('b', { text: h.title, style: 'text-align:left' }), el('span', { class: 'lp-pill', text: k.label })),
      el('p', { class: 'lp-say', text: h.line, style: 'margin:8px 0' }),
      el('div', { class: 'lp-row' }, el('span', { text: clockText(h.left) + ' left · pays ' + money(h.cents) }), wayBtn(go)));
  }
  function render(host) {
    const h = now(), t = totals();
    host.append(el('div', null,
      h ? card(h) : el('p', { class: 'lp-say', text: 'Nothing on right now. Something comes up near the cab every few minutes.' }),
      KIND_IDS.map((id) => rowIf(KINDS[id].label, t.counts[id]?.done ?? 0)),
      rowIf('Paid', money(t.paidCents)),
      t.log.length ? fold('Lately', t.log.map((l) => row(l.title, l.done ? '+' + money(l.cents) : 'missed'))) : null));
  }
  return { badge: () => { const h = now(); return h ? clockText(h.left) : null; }, render };
}
