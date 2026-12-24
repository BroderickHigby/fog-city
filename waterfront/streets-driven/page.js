// The "Streets" page of the Career panel (waterfront/streets-driven): the city's percent as the big number, the
// counts, the streets that are close to done near the player, and every district with its bar. Built from the
// panel blocks of loops/ui.js (.lp-*) so it looks like the other pages; its own classes begin with sd-.
// Text only (textContent), every control is a real button, nothing here runs while the player drives.
import { CITY_STEPS, DISTRICT_STEPS, awayText, cityPay, cityPercentText, districtPay, milesOf, nextStep, percentText } from './rules.mjs';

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
.sd-how{margin:0 0 14px;font-size:13px}
.sd-close{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:8px}
.sd-street{display:flex;align-items:center;gap:10px;padding:9px 11px}
.sd-street>div{flex:1;min-width:0}
.sd-street b{display:block;font:700 15px/1.25 system-ui,sans-serif;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sd-street span{display:block;font-size:12.5px}
.sd-street .lp-btn{flex:none}
.sd-districts{display:grid;grid-template-columns:repeat(auto-fill,minmax(270px,1fr));gap:4px 22px}
.sd-district{padding:7px 0 8px;border-bottom:1px solid rgba(255,255,255,.07);--t:#f7c774}
.sd-district.done{--t:#96f3d1}
.sd-district.none{opacity:.62}
.sd-d-head{display:flex;align-items:baseline;gap:8px;margin-bottom:5px}
.sd-d-head b{font:600 14.5px/1.25 system-ui,sans-serif;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sd-d-head .lp-pill{flex:none;--t:#62b8ff}
.sd-d-head .sd-pct{margin-left:auto;font:700 14.5px/1.25 system-ui,sans-serif;font-variant-numeric:tabular-nums;color:var(--t)}
.sd-d-foot{display:flex;justify-content:space-between;gap:10px;margin-top:4px;font-size:12px;font-variant-numeric:tabular-nums}
.sd-d-foot span:last-child{text-align:right}
@media (max-width:460px){.sd-top .lp-big{font-size:30px}.sd-street{padding:8px 9px;gap:8px}.sd-street .lp-btn{padding:8px 9px}}
`;

const bar = (el, percent, extra = '') => el('div', { class: 'lp-bar ' + extra }, el('i', { class: percent > 0 ? 'some' : '', style: { width: Math.min(100, percent).toFixed(2) + '%' } }));

/**
 * Fill `host` with the page. o: { el, money, count (loops/ui.js), stats (index.js stats()), here (the id of the
 * district the player is in, or null), close (tally.closeToDone()), waypoint(x, z) -> true when set, or null
 * when the game has no waypoint (then the rows have no button) }.
 */
export function renderStreetsPage(host, o) {
  const { el, money, count, stats, here = null, close = [], waypoint = null } = o;
  const page = el('div', { class: 'sd-page' });
  host.replaceChildren(page);
  if (!stats.ready) {
    page.append(el('p', { class: 'lp-muted', text: 'Reading the streets of San Francisco. Open this page again in a moment.' }));
    return;
  }
  const city = stats.city, next = nextStep(CITY_STEPS, city.percent);
  page.append(
    el('div', { class: 'sd-top' },
      el('div', { class: 'lp-big', text: cityPercentText(city.percent) }),
      el('div', { class: 'sd-top-text' }, el('b', { text: 'of San Francisco driven' }), el('span', { class: 'lp-muted', text: milesOf(city.driven, city.metres) + ' of streets' }))),
    bar(el, city.percent, 'sd-citybar'),
    el('p', { class: 'lp-muted sd-next', text: next ? 'Next city milestone: ' + next + '% pays ' + money(cityPay(next)) : 'Every street in the city is driven.' }),
    el('p', { class: 'lp-muted sd-how', text: 'Drive through a block for the first time and it counts. Each district pays at 25, 50, 75 and 100%.' }),
    el('div', { class: 'lp-row' }, el('span', { text: 'Blocks driven' }), el('b', { text: count(city.drivenBlocks) + ' of ' + count(city.blocks) })),
    el('div', { class: 'lp-row' }, el('span', { text: 'Streets completed' }), el('b', { text: count(stats.streets.done) + ' of ' + count(stats.streets.total) })),
    el('div', { class: 'lp-row' }, el('span', { text: 'Streets begun' }), el('b', { text: count(stats.streets.started) })),
    el('div', { class: 'lp-row' }, el('span', { text: 'Districts completed' }), el('b', { text: count(stats.districts.done) + ' of ' + count(stats.districts.total) })),
  );

  page.append(el('div', { class: 'lp-h', text: 'Close to done' }));
  if (!close.length) page.append(el('p', { class: 'lp-muted', text: 'No street you have begun has just a block or two left. Drive most of one and its last blocks show here.' }));
  else {
    page.append(el('div', { class: 'sd-close' }, close.map((s) => {
      const text = el('div', null, el('b', { text: s.name, title: s.name }), el('span', { class: 'lp-muted', text: (s.left === 1 ? '1 block left' : s.left + ' blocks left') + ' · ' + awayText(s.away) + ' away' }));
      const row = el('div', { class: 'lp-card sd-street', data: { street: s.name } }, text);
      if (waypoint) {
        const button = el('button', { class: 'lp-btn', type: 'button', text: 'Set waypoint', attrs: { 'aria-label': 'Set waypoint to ' + s.name } });
        button.addEventListener('click', () => { if (!waypoint(s.x, s.z)) { button.textContent = 'No street found'; button.disabled = true; } });
        row.append(button);
      }
      return row;
    })));
  }

  page.append(el('div', { class: 'lp-h', text: 'Districts' }));
  // (the district the player is in first, then by percent, then by name)
  const list = [...stats.districts.list].sort((a, b) => (b.id === here) - (a.id === here) || b.percent - a.percent || (a.name < b.name ? -1 : 1));
  page.append(el('div', { class: 'sd-districts' }, list.map((d) => {
    const step = nextStep(DISTRICT_STEPS, d.percent);
    return el('div', { class: 'sd-district' + (d.done ? ' done' : '') + (d.drivenBlocks ? '' : ' none'), data: { district: d.id } },
      el('div', { class: 'sd-d-head' }, el('b', { text: d.name, title: d.name }), d.id === here ? el('span', { class: 'lp-pill', text: 'You are here' }) : null, el('span', { class: 'sd-pct', text: percentText(d.percent) })),
      bar(el, d.percent),
      el('div', { class: 'lp-muted sd-d-foot' }, el('span', { text: milesOf(d.driven, d.metres) }), el('span', { text: d.done ? 'Every block driven' : step + '% pays ' + money(districtPay(d.metres, step)) })));
  })));
}
