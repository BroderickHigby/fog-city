// Flow's page in the Career panel: the best chain, the numbers that count something, and each move folded with how to
// do it and what it pays. Built with the shared blocks (loops/ui.js), so it looks like the other pages.
import { addStyle, count, el, fold, howItWorks, money, row, rowIf } from '../loops/ui.js';
import { CHAIN, MOVES, MOVE_TYPES, tipsFor } from './chain.mjs';

const CSS = `
.flow-page .flow-best{display:flex;align-items:baseline;gap:12px;flex-wrap:wrap;margin-bottom:10px}
.flow-page .flow-best .lp-big{color:#f7c774}
`;

const steps = () => CHAIN.steps.slice().reverse().map(([n, m]) => '×' + m + ' from ' + n).join(', ');

/** Fill `host` with the page. `data`: the record (record.mjs data()). */
export function renderFlowPage(host, data) {
  addStyle('flow-page-css', CSS);
  const best = data.best > 0;
  host.append(el('div', { class: 'flow-page' },
    best ? el('div', { class: 'flow-best' }, el('span', { class: 'lp-big', text: money(tipsFor(data.best)) }), el('span', { class: 'lp-muted', text: 'best chain · ' + count(data.best) + ' points' }))
      : el('p', { class: 'lp-say', text: 'Chain moves in free roam. Pull over to bank the tips; a crash loses them.' }),
    rowIf('Tips banked', money(data.tips)),
    rowIf('Chains banked', data.chains),
    rowIf('Most moves in a chain', data.bestMoves),
    data.bestMultiplier > 1 ? row('Best multiplier', '×' + data.bestMultiplier) : null,
    el('div', { class: 'lp-h', text: 'Moves' }),
    MOVE_TYPES.map((type) => {
      const m = MOVES[type], done = data.counts?.[type] ?? 0;
      return fold(m.name, [el('p', { class: 'lp-say', text: m.how }), ...m.tiers.map((t) => row(t.label, t.points))], { end: done ? '×' + count(done) : null });
    }),
    howItWorks([
      'Every move adds points and puts time back on the clock. More moves, more multiplier: ' + steps() + '.',
      'When the clock runs out, or you pull over, the points are banked as tips: 100 points are $1, up to ' + money(CHAIN.cap) + ' a chain.',
      'Crash and the chain is lost. A light scrape or a curb is fine.',
      'The same move again pays less. Sidewalks, lawns and plazas score nothing, and touching someone turns flow off for a while.',
    ])));
}
