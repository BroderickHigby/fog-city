// The Mixer page of the Career panel (waterfront/mixer, order 76): what it is and the way there, the best times and the
// counts; how the room sees you is folded. Built from the blocks in loops/ui.js, drawn each time it is shown.
import { el, howItWorks, item, money, row, rowIf, wayBtn } from '../loops/ui.js';
import { CORNERS_MAX, PAY_LEAST, PAY_MOST, SIGHT, clockText } from './rules.mjs';
import { distanceText } from '../units.mjs';
import { nameOf } from '../key-names.mjs';
import { PLACE } from './place.mjs';

/**
 * The page. src: { record (record.mjs), go() (set the waypoint to where to park: true when set) }.
 * Returns { badge(), render(host) }.
 */
export function createPage(src) {
  function render(host) {
    const t = src.record.totals(), key = nameOf('Y', 'X');
    host.append(el('div', null,
      el('p', { class: 'lp-say', text: 'Slip out of an investor party. Do not get cornered.' }),
      item(PLACE.name, { line: PLACE.area, action: wayBtn(src.go, { where: PLACE.name }) }),
      t.best === null ? null : row('Best time', clockText(t.best)),
      t.bestUnseen === null ? null : row('Best time unseen', clockText(t.bestUnseen)),
      rowIf('Got out', t.escapes), rowIf('Never cornered', t.clean), rowIf('Never seen', t.unseen), rowIf('Quick syncs', t.caught), rowIf('Late for the call', t.late), rowIf('Paid', money(t.cents)),
      howItWorks([
        'Park on ' + PLACE.street + ', walk in to the bar and ' + (key ? 'press ' + key : 'tap Start') + '. Pays ' + money(PAY_LEAST) + ' to ' + money(PAY_MOST) + '.',
        'Guests see ' + distanceText(SIGHT.fog) + ' in fog and ' + distanceText(SIGHT.clear) + ' when it is clear. Tents, hedges and the coffee cart hide you.',
        'Running gets you seen, and gets you away. ' + 'Cornered ' + CORNERS_MAX + ' times, you stay.',
      ])));
  }
  return {
    badge: () => { const t = src.record.totals(); return t.best === null ? null : clockText(t.best); },
    render,
  };
}
