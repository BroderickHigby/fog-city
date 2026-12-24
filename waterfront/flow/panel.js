// Flow's page in the Career panel: the bests, the tips, and how to score at a glance (every move with its
// points). Built with the shared blocks (loops/ui.js), so it looks like the other pages.
import { addStyle, count, el, money, TONES } from '../loops/ui.js';
import { CHAIN, MOVES, MOVE_TYPES, tipsFor } from './chain.mjs';

const CSS = `
.flow-page .flow-best{display:flex;align-items:baseline;gap:12px;flex-wrap:wrap;margin-bottom:10px}
.flow-page .flow-best .lp-big{color:#f7c774}
.flow-page .flow-rules{margin:0;padding:0;list-style:none;color:#d9e0dc;font-size:14px;line-height:1.45}
.flow-page .flow-rules li{padding:3px 0 3px 16px;position:relative}
.flow-page .flow-rules li::before{content:"";position:absolute;left:2px;top:.72em;width:6px;height:6px;border-radius:50%;background:#f7c774}
.flow-page .flow-rules b{color:#f8f1df}
.flow-page .flow-move b{display:block;font-weight:700}
.flow-page .flow-move p{margin:4px 0 8px;color:#a9b8b4;font-size:13px;line-height:1.35}
.flow-page .flow-tier{display:flex;justify-content:space-between;gap:10px;padding:2px 0;font-size:13px;font-variant-numeric:tabular-nums}
.flow-page .flow-tier span:last-child{color:#f7c774;font-weight:700}
.flow-page .flow-done{margin-top:8px;color:#a9b8b4;font-size:12px}
`;

const steps = () => CHAIN.steps.slice().reverse().map(([n, m]) => '×' + m + ' from ' + n).join(', ');
const shares = () => CHAIN.repeat.slice(1).map((r) => Math.round(r * 100) + '%').join(', ');
const times = (n) => (n === 1 ? 'Done once' : n ? 'Done ' + count(n) + ' times' : 'Not done yet');

/** Fill `host` with the page. `data`: the record (record.mjs data()). */
export function renderFlowPage(host, data) {
  addStyle('flow-page-css', CSS);
  const page = el('div', { class: 'flow-page' });
  const best = data.best > 0;
  const row = (label, value) => el('div', { class: 'lp-row' }, el('span', { text: label }), el('b', { text: value }));
  page.append(
    el('div', { class: 'lp-h', text: 'Your best chain' }),
    el('div', { class: 'flow-best' },
      el('span', { class: 'lp-big', text: best ? money(tipsFor(data.best)) : '$0' }),
      el('span', { class: 'lp-muted', text: best ? count(data.best) + ' points' : 'Chain a few moves in free roam, then pull over to bank them.' })),
    row('Tips banked', money(data.tips)),
    row('Chains banked', count(data.chains)),
    row('Most moves in a chain', count(data.bestMoves)),
    row('Best multiplier', '×' + data.bestMultiplier),

    el('div', { class: 'lp-h', text: 'The moves' }),
    el('div', { class: 'lp-grid' }, MOVE_TYPES.map((type) => {
      const m = MOVES[type], done = data.counts?.[type] ?? 0;
      return el('div', { class: 'lp-card flow-move' + (done ? ' done' : ''), style: { '--t': TONES.mint } },
        el('b', { text: m.name }),
        el('p', { text: m.how }),
        m.tiers.map((t) => el('div', { class: 'flow-tier' }, el('span', { text: t.label }), el('span', { text: count(t.points) }))),
        el('div', { class: 'flow-done', text: times(done) }));
    })),

    el('div', { class: 'lp-h', text: 'How it works' }),
    el('ul', { class: 'flow-rules' },
      el('li', null, 'Moves in free roam fill a pot. Every move puts time back on the clock: ', el('b', { text: 'keep them coming' }), ' and the chain grows.'),
      el('li', null, 'More moves, more multiplier: ' + steps() + '. A move pays its points times the multiplier.'),
      el('li', null, 'When the clock runs out, or you pull over, the pot is ', el('b', { text: 'banked as tips' }), ': 100 points are $1, up to ' + money(CHAIN.cap) + ' a chain.'),
      el('li', null, el('b', { text: 'Crash and the chain is lost.' }), ' A light scrape or a curb is fine.'),
      el('li', null, 'The same move again in one chain pays less (' + shares() + '). Mix them.'),
      el('li', null, 'Moves count on the street. Sidewalks, lawns and plazas are for people: nothing scores there.'),
      el('li', null, 'Keep clear of people. Touch someone and the chain is gone, and flow is off for a while.')),
  );
  host.append(page);
}
