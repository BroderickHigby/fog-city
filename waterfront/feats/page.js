// The Feats page of the Career panel: the count, then the seven groups, each with a bar and its feats as cards. A feat
// done shows what was done, the day and its XP; one not done shows how to try it, and its progress when it counts
// toward a number ("4 of 8 hilltops"). Built with the panel blocks of loops/ui.js so it looks like the other pages.
// Nothing here can be clicked.
import { addStyle, count, el, TONES } from '../loops/ui.js';
import { progressOf } from './judge.mjs';
import { HILLTOPS } from './places.mjs';

const CSS = `
.feat-page .fp-top{display:flex;align-items:flex-end;gap:14px;flex-wrap:wrap;margin-bottom:6px}
.feat-page .fp-top .lp-muted{padding-bottom:3px}
.feat-page .fp-intro{margin:8px 0 4px;max-width:62ch;line-height:1.45}
.feat-page .fp-group{margin-top:22px}
.feat-page .fp-head{display:flex;align-items:baseline;gap:10px;margin-bottom:7px}
.feat-page .fp-head b{font:700 17px/1.2 system-ui,sans-serif}
.feat-page .fp-head .fp-of{margin-left:auto;font-variant-numeric:tabular-nums;font-weight:700}
.feat-page .fp-group>.lp-bar{margin-bottom:11px}
.feat-page .lp-grid{grid-template-columns:repeat(auto-fill,minmax(220px,1fr))}
.feat-page .lp-card{display:flex;flex-direction:column;gap:5px}
.feat-page .lp-card.done{border-top:3px solid var(--t,#f7c774)}
.feat-page .fp-name{display:flex;align-items:baseline;gap:8px}
.feat-page .fp-name b{flex:1;font:700 15px/1.25 system-ui,sans-serif}
.feat-page .fp-xp{flex:none;color:#a9b8b4;font:700 11.5px/1.3 system-ui,sans-serif;font-variant-numeric:tabular-nums}
.feat-page .done .fp-xp{color:var(--t,#f7c774)}
.feat-page .fp-line{margin:0;color:#e6ece9;font-size:13.5px;line-height:1.45}
.feat-page .fp-hint{margin:0;color:#c9d3cf;font-size:13.5px;line-height:1.45}
.feat-page .lp-card:not(.done){border-top:1px dashed rgba(255,255,255,.18);background:rgba(255,255,255,.03)}
.feat-page .lp-card:not(.done) .fp-name b{color:#dfe6e2}
.feat-page .fp-when{margin-top:auto;padding-top:3px;color:#a9b8b4;font-size:11.5px;letter-spacing:.02em}
.feat-page .fp-prog{margin-top:auto;padding-top:4px;display:flex;flex-direction:column;gap:4px}
.feat-page .fp-prog span{color:#a9b8b4;font-size:11.5px;font-variant-numeric:tabular-nums}
.feat-page .fp-left{color:#a9b8b4;font-size:12px;line-height:1.4}
@media (max-width:520px){.feat-page .lp-grid{grid-template-columns:1fr}}
`;

const day = (ms) => {
  if (!(ms > 1)) return '';
  try { return new Date(ms).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }); } catch { return ''; }
};

/**
 * Fill `host` with the page. `book` = { feats, groups, rec (the record's data), totals, at(id) (ms or 0) }.
 * Returns the host.
 */
export function renderFeats(host, { feats, groups, rec, totals, at }) {
  addStyle('feat-page-css', CSS);
  host.replaceChildren();
  const isDone = (f) => Boolean(rec.done[f.id]);
  const done = feats.filter(isDone);
  const xp = done.reduce((s, f) => s + f.xp, 0);
  const page = el('div', { class: 'feat-page' });
  page.append(
    el('div', { class: 'lp-h', text: 'Feats of driving' }),
    el('div', { class: 'fp-top' },
      el('span', { class: 'lp-big', text: count(done.length) + ' of ' + count(feats.length) }),
      el('span', { class: 'lp-muted', text: 'done' + (xp ? ' · ' + count(xp) + ' XP earned' : '') })),
    el('p', { class: 'lp-muted fp-intro', text: done.length
      ? 'Each feat counts once and pays its XP in your career. Places count when you drive there yourself.'
      : 'Things to do once and tell about: big air, the steepest blocks, whole streets in one go, the city at night and in the fog. Each pays XP in your career, once.' }),
  );
  for (const g of groups) {
    const mine = feats.filter((f) => f.group === g.id);
    const n = mine.filter(isDone).length;
    const tone = TONES[g.tone] ?? TONES.gold;
    const grid = el('div', { class: 'lp-grid' });
    for (const f of mine) grid.append(card(f, tone, isDone(f), rec, totals, at));
    page.append(el('section', { class: 'fp-group', data: { group: g.id }, attrs: { 'aria-label': g.title + ', ' + n + ' of ' + mine.length } },
      el('div', { class: 'fp-head' }, el('b', { text: g.title }), el('span', { class: 'fp-of', text: n + ' of ' + mine.length })),
      el('div', { class: 'lp-bar', style: { '--t': tone } }, el('i', { style: { width: Math.round((n / mine.length) * 100) + '%' } })),
      grid));
  }
  host.append(page);
  return host;
}

function card(f, tone, done, rec, totals, at) {
  const head = el('div', { class: 'fp-name' }, el('b', { text: f.name }), el('span', { class: 'fp-xp', text: f.xp + ' XP' }));
  if (done) {
    const when = day(at(f.id));
    return el('div', { class: 'lp-card done', style: { '--t': tone }, data: { feat: f.id } },
      head, el('p', { class: 'fp-line', text: f.how }), el('span', { class: 'fp-when', text: when ? 'Done ' + when : 'Done' }));
  }
  const node = el('div', { class: 'lp-card', style: { '--t': tone }, data: { feat: f.id } }, head, el('p', { class: 'fp-hint', text: f.hint }));
  const p = progressOf(f.id, rec, totals);
  if (p && p[1] > 0) {
    const [have, need] = p;
    node.append(el('div', { class: 'fp-prog' },
      el('div', { class: 'lp-bar', style: { '--t': tone } }, el('i', { style: { width: Math.round((have / need) * 100) + '%' } })),
      el('span', { text: count(have) + ' of ' + count(need) + ' ' + (f.unit ?? '') })));
  }
  // (the hilltops: which are left)
  if (f.id === 'hills-8' || f.id === 'hills-4') {
    const left = HILLTOPS.filter((h) => !rec.hills[h.id]);
    if (left.length && left.length < HILLTOPS.length) node.append(el('span', { class: 'fp-left', text: 'Still to climb: ' + left.map((h) => h.name).join(', ') }));
  }
  return node;
}
