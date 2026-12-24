// The Cold chain page of the Career panel (waterfront/cold-chain): each run with what it pays today, what it carries (its
// best grade and time once it was delivered), and a waypoint button to its pickup; how a run works is folded. Built from
// the blocks in loops/ui.js, drawn each time it is shown.
import { el, howItWorks, item, money, rowIf, wayBtn } from '../loops/ui.js';

const clock = (s) => Math.floor(s / 60) + ':' + String(Math.round(s) % 60).padStart(2, '0');

/**
 * The page. src: { runs (runs.mjs RUNS), ids (RUN_IDS), record (record.mjs), touch(), tone(id), tip(id) (the run's
 * one-line lesson), best(id) (the most it pays today), go(id) (set the waypoint to its pickup: true when set) }.
 * Returns { badge(), render(host) }.
 */
export function createPage(src) {
  function card(id) {
    const r = src.runs[id], s = src.record.run(id);
    const best = s.delivered ? 'Best ' + s.bestGrade + (s.fastest ? ' · ' + clock(s.fastest) + ', par ' + clock(r.par) : '') : null;
    return item(r.title, { small: 'up to ' + money(src.best(id)), line: best ?? r.offer, tone: src.tone(id), done: s.delivered > 0, action: wayBtn(() => src.go(id), { where: r.pickup.name }) });
  }
  function render(host) {
    const t = src.record.totals();
    host.append(el('div', null,
      t.delivered ? null : el('p', { class: 'lp-say', text: 'Get the cargo there at the right temperature.' }),
      el('div', { class: 'lp-list' }, src.ids.map(card)),
      el('div', { style: 'margin-top:12px' }, rowIf('Delivered', t.delivered), rowIf('Lost', t.lost), rowIf('Paid', money(t.cents))),
      howItWorks([
        'Stop by a pickup\'s sign (°F and °C on the map) and ' + (src.touch() ? 'tap the card' : 'press Z') + '. Stop at the drop to deliver.',
        'Moving air cools the cargo. Sun and standing still warm it, and every district has its own air.',
        'The grade counts the time in the right range and the time to the par.',
        ...src.ids.map((id) => src.runs[id].title + ': ' + src.tip(id)),
      ])));
  }
  return {
    badge: () => { const t = src.record.totals(); return t.kinds ? t.kinds + ' of ' + src.ids.length : null; },
    render,
  };
}
