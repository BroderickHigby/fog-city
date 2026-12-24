// waterfront/lost-found: what riders leave in the cab (wave 4). Now and then, after a fare the player drove, the rider
// has left something on the back seat: a note says what, and a line on the HUD shows how far the owner is and the clock.
// Take it back (stop by the owner, or end a fare a block from them) and it pays a line of its own ('lost:<item>-<n>.<key>')
// and the event `lost` (career XP); let the clock run out, or keep it on purpose, and it goes to the shelf.
// (waterfront/loops attaches this module: see loops/index.js for the contract.)
//
//   items.mjs   the thirty things: name, glyph, the line when found, the owner's thanks, the line on the shelf
//   spots.mjs   where an owner can wait: the middle of a block on a named street, built in slices; the districts
//   rules.mjs   when a rider leaves something, which thing, the terms, the clock, the return judge, the words
//   record.mjs  the record 'fog-city-lostfound.v1': the item carried, given back, kept, the pay owed and booked
//   card.js     the line on the driving HUD (left column, order 14): an offer for a few seconds, back while the player
//               follows it or is near the owner (loops/offer.mjs); a click sets the waypoint
//   layer.js    the owner on the city map (__fogPlayground.addMapLayer)
//   page.js     the "Lost and found" page of the Career panel (order 55): the item now, the returns, the shelf
//
// This file is the join: it reads the game each frame, keeps the drop point of the fare in progress (the `fare` event
// comes after the fare is over), asks the rules, books the pay at a quiet moment, and tells the game (event, notes).
// Tests: __fogLoops.module('lostfound').info(), leave(itemId?), keep(), spot().
// What it never does: change a fare, its pay or its rider, steer the car, or book pay during a race, a Playground run
// or card, or the fare shift's result card (the pay then waits in the record, owed, and is booked at the first quiet
// frame after; a reload in between pays it then, once).
import { money } from '../loops/ui.js';
import { createOffer } from '../loops/offer.mjs';
import { itemOf } from './items.mjs';
import { createSpots, districtAt, pickSpot } from './spots.mjs';
import { AFTER_TICKS, RING, gateOf } from './rules.mjs';
import { createLostFound } from './record.mjs';
import { createCard } from './card.js';
import { createLayer } from './layer.js';
import { createPage } from './page.js';

/** The record is written this long (s) after a change at the latest, and this often while only the clock moved. */
const WRITE_S = 2, IDLE_WRITE_S = 10;
/** The line says this long (sim ticks, 5 s) that something was left in the cab, before the way to its owner. */
const NEWS_TICKS = 300;
/** The spot list takes this many edges a frame until it is ready (about 40 frames, a few tenths of a millisecond each). */
const BUILD_EDGES = 400;
/** The last few fares' drop points and claims are kept (the `fare` event comes when the fare is over). */
const TRIPS = 6;
/** A rider's claim (regulars/) is looked at this often while they ride (ticks). */
const CLAIM_EVERY = 30;

function newSeed() {
  try { return globalThis.crypto.getRandomValues(new Uint32Array(1))[0] || 1; }
  catch { return ((Date.now() % 2147483647) ^ Math.floor((globalThis.performance?.now() ?? 0) * 1000)) >>> 0 || 1; }
}

export function attachLostFound(ctx) {
  const roads = ctx.roads ?? ctx.geography?.roads ?? null;
  if (!roads?.nodes?.length || !roads?.edges?.length) return null;
  const world = ctx.geography?.world ?? ctx.world ?? null;
  const districts = ctx.geography?.districts ?? null;
  const spots = createSpots(roads);
  const lf = createLostFound({ storage: ctx.storage ?? null, seed: newSeed() });
  const touch = () => Boolean(ctx.touchScreen?.matches);

  // ---------------------------------------------------------------- the world's water (loaded at start)
  let water = null;
  import('../../src/sim/world.ts').then((m) => { if (world && typeof m.groundWater === 'function') water = (x, z) => m.groundWater(world, x, z); }).catch(() => {});

  /** The owner's spot for a new item: rules.mjs RING from the drop-off, dry, away from the last owners. */
  function place(drop, rand, avoid) {
    if (!spots.ready()) spots.build(Infinity);
    const p = pickSpot(spots, drop, rand, { min: RING.min, max: RING.max, water, avoid });
    if (!p) return null;
    return { ...p, district: districtAt(districts, p.x, p.z)?.name ?? null };
  }

  // ---------------------------------------------------------------- the fares: where each ended, who had the rider
  const trips = []; // [{ id, x, z, claimed }]
  const tripOf = (id) => trips.find((t) => t.id === id) ?? null;
  let claimTicks = 0, lastDrop = null;
  function watchFare(g, ticks) {
    const fare = g?.fare;
    if (!fare?.tripId || !fare.drop || !Number.isFinite(fare.drop.x)) return;
    let t = tripOf(fare.tripId);
    if (!t) {
      t = { id: fare.tripId, x: fare.drop.x, z: fare.drop.z, claimed: false };
      trips.push(t);
      if (trips.length > TRIPS) trips.shift();
      claimTicks = CLAIM_EVERY;
    }
    // (regulars/ claims 'rider:<tripId>' while its rider rides: that rider leaves nothing here; it may let go at the drop-off)
    if (fare.phase === 'drop' && (claimTicks += ticks) >= CLAIM_EVERY) {
      claimTicks = 0;
      const owner = ctx.claimed?.('rider:' + fare.tripId) ?? null;
      if (owner && owner !== 'lostfound') t.claimed = true;
    }
  }
  const pending = [];
  ctx.on?.((e) => {
    let drop = null, claimed = false;
    try {
      const fare = ctx.get?.().fare;
      if (fare?.tripId && fare.tripId === e.tripId && fare.drop && Number.isFinite(fare.drop.x)) drop = { x: fare.drop.x, z: fare.drop.z };
    } catch { drop = null; }
    const t = tripOf(e.tripId);
    if (!drop && t) drop = { x: t.x, z: t.z };
    const owner = ctx.claimed?.('rider:' + e.tripId) ?? null;
    claimed = Boolean(t?.claimed) || Boolean(owner && owner !== 'lostfound');
    if (drop) lastDrop = drop;
    pending.push({ e, drop, claimed });
    if (pending.length > 8) pending.shift();
  }, ['fare']);

  // ---------------------------------------------------------------- the waypoint
  const pg = () => globalThis.__fogPlayground ?? null;
  function target() { const c = lf.live(); return c ? { x: c.x, z: c.z } : null; }
  function go() {
    const p = target(), set = pg()?.setWaypoint;
    if (!p || typeof set !== 'function') return false;
    offer.look();
    try { return Boolean(set(p)); } catch { return false; }
  }
  /** The waypoint is ours when it stands at the owner's spot: it goes with the item. */
  function waypointAt(p) {
    if (!p) return false;
    let w = null;
    try { w = pg()?.waypoint?.() ?? null; } catch { w = null; }
    return Boolean(w && !w.id && Number.isFinite(w.x) && Math.hypot(w.x - p.x, w.z - p.z) < 60);
  }

  // ---------------------------------------------------------------- the views
  const offer = createOffer(() => waypointAt(target()));
  const card = createCard({ go });
  ctx.hud?.slot?.('left', card.node, { order: 14 });
  const layer = createLayer({ carried: () => lf.live(), item: itemOf, pick: target, touch });
  let layerAdded = false, nextTry = 0;
  const look = { clock: false, judge: false, foot: false, shift: false, car: null, walker: null };
  const carLook = { x: 0, z: 0, speed: 0 }, footLook = { x: 0, z: 0 };
  /** Metres from the player (the car, or the walker on foot) to the owner, or null. */
  function awayNow() {
    const c = lf.live();
    if (!c) return null;
    const p = look.walker ?? look.car;
    return p ? Math.hypot(p.x - c.x, p.z - c.z) : null;
  }
  const page = createPage({
    carried: () => lf.carried(), item: itemOf, away: awayNow, totals: () => lf.totals(), shelf: () => lf.shelf(), log: () => lf.log(),
    go, keep: () => { const said = lf.keep(); tell(said); return said.length > 0; }, touch,
    // (the clock waits in a fare shift: the panel itself is no hold, so the shift is what the page can name)
    paused: () => Boolean(lf.carrying() && look.shift),
  });

  // ---------------------------------------------------------------- pay at a quiet moment
  const booking = new Set();
  const shiftCard = () => Boolean(globalThis.document?.body?.classList.contains('sticky-shift-card'));
  function settle() {
    for (const line of lf.owed()) {
      if (booking.has(line.id)) continue;
      booking.add(line.id);
      let booked;
      try { booked = Promise.resolve(ctx.meter.adjust(line.id, line.cents)); } catch { booking.delete(line.id); continue; }
      booked.then(() => { lf.booked(line.id); }, () => {}).finally(() => booking.delete(line.id));
    }
  }

  // ---------------------------------------------------------------- telling the game
  const note = (n) => { try { ctx.notes?.note?.({ kind: 'lostfound', label: 'Lost and found', ...n }); } catch { /* the notes are optional */ } };
  const emit = (detail) => { try { ctx.emit?.('lost', detail); } catch { /* listeners never break the game */ } };
  let ended = null; // { state, c, item, cents, ticks } the line's last few seconds after an end
  let newsLeft = 0; // (sim ticks the line still says that something was left in the cab; they wait while it is not on the screen)
  /** Told once: on the line, or in a note while the line can not show ('over': how it ended). */
  const seen = (cls = 'over') => Boolean(ctx.hud?.shows?.(card.node, cls));
  function tell(said) {
    for (const s of said) {
      const item = s.item, c = s.c;
      if (!item || !c) continue;
      if (s.type === 'left') {
        ended = null;
        offer.make();
        // (the line tells it when it shows, after a fare's calm screen too; the first one ever gets a note: what to do with it)
        const first = !lf.taught();
        newsLeft = first ? 0 : NEWS_TICKS;
        if (first) {
          lf.teach();
          note({ title: 'Left in the cab: ' + item.name, line: 'Drive it back for a tip, or keep it.', tone: 'blue', glyph: item.glyph, key: 'lostfound', priority: 1, ms: 6500 });
        }
      } else if (s.type === 'returned') {
        emit({ id: s.id, item: c.item, title: item.name, returned: true, cents: s.cents, xp: s.xp });
        const how = s.how === 'drop' ? 'Ran it over' : s.how === 'foot' ? 'Handed back' : 'Given back';
        if (!seen()) note({ title: how + ': +' + money(s.cents), line: '“' + item.thanks + '”', tone: 'mint', glyph: item.glyph, key: 'lostfound', priority: 1, ms: 5200 });
        ended = { state: 'returned', c, item, cents: s.cents, ticks: AFTER_TICKS };
        if (waypointAt(c)) try { pg()?.clearWaypoint?.(); } catch { /* the waypoint is the Playground's */ }
      } else if (s.type === 'kept') {
        emit({ id: s.id, item: c.item, title: item.name, returned: false, cents: 0, xp: 0 });
        if (!seen()) note({ title: (s.why === 'clock' ? 'Yours now: ' : 'Kept: ') + item.name, line: 'On your shelf: “' + item.shelf + '”', tone: 'violet', glyph: item.glyph, key: 'lostfound', priority: 1, ms: 5200 });
        ended = { state: 'kept', c, item, cents: 0, ticks: AFTER_TICKS };
        if (waypointAt(c)) try { pg()?.clearWaypoint?.(); } catch { /* the waypoint is the Playground's */ }
      }
    }
    if (said.length) { wrote = -Infinity; }
  }

  // ---------------------------------------------------------------- the frame
  let wrote = 0;
  const write = () => { lf.flush(); };
  const leaving = () => { if (lf.dirty() || lf.carrying()) write(); };
  globalThis.addEventListener?.('pagehide', leaving);
  globalThis.document?.addEventListener?.('visibilitychange', () => { if (globalThis.document.hidden) leaving(); });

  function read(g) {
    const car = g?.car;
    if (car && Number.isFinite(car.x) && Number.isFinite(car.z)) { carLook.x = car.x; carLook.z = car.z; carLook.speed = car.speed ?? 0; look.car = carLook; } else look.car = null;
    const w = g?.walking;
    if (w && Number.isFinite(w.x) && Number.isFinite(w.z)) { footLook.x = w.x; footLook.z = w.z; look.walker = footLook; } else look.walker = null;
  }
  const view = { state: 'carry', c: null, item: null, away: null, cents: 0, paused: false, news: false, up: true, mine: false, near: false };

  function frame(f) {
    if (!spots.ready()) spots.build(BUILD_EDGES);
    if (!layerAdded && f.t >= nextTry) {
      nextTry = f.t + 2;
      try { const add = pg()?.addMapLayer; if (typeof add === 'function') { add(layer); layerAdded = true; } } catch (error) { console.warn('[lostfound] map layer', error); layerAdded = true; }
    }
    const g = f.g;
    watchFare(g, f.ticks);
    while (pending.length) {
      const p = pending.shift();
      tell(lf.fare(p.e, { drop: p.drop, claimed: p.claimed, place }));
    }
    read(g);
    gateOf(f.state, g, look);
    look.shift = Boolean(f.state?.shift);
    if (lf.carrying()) { const said = lf.step(f.ticks, look); if (said.length) tell(said); }
    // the HUD line
    const c = lf.live();
    if (c) {
      if (newsLeft > 0 && seen('news')) newsLeft -= f.ticks;
      view.state = 'carry'; view.c = c; view.item = itemOf(c.item); view.away = awayNow(); view.cents = c.cents; view.paused = !look.clock; view.news = newsLeft > 0;
      view.up = offer.shows(view.away, false, f.ticks, ctx.hud?.onScreen?.(card.node) ? f.ticks : 0) || view.news;
      view.mine = offer.mine(); view.near = offer.near();
      card.frame(view);
    } else if (ended && (ended.ticks -= f.ticks) > 0) {
      view.state = ended.state; view.c = ended.c; view.item = ended.item; view.away = null; view.cents = ended.cents; view.paused = false; view.up = true;
      card.frame(view);
    } else { ended = null; card.frame(null); }
    // pay: never in a race, a Playground run or card, or the shift's result card
    const s = f.state;
    if (lf.hasOwed() && !s.racing && !s.run && !s.card && !shiftCard()) settle();
    if (lf.dirty() ? f.t - wrote >= WRITE_S : lf.carrying() && f.t - wrote >= IDLE_WRITE_S) { wrote = f.t; write(); }
  }

  /** The carried item as tests and pictures read it (plain values only). */
  function carriedInfo() {
    const c = lf.live();
    if (!c) return null;
    const item = itemOf(c.item), away = awayNow();
    return { n: c.n, item: c.item, name: item?.name ?? null, x: Math.round(c.x * 10) / 10, z: Math.round(c.z * 10) / 10, street: c.street, district: c.district, place: c.place,
      d: c.d, left: c.left, total: c.total, cents: c.cents, xpFirst: c.xpFirst, xpAgain: c.xpAgain, trip: c.trip, away: away === null ? null : Math.round(away) };
  }

  return {
    frame,
    /** For tests and pictures: the item carried, the record's counts, the spot list, the views. */
    info: () => ({ carried: carriedInfo(), totals: lf.totals(), record: lf.info(), owed: lf.owed().map((o) => o.id), spots: spots.info(), water: Boolean(water),
      card: card.info(), offer: offer.info(), layer: { added: layerAdded, ...layer.info() }, gate: { clock: look.clock, judge: look.judge, foot: look.foot } }),
    /** Test hook: the last fare's rider (or, with no fare yet, one at the cab) leaves `itemId` (or the next item) now. */
    leave(itemId = null) {
      let drop = lastDrop;
      if (!drop) { try { const car = ctx.get?.().car; if (car) drop = { x: car.x, z: car.z }; } catch { drop = null; } }
      const said = lf.leave(drop, place, itemId);
      tell(said);
      return carriedInfo();
    },
    /** Test hook and the page's button: keep the carried item for the shelf. Returns its id, or null. */
    keep() { const said = lf.keep(); tell(said); return said[0]?.c?.item ?? null; },
    /** The owner's spot { x, z } (tests: put the car there), or null. */
    spot: target,
    /** Set the waypoint to the owner (the line's click). */
    waypoint: go,
    sections: [{ id: 'lostfound', title: 'Lost and found', order: 55, badge: page.badge, render: page.render }],
    summary() {
      const t = lf.totals();
      return [
        { id: 'lost-returned', label: 'Lost items given back', value: t.returns, ...(t.paid ? { detail: money(t.paid) + ' in thanks' } : {}) },
        { id: 'lost-shelf', label: 'Lost and found shelf', value: t.shelf, of: t.of },
      ];
    },
  };
}
