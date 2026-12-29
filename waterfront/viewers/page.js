// The Viewers page of the Career panel (waterfront/viewers): each lookout with its best score, how many landmarks were
// learned there (named right and seen, or caught and told right) and a waypoint; how a coin viewer works is folded.
// Built from the blocks in loops/ui.js, drawn each time it is shown.
import { el, howItWorks, item, money, rowIf, TONES, wayBtn } from '../loops/ui.js';
import { nameOf } from '../key-names.mjs';
import { GUIDE } from './rules.mjs';

/**
 * The page. src: { viewers (places.mjs VIEWERS), marks(viewer) ([landmark]), record (record.mjs), touch(),
 * go(id) (set the waypoint to a viewer: true when set) }. Returns { badge(), render(host) }.
 */
export function createPage(src) {
  function card(v) {
    const s = src.record.viewer(v.id), marks = src.marks(v), known = new Set(s.learned);
    const learned = marks.filter((m) => known.has(m.id)).length;
    return item(v.place, { small: s.paid ? 'best ' + s.best : null, line: learned ? learned + ' of ' + marks.length + ' landmarks' : null, tone: TONES.mint, done: s.paid > 0, action: wayBtn(() => src.go(v.id), { where: v.place }) });
  }
  function render(host) {
    const t = src.record.totals(), touch = src.touch(), key = nameOf('Y', 'X'), wrong = nameOf('Y', 'A');
    host.append(el('div', null,
      t.paid ? null : el('p', { class: 'lp-say', text: 'An AI guide names what you see. Catch it when it is wrong.' }),
      el('div', { style: t.paid ? 'margin-bottom:14px' : '' }, rowIf('Landmarks learned', t.learned), rowIf('Wrong names caught', t.caught), rowIf('Missed', t.missed), rowIf('Paid', money(t.cents))),
      el('div', { class: 'lp-list' }, src.viewers.map(card)),
      howItWorks([
        'Walk up to the binoculars at a lookout and ' + (key ? 'press ' + key : 'tap Look') + '. 25¢ buys a minute.',
        'Look around' + (touch ? '' : ' (A and D, or drag; C for eye level)') + ': ' + GUIDE + ' names what is in the middle, and one name in 4 is wrong.',
        (wrong ? 'Press ' + wrong : 'Tap Wrong!') + ' within 5 s of a wrong name. Flag a right one and it costs you.',
      ])));
  }
  return {
    badge: () => { const t = src.record.totals(); return t.places ? t.places + ' of ' + src.viewers.length : null; },
    render,
  };
}
