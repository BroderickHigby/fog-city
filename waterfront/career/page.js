// The career's own page in the Career panel (waterfront/career): where the driver stands (the rank, its
// title, the XP bar and what the next rank needs), three things to do next, the numbers of everything the game
// counts, and the last XP earned. Plain words and big numbers: it must read at a glance.
//
// The facts come from the game's own hooks, read when the page is drawn (never in a frame). Every hook may be
// missing: its part of the page is then left out.
import { addStyle, el, count, money, TONES } from '../loops/ui.js';
import { standing, MAX_RANK } from './ranks.mjs';
import { XP_GUIDE } from './xp.mjs';
import { doNext } from './next.mjs';

const CSS = `
#career-panel .cr-hero{display:flex;align-items:center;gap:18px}
#career-panel .cr-badge{flex:none;display:grid;place-items:center;width:86px;height:86px;border-radius:50%;background:radial-gradient(circle at 50% 30%,#fbe0a4,#f7c774 55%,#d89c3a);color:#16272b;box-shadow:0 0 0 5px rgba(247,199,116,.16),0 8px 26px rgba(0,0,0,.45)}
#career-panel .cr-badge b{font:800 40px/1 system-ui,sans-serif;letter-spacing:-.04em;font-variant-numeric:tabular-nums}
#career-panel .cr-who{min-width:0}
#career-panel .cr-who small{display:block;color:#f7c774;font:700 11px/1.2 system-ui,sans-serif;letter-spacing:.14em;text-transform:uppercase}
#career-panel .cr-who h2{margin:4px 0 5px;font:600 36px/1.05 Baskerville,Georgia,serif;letter-spacing:-.02em;color:#f8f1df}
#career-panel .cr-quip{margin:0;color:#a9b8b4;font-style:italic;font-size:15px}
#career-panel .cr-xp{margin-top:18px}
#career-panel .cr-xp .lp-bar{height:10px;border-radius:5px}
#career-panel .cr-xp .lp-bar>i{border-radius:5px;background:linear-gradient(90deg,#e0a94e,#f7c774)}
#career-panel .cr-xp-row{display:flex;justify-content:space-between;align-items:baseline;gap:14px;margin-top:8px;font-size:14px}
#career-panel .cr-xp-row b{font:800 20px/1 system-ui,sans-serif;font-variant-numeric:tabular-nums;white-space:nowrap}
#career-panel .cr-xp-row span{color:#c9d3cf;text-align:right}
#career-panel .cr-xp-row em{color:#f7c774;font-style:normal;font-weight:700}
#career-panel .lp-h{margin-top:26px}
#career-panel .cr-next{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}
#career-panel .cr-do{display:flex;flex-direction:column;gap:4px;border-left:3px solid var(--t,#f7c774);border-radius:4px 12px 12px 4px}
#career-panel .cr-do small{color:var(--t,#f7c774);font:700 10.5px/1.2 system-ui,sans-serif;letter-spacing:.12em;text-transform:uppercase}
#career-panel .cr-do b{font:700 16px/1.22 system-ui,sans-serif}
#career-panel .cr-do span{color:#c9d3cf;font-size:13px;line-height:1.4}
#career-panel .cr-do .lp-btn{align-self:flex-start;margin-top:auto}
#career-panel .cr-do .cr-gap{flex:1;min-height:6px}
#career-panel .cr-stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px}
#career-panel .cr-stat{display:flex;flex-direction:column;gap:3px}
#career-panel .cr-stat .lp-big{font-size:30px}
#career-panel .cr-stat span{font-weight:600;font-size:14px}
#career-panel .cr-stat small{color:#a9b8b4;font-size:12px;line-height:1.35}
#career-panel .cr-dot{display:inline-block;width:8px;height:8px;margin:0 4px 0 0;border-radius:50%;background:var(--t,#f7c774)}
#career-panel .cr-medals{display:flex;flex-wrap:wrap;gap:2px 9px}
#career-panel .cr-medals i{font-style:normal;white-space:nowrap}
#career-panel .cr-rows{margin-top:10px}
#career-panel .cr-rows .lp-row small,#career-panel .cr-log .lp-row small{color:#a9b8b4;font-size:13px;margin-left:8px}
#career-panel .cr-log .lp-row b{color:#f7c774;white-space:nowrap}
#career-panel .cr-log .lp-row>span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#career-panel .cr-more{margin-top:10px}
#career-panel .cr-empty{margin:4px 0;color:#a9b8b4}
#career-panel .cr-guide{margin-top:26px;border-top:1px solid rgba(255,255,255,.08);padding-top:6px}
#career-panel .cr-guide summary{display:flex;align-items:center;gap:8px;list-style:none;color:#a9b8b4;font:700 11px/1.2 system-ui,sans-serif;letter-spacing:.14em;text-transform:uppercase;cursor:pointer;padding:10px 0}
#career-panel .cr-guide summary::-webkit-details-marker{display:none}
#career-panel .cr-guide summary::before{content:"+";display:inline-block;width:14px;color:#f7c774;font-size:15px;letter-spacing:0}
#career-panel .cr-guide[open] summary::before{content:"–"}
#career-panel .cr-guide .lp-row b{font-weight:500;color:#c9d3cf;max-width:62%}
@media (max-width:640px){
  #career-panel .cr-hero{gap:14px}
  #career-panel .cr-badge{width:68px;height:68px}
  #career-panel .cr-badge b{font-size:31px}
  #career-panel .cr-who h2{font-size:28px}
  #career-panel .cr-next{grid-template-columns:1fr}
  #career-panel .cr-stats{grid-template-columns:repeat(2,minmax(0,1fr))}
  #career-panel .cr-xp-row{flex-direction:column;gap:4px}
  #career-panel .cr-xp-row span{text-align:left}
  #career-panel .cr-do .lp-btn{align-self:stretch}
}
@media (max-height:520px) and (min-width:641px){
  #career-panel .cr-badge{width:64px;height:64px}
  #career-panel .cr-badge b{font-size:30px}
  #career-panel .cr-who h2{font-size:28px}
  #career-panel .cr-xp{margin-top:12px}
  #career-panel .lp-h{margin-top:18px}
}
`;

const MEDAL_TONE = Object.freeze({ gold: '#f7c774', silver: '#d3dbe0', bronze: '#d08f5b' });
const LOG_SHOWN = 8;
const safe = (fn) => { try { return fn() ?? null; } catch { return null; } };
const plural = (n, one, many = one + 's') => (n === 1 ? one : many);

/** What the game knows now, for the page and for doNext() (next.mjs). Every hook is optional. */
function gather(ctx, career, pages) {
  const g = safe(() => ctx.get()) ?? {}, s = safe(() => ctx.state()) ?? {};
  const out = { standing: standing(career.get().xp), touch: Boolean(ctx.touchScreen?.matches), pages, rows: [], medals: null, can: { page: true } };
  const me = g.walking && Number.isFinite(g.walking.x) ? g.walking : g.car;
  const playground = globalThis.__fogPlayground, daily = globalThis.__daily, album = globalThis.__album, progress = globalThis.fogCityProgress;
  safe(() => {
    const bests = playground.state().bests ?? {};
    const all = me ? playground.nearest(me.x, me.z, 999) : [];
    out.challenges = all.map((c) => ({ id: c.id, kind: c.kind, name: c.name, d: c.d, medal: bests[c.id]?.medal ?? null }));
    const tally = { gold: 0, silver: 0, bronze: 0, total: all.length, tried: 0 };
    for (const b of Object.values(bests)) {
      if (!b) continue;
      tally.tried++;
      if (Object.hasOwn(MEDAL_TONE, b.medal)) tally[b.medal]++;
    }
    out.medals = tally;
    out.can.waypoint = typeof playground.setWaypoint === 'function';
  });
  safe(() => {
    const d = daily.info();
    // (the shift moves the cab to its start: offered only at the wheel with nothing else on)
    const calm = g.mode === 'driver' && !g.walking && !s.fare && !s.shift && !g.autopilot;
    out.can.daily = typeof daily.begin === 'function';
    out.daily = { ready: Boolean(d.shift) && calm && out.can.daily, done: Boolean(d.record?.days?.[d.day]), running: Boolean(d.run), streak: d.streak ?? 0 };
  });
  safe(() => {
    const a = album.info();
    out.postcards = { found: Array.isArray(a.found) ? a.found.length : a.found, total: a.total };
    out.can.album = typeof album.open === 'function';
  });
  safe(() => {
    const rivals = progress.info().store.rivals;
    out.rivals = Object.entries(rivals).filter(([, r]) => r && r.step === 2 && r.rematch !== 'won').map(([id]) => ({ id, name: id.charAt(0).toUpperCase() + id.slice(1) }));
    out.can.garage = typeof progress.open === 'function';
  });
  out.rows = (safe(() => globalThis.__fogLoops.summary()) ?? []).filter((r) => r && r.module !== 'career');
  out.rides = safe(() => ctx.meter.read().rides);
  // (a fare or a shift is on: no other fare and no race offered; the game's own buttons do what E and T do)
  out.fare = Boolean(s.fare) || Boolean(s.shift);
  const atWheel = g.mode === 'driver' && !g.walking && g.riding !== 'tram';
  out.can.fare = atWheel && Boolean(document.getElementById('hail'));
  out.can.race = atWheel && Boolean(document.getElementById('race-start'));
  return out;
}

/**
 * The page: { id, title, render(host) }. `ctx`: the loops' ctx; `career`: the record (record.mjs createCareer);
 * `panel()`: the panel (panel.js), for an item that opens another page or closes the sheet.
 */
export function createCareerPage({ ctx, career, panel }) {
  addStyle('career-page-css', CSS);
  let showAll = false, guideOpen = false;

  const run = {
    waypoint(a) { leave(); globalThis.__fogPlayground.setWaypoint({ id: a.id }); },
    daily() { leave(); globalThis.__daily.begin(); },
    garage() { leave(); Promise.resolve(globalThis.fogCityProgress.open('rivals')).catch((error) => console.warn('[career] garage', error)); },
    album() { panel().close(); globalThis.__album.open(); },
    page(a) { panel().open(a.id); },
    // (the game's own buttons: "Find a fare" is what E does, the race button what T does, the course list)
    fare() { leave(); document.getElementById('hail')?.click(); },
    race() { leave(); document.getElementById('race-start')?.click(); },
  };
  /** Back to the street: the sheet closes, and so does a pause menu the player had open under it. */
  function leave() {
    panel().close();
    if (safe(() => ctx.get().menuOpen)) ctx.menu?.(false);
  }
  function act(action) {
    try { run[action.type]?.(action); } catch (error) { console.warn('[career] ' + action.type, error); }
  }

  function hero(s) {
    const need = s.next
      ? el('span', null, el('em', { text: count(s.next.need) + ' XP' }), ' to ' + s.next.title + (s.next.cents ? ' · pays ' + money(s.next.cents) : ''))
      : el('span', { text: 'The top of the ladder. Nobody outranks you.' });
    return [
      el('div', { class: 'cr-hero' },
        el('div', { class: 'cr-badge', attrs: { 'aria-hidden': 'true' } }, el('b', { text: String(s.rank) })),
        el('div', { class: 'cr-who' }, el('small', { text: 'Rank ' + s.rank + ' of ' + MAX_RANK }), el('h2', { text: s.title }), el('p', { class: 'cr-quip', text: s.line }))),
      el('div', { class: 'cr-xp' },
        el('div', { class: 'lp-bar', attrs: { role: 'progressbar', 'aria-label': 'XP to the next rank', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(Math.round(s.progress * 100)) } },
          el('i', { style: { width: (s.progress * 100).toFixed(1) + '%' } })),
        el('div', { class: 'cr-xp-row' }, el('b', { text: count(s.xp) + ' XP' }), need)),
    ];
  }

  function next(facts) {
    const cards = doNext(facts).map((n) => {
      const button = n.action && facts.can[n.action.type] ? el('button', { class: 'lp-btn', type: 'button', text: n.action.label, on: { click: () => act(n.action) } }) : null;
      return el('div', { class: 'lp-card cr-do', data: { kind: n.kind }, style: { '--t': TONES[n.tone] ?? TONES.gold } },
        el('small', { text: n.kicker }), el('b', { text: n.title }), el('span', { text: n.line }), button ? el('i', { class: 'cr-gap' }) : null, button);
    });
    return [el('h3', { class: 'lp-h', text: 'Do next' }), el('div', { class: 'cr-next' }, cards)];
  }

  function numbers(facts) {
    const c = career.get().counts;
    const stat = (value, label, note = null) => el('div', { class: 'lp-card cr-stat' }, el('b', { class: 'lp-big', text: count(value) }), el('span', { text: label }), note);
    const rides = Number.isSafeInteger(facts.rides) ? Math.max(facts.rides, c.fares) : c.fares;
    const lost = Math.max(0, c.races - c.wins);
    const tiles = [
      stat(rides, plural(rides, 'Fare') + ' driven'),
      stat(c.wins, plural(c.wins, 'Race') + ' won', el('small', { text: c.races ? lost + ' lost' : 'None driven yet' })),
    ];
    if (facts.medals) {
      const m = facts.medals, have = m.gold + m.silver + m.bronze;
      const part = (kind) => el('i', null, el('span', { class: 'cr-dot', style: { '--t': MEDAL_TONE[kind] } }), m[kind] + ' ' + kind);
      tiles.push(stat(have, plural(have, 'Medal'), el('small', { class: 'cr-medals' }, part('gold'), part('silver'), part('bronze'))));
    }
    if (facts.postcards && Number.isFinite(facts.postcards.found)) {
      tiles.push(stat(facts.postcards.found, plural(facts.postcards.found, 'Postcard'), el('small', { text: 'of ' + count(facts.postcards.total) })));
    }
    const row = (label, value, detail = null) => el('div', { class: 'lp-row' }, el('span', null, label, detail ? el('small', { text: detail }) : null), el('b', { text: value }));
    const rows = [];
    if (c.dailies) rows.push(row('Daily shifts', count(c.dailies), facts.daily?.streak > 1 ? facts.daily.streak + '-day streak' : null));
    if (c.runs) rows.push(row('Playground runs', count(c.runs), facts.medals?.total ? Math.min(facts.medals.tried, facts.medals.total) + ' of ' + facts.medals.total + ' challenges tried' : null));
    for (const r of facts.rows) {
      if (typeof r.label !== 'string' || !r.label || r.value === null || r.value === undefined) continue;
      const value = (Number.isFinite(r.value) ? count(r.value) : String(r.value).slice(0, 24)) + (Number.isFinite(r.of) ? ' of ' + count(r.of) : '');
      rows.push(row(r.label.slice(0, 40), value, typeof r.detail === 'string' ? r.detail.slice(0, 48) : null));
    }
    return [el('h3', { class: 'lp-h', text: 'Your numbers' }), el('div', { class: 'cr-stats' }, tiles), rows.length ? el('div', { class: 'cr-rows' }, rows) : null];
  }

  function latest(redraw) {
    const log = career.get().log, lines = [];
    const shown = showAll ? log.length : Math.min(LOG_SHOWN, log.length);
    for (let i = log.length - 1; i >= log.length - shown; i--) {
      const l = log[i];
      // (new streets in a row are one line: "New streets · 12 blocks")
      const detail = l.n > 1 ? count(l.n) + ' ' + (l.k === 'street' ? 'blocks' : 'times') + (l.d ? ' · ' + l.d : '') : l.d;
      lines.push(el('div', { class: 'lp-row' }, el('span', null, l.l, detail ? el('small', { text: detail }) : null), el('b', { text: '+' + count(l.x) + ' XP' })));
    }
    const more = log.length > LOG_SHOWN
      ? el('button', { class: 'lp-btn cr-more', type: 'button', text: showAll ? 'Show fewer' : 'Show all ' + log.length, on: { click: () => { showAll = !showAll; redraw(); panel().root.querySelector('.cr-more')?.focus({ preventScroll: true }); } } })
      : null;
    return [el('h3', { class: 'lp-h', text: 'Latest XP' }),
      lines.length ? el('div', { class: 'cr-log' }, lines) : el('p', { class: 'cr-empty', text: 'Nothing yet. Your first fare will show here.' }), more];
  }

  const guide = () => {
    const node = el('details', { class: 'cr-guide' }, el('summary', { text: 'What earns XP' }),
      XP_GUIDE.map(([label, pays]) => el('div', { class: 'lp-row' }, el('span', { text: label }), el('b', { text: pays }))));
    // (it stays as the player left it when the page is drawn again)
    node.open = guideOpen;
    node.addEventListener('toggle', () => { guideOpen = node.open; });
    return node;
  };

  return {
    id: 'career', title: 'Career',
    render(host) {
      const facts = gather(ctx, career, panel().pages().filter((p) => p.id !== 'career'));
      const redraw = () => panel().refresh('career');
      host.append(...hero(facts.standing), ...next(facts), ...numbers(facts).filter(Boolean), ...latest(redraw).filter(Boolean), guide());
    },
    /** What the page would say now, without drawing it (tests and pictures). */
    facts: () => { const f = gather(ctx, career, panel().pages().filter((p) => p.id !== 'career')); return { ...f, next: doNext(f) }; },
  };
}
