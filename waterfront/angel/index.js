// waterfront/angel: small angel stakes in the city's invented startups. The player backs one from the Career panel's
// Portfolio page with the cash the fares made; over the next three to seven game days its story is told in headlines,
// then it exits (pays out), sells for parts or folds. Rides that end in a startup's district talk it up (buzz).
//
//   deals.mjs      the deal flow: names (content/name-parts.json), pitches, rounds, prices, fates, stories (pure)
//   words.mjs      the pitches and the headlines
//   rules.mjs      the record fog-city-angel.v1: game days, stakes, buzz, endings, the notes a day may tell (pure)
//   portfolio.mjs  the record in storage and the bookings with the wallet, under one lock (two tabs pay once)
//   days.mjs       the game day (the San Francisco calendar day, as the daily shift) and the district of a place
//   page.js        the Portfolio page of the Career panel
//   index.js       this file: the join with the game (events, notes, the frame, the test hooks)
//
// Wallet lines: angel:<deal>:stake (minus the stake), angel:<deal>:exit (the payout). Events: angel { id, deal,
// kind: 'stake' | 'exit' | 'fold', title, cents, xp }, and also price (the stake, cents) on all three, open (stakes open
// now) on a stake, mult (what came back over what went in) on an exit or a fold. Notes: key 'angel', priority 0, only
// in free roam, two a game day at most. Test hooks: __fogLoops.module('angel').info(), .stake(dealId), .advance(days).
import { money } from '../loops/ui.js';
import { placesOf } from './deals.mjs';
import { dayEndsAt, districtAt, gameDay } from './days.mjs';
import { createPortfolio } from './portfolio.mjs';
import { STORE_KEY, bookingId, canStake } from './rules.mjs';
import { createPage } from './page.js';

/** What the player did, that riders talk about (the place is where the player is when it is told). */
const BUZZ_EVENTS = Object.freeze(['fare', 'happening', 'regular', 'challenge', 'lost', 'viewer']);
/** Free roam this long (ms, wall clock) before the first note of a session; this long between two of ours. */
const SETTLE_MS = 12_000, GAP_MS = 45_000;
/** Free roam this long (ms) in a session before the one note that says what the page is; checked this often (ms). */
const TEACH_AFTER_MS = 75_000, TEACH_EVERY_MS = 10_000;
/** The heavier checks (the day's end, the notes) run this often (ms), however fast the frames come. */
const CHECK_MS = 500;
const nowMs = () => globalThis.performance?.now?.() ?? Date.now();

function newSeed() {
  try { return globalThis.crypto.getRandomValues(new Uint32Array(1))[0] || 1; }
  catch { return ((Date.now() % 2147483647) ^ Math.floor((globalThis.performance?.now() ?? 0) * 1000)) >>> 0 || 1; }
}

export function attachAngel(ctx) {
  const meter = ctx.meter;
  if (typeof meter?.adjust !== 'function' || typeof meter?.read !== 'function') return null;
  const districts = ctx.geography?.districts?.districts ?? [];
  const portfolio = createPortfolio({
    storage: ctx.storage ?? null, meter, locks: globalThis.navigator?.locks ?? null, seed: newSeed(), places: placesOf(districts),
  });
  const touch = () => Boolean(ctx.touchScreen?.matches);

  // (game days added by advance(): tests only)
  let offset = 0;
  const today = () => gameDay(Date.now()) + offset;
  let endsAt = Infinity, ready = false, turning = false;
  const told = { stakes: 0, exits: 0, folds: 0, notes: 0, buzz: 0, taught: false };

  // One change at a time from this tab (the portfolio also takes the lock across tabs).
  let chain = Promise.resolve();
  function serial(fn) {
    const p = chain.then(fn);
    chain = p.catch((error) => { console.warn('[angel]', error); });
    return p;
  }

  /** The endings of a game day lived here are told once, by the tab that lived it. */
  function tell(said) {
    for (const x of said ?? []) {
      // (price and mult are more than game-events.mjs lists: what a feat would read, "a 10x exit")
      if (x.type === 'exit') { told.exits++; ctx.emit('angel', { id: x.id, deal: x.deal, kind: 'exit', title: x.title, cents: x.cents, xp: x.xp, price: x.price, mult: x.mult }); }
      else if (x.type === 'fold') { told.folds++; ctx.emit('angel', { id: x.id, deal: x.deal, kind: 'fold', title: x.title, cents: 0, xp: 0, price: x.price, mult: 0 }); }
    }
  }
  /** Live the game days up to today (a day the game was away, or the midnight it was open through). */
  const live = () => serial(async () => {
    const said = await portfolio.toDay(today());
    endsAt = dayEndsAt(gameDay(Date.now()));
    tell(said);
    return said;
  });
  serial(() => portfolio.recover()).then(live).then(() => { ready = true; }, (error) => { console.warn('[angel] start', error); ready = true; });

  // (another tab changed the record: read it again, so the page and the buzz check see it)
  const onStorage = (e) => { if (e.key === STORE_KEY) portfolio.refresh(); };
  try { globalThis.addEventListener?.('storage', onStorage); } catch { /* no window: tests */ }

  // ---------------------------------------------------------------- a stake (the page's confirm, and the test hook)
  function stake(dealId) {
    return serial(() => portfolio.stake(dealId)).then((out) => {
      if (out?.ok) {
        const s = out.stake;
        told.stakes++;
        // (open: the stakes open now, this one in: "four at once" for a feat)
        const open = portfolio.view().stakes.filter((x) => x.state === 'open').length;
        ctx.emit('angel', { id: bookingId(s.id, 'stake'), deal: s.id, kind: 'stake', title: s.name, cents: -s.price, xp: 0, price: s.price, open });
      }
      return out;
    });
  }
  const page = createPage({
    view: portfolio.view, version: portfolio.version, refresh: portfolio.refresh, balance: portfolio.balance, available: portfolio.available,
    canStake: (id, cash) => canStake(portfolio.view(), id, cash ?? portfolio.available()), stake, touch,
  });

  // ---------------------------------------------------------------- buzz: the city talks about a startup
  function where() {
    let g = null;
    try { g = ctx.get?.() ?? null; } catch { g = null; }
    const p = g?.walking ?? g?.car ?? null;
    return p && Number.isFinite(p.x) && Number.isFinite(p.z) ? p : null;
  }
  ctx.on?.((e) => {
    if (!ready || (e.type === 'lost' && e.returned !== true)) return;
    const p = where();
    const district = p ? districtAt(districts, p.x, p.z) : null;
    if (!district) return;
    portfolio.buzz(district).then((out) => { told.buzz += out?.length ?? 0; }, () => {});
  }, BUZZ_EVENTS);

  // ---------------------------------------------------------------- the notes
  let checked = -Infinity, freeSince = null, lastNote = -Infinity, noting = false, teachAt = 0;
  function headlineNote(ms) {
    noting = true;
    lastNote = ms;
    portfolio.note().then((n) => {
      if (!n) return;
      told.notes++; lastNote = nowMs();
      ctx.notes?.note?.({ kind: 'angel', label: 'Portfolio', key: 'angel', priority: 0, title: n.title, line: n.line, tone: n.tone, glyph: n.glyph, ms: 4200 });
    }, () => {}).finally(() => { noting = false; });
  }
  function teachNote(ms) {
    teachAt = ms + TEACH_EVERY_MS;
    const rec = portfolio.view();
    if (rec.taught || rec.stakes.length || rec.totals.stakes || !rec.deals.length) return;
    const cheapest = Math.min(...rec.deals.map((d) => d.price));
    if (portfolio.available() < cheapest || !(ctx.notes?.mayIntroduce?.() ?? true)) return;
    noting = true;
    portfolio.teach().then((ok) => {
      if (!ok) return;
      told.taught = true; lastNote = nowMs();
      ctx.notes?.note?.({ kind: 'angel', label: 'Portfolio', key: 'angel', priority: 1, glyph: '$', tone: 'mint', ms: 5200, intro: true,
        title: 'Startups are raising', line: 'Back one from ' + money(cheapest) + ': ' + (touch() ? 'tap the star' : 'press I') + ', then Portfolio.' });
    }, () => {}).finally(() => { noting = false; });
  }

  function frame(f) {
    const ms = nowMs();
    page.frame(ms);
    const free = Boolean(f.state?.free);
    if (!free) freeSince = null;
    else if (freeSince === null) freeSince = ms;
    if (!ready || ms - checked < CHECK_MS) return;
    checked = ms;
    if (!turning && Date.now() >= endsAt) {
      turning = true;
      // (a day that could not be lived is tried again in a minute, not every check)
      live().catch(() => { endsAt = Date.now() + 60_000; }).finally(() => { turning = false; });
    }
    if (!free || noting || turning || ms - freeSince < SETTLE_MS || ms - lastNote < GAP_MS) return;
    const rec = portfolio.view();
    if (rec.day !== null && rec.news.some((x) => x.day === rec.day) && (rec.noted.day !== rec.day || rec.noted.n < 2)) headlineNote(ms);
    else if (!rec.taught && ms >= teachAt && ms - freeSince >= TEACH_AFTER_MS) teachNote(ms);
  }

  // ---------------------------------------------------------------- what the game and the tests read
  function info() {
    const rec = portfolio.view();
    return {
      day: rec.day, today: today(), offset, ready, key: rec.key, persistent: portfolio.persistent(), balance: portfolio.balance(),
      deals: rec.deals.map((d) => ({ id: d.id, name: d.name, pitch: d.pitch, round: d.round, district: d.district, place: d.place, price: d.price, closes: d.closes })),
      stakes: rec.stakes.map((s) => ({ id: s.id, name: s.name, round: s.round, district: s.district, price: s.price, state: s.state, age: s.age, len: s.len, told: s.told, buzz: s.buzz })),
      past: rec.past.map((p) => ({ id: p.id, name: p.name, round: p.round, price: p.price, fate: p.fate, cents: p.cents, paid: p.paid, day: p.day })),
      pending: rec.pending.map((p) => ({ id: p.id, kind: p.kind, cents: p.cents })),
      totals: { ...rec.totals }, news: rec.news.length, noted: { ...rec.noted }, taught: rec.taught, told: { ...told }, page: page.info(),
    };
  }

  return {
    frame,
    info,
    /** Stake in an open deal now, as the page's confirm does: { ok, reason, short, stake? } (tests). */
    stake,
    /** Move the game day on by `days` and live them (tests): resolves to info(). */
    advance(days = 1) {
      offset += Math.max(0, Math.floor(Number(days) || 0));
      return live().then(() => info());
    },
    sections: [{ id: 'portfolio', title: 'Portfolio', order: 25, badge: page.badge, render: page.render }],
    summary() {
      const t = portfolio.view().totals;
      if (!t.stakes) return [];
      return [{ id: 'angel-stakes', label: 'Angel stakes', value: t.stakes, detail: 'in ' + money(t.in) + ' · back ' + money(t.out) + (t.exits ? ' · ' + t.exits + (t.exits === 1 ? ' exit' : ' exits') : '') }];
    },
  };
}
