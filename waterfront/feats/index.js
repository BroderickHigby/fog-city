// waterfront/feats: feats of driving to collect. Forty-five things to do once and tell about, in seven groups: air, hills,
// whole streets, sights at a time of day, flow chains, the cab, the city. Each counts once, gives the event `feat`
// (the career pays its XP; no cash) and a note, and has its card on the Feats page of the Career panel.
//
//   list.mjs     the feats: name, how, hint, XP, the number some count toward
//   places.mjs   the hilltops, the streets driven in one go (gates in order), the sights (proven on the real city)
//   judge.mjs    when each is done: the car every frame, the game's events
//   record.mjs   the save record, fog-city-feats.v1
//   page.js      the Feats page
//
// attachFeats(ctx) (waterfront/loops/index.js) returns { frame, info, summary, sections, begun, poke, list }. The other
// loops are read only through events and, guarded and read only, __fogPlayground (the medals), __album (its pages)
// and __fogLoops.module('relics').list() (the relic sets).
import { FEATS, FEAT_BY_ID, GROUPS } from './list.mjs';
import { begunFeats, createJudge, createTotals, countFeats } from './judge.mjs';
import { createFeatStore } from './record.mjs';
import { MILE } from '../units.mjs';
import { renderFeats } from './page.js';

const EVENTS = Object.freeze(['fare', 'race', 'challenge', 'postcard', 'relic', 'flow', 'request', 'happening', 'regular', 'lost', 'grip', 'viewer', 'angel', 'coldchain', 'mixer']);
const GROUP_TONE = new Map(GROUPS.map((g) => [g.id, g.tone]));
/** A feat worth this much XP or more is a big moment (note priority 2). */
const BIG = 200;
const IDS = FEATS.map((f) => f.id);

export function attachFeats(ctx) {
  const store = createFeatStore(ctx.storage ?? null);
  const rec = store.data;
  const districts = ctx.geography?.districts?.districts ?? [];
  const judge = createJudge({ districts, inline: false });
  const totals = createTotals({ cityDistricts: districts.map((d) => d.id) });
  const out = [];
  const setOf = new Map();
  const facts = { ok: false, pause: false, weather: null, shift: false, relicSet: (id) => setOf.get(id) ?? null };
  let lastTick = null, frames = 0, told = 0, last = [];

  // ------------------------------------------------------------ what the game already knows
  // (read when the first frame runs, when the page is drawn and after a medal, a postcard or a relic: the medals won,
  // the album's pages and the relic sets of a player who played before the feats were in the game count too)
  function learn() {
    try {
      const pg = globalThis.__fogPlayground;
      const list = pg?.list?.() ?? [];
      const where = new Map(list.map((c) => [c.id, c.district]));
      const ds = [...new Set(list.map((c) => c.district).filter((d) => typeof d === 'string' && d))];
      if (ds.length) totals.medalDistricts = ds;
      const bests = pg?.state?.()?.bests ?? {};
      for (const [id, b] of Object.entries(bests)) { const d = where.get(id); if (b?.medal && d && !rec.medals[d]) { rec.medals[d] = 1; store.touch(); } }
    } catch (error) { console.warn('[feats] playground', error); }
    try {
      const pages = globalThis.__album?.info?.()?.pages ?? [];
      if (pages.length) totals.albumPages = pages.map((p) => p.id);
      for (const p of pages) if (p.found > 0 && !rec.pages[p.id]) { rec.pages[p.id] = 1; store.touch(); }
    } catch (error) { console.warn('[feats] album', error); }
    try {
      const relics = globalThis.__fogLoops?.module?.('relics')?.list?.() ?? [];
      for (const r of relics) {
        if (!r?.set) continue;
        setOf.set(r.id, r.set);
        if (r.found && !rec.sets[r.set]) { rec.sets[r.set] = 1; store.touch(); }
      }
      if (relics.length) totals.relicSets = [...new Set(relics.map((r) => r.set).filter(Boolean))];
    } catch (error) { console.warn('[feats] relics', error); }
    finish(countFeats(rec, totals, out));
  }

  // ------------------------------------------------------------ a feat done: once, ever
  function finish(list) {
    if (!list.length) return;
    const now = [];
    for (const id of list) {
      const f = FEAT_BY_ID.get(id);
      if (!f || !store.mark(id)) continue;
      now.push(f);
      ctx.emit?.('feat', { id: f.id, title: f.name, xp: f.xp });
    }
    list.length = 0;
    if (!now.length) return;
    told += now.length;
    last = now.map((f) => f.id).concat(last).slice(0, 6);
    const top = now.reduce((a, b) => (b.xp > a.xp ? b : a));
    // (several in one moment, as when the feats first look at what was done before: one card names them all)
    ctx.notes?.note?.(now.length === 1
      ? { label: 'Feat', title: top.name, line: top.how + ' · ' + top.xp + ' XP', kind: 'feat', tone: GROUP_TONE.get(top.group) ?? 'gold', glyph: '✦', priority: top.xp >= BIG ? 2 : 1, key: 'feat' }
      : { label: 'Feats', title: now.length + ' feats done', line: now.map((f) => f.name).join(' · '), kind: 'feat', tone: 'gold', glyph: '✦', priority: 1, key: 'feat' });
  }

  ctx.on?.((e) => {
    try { facts.weather = ctx.get?.()?.weather ?? facts.weather; } catch { /* keep the last */ }
    if ((e.type === 'relic' && !setOf.has(e.id)) || (e.type === 'challenge' && !totals.medalDistricts.length) || (e.type === 'postcard' && !totals.albumPages.length)) learn();
    finish(judge.event(e.type, e, facts, rec, totals, out));
    if (judge.changed()) store.touch();
  }, EVENTS);

  // ------------------------------------------------------------ one frame
  function run(g, state) {
    const tick = g.simTick ?? 0;
    const ticks = lastTick === null ? 0 : Math.max(0, Math.min(600, tick - lastTick));
    lastTick = tick;
    facts.ok = Boolean(state.driving && !g.autopilot && !state.intro);
    facts.pause = Boolean(state.menu);
    facts.weather = g.weather ?? null;
    facts.shift = Boolean(state.shift);
    judge.step(g.car, facts, ticks, rec, totals, out);
    if (out.length) finish(out);
    if (judge.changed()) store.touch();
    if (judge.soft()) store.soft();
    if (judge.wantsLook() && !looking) { looking = true; idle(look); }
    if (store.due(performance.now()) && !saving) { saving = true; idle(save); }
  }

  // The rare heavy work leaves the frame: a district's outline (up to 3,000 points) and the record's write wait for an
  // idle moment (at most about a second).
  const idle = (fn) => (globalThis.requestIdleCallback ? requestIdleCallback(fn, { timeout: 1000 }) : setTimeout(fn, 50));
  let looking = false, saving = false;
  function look() { looking = false; finish(judge.lookNow(rec, totals, out)); if (judge.changed()) store.touch(); }
  function save() { saving = false; store.tick(performance.now()); }

  // (at once when the tab is left: a write of its own later, when it is closed, would put this record over what was played in another tab since)
  addEventListener('pagehide', () => store.flush());
  document.addEventListener('visibilitychange', () => { if (document.hidden) store.flush(); });

  const book = () => ({ feats: FEATS, groups: GROUPS, rec, totals, at: (id) => store.at(id), nightRelics: judge.nightRelics() });
  const doneCount = () => store.count(IDS);
  return {
    frame(f) {
      if (frames++ === 0) learn();
      run(f.g, f.state);
    },
    info() {
      return { done: doneCount(), total: FEATS.length, told, last, judge: judge.info(), store: store.info(), frames,
        totals: { medalDistricts: totals.medalDistricts.length, albumPages: totals.albumPages.length, relicSets: totals.relicSets.length, cityDistricts: totals.cityDistricts.length },
        hills: Object.keys(rec.hills), districts: Object.keys(rec.districts).length, miles: +(rec.n.metres / MILE).toFixed(2), jumps: rec.n.jumps, fares: rec.n.fares };
    },
    summary: () => [{ id: 'feats', label: 'Feats', value: doneCount(), of: FEATS.length }],
    sections: [{
      id: 'feats', title: 'Feats', order: 60,
      badge: () => doneCount() + ' of ' + FEATS.length,
      render: (host) => { learn(); renderFeats(host, book()); },
    }],
    /** Run the judge now from the game's state (a test that steps the sim does not wait for a drawn frame). */
    poke() { run(ctx.get(), ctx.state()); return judge.info(); },
    /** The feats begun and not done, the nearest to done first (the Career page's "Do next"): [{ id, name, xp, have, need, unit }]. */
    begun: () => { learn(); return begunFeats(FEATS, rec, totals).map(({ feat: f, have, need }) => ({ id: f.id, name: f.name, xp: f.xp, have, need, unit: f.unit })); },
    /** The feats and which are done (tests, and a later map layer): [{ id, group, name, xp, done }]. */
    list: () => FEATS.map((f) => ({ id: f.id, group: f.group, name: f.name, xp: f.xp, done: store.has(f.id) })),
  };
}
