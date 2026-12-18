// The career's own page in the Career panel (waterfront/career): where the driver stands (the rank, its
// title, the XP bar and what the next rank needs, and the prize the next rank prize brings), three things to do
// next, the numbers of everything the game counts, the prizes (earned on the road, never sold: Use one here or open
// the garage), and the last XP earned. Plain words and big numbers: it must read at a glance.
//
// The facts come from the game's own hooks, read when the page is drawn (never in a frame). Every hook may be
// missing: its part of the page is then left out.
import { addStyle, el, count, money, TONES } from '../loops/ui.js';
import { standing, MAX_RANK, RANKS } from './ranks.mjs';
import { XP_GUIDE } from './xp.mjs';
import { doNext } from './next.mjs';
import { prizeRows, nextPrize, prizeAtRank, prizeName } from './rewards.mjs';
import { storedRelicIds } from './prizes.mjs';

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
#career-panel .cr-do .cr-acts{display:flex;flex-wrap:wrap;gap:6px}
#career-panel .cr-do .cr-acts .lp-btn{margin-top:0}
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
#career-panel .cr-sw{flex:none;width:34px;height:34px;border-radius:50%;box-shadow:inset 0 -6px 10px rgba(0,0,0,.35),inset 0 4px 7px rgba(255,255,255,.22),0 0 0 2px rgba(255,255,255,.12)}
#career-panel .cr-sw.pearl{background-image:linear-gradient(115deg,transparent 20%,rgba(255,214,240,.67) 45%,rgba(200,240,255,.67) 60%,transparent 80%)}
#career-panel .cr-sw.horn{display:grid;place-items:center;background:#1f3a3f;color:#f7c774}
#career-panel .cr-sw.horn svg{width:58%;height:58%}
#career-panel .cr-goal{display:flex;align-items:center;gap:12px;margin-top:14px;padding:10px 13px;border:1px solid rgba(247,199,116,.3);border-radius:12px;background:rgba(247,199,116,.07)}
#career-panel .cr-goal small{display:block;color:#f7c774;font:700 10.5px/1.2 system-ui,sans-serif;letter-spacing:.12em;text-transform:uppercase}
#career-panel .cr-goal b{display:block;margin-top:3px;font:700 16px/1.25 system-ui,sans-serif}
#career-panel .cr-about{margin:-2px 0 10px;color:#a9b8b4;font-size:13px;line-height:1.4}
#career-panel .cr-prizes{display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:8px}
#career-panel .cr-prize{display:grid;grid-template-columns:30px minmax(0,1fr) auto;align-items:center;column-gap:11px;padding:9px 11px}
#career-panel .cr-prize .cr-sw{width:30px;height:30px}
#career-panel .cr-prize b{display:block;font:700 14px/1.25 system-ui,sans-serif}
#career-panel .cr-prize small{display:block;margin-top:2px;color:#a9b8b4;font-size:12px;line-height:1.35}
#career-panel .cr-prize.locked b{color:#c9d3cf}
#career-panel .cr-prize.locked .cr-sw{opacity:.5}
#career-panel .cr-prize small.cr-far{color:#f7c774;margin-top:1px}
#career-panel .cr-prize.on{border-color:rgba(150,243,209,.55)}
#career-panel .cr-prize .lp-btn{padding:7px 12px}
#career-panel .cr-prize .lp-pill{--t:#96f3d1}
#career-panel .cr-garage{margin-top:12px}
@media (max-width:640px){
  #career-panel .cr-prizes{grid-template-columns:repeat(2,minmax(0,1fr))}
  #career-panel .cr-prize{grid-template-columns:26px minmax(0,1fr);column-gap:9px;align-items:start;padding:9px 10px}
  #career-panel .cr-prize .cr-sw{width:26px;height:26px}
  #career-panel .cr-prize>.lp-btn,#career-panel .cr-prize>.lp-pill{grid-column:2;justify-self:start;margin-top:7px}
}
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
    out.can.map = typeof playground.showOnMap === 'function';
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
  const garage = safe(() => progress.info().store);
  safe(() => {
    const rivals = garage.rivals;
    out.rivals = Object.entries(rivals).filter(([, r]) => r && r.step === 2 && r.rematch !== 'won').map(([id]) => ({ id, name: id.charAt(0).toUpperCase() + id.slice(1) }));
    out.can.garage = typeof progress.open === 'function';
  });
  // (the prizes: the relics of the career's record and of the relics' own, the city once the streets have counted)
  safe(() => {
    const st = out.standing, rec = career.get();
    const relics = [...Object.keys(rec.relics ?? {}), ...storedRelicIds(ctx.storage ?? null)];
    const streets = safe(() => globalThis.__fogLoops.module('streets').stats());
    const city = streets?.ready ? Math.max(streets.city?.percent ?? 0, streets.city?.reached ?? 0) : null;
    out.prizes = { rows: prizeRows({ rank: Math.max(st.rank, rec.paid ?? 1), relics, city }, garage), next: nextPrize(st, (n) => RANKS[n - 1]?.xp) };
    out.can.choose = typeof progress?.choose === 'function' && Boolean(garage);
    out.can.garage ??= typeof progress?.open === 'function';
    // (the next rank's prize, for "Do next": "pays $150 and the Marine layer pearl paint")
    const prize = st.next ? prizeAtRank(st.next.rank) : null;
    if (prize) out.standing = { ...st, next: { ...st.next, prize: prizeName(prize) } };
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

const SVG = 'http://www.w3.org/2000/svg';
/** A prize's look: a paint's colour as a round swatch (its finish too), a horn as a horn. */
function swatch(it) {
  if (it.kind !== 'paint') {
    const svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    for (const d of ['M3 9.5h4l7-5v15l-7-5H3z', 'M17 8.5a5 5 0 0 1 0 7', 'M19.6 5.8a9 9 0 0 1 0 12.4']) {
      const path = document.createElementNS(SVG, 'path');
      path.setAttribute('d', d);
      path.setAttribute('fill', d.endsWith('z') ? 'currentColor' : 'none');
      path.setAttribute('stroke', 'currentColor');
      path.setAttribute('stroke-width', '1.8');
      path.setAttribute('stroke-linecap', 'round');
      path.setAttribute('stroke-linejoin', 'round');
      svg.append(path);
    }
    return el('i', { class: 'cr-sw horn' }, svg);
  }
  const look = it.finish === 'two-tone' && it.top ? { background: `linear-gradient(180deg, ${it.top} 0 42%, ${it.colour} 42% 100%)` } : { backgroundColor: it.colour };
  return el('i', { class: 'cr-sw' + (it.finish === 'pearl' ? ' pearl' : ''), style: look, attrs: { 'aria-hidden': 'true' } });
}

/**
 * The page: { id, title, render(host) }. `ctx`: the loops' ctx; `career`: the record (record.mjs createCareer);
 * `panel()`: the panel (panel.js), for an item that opens another page or closes the sheet.
 */
export function createCareerPage({ ctx, career, panel }) {
  addStyle('career-page-css', CSS);
  let showAll = false, guideOpen = false, chosen = null;

  const run = {
    waypoint(a) { leave(); globalThis.__fogPlayground.setWaypoint({ id: a.id }); },
    // (the city map opens on the challenge, with the loops' layers on it: loops-map/)
    map(a) { leave(); globalThis.__fogPlayground.showOnMap({ id: a.id }); },
    daily() { leave(); globalThis.__daily.begin(); },
    garage(a) { leave(); Promise.resolve(globalThis.fogCityProgress.open(a.tab ?? 'rivals')).catch((error) => console.warn('[career] garage', error)); },
    // (a prize in use at once: the cab's paint or horn changes under the sheet; the page shows "In use")
    use(a) {
      if (globalThis.fogCityProgress.choose(a.kind, a.id)) chosen = a.kind + ':' + a.id;
      panel().refresh('career');
      panel().root.querySelector('.cr-garage')?.focus({ preventScroll: true });
    },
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

  function hero(s, prize = null) {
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
      goal(prize),
    ];
  }

  /** The next rank prize, beside the next rank: "Rank 6 prize · 566 XP away", "Marine layer pearl paint". */
  function goal(p) {
    if (!p) return null;
    const when = p.need > 0 ? ' · ' + count(p.need) + ' XP away' : '';
    return el('div', { class: 'cr-goal' }, swatch(p.item),
      el('div', null, el('small', { text: 'Rank ' + p.rank + ' prize' + when }), el('b', { text: prizeName(p.item) })));
  }

  function prizes(facts) {
    const p = facts.prizes;
    if (!p?.rows?.length) return [];
    const have = p.rows.filter((r) => r.earned).length;
    const tiles = p.rows.map((r) => {
      const it = r.item, kind = it.kind === 'paint' ? 'Paint' : 'Horn';
      const how = kind + ' · ' + r.label, far = r.detail ? el('small', { class: 'cr-far', text: r.detail }) : null;
      const end = r.inUse ? el('span', { class: 'lp-pill', text: 'In use' })
        : r.owned && facts.can.choose ? el('button', { class: 'lp-btn', type: 'button', text: 'Use', attrs: { 'aria-label': 'Use ' + prizeName(it) }, on: { click: () => act({ type: 'use', kind: it.kind, id: it.id }) } })
          : null;
      return el('div', { class: 'lp-card cr-prize' + (r.earned ? '' : ' locked') + (r.inUse ? ' on' : ''), data: { item: it.id } },
        swatch(it), el('div', null, el('b', { text: it.name }), el('small', { text: how }), far), end);
    });
    // (the garage opens on the prize just chosen here, else the last one the driver has and does not use)
    const mine = p.rows.filter((r) => r.owned);
    const pick = mine.find((r) => r.item.kind + ':' + r.item.id === chosen) ?? mine.filter((r) => !r.inUse).pop() ?? mine.pop() ?? null;
    const tab = pick ? pick.item.kind + ':' + pick.item.id : 'paint';
    const open = facts.can.garage ? el('button', { class: 'lp-btn cr-garage', type: 'button', text: 'Open the garage', on: { click: () => act({ type: 'garage', tab }) } }) : null;
    return [el('h3', { class: 'lp-h', text: 'Prizes · ' + have + ' of ' + p.rows.length }),
      el('p', { class: 'cr-about', text: 'Earned on the road, never sold: every third rank, each relic set, all fifty relics, and 10% and 25% of the city.' }),
      el('div', { class: 'cr-prizes' }, tiles), open];
  }

  function next(facts) {
    const cards = doNext(facts).map((n) => {
      const button = n.action && facts.can[n.action.type] ? el('button', { class: 'lp-btn', type: 'button', text: n.action.label, on: { click: () => act(n.action) } }) : null;
      // (a place in the city: "Show on map" too, beside "Set waypoint")
      const map = button && n.action.type === 'waypoint' && facts.can.map ? el('button', { class: 'lp-btn', type: 'button', text: 'Show on map', on: { click: () => act({ type: 'map', id: n.action.id }) } }) : null;
      return el('div', { class: 'lp-card cr-do', data: { kind: n.kind }, style: { '--t': TONES[n.tone] ?? TONES.gold } },
        el('small', { text: n.kicker }), el('b', { text: n.title }), el('span', { text: n.line }), button ? el('i', { class: 'cr-gap' }) : null,
        map ? el('div', { class: 'cr-acts' }, button, map) : button);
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
      host.append(...hero(facts.standing, facts.prizes?.next ?? null).filter(Boolean), ...next(facts), ...numbers(facts).filter(Boolean), ...prizes(facts).filter(Boolean), ...latest(redraw).filter(Boolean), guide());
    },
    /** What the page would say now, without drawing it (tests and pictures). */
    facts: () => { const f = gather(ctx, career, panel().pages().filter((p) => p.id !== 'career')); return { ...f, next: doNext(f) }; },
  };
}
