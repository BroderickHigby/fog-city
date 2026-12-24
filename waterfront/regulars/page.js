// The Regulars page of the Career panel: the six regulars (one who has not joined yet as an outline, with when they
// join), the rides done of four, the endings reached, and below the story so far of the one picked (the lines heard
// and the answers given), with "Ride again" when a story has been told to its end. Built with the blocks of
// loops/ui.js so it looks like the other pages. A card is a button: it picks whose story shows.
import { addStyle, el, money, count, TONES } from '../loops/ui.js';
import { CAST, RIDES, KEYS, lineText, mostOf, regularOf } from './cast.mjs';
import { endedCount } from './rules.mjs';
import { badgeNode } from './card.js';

const CSS = `
.rg-page .lp-grid{grid-template-columns:repeat(auto-fill,minmax(190px,1fr))}
.rg-page .rg-pick{appearance:none;display:flex;flex-direction:column;gap:6px;text-align:left;color:#f8f1df;font:500 13px/1.3 system-ui,-apple-system,"Segoe UI",sans-serif;cursor:pointer;border-top:3px solid var(--t,#f7c774)}
.rg-page .rg-pick:hover,.rg-page .rg-pick:focus-visible{background:rgba(255,255,255,.09)}
.rg-page .rg-pick.on{background:rgba(255,255,255,.1);border-color:var(--t,#f7c774)}
.rg-page .rg-pick[disabled]{cursor:default}
.rg-page .rg-head{display:flex;align-items:center;gap:8px}
.rg-page .rg-head b{flex:1;min-width:0;font:700 15px/1.2 system-ui,sans-serif}
.rg-page .rg-who{color:#a9b8b4;font-size:12px;min-height:2.6em}
.rg-page .rg-ends{display:flex;flex-wrap:wrap;gap:4px}
.rg-page .rg-locked{border-top:1px dashed rgba(255,255,255,.2);background:rgba(255,255,255,.03)}
.rg-page .rg-story{display:flex;flex-direction:column;gap:12px}
.rg-page .rg-ride{border-left:3px solid var(--t,#f7c774);padding:2px 0 2px 12px}
.rg-page .rg-ride h4{margin:0 0 5px;font:700 13px/1.3 system-ui,sans-serif;color:var(--t,#f7c774)}
.rg-page .rg-ride p{margin:0 0 4px;line-height:1.4}
.rg-page .rg-ride .rg-you{color:#f8f1df;font-weight:600}
.rg-page .rg-ride .rg-quiet{color:#a9b8b4;font-style:italic}
.rg-page .rg-ride .rg-them{color:#d9e0dc}
.rg-page .rg-end{margin-top:6px;padding:8px 10px;border-radius:9px;background:rgba(255,255,255,.06)}
.rg-page .rg-acts{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
@media (pointer:coarse){.rg-page .rg-acts .lp-btn{min-height:44px;padding:10px 14px}}
`;

const quote = (s) => '“' + s + '”';

/**
 * `record`: record.mjs createRecord(); `aboard()`: the id of the regular in the cab now, or null; `again(id)`: start a
 * told story over (index.js writes the record).
 */
export function createPage({ record, aboard = () => null, again = () => false }) {
  let picked = null;

  function badge() {
    const t = record.totals();
    return t.rides ? count(t.stories) + ' of ' + count(t.of) : null;
  }

  function cardFor(r, states, ended) {
    const s = states[r.id];
    const joined = r.joins <= ended;
    const tone = TONES[r.tone] ?? TONES.gold;
    if (!joined) {
      const more = r.joins - ended;
      return el('div', { class: 'lp-card rg-locked', data: { regular: r.id } },
        el('div', { class: 'rg-head' }, badgeNode({ out: true }), el('b', { class: 'lp-muted', text: 'A new regular' })),
        el('div', { class: 'rg-who', text: 'Joins when ' + (more === 1 ? (ended ? 'one more story ends' : 'a story ends') : more + ' more stories end') + '.' }));
    }
    const met = s.step > 0 || s.round > 0 || s.endings.length > 0;
    const here = aboard() === r.id;
    const pill = here ? 'In your cab' : s.step >= RIDES ? 'Story told' : met ? 'Ride ' + s.step + ' of ' + RIDES : 'Not met yet';
    const node = el('button', { class: 'lp-card rg-pick' + (picked === r.id ? ' on' : ''), type: 'button', disabled: !met, style: { '--t': tone }, data: { regular: r.id },
      attrs: { 'aria-pressed': String(picked === r.id) }, on: { click: () => { picked = r.id; redraw?.(); } } },
      el('div', { class: 'rg-head' }, badgeNode(r), el('b', { text: r.name }), el('span', { class: 'lp-pill', style: { '--t': tone }, text: pill })),
      el('div', { class: 'rg-who', text: r.who }),
      el('div', { class: 'lp-bar', style: { '--t': tone }, attrs: { role: 'img', 'aria-label': s.step + ' of ' + RIDES + ' rides' } }, el('i', { style: { width: (100 * s.step / RIDES) + '%' } })));
    if (s.endings.length) {
      node.append(el('div', { class: 'rg-ends' }, ...s.endings.map((k) => el('span', { class: 'lp-pill', style: { '--t': tone }, text: '✓ ' + r.rides[RIDES - 1].endings[k].title }))));
    }
    return node;
  }

  function storyOf(r, s) {
    const tone = TONES[r.tone] ?? TONES.gold;
    const out = el('div', { class: 'rg-story', style: { '--t': tone } });
    if (!s.step) {
      out.append(el('p', { class: 'lp-muted', text: s.endings.length ? r.name + '\'s story starts over on the next ride.' : r.name + ' has not ridden with you yet.' }));
      return out;
    }
    for (let k = 1; k <= s.step; k++) {
      const rd = r.rides[k - 1], before = s.answers.slice(0, k - 1), key = s.answers[k - 1], answers = s.answers.slice(0, k);
      const a = rd.answers[KEYS.indexOf(key)];
      const ride = el('div', { class: 'rg-ride' },
        el('h4', { text: 'Ride ' + k + ' · ' + rd.title }),
        el('p', { class: 'rg-them', text: quote(lineText(rd.open, before)) }),
        s.quiet[k - 1]
          ? el('p', { class: 'rg-quiet', text: 'You said nothing. ' + r.name + ' took that as ' + quote(a.text) })
          : el('p', { class: 'rg-you', text: 'You: ' + quote(a.text) }),
        el('p', { class: 'rg-them', text: quote(a.reply) }));
      if (k < RIDES) ride.append(el('p', { class: 'rg-them', text: quote(lineText(rd.outro, answers, key)) }));
      else {
        const end = rd.endings[mostOf(answers)];
        ride.append(el('div', { class: 'rg-end' }, el('span', { class: 'lp-pill', style: { '--t': tone }, text: 'Ending · ' + end.title }), el('p', { class: 'rg-them', style: { marginTop: '6px' }, text: quote(end.line) })));
      }
      out.append(ride);
    }
    if (s.step < RIDES) out.append(el('p', { class: 'lp-muted', text: 'Next ride: ' + r.rides[s.step].title + '. ' + r.name + ' will flag your cab again soon.' }));
    else {
      const other = KEYS.find((k) => !s.endings.includes(k));
      out.append(el('div', { class: 'rg-acts' },
        el('button', { class: 'lp-btn', type: 'button', text: 'Ride again', data: { act: 'again' }, on: { click: () => { if (again(r.id)) redraw?.(); } } }),
        el('span', { class: 'lp-muted', text: other ? 'Another ending is out there.' : 'You have seen both endings.' })));
    }
    return out;
  }

  let redraw = null;
  function render(host) {
    addStyle('regulars-page-css', CSS);
    const states = record.states(), ended = endedCount(states), t = record.totals();
    const met = CAST.filter((r) => states[r.id].step > 0 || states[r.id].round > 0 || states[r.id].endings.length);
    if (!met.some((r) => r.id === picked)) picked = (record.last() && met.some((r) => r.id === record.last()) ? record.last() : met[0]?.id) ?? null;
    const page = el('div', { class: 'rg-page' });
    page.append(el('div', { class: 'lp-h', text: 'Regulars' }));
    page.append(el('p', { class: 'lp-muted', text: 'Some riders come back. Each one has a story of four rides, and your answers change how it ends.' }));
    if (t.rides) {
      page.append(el('div', { class: 'lp-row' }, el('span', { text: 'Stories told' }), el('b', { text: count(t.stories) + ' of ' + count(t.of) })));
      page.append(el('div', { class: 'lp-row' }, el('span', { text: 'Rides with regulars' }), el('b', { text: count(t.rides) })));
      page.append(el('div', { class: 'lp-row' }, el('span', { text: 'Tips from regulars' }), el('b', { text: money(t.tips) })));
    }
    page.append(el('div', { class: 'lp-grid', style: { marginTop: '12px' } }, ...CAST.map((r) => cardFor(r, states, ended))));
    const r = picked && regularOf(picked);
    if (r) {
      page.append(el('div', { class: 'lp-h', text: 'Story so far · ' + r.name }));
      page.append(storyOf(r, states[r.id]));
    }
    host.replaceChildren(page);
    redraw = () => { if (host.isConnected) render(host); };
    return () => { redraw = null; };
  }

  return { badge, render };
}
