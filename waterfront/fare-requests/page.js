// The Requests page of the Career panel: how many of each kind of request were asked and met, and the tips.
import { el, money, count } from '../loops/ui.js';
import { KINDS, KIND_IDS } from './rules.mjs';

/** `totals()`: record.mjs totals(). */
export function createPage({ totals }) {
  return {
    badge() {
      const t = totals();
      return t.asked ? count(t.met) + ' of ' + count(t.asked) : null;
    },
    render(host) {
      const t = totals();
      host.append(el('div', { class: 'lp-h', text: 'Riders\' requests' }));
      if (!t.asked) {
        host.append(el('p', { class: 'lp-muted', text: 'About one rider in two asks for something on the way: the scenic way, a smooth ride, to be there early. Meet it for a tip.' }));
        return;
      }
      host.append(el('div', { class: 'lp-row' }, el('span', { text: 'Met' }), el('b', { text: count(t.met) + ' of ' + count(t.asked) })));
      host.append(el('div', { class: 'lp-row' }, el('span', { text: 'Tips' }), el('b', { text: money(t.tips) })));
      host.append(el('div', { class: 'lp-h', text: 'By kind' }));
      for (const id of KIND_IDS) {
        const k = t.kinds[id];
        host.append(el('div', { class: 'lp-row' + (k.asked ? '' : ' lp-muted') }, el('span', { text: KINDS[id].glyph + '  ' + KINDS[id].title }), el('b', { text: k.asked ? count(k.met) + ' of ' + count(k.asked) : '–' })));
      }
    },
  };
}
