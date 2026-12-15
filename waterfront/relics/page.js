// The Relics page of the Career panel: the count, the five sets with a bar each, and the fifty as cards.
// A found relic shows its name, its museum label (the line is the reward, so it gets the room) and where it
// was found; one not yet found shows a question mark, its hint and its district. Built with the panel blocks
// of loops/ui.js so it looks like the other pages. Nothing here can be clicked.
import { addStyle, count, el, money, TONES } from '../loops/ui.js';
import { PAY, RADAR_M, compass, rough } from './rules.mjs';

const CSS = `
.relic-page{--rp-light:#fff0c9}
.relic-page .rp-top{display:flex;align-items:flex-end;gap:14px;flex-wrap:wrap;margin-bottom:6px}
.relic-page .rp-top .lp-muted{padding-bottom:3px}
.relic-page .rp-intro{margin:8px 0 4px;max-width:62ch;line-height:1.45}
.relic-page .rp-next{margin:10px 0 2px;padding:8px 12px;border-left:3px solid var(--rp-light);border-radius:8px;background:rgba(255,240,201,.07);line-height:1.4}
.relic-page .rp-next b{font-weight:700}
.relic-page .rp-set{margin-top:22px}
.relic-page .rp-set-head{display:flex;align-items:baseline;gap:10px;margin-bottom:7px}
.relic-page .rp-set-head b{font:700 17px/1.2 system-ui,sans-serif}
.relic-page .rp-set-head .lp-muted{font-size:13px}
.relic-page .rp-set-head .rp-of{margin-left:auto;font-variant-numeric:tabular-nums;font-weight:700}
.relic-page .rp-set .lp-bar{margin-bottom:11px}
.relic-page .lp-grid{grid-template-columns:repeat(auto-fill,minmax(250px,1fr))}
.relic-page .lp-card{display:flex;flex-direction:column;gap:5px;border-top:3px solid var(--t,#f7c774)}
.relic-page .lp-card b{font:700 15px/1.25 system-ui,sans-serif}
.relic-page .rp-line{margin:0;color:#e6ece9;font-size:13.5px;line-height:1.45}
.relic-page .rp-where{margin-top:auto;padding-top:3px;color:#a9b8b4;font-size:11.5px;letter-spacing:.02em}
.relic-page .lp-card.rp-hidden{border-top:1px dashed rgba(255,255,255,.18);background:rgba(255,255,255,.03)}
.relic-page .rp-q{display:flex;gap:9px;align-items:flex-start}
.relic-page .rp-q i{flex:none;width:24px;height:24px;border-radius:50%;border:1px solid rgba(255,255,255,.28);color:#a9b8b4;font:800 13px/22px system-ui,sans-serif;font-style:normal;text-align:center}
.relic-page .rp-q span{color:#c9d3cf;font-size:13.5px;line-height:1.45}
@media (max-width:520px){.relic-page .lp-grid{grid-template-columns:1fr}.relic-page .rp-set-head{flex-wrap:wrap}}
`;

const day = (ms) => {
  if (!(ms > 0)) return '';
  try { return new Date(ms).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }); } catch { return ''; }
};

/**
 * Fill `host` with the page. `book` = { relics, sets, has(id), at(id) (ms or 0), bonusPaid(key),
 * where() (the player's { x, z } or null) }. Returns the host.
 */
export function renderCollection(host, { relics, sets, has, at, bonusPaid, where = () => null }) {
  addStyle('relic-page-css', CSS);
  host.replaceChildren();
  let found = 0, setsDone = 0;
  const rows = sets.map((s) => {
    const mine = relics.filter((r) => r.set === s.id);
    const n = mine.filter((r) => has(r.id)).length;
    found += n;
    if (n === mine.length && mine.length) setsDone++;
    return { s, mine, n };
  });
  let earned = found * PAY.relic;
  for (const s of sets) if (bonusPaid(s.id)) earned += PAY.set;
  if (bonusPaid('all')) earned += PAY.all;

  const page = el('div', { class: 'relic-page' });
  page.append(
    el('div', { class: 'lp-h', text: 'Relics of the tech booms' }),
    el('div', { class: 'rp-top' },
      el('span', { class: 'lp-big', text: count(found) + ' of ' + count(relics.length) }),
      el('span', { class: 'lp-muted', text: 'found · ' + setsDone + ' of ' + sets.length + ' sets complete' + (earned ? ' · ' + money(earned) + ' earned' : '') })),
    el('p', { class: 'lp-muted rp-intro', text: found
      ? 'Each one pays ' + money(PAY.relic) + ', a full set ' + money(PAY.set) + ' more. Look for a soft white light down a side street; the relic radar warms as you close in.'
      : 'Fifty relics of the tech booms are hidden all over the city: on hilltops, at dead ends, at the ends of piers. Look for a soft white light down a side street; the relic radar warms as you close in. Each one pays ' + money(PAY.relic) + ', a full set ' + money(PAY.set) + ' more.' }),
  );
  // Where to go next: the district of the nearest one not found and the way to it, never closer than that (the
  // last hundred metres are the radar's).
  const p = where();
  if (p && found < relics.length) {
    let best = null, bestD = Infinity;
    for (const r of relics) { if (has(r.id)) continue; const d = Math.hypot(r.x - p.x, r.z - p.z); if (d < bestD) { bestD = d; best = r; } }
    page.append(el('p', { class: 'rp-next' }, bestD < RADAR_M
      ? el('span', { text: 'One is very near you now: look for the light.' })
      : el('span', null, 'The nearest one not found yet is in ', el('b', { text: best.district }), ', about ' + rough(bestD) + ' to the ' + compass(p.x, p.z, best.x, best.z) + '.')));
  }
  for (const { s, mine, n } of rows) {
    const tone = TONES[s.tone] ?? TONES.gold;
    const done = n === mine.length;
    const grid = el('div', { class: 'lp-grid' });
    for (const r of mine) {
      if (has(r.id)) {
        const when = day(at(r.id));
        grid.append(el('div', { class: 'lp-card', style: { '--t': tone }, data: { relic: r.id } },
          el('b', { text: r.name }),
          el('p', { class: 'rp-line', text: r.line }),
          el('span', { class: 'rp-where', text: r.district + (when ? ' · found ' + when : '') })));
      } else {
        grid.append(el('div', { class: 'lp-card rp-hidden', data: { relic: r.id } },
          el('div', { class: 'rp-q' }, el('i', { text: '?', attrs: { 'aria-hidden': 'true' } }), el('span', { text: r.hint })),
          el('span', { class: 'rp-where', text: r.district })));
      }
    }
    page.append(el('section', { class: 'rp-set', data: { set: s.id }, attrs: { 'aria-label': s.name + ', ' + n + ' of ' + mine.length } },
      el('div', { class: 'rp-set-head' },
        el('b', { text: s.name }),
        el('span', { class: 'lp-muted', text: s.years }),
        el('span', { class: 'rp-of', text: n + ' of ' + mine.length }),
        done ? el('span', { class: 'lp-pill', style: { '--t': tone }, text: 'Set +' + money(PAY.set) }) : null),
      el('div', { class: 'lp-bar', style: { '--t': tone } }, el('i', { style: { width: Math.round((n / mine.length) * 100) + '%' } })),
      grid));
  }
  host.append(page);
  return host;
}
