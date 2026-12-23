// The Cable car page of the Career panel (order 65): how to work the grip, the best score and medal by leg, the runs
// done, the stops served and the last few runs; and a waypoint to either turntable, where a full run starts.
import { el, money, count, TONES } from '../loops/ui.js';
import { LEGS } from './goals.mjs';
import { PRODUCT, controlsText } from './text.mjs';

const MEDAL = { gold: 'Gold', silver: 'Silver', bronze: 'Bronze' };
const MEDAL_TONE = { gold: TONES.gold, silver: '#d8dee6', bronze: '#d99a62' };
const minutes = (s) => (s >= 60 ? Math.floor(s / 60) + ' min ' + String(Math.round(s % 60)).padStart(2, '0') + ' s' : Math.round(s) + ' s');

/**
 * record: record.mjs createRecord(); tables(): [{ id, name, go() }] (go() true when the waypoint was set), or [];
 * live(): a short line about the run in progress, or null.
 */
export function createPage({ record, tables = () => [], live = () => null }) {
  let told = null;
  function badge() {
    const best = ['outbound', 'inbound'].map((l) => record.best(l)).filter(Boolean).sort((a, b) => b.score - a.score)[0];
    if (best) return (best.medal ? MEDAL[best.medal] + ' ' : '') + best.score;
    const t = record.totals();
    return t.runs ? count(t.runs) + (t.runs === 1 ? ' leg' : ' legs') : null;
  }
  function render(host) {
    const draw = () => {
      host.replaceChildren();
      const t = record.totals();
      host.append(el('div', { class: 'lp-h', text: 'Cable car' }));
      host.append(el('p', { class: 'lp-muted', text: 'Hop on a Powell-Hyde cable car and take the grip. Stop where riders wait, ring the bell before every corner, and let go of the cable at the let-go points. ' + PRODUCT + ', the line\'s new "autonomous" AI, will disagree with all of it.' }));
      const now = live();
      if (now) host.append(el('div', { class: 'lp-card', style: { '--t': TONES.gold, margin: '0 0 6px' } }, el('b', { text: 'At the grip now' }), el('div', { class: 'lp-muted', text: now })));
      host.append(el('div', { class: 'lp-h', text: 'Controls' }));
      host.append(el('div', { class: 'lp-row' }, el('span', { text: 'Keys' }), el('b', { text: controlsText(false) })));
      host.append(el('div', { class: 'lp-row' }, el('span', { text: 'Touch' }), el('b', { text: controlsText(true) })));
      host.append(el('div', { class: 'lp-row' }, el('span', { text: 'Get on' }), el('b', { text: 'F, or tap, at a car going slow or on a turntable' })));
      host.append(el('div', { class: 'lp-h', text: 'Best by leg' }));
      for (const id of ['outbound', 'inbound']) {
        const b = record.best(id);
        host.append(el('div', { class: 'lp-row' + (b ? '' : ' lp-muted') }, el('span', { text: LEGS[id].title }),
          b ? el('b', null, b.medal ? el('span', { class: 'lp-pill', style: { '--t': MEDAL_TONE[b.medal], marginRight: '8px' }, text: MEDAL[b.medal] }) : null, String(b.score), b.seconds ? el('span', { class: 'lp-muted', text: ' · ' + minutes(b.seconds) }) : null)
            : el('b', { text: '–' })));
      }
      host.append(el('div', { class: 'lp-h', text: 'Runs' }));
      const rows = [
        ['Legs done', count(t.runs) + (t.runs && t.full !== t.runs ? ' (' + count(t.full) + ' full)' : '')],
        ['Let go early', count(t.early)],
        ['Stops served', count(t.served)],
        ['Riders on and off', count(t.moved)],
        ['Let-gos made', count(t.letgos)],
        ['Bells at the corners', count(t.bells)],
        ['Earned', money(t.earned)],
      ];
      for (const [k, v] of rows) host.append(el('div', { class: 'lp-row' }, el('span', { text: k }), el('b', { text: v })));
      const recent = record.recent();
      if (recent.length) {
        host.append(el('div', { class: 'lp-h', text: 'Last runs' }));
        for (const x of [...recent].reverse()) {
          const what = x.early ? 'Let go early' : !x.scored ? 'Too short to score' : (x.medal ? MEDAL[x.medal] + ' · ' : x.full ? '' : 'Part · ') + x.score;
          const detail = (x.called ? x.served + ' of ' + x.called + ' stops' : '') + (x.cents ? (x.called ? ' · ' : '') + money(x.cents) : '');
          host.append(el('div', { class: 'lp-row' }, el('span', { text: LEGS[x.leg].title }), el('b', { text: what + (detail ? ' · ' + detail : '') })));
        }
      }
      const spots = tables();
      if (spots.length) {
        host.append(el('div', { class: 'lp-h', text: 'Find a cable car' }));
        host.append(el('p', { class: 'lp-muted', text: 'A run from a turntable scores the whole leg and can win a medal. One picked up on the way scores the rest of its leg.' }));
        const acts = el('div', { style: { display: 'flex', flexWrap: 'wrap', gap: '8px' } });
        for (const sp of spots) {
          acts.append(el('button', { class: 'lp-btn', type: 'button', text: told?.id === sp.id ? told.text : 'Set waypoint · ' + sp.name, data: { key: 'grip-way-' + sp.id }, on: { click: () => {
            let ok = false;
            try { ok = Boolean(sp.go()); } catch { ok = false; }
            told = { id: sp.id, text: ok ? 'Waypoint set · ' + sp.name : 'No way there right now' };
            draw();
          } } }));
        }
        host.append(acts);
      }
    };
    draw();
    return () => { told = null; };
  }
  return { badge, render };
}
