// The Cable car page of the Career panel (order 65): the run in progress, a waypoint to either turntable (where a full
// run starts), the best score and medal by leg and the counts; the last runs and how to work the grip are folded.
import { el, fold, howItWorks, item, money, count, row, rowIf, wayBtn, TONES } from '../loops/ui.js';
import { LEGS } from './goals.mjs';
import { PRODUCT, controlsText } from './text.mjs';

const MEDAL = { gold: 'Gold', silver: 'Silver', bronze: 'Bronze' };
const MEDAL_TONE = { gold: TONES.gold, silver: '#d8dee6', bronze: '#d99a62' };
const minutes = (s) => (s >= 60 ? Math.floor(s / 60) + ' min ' + String(Math.round(s % 60)).padStart(2, '0') + ' s' : Math.round(s) + ' s');

/**
 * record: record.mjs createRecord(); tables(): [{ id, name, go() }] (go() true when the waypoint was set), or [];
 * live(): a short line about the run in progress, or null; touch(): a touch screen.
 */
export function createPage({ record, tables = () => [], live = () => null, touch = () => false }) {
  function badge() {
    const best = ['outbound', 'inbound'].map((l) => record.best(l)).filter(Boolean).sort((a, b) => b.score - a.score)[0];
    if (best) return (best.medal ? MEDAL[best.medal] + ' ' : '') + best.score;
    const t = record.totals();
    return t.runs ? count(t.runs) + (t.runs === 1 ? ' leg' : ' legs') : null;
  }
  const bestRow = (id) => {
    const b = record.best(id);
    return b ? el('div', { class: 'lp-row' }, el('span', { text: LEGS[id].title }),
      el('b', null, b.medal ? el('span', { class: 'lp-pill', style: { '--t': MEDAL_TONE[b.medal], marginRight: '8px' }, text: MEDAL[b.medal] }) : null, String(b.score), b.seconds ? el('span', { class: 'lp-muted', text: ' · ' + minutes(b.seconds) }) : null)) : null;
  };
  const lastRow = (x) => row(LEGS[x.leg].title, x.early ? 'Let go early' : !x.scored ? 'Too short to score' : (x.medal ? MEDAL[x.medal] + ' · ' : x.full ? '' : 'Part · ') + x.score + (x.cents ? ' · ' + money(x.cents) : ''));
  function render(host) {
    const t = record.totals(), now = live(), recent = record.recent();
    host.append(el('div', null,
      now ? el('div', { class: 'lp-card', style: { margin: '0 0 12px' } }, el('b', { text: 'At the grip now' }), el('div', { class: 'lp-muted', text: now }))
        : t.runs ? null : el('p', { class: 'lp-say', text: 'Hop on a Powell-Hyde cable car and take the grip.' }),
      el('div', { class: 'lp-list' }, tables().map((sp) => item(sp.name, { action: wayBtn(sp.go, { where: sp.name }) }))),
      bestRow('outbound'), bestRow('inbound'),
      rowIf('Legs done', t.runs), rowIf('Stops served', t.served), rowIf('Riders on and off', t.moved), rowIf('Let-gos made', t.letgos), rowIf('Bells at the corners', t.bells), rowIf('Paid', money(t.earned)),
      recent.length ? fold('Last runs', [...recent].reverse().map(lastRow)) : null,
      howItWorks([
        'Get on at a car going slow, or on a turntable (' + (touch() ? 'tap' : 'F') + '). A run from a turntable can win a medal.',
        controlsText(touch()) + '.',
        'Stop where riders wait, ring the bell before every corner, and let go of the cable at the let-go points. ' + PRODUCT + ', the line\'s AI, will disagree.',
      ])));
  }
  return { badge, render };
}
