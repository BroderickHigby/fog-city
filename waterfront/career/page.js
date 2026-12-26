// The career's own pages in the Career panel (waterfront/career).
//   Career   the page the panel opens on, short enough for a phone: the rank and its bar with the next prize, three
//            things to do next (one row each), and a tile for every other page. The pages the player has not
//            touched yet are folded under "12 more to try".
//   Prizes   what the ranks, the relics and the city bring (earned on the road, never sold): Use one here or open
//            the garage.
//   Stats    what the game counts (nothing that is still zero), the last XP earned, and what earns XP.
//
// The facts come from the game's own hooks, read when the page is drawn (never in a frame). Every hook may be
// missing: its part of the page is then left out.
import { addStyle, el, count, fold, money, row, rowIf, says, TONES } from '../loops/ui.js';
import { standing, RANKS } from './ranks.mjs';
import { XP_GUIDE } from './xp.mjs';
import { doNext } from './next.mjs';
import { OWN_ID, rowText, tilesOf } from './pages.mjs';
import { prizeRows, nextPrize, prizeName } from './rewards.mjs';
import { storedRelicIds } from './prizes.mjs';

const CSS = `
#career-panel .cr-top{display:grid;gap:22px 28px}
#career-panel .cr-hero{display:flex;align-items:center;gap:14px}
#career-panel .cr-badge{flex:none;display:grid;place-items:center;width:64px;height:64px;border-radius:50%;background:radial-gradient(circle at 50% 30%,#fbe0a4,#f7c774 55%,#d89c3a);color:#16272b;box-shadow:0 0 0 4px rgba(247,199,116,.16);font:800 30px/1 system-ui,sans-serif;letter-spacing:-.04em;font-variant-numeric:tabular-nums}
#career-panel .cr-hero h2{margin:0;font:600 28px/1.05 Baskerville,Georgia,serif;letter-spacing:-.02em;color:#f8f1df}
#career-panel .cr-quip{margin:4px 0 0;color:#a9b8b4;font-style:italic;font-size:14px;line-height:1.35}
#career-panel .cr-xp{height:10px;margin-top:16px;border-radius:5px}
#career-panel .cr-xp>i{border-radius:5px;background:linear-gradient(90deg,#e0a94e,#f7c774)}
#career-panel .cr-need{margin:9px 0 0;color:#c9d3cf;font-size:14px}
#career-panel .cr-need em{color:#f7c774;font-style:normal;font-weight:700}
#career-panel .cr-goal{display:flex;align-items:center;gap:10px;margin:12px 0 0;color:#c9d3cf;font-size:14px;line-height:1.3}
#career-panel .cr-goal b{color:#f8f1df}
#career-panel .cr-goal .cr-sw{width:28px;height:28px}
#career-panel .cr-next{display:grid;gap:7px;align-content:start}
#career-panel .cr-do{appearance:none;-webkit-appearance:none;display:flex;align-items:center;gap:12px;width:100%;min-height:52px;margin:0;padding:8px 13px 8px 14px;border:0;border-left:3px solid var(--t,#f7c774);border-radius:4px 12px 12px 4px;background:rgba(255,255,255,.06);color:#f8f1df;font:700 16px/1.25 system-ui,-apple-system,"Segoe UI",sans-serif;text-align:left}
#career-panel button.cr-do{cursor:pointer}
#career-panel button.cr-do:hover{background:rgba(255,255,255,.12)}
#career-panel .cr-do>span{flex:1;min-width:0}
#career-panel .cr-do small{display:block;margin-top:2px;color:#a9b8b4;font:500 13px/1.3 system-ui,sans-serif}
#career-panel .cr-do em{flex:none;color:var(--t,#f7c774);font:700 14px/1 system-ui,sans-serif;white-space:nowrap}
#career-panel .cr-tiles{display:grid;grid-template-columns:repeat(auto-fill,minmax(156px,1fr));gap:8px;margin-top:22px}
#career-panel .cr-tile{appearance:none;-webkit-appearance:none;display:flex;align-items:center;justify-content:space-between;gap:10px;min-height:48px;margin:0;padding:7px 14px;border:1px solid rgba(255,255,255,.1);border-radius:12px;background:rgba(255,255,255,.055);color:#f8f1df;font:600 15px/1.2 system-ui,-apple-system,"Segoe UI",sans-serif;text-align:left;cursor:pointer}
#career-panel .cr-tile:hover{background:rgba(255,255,255,.12)}
#career-panel .cr-tile span{color:#f7c774;font:700 13px/1.2 system-ui,sans-serif;white-space:nowrap}
#career-panel .lp-fold .cr-tiles{margin-top:4px}
#career-panel .lp-fold .lp-row b{max-width:62%;color:#c9d3cf;font-weight:500}
#career-panel .cr-stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px}
#career-panel .cr-stat{display:flex;flex-direction:column;gap:3px}
#career-panel .cr-stat .lp-big{font-size:30px}
#career-panel .cr-stat span{font-weight:600;font-size:14px}
#career-panel .cr-stat small{color:#a9b8b4;font-size:12px;line-height:1.35}
#career-panel .cr-dot{display:inline-block;width:8px;height:8px;margin:0 4px 0 0;border-radius:50%;background:var(--t,#f7c774)}
#career-panel .cr-medals{display:flex;flex-wrap:wrap;gap:2px 9px}
#career-panel .cr-medals i{font-style:normal;white-space:nowrap}
#career-panel .cr-rows{margin-top:10px}
#career-panel .cr-log .lp-row small{color:#a9b8b4;font-size:13px;margin-left:8px}
#career-panel .cr-log .lp-row b{color:#f7c774;white-space:nowrap}
#career-panel .cr-log .lp-row>span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#career-panel .cr-empty{margin:4px 0;color:#a9b8b4}
#career-panel .cr-sw{flex:none;width:34px;height:34px;border-radius:50%;box-shadow:inset 0 -6px 10px rgba(0,0,0,.35),inset 0 4px 7px rgba(255,255,255,.22),0 0 0 2px rgba(255,255,255,.12)}
#career-panel .cr-sw.pearl{background-image:linear-gradient(115deg,transparent 20%,rgba(255,214,240,.67) 45%,rgba(200,240,255,.67) 60%,transparent 80%)}
#career-panel .cr-sw.horn{display:grid;place-items:center;background:#1f3a3f;color:#f7c774}
#career-panel .cr-sw.horn svg{width:58%;height:58%}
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
@media (min-width:641px){#career-panel .cr-top{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media (max-width:640px){
  #career-panel .cr-prizes{grid-template-columns:repeat(2,minmax(0,1fr))}
  #career-panel .cr-prize{grid-template-columns:26px minmax(0,1fr);column-gap:9px;align-items:start;padding:9px 10px}
  #career-panel .cr-prize .cr-sw{width:26px;height:26px}
  #career-panel .cr-prize>.lp-btn,#career-panel .cr-prize>.lp-pill{grid-column:2;justify-self:start;margin-top:7px}
  #career-panel .cr-stats{grid-template-columns:repeat(2,minmax(0,1fr))}
}
`;

const MEDAL_TONE = Object.freeze({ gold: '#f7c774', silver: '#d3dbe0', bronze: '#d08f5b' });
const LOG_SHOWN = 8;
const safe = (fn) => { try { return fn() ?? null; } catch { return null; } };
const plural = (n, one, many = one + 's') => (n === 1 ? one : many);

/** What the game knows now, for the page and for doNext() (next.mjs). Every hook is optional. */
function gather(ctx, career, pages) {
  const g = safe(() => ctx.get()) ?? {}, s = safe(() => ctx.state()) ?? {};
  const out = { standing: standing(career.get().xp), touch: Boolean(ctx.touchScreen?.matches), pages, medals: null, can: { page: true } };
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
  });
  out.feats = safe(() => globalThis.__fogLoops.module('feats').begun()) ?? [];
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
 * The pages: { own, more }: `own` the page the panel opens on ({ id, title, render(host), tick(host) }), `more` the
 * others, for the panel's list. `ctx`: the loops' ctx; `career`: the record (record.mjs createCareer);
 * `panel()`: the panel (panel.js), for an item that opens another page or closes the sheet.
 */
export function createCareerPages({ ctx, career, panel }) {
  addStyle('career-page-css', CSS);
  // (a fold stays as the player left it when a page is drawn again)
  const memo = {};
  let chosen = null;

  const run = {
    waypoint(a) { leave(); globalThis.__fogPlayground.setWaypoint({ id: a.id }); },
    daily() { leave(); globalThis.__daily.begin(); },
    garage(a) { leave(); Promise.resolve(globalThis.fogCityProgress.open(a.tab ?? 'rivals')).catch((error) => console.warn('[career] garage', error)); },
    // (a prize in use at once: the cab's paint or horn changes under the sheet; the page shows "In use")
    use(a) {
      if (globalThis.fogCityProgress.choose(a.kind, a.id)) chosen = a.kind + ':' + a.id;
      panel().refresh('prizes');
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
  const others = () => panel().pages().filter((p) => p.id !== OWN_ID);
  const facts = () => gather(ctx, career, others());

  // ---------------------------------------------------------------- Career
  function hero(s, prize) {
    return el('div', null,
      el('div', { class: 'cr-hero' }, el('div', { class: 'cr-badge', text: String(s.rank), attrs: { role: 'img', 'aria-label': 'Rank ' + s.rank } }),
        el('div', null, el('h2', { text: s.title }), el('p', { class: 'cr-quip', text: s.line }))),
      el('div', { class: 'lp-bar cr-xp', attrs: { role: 'progressbar', 'aria-label': 'XP to the next rank', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(Math.round(s.progress * 100)) } },
        el('i', { style: { width: (s.progress * 100).toFixed(1) + '%' } })),
      s.next
        ? el('p', { class: 'cr-need' }, el('em', { text: count(s.next.need) + ' XP' }), ' to ' + s.next.title + (s.next.cents ? ' · ' + money(s.next.cents) : ''))
        : el('p', { class: 'cr-need', text: 'The top of the ladder. Nobody outranks you.' }),
      prize ? el('p', { class: 'cr-goal' }, swatch(prize.item), el('span', null, el('b', { text: prizeName(prize.item) }), ' at rank ' + prize.rank)) : null);
  }

  /** Three rows; the whole row is the button. */
  function next(f) {
    return el('div', { class: 'cr-next' }, el('h3', { class: 'lp-h', text: 'Do next' }), doNext(f).map((n) => {
      const can = n.action && f.can[n.action.type];
      return el(can ? 'button' : 'div', { class: 'cr-do', data: { kind: n.kind }, style: { '--t': TONES[n.tone] ?? TONES.gold }, ...(can ? { type: 'button', title: n.action.label, on: { click: () => act(n.action) } } : {}) },
        el('span', null, n.title, n.line ? el('small', { text: n.line }) : null), n.gain ? el('em', { text: n.gain }) : null);
    }));
  }

  const tileNode = (t) => el('button', { class: 'cr-tile', type: 'button', data: { page: t.id }, on: { click: () => panel().open(t.id) } }, t.title, el('span', { text: t.text ?? '' }));
  const rowsNow = () => safe(() => globalThis.__fogLoops.summary()) ?? [];

  const own = {
    id: OWN_ID, title: 'Career',
    render(host) {
      const f = facts(), { used, more } = tilesOf(others(), rowsNow());
      host.append(el('div', { class: 'cr-top' }, hero(f.standing, f.prizes?.next ?? null), next(f)));
      if (used.length) host.append(el('div', { class: 'cr-tiles' }, used.map(tileNode)));
      if (more.length) host.append(fold(more.length + ' more to try', el('div', { class: 'cr-tiles' }, more.map(tileNode)), { memo, key: 'more' }));
    },
    /** The tiles' counts while the page shows (about once a second: a count can move meanwhile, Humbled's drafts and likes). */
    tick(host) {
      const { used, more } = tilesOf(others(), rowsNow()), now = new Map([...used, ...more].map((t) => [t.id, t.text ?? '']));
      for (const n of host.querySelectorAll('.cr-tile')) {
        const text = now.get(n.dataset.page) ?? '', span = n.lastElementChild;
        if (span.textContent !== text) span.textContent = text;
      }
    },
  };

  // ---------------------------------------------------------------- Prizes
  const prizeCount = () => {
    const rows = facts().prizes?.rows ?? [];
    return rows.length ? rows.filter((r) => r.earned).length + ' of ' + rows.length : null;
  };
  function drawPrizes(host) {
    const f = facts(), p = f.prizes;
    if (!p?.rows?.length) { host.append(el('p', { class: 'cr-empty', text: 'No prizes yet.' })); return; }
    const tiles = p.rows.map((r) => {
      const it = r.item, far = r.detail ? el('small', { class: 'cr-far', text: r.detail }) : null;
      const end = r.inUse ? el('span', { class: 'lp-pill', text: 'In use' })
        : r.owned && f.can.choose ? el('button', { class: 'lp-btn', type: 'button', text: 'Use', attrs: { 'aria-label': 'Use ' + prizeName(it) }, on: { click: () => act({ type: 'use', kind: it.kind, id: it.id }) } })
          : null;
      return el('div', { class: 'lp-card cr-prize' + (r.earned ? '' : ' locked') + (r.inUse ? ' on' : ''), data: { item: it.id } },
        swatch(it), el('div', null, el('b', { text: it.name }), el('small', { text: r.label }), far), end);
    });
    // (the garage opens on the prize just chosen here, else the last one the driver has and does not use)
    const mine = p.rows.filter((r) => r.owned);
    const pick = mine.find((r) => r.item.kind + ':' + r.item.id === chosen) ?? mine.filter((r) => !r.inUse).pop() ?? mine.pop() ?? null;
    const tab = pick ? pick.item.kind + ':' + pick.item.id : 'paint';
    host.append(el('div', { class: 'cr-prizes' }, tiles),
      ...(f.can.garage ? [el('button', { class: 'lp-btn cr-garage', type: 'button', text: 'Open the garage', on: { click: () => act({ type: 'garage', tab }) } })] : []));
  }

  // ---------------------------------------------------------------- Stats
  function drawStats(host) {
    const f = facts(), c = career.get().counts, log = career.get().log;
    const stat = (value, label, note = null) => (value > 0 ? el('div', { class: 'lp-card cr-stat' }, el('b', { class: 'lp-big', text: count(value) }), el('span', { text: label }), note) : null);
    const rides = Number.isSafeInteger(f.rides) ? Math.max(f.rides, c.fares) : c.fares, lost = Math.max(0, c.races - c.wins);
    const m = f.medals, medals = m ? m.gold + m.silver + m.bronze : 0;
    const part = (kind) => (m[kind] ? el('i', null, el('span', { class: 'cr-dot', style: { '--t': MEDAL_TONE[kind] } }), m[kind] + ' ' + kind) : null);
    const tiles = [
      stat(rides, plural(rides, 'Fare') + ' driven'),
      stat(c.wins, plural(c.wins, 'Race') + ' won', lost ? el('small', { text: lost + ' lost' }) : null),
      medals ? stat(medals, plural(medals, 'Medal'), el('small', { class: 'cr-medals' }, part('gold'), part('silver'), part('bronze'))) : null,
      f.postcards ? stat(f.postcards.found, plural(f.postcards.found, 'Postcard'), el('small', { text: 'of ' + count(f.postcards.total) })) : null,
    ].filter(Boolean);
    if (tiles.length) host.append(el('div', { class: 'cr-stats' }, tiles));
    host.append(el('div', { class: 'cr-rows' }, rowIf('Daily shifts', c.dailies), rowIf('Challenges', c.runs),
      rowsNow().filter((r) => r?.module !== 'career' && typeof r?.label === 'string' && r.label && says(r.value)).map((r) => row(r.label.slice(0, 40), rowText(r)))));
    const lines = [...log].reverse().map((l) => {
      // (new streets in a row are one line: "New streets · 12 blocks")
      const detail = l.n > 1 ? count(l.n) + ' ' + (l.k === 'street' ? 'blocks' : 'times') + (l.d ? ' · ' + l.d : '') : l.d;
      return el('div', { class: 'lp-row' }, el('span', null, l.l, detail ? el('small', { text: detail }) : null), el('b', { text: '+' + count(l.x) + ' XP' }));
    });
    host.append(el('h3', { class: 'lp-h', text: 'Latest XP' }),
      lines.length ? el('div', { class: 'cr-log' }, lines.slice(0, LOG_SHOWN)) : el('p', { class: 'cr-empty', text: 'Nothing yet. Your first fare will show here.' }));
    if (lines.length > LOG_SHOWN) host.append(fold('Earlier', el('div', { class: 'cr-log' }, lines.slice(LOG_SHOWN)), { memo }));
    host.append(fold('What earns XP', XP_GUIDE.map(([label, pays]) => row(label, pays)), { memo }));
  }

  return {
    own,
    more: [
      { id: 'prizes', title: 'Prizes', module: 'career', order: 11, main: true, badge: prizeCount, render: drawPrizes },
      { id: 'stats', title: 'Stats', module: 'career', order: 99, badge: () => (career.get().xp > 0 ? count(career.get().xp) + ' XP' : null), render: drawStats },
    ],
    /** What the Career page would say now, without drawing it (tests and pictures). */
    facts: () => { const f = facts(); return { ...f, next: doNext(f), tiles: tilesOf(others(), rowsNow()) }; },
  };
}
