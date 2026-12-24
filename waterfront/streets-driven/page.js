// The "Streets" page of the Career panel (waterfront/streets-driven): the city's percent as the big number, the
// counts, the streets that are close to done near the player, and every district the player has driven in with its bar
// (the others folded). Built from the panel blocks of loops/ui.js (.lp-*) so it looks like the other pages; its own
// classes begin with sd-. Text only (textContent), every control is a real button, nothing here runs while the player
// drives.
import { count, el, fold, money, rowIf, wayBtn } from '../loops/ui.js';
import { CITY_STEPS, DISTRICT_STEPS, awayText, cityPay, cityPercentText, districtPay, miles, milesOf, nextStep, percentText } from './rules.mjs';

export const PAGE_CSS = `
.sd-page{display:block}
.sd-top{display:flex;align-items:flex-end;gap:14px;flex-wrap:wrap;margin-bottom:10px}
.sd-top .lp-big{color:#f7c774}
.sd-top-text{display:flex;flex-direction:column;gap:2px;padding-bottom:2px}
.sd-top-text b{font:700 16px/1.2 system-ui,sans-serif}
.sd-citybar{height:10px;border-radius:5px}
.sd-citybar>i{border-radius:5px}
.sd-page .lp-bar>i.some{min-width:4px}
.sd-next{margin:8px 0 12px;font-size:13px}
.sd-close{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:8px}
.sd-street{display:flex;align-items:center;gap:10px;padding:9px 11px}
.sd-street>div{flex:1;min-width:0}
.sd-street b{display:block;font:700 15px/1.25 system-ui,sans-serif;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sd-street span{display:block;font-size:12.5px}
.sd-street .lp-btn{flex:none}
.sd-districts{display:grid;grid-template-columns:repeat(auto-fill,minmax(270px,1fr));gap:4px 22px}
.sd-district{padding:7px 0 8px;border-bottom:1px solid rgba(255,255,255,.07);--t:#f7c774}
.sd-district.done{--t:#96f3d1}
.sd-d-head{display:flex;align-items:baseline;gap:8px;margin-bottom:5px}
.sd-d-head b{font:600 14.5px/1.25 system-ui,sans-serif;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sd-d-head .lp-pill{flex:none;--t:#62b8ff}
.sd-d-head .sd-pct{margin-left:auto;font:700 14.5px/1.25 system-ui,sans-serif;font-variant-numeric:tabular-nums;color:var(--t)}
.sd-d-foot{display:flex;justify-content:space-between;gap:10px;margin-top:4px;font-size:12px;font-variant-numeric:tabular-nums}
.sd-d-foot span:last-child{text-align:right}
@media (max-width:460px){.sd-top .lp-big{font-size:30px}.sd-street{padding:8px 9px;gap:8px}.sd-street .lp-btn{padding:8px 9px}}
`;

// (nothing before the first tenth of a mile: "0.0 of 30.1 mi" says no more than the 0% beside it)
const milesText = (part, whole) => (miles(part) === miles(0) ? '' : milesOf(part, whole));

const bar = (percent, extra = '') => el('div', { class: 'lp-bar ' + extra }, el('i', { class: percent > 0 ? 'some' : '', style: { width: Math.min(100, percent).toFixed(2) + '%' } }));

/**
 * Fill `host` with the page. o: { stats (index.js stats()), here (the id of the district the player is in, or null),
 * close (tally.closeToDone()), waypoint(x, z) -> true when set, or null when the game has no waypoint (then the rows
 * have no button) }.
 */
export function renderStreetsPage(host, { stats, here = null, close = [], waypoint = null }) {
  if (!stats.ready) {
    host.replaceChildren(el('p', { class: 'lp-say', text: 'Reading the streets. Open this page again in a moment.' }));
    return;
  }
  const { city, streets, districts } = stats, next = nextStep(CITY_STEPS, city.percent);
  const street = (s) => el('div', { class: 'lp-card sd-street', data: { street: s.name } },
    el('div', null, el('b', { text: s.name, title: s.name }), el('span', { class: 'lp-muted', text: (s.left === 1 ? '1 block left' : s.left + ' blocks left') + ' · ' + awayText(s.away) + ' away' })),
    waypoint ? wayBtn(() => waypoint(s.x, s.z), { text: 'Go', where: s.name }) : null);
  const district = (d) => {
    const step = nextStep(DISTRICT_STEPS, d.percent);
    return el('div', { class: 'sd-district' + (d.done ? ' done' : ''), data: { district: d.id } },
      el('div', { class: 'sd-d-head' }, el('b', { text: d.name, title: d.name }), d.id === here ? el('span', { class: 'lp-pill', text: 'You are here' }) : null, el('span', { class: 'sd-pct', text: percentText(d.percent) })),
      bar(d.percent),
      el('div', { class: 'lp-muted sd-d-foot' }, el('span', { text: milesText(d.driven, d.metres) }), el('span', { text: d.done ? 'Every block driven' : step + '% pays ' + money(districtPay(d.metres, step)) })));
  };
  // (the district the player is in first, then by percent, then by name)
  const list = [...districts.list].sort((a, b) => (b.id === here) - (a.id === here) || b.percent - a.percent || (a.name < b.name ? -1 : 1));
  const seen = list.filter((d) => d.id === here || d.drivenBlocks), rest = list.filter((d) => !seen.includes(d));
  host.replaceChildren(el('div', { class: 'sd-page' },
    el('div', { class: 'sd-top' },
      el('div', { class: 'lp-big', text: cityPercentText(city.percent) }),
      el('div', { class: 'sd-top-text' }, el('b', { text: 'of San Francisco driven' }), milesText(city.driven, city.metres) ? el('span', { class: 'lp-muted', text: milesText(city.driven, city.metres) }) : null)),
    bar(city.percent, 'sd-citybar'),
    el('p', { class: 'lp-muted sd-next', text: next ? next + '% pays ' + money(cityPay(next)) : 'Every street in the city is driven.' }),
    rowIf('Blocks driven', count(city.drivenBlocks) + ' of ' + count(city.blocks)),
    rowIf('Streets completed', count(streets.done) + ' of ' + count(streets.total)),
    rowIf('Districts completed', count(districts.done) + ' of ' + count(districts.total)),
    close.length ? el('div', { class: 'lp-h', text: 'Close to done' }) : null,
    close.length ? el('div', { class: 'sd-close' }, close.map(street)) : null,
    seen.length ? el('div', { class: 'lp-h', text: 'Districts' }) : null,
    seen.length ? el('div', { class: 'sd-districts' }, seen.map(district)) : null,
    rest.length ? fold(rest.length + (seen.length ? ' more' : ' districts'), el('div', { class: 'sd-districts' }, rest.map(district))) : null));
}
