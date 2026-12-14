// Gigs: three open goals at a time, one small, one medium, one large. Each names one thing the game
// already has (a fare, a race, a Playground medal, a postcard, new streets, a banked chain, a relic),
// counts it from the game's events, and pays cash when done; then a new gig takes its slot.
// (waterfront/loops attaches this module: see loops/index.js for the contract.)
//
//   places.mjs     the districts and Playground names a gig can say
//   templates.mjs  the 58 gigs: what each counts, what it pays, when the game can offer it
//   rules.mjs      an event moves a gig, the seeded deal, the swap, the record (localStorage 'fog-city-gigs.v1')
//   tracker.js     the three lines on the driving HUD (left column, order 10)
//   page.js        the Gigs page of the Career panel
//
// This file is the join: it listens to the game's events, books the pay, tells the game ('gig' event, a
// note), and looks at what the game has on offer each time a gig is dealt (which modules are attached,
// the Playground's list and medals, the album, today's shift, an open rematch, where the cab is).
// What a module of this wave has (streets left, relics left) is learned from its events, never asked.
import { money } from '../loops/ui.js';
import { createGigs, emptyOffer, placeFor } from './rules.mjs';
import { SIZE_NAME, SIZES, TYPES, titleOf } from './templates.mjs';
import { createTracker } from './tracker.js';
import { createPage } from './page.js';

/** The record is written this long (s) after a change at the latest, and this often while only the play time moved. */
const WRITE_S = 2, IDLE_WRITE_S = 30;
const WALK = new Set(['stairs', 'path']);

// (a new record's seed: the deal is replayed from it, so it is drawn once and kept in the record)
function newSeed() {
  try { return globalThis.crypto.getRandomValues(new Uint32Array(1))[0] || 1; }
  catch { return ((Date.now() % 2147483647) ^ Math.floor((globalThis.performance?.now() ?? 0) * 1000)) >>> 0 || 1; }
}

export function attachGigs(ctx) {
  const gigs = createGigs({ storage: ctx.storage ?? null, seed: newSeed() });

  // ---------------------------------------------------------------- what the game has on offer
  // The road graph's totals, counted once when the page is idle (until then the templates use round numbers).
  const roadTotals = { blocks: 0, names: 0 };
  (globalThis.requestIdleCallback ?? ((fn) => setTimeout(fn, 1500)))(() => {
    try {
      const names = new Set();
      let blocks = 0;
      for (const e of ctx.roads?.edges ?? []) { if (WALK.has(e.kind)) continue; blocks++; if (e.name) names.add(e.name); }
      roadTotals.blocks = blocks; roadTotals.names = names.size;
    } catch { /* the round numbers stay */ }
  });

  /** Read the game. Each hook is optional and may be broken: a part that cannot be read is simply not on offer. */
  function offerNow() {
    const o = emptyOffer();
    try {
      const mods = globalThis.__fogLoops?.modules?.() ?? [];
      o.flow = mods.includes('flow'); o.streets = mods.includes('streets'); o.relics = mods.includes('relics');
    } catch { /* none of them */ }
    try {
      const playground = globalThis.__fogPlayground;
      if (playground?.list) {
        const bests = playground.state?.().bests ?? {};
        for (const c of playground.list()) {
          if (!c?.id || !c.kind) continue;
          o.challenges.push({ id: c.id, kind: c.kind, district: c.district ?? null, name: c.name ?? null, x: c.start?.x, z: c.start?.z });
          if (bests[c.id]?.medal) o.medals[c.id] = bests[c.id].medal;
        }
      }
    } catch { o.challenges = []; o.medals = {}; }
    try {
      const album = globalThis.__album?.info?.();
      if (album && Number.isFinite(album.total)) o.postcardsLeft = Math.max(0, album.total - (Array.isArray(album.found) ? album.found.length : Number(album.found) || 0));
    } catch { /* no album */ }
    try {
      // (today's shift is loaded and not driven yet today: the gig sends the player to it once a day at most)
      const daily = globalThis.__daily?.info?.();
      o.daily = Boolean(daily?.shift) && !daily.record?.days?.[daily.day];
    } catch { /* no daily shift */ }
    try {
      const rivals = globalThis.fogCityProgress?.info?.().store?.rivals ?? {};
      for (const id in rivals) if (rivals[id]?.step === 2 && rivals[id].rematch !== 'won') o.rematch = true;
    } catch { /* no rivals */ }
    try {
      const car = ctx.get?.().car;
      if (car && Number.isFinite(car.x) && Number.isFinite(car.z)) o.here = { x: car.x, z: car.z };
    } catch { /* no place to measure from */ }
    o.blocks = roadTotals.blocks; o.names = roadTotals.names;
    return o;
  }

  // ---------------------------------------------------------------- the views
  const tracker = createTracker({ gigs, open: () => ctx.panel?.open?.('gigs') ?? false });
  ctx.hud?.slot?.('left', tracker.node, { order: 10 });

  // (a page draws three cards at once: they share one look at the game)
  let looked = null, lookedAt = -1e9;
  const look = () => { const now = globalThis.performance?.now() ?? 0; if (!looked || now - lookedAt > 400) { looked = offerNow(); lookedAt = now; } return looked; };
  const page = createPage({
    gigs,
    swap(size) {
      const out = gigs.swap(size, offerNow());
      if (out.ok) { tracker.dealt([size]); looked = null; }
      return out;
    },
    place(gig) {
      const setWaypoint = globalThis.__fogPlayground?.setWaypoint;
      if (typeof setWaypoint !== 'function') return null;
      const spot = placeFor(gig, look());
      if (!spot) return null;
      return { name: spot.name, go: () => Boolean(setWaypoint(spot.id ? { id: spot.id } : { x: spot.x, z: spot.z })) };
    },
  });

  // ---------------------------------------------------------------- pay
  const booking = new Set();
  /** Book every pay line the record still owes. The wallet takes an id once, so asking twice pays once. */
  function book() {
    for (const line of gigs.owed()) {
      if (booking.has(line.id)) continue;
      booking.add(line.id);
      let booked;
      try { booked = Promise.resolve(ctx.meter.adjust(line.id, line.cents)); } catch { booking.delete(line.id); continue; }
      booked.then(() => { gigs.settled(line.id); }, () => {}).finally(() => booking.delete(line.id));
    }
  }

  ctx.on?.((e) => {
    for (const moved of gigs.event(e)) {
      if (!moved.done) continue;
      const g = moved.gig, title = titleOf(g);
      book();
      ctx.emit?.('gig', { id: gigs.payId(g), title, size: moved.size, cents: g.cents });
      // (a large gig is a session's project: its pay is a big moment)
      ctx.notes?.note?.({ title: 'Paid ' + money(g.cents), line: title, kind: 'gig', tone: 'mint', glyph: '✓', priority: moved.size === 'L' ? 2 : 1 });
    }
  }, TYPES);

  // ---------------------------------------------------------------- the frame
  function deal() {
    const sizes = gigs.deal(offerNow());
    if (!sizes.length) return;
    tracker.dealt(sizes);
    looked = null;
    if (!gigs.taught()) {
      gigs.teach();
      ctx.notes?.note?.({ title: 'Gigs pay cash', line: 'Three are open at a time. Finish one and a new one comes.', kind: 'gig', tone: 'gold', glyph: 'G', priority: 1, ms: 5200 });
    }
  }

  let started = false, hud = null, wrote = 0, wroteTicks = gigs.ticks();
  const write = () => { wroteTicks = gigs.ticks(); gigs.flush(); };
  const leaving = () => { if (gigs.dirty() || gigs.ticks() !== wroteTicks) write(); };
  globalThis.addEventListener?.('pagehide', leaving);
  globalThis.document?.addEventListener?.('visibilitychange', () => { if (document.hidden) leaving(); });

  function frame(f) {
    if (!started) {
      // (the first frame: every module is attached now, so what is on offer can be told)
      started = true;
      hud = ctx.$?.('hud') ?? globalThis.document?.getElementById('hud') ?? null;
      let career = false;
      try { career = Boolean(globalThis.__fogLoops?.modules?.().includes('career')); } catch { career = false; }
      tracker.setClickable(career);
      book();
    }
    const showing = !f.state.hold && !(hud && hud.hidden);
    if (gigs.step(f.ticks, showing)) deal();
    tracker.frame(f.ticks, showing);
    page.frame();
    if (f.t - wrote >= WRITE_S && (gigs.dirty() || (f.t - wrote >= IDLE_WRITE_S && gigs.ticks() !== wroteTicks))) { wrote = f.t; write(); }
  }

  return {
    frame,
    /** { slots: [{ id, size, title, have, need, cents, done, tpl, type, arg }], done, paidCents, swapIn (sim ticks), tracker, page }. */
    info: () => ({ ...gigs.info(), tracker: tracker.info(), page: page.isOpen() }),
    summary() {
      const t = gigs.totals();
      const detail = SIZES.filter((s) => t.sizes[s] > 0).map((s) => t.sizes[s] + ' ' + SIZE_NAME[s].toLowerCase()).join(' · ');
      return [
        { id: 'gigs-done', label: 'Gigs done', value: t.done, ...(detail ? { detail } : {}) },
        { id: 'gig-pay', label: 'Gig pay', value: money(t.paidCents) },
      ];
    },
    sections: [{ id: 'gigs', title: 'Gigs', order: 10, badge: page.badge, render: page.render }],
  };
}
