// The Requests page of the Career panel: how many of each kind of request were met of those asked, and the tips.
import { el, money, count, row, rowIf } from '../loops/ui.js';
import { KINDS, KIND_IDS } from './rules.mjs';

const of = (k) => count(k.met) + ' of ' + count(k.asked);

/** `totals()`: record.mjs totals(). */
export function createPage({ totals }) {
  return {
    badge() {
      const t = totals();
      return t.asked ? of(t) : null;
    },
    render(host) {
      const t = totals();
      if (!t.asked) { host.append(el('p', { class: 'lp-say', text: 'Some riders ask for something on the way. Do it for a tip.' })); return; }
      host.append(el('div', null, row('Met', of(t)), rowIf('Tips', money(t.tips)), el('div', { class: 'lp-h', text: 'By kind' }),
        KIND_IDS.filter((id) => t.kinds[id].asked).map((id) => row(KINDS[id].glyph + '  ' + KINDS[id].title, of(t.kinds[id])))));
    },
  };
}
