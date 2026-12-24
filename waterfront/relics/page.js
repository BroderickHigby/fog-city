// The Relics page of the Career panel: the count, where the nearest one is, the ones found, and the five sets, each folded
// with the hints to the ones not found. A found relic shows its name, its museum label (the line is the reward, so it gets
// the room) and where it was found; one not yet found shows a question mark, its hint and its district. Built with the
// panel blocks of loops/ui.js so it looks like the other pages.
import { addStyle, count, el, fold, money, TONES } from '../loops/ui.js';
import { BEAM_M, PAY, compass, rough } from './rules.mjs';

const CSS = `
.relic-page{--rp-light:#fff0c9}
.relic-page .rp-top{display:flex;align-items:flex-end;gap:14px;flex-wrap:wrap;margin-bottom:6px}
.relic-page .rp-top .lp-muted{padding-bottom:3px}
.relic-page .rp-next{margin:10px 0 2px;padding:8px 12px;border-left:3px solid var(--rp-light);border-radius:8px;background:rgba(255,240,201,.07);line-height:1.4}
.relic-page .rp-next b{font-weight:700}
.relic-page .rp-sets{margin-top:14px}
.relic-page .lp-grid{grid-template-columns:repeat(auto-fill,minmax(250px,1fr))}
.relic-page .lp-card{display:flex;flex-direction:column;gap:5px;border-top:3px solid var(--t,#f7c774)}
.relic-page .lp-card b{font:700 15px/1.25 system-ui,sans-serif}
.relic-page .rp-line{margin:0;color:#e6ece9;font-size:13.5px;line-height:1.45}
.relic-page .rp-where{margin-top:auto;padding-top:3px;color:#a9b8b4;font-size:11.5px;letter-spacing:.02em}
.relic-page .lp-card.rp-hidden{border-top:1px dashed rgba(255,255,255,.18);background:rgba(255,255,255,.03)}
.relic-page .rp-q{display:flex;gap:9px;align-items:flex-start}
.relic-page .rp-q i{flex:none;width:24px;height:24px;border-radius:50%;border:1px solid rgba(255,255,255,.28);color:#a9b8b4;font:800 13px/22px system-ui,sans-serif;font-style:normal;text-align:center}
.relic-page .rp-q span{color:#c9d3cf;font-size:13.5px;line-height:1.45}
@media (max-width:520px){.relic-page .lp-grid{grid-template-columns:1fr}}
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
  const rows = sets.map((s) => {
    const mine = relics.filter((r) => r.set === s.id);
    return { s, mine, n: mine.filter((r) => has(r.id)).length };
  });
  const found = rows.reduce((sum, r) => sum + r.n, 0), setsDone = rows.filter((r) => r.n && r.n === r.mine.length).length;
  const earned = found * PAY.relic + sets.filter((s) => bonusPaid(s.id)).length * PAY.set + (bonusPaid('all') ? PAY.all : 0);

  const card = (r, tone) => {
    if (!has(r.id)) {
      return el('div', { class: 'lp-card rp-hidden', data: { relic: r.id } },
        el('div', { class: 'rp-q' }, el('i', { text: '?', attrs: { 'aria-hidden': 'true' } }), el('span', { text: r.hint })),
        el('span', { class: 'rp-where', text: r.district }));
    }
    const when = day(at(r.id));
    return el('div', { class: 'lp-card', style: { '--t': tone }, data: { relic: r.id } },
      el('b', { text: r.name }),
      el('p', { class: 'rp-line', text: r.line }),
      el('span', { class: 'rp-where', text: r.district + (when ? ' · found ' + when : '') }));
  };
  // (the found ones first: they are what a player opens a set for)
  const set = ({ s, mine, n }) => fold(s.name + ' · ' + s.years, el('div', { class: 'lp-grid' }, [...mine].sort((a, b) => has(b.id) - has(a.id)).map((r) => card(r, TONES[s.tone] ?? TONES.gold))),
    { end: n + ' of ' + mine.length, data: { set: s.id } });

  // Where to go next: the district of the nearest one not found and the way to it, never closer than that (from
  // there on the light shows).
  const p = where();
  let best = null, bestD = Infinity;
  if (p) for (const r of relics) { if (has(r.id)) continue; const d = Math.hypot(r.x - p.x, r.z - p.z); if (d < bestD) { bestD = d; best = r; } }
  const near = !best ? null : bestD < BEAM_M ? el('p', { class: 'rp-next', text: 'One is very near you now: look for the light.' })
    : el('p', { class: 'rp-next' }, 'The nearest is in ', el('b', { text: best.district }), ', about ' + rough(bestD) + ' to the ' + compass(p.x, p.z, best.x, best.z) + '.');

  host.replaceChildren(el('div', { class: 'relic-page' },
    el('div', { class: 'rp-top' },
      el('span', { class: 'lp-big', text: count(found) + ' of ' + count(relics.length) }),
      found ? el('span', { class: 'lp-muted', text: (setsDone ? setsDone + ' of ' + sets.length + ' sets · ' : '') + money(earned) + ' earned' }) : null),
    found ? null : el('p', { class: 'lp-say', text: 'Look for a soft white light down a side street.' }),
    near,
    el('div', { class: 'rp-sets' }, rows.map(set))));
  return host;
}
