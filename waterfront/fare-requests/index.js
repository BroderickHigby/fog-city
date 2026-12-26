// waterfront/fare-requests: what a rider asks for on the way. When a rider gets in (the game's fare goes from
// 'pickup' to 'drop'), they may ask for one thing: the scenic way past a sight, to be there early, not to spill
// their drink, quiet for their call, a little air, a drift. At the drop-off (the game's 'fare' event with the
// same tripId) the request is judged: met, it pays a tip line of its own ('request:<trip>'); met or not, the
// event 'request' (career XP) and a short note. (waterfront/loops attaches this module: see loops/index.js.)
//
//   rules.mjs   the kinds, which one a rider asks for, the judge, the tip, the words
//   sights.mjs  the sights a cab can drive past
//   record.mjs  the record (localStorage 'fog-city-requests.v1'): counts, the last kind, owed and booked tips
//   card.js     the HUD card (left column, order 12) while the rider is aboard
//   page.js     the Requests page of the Career panel
//
// What it never does: change the fare's pay, clock, rider or route, steer the car, or pay during a race, a
// Playground run or card, or the fare shift's result card (a tip judged then waits in the record, owed, and is
// booked at the first quiet frame after; a reload in between pays it then, once).
// The horn is not in the game's state, so this module counts the game's own horn inputs as main.js reads them:
// H (not with Alt, Ctrl or Command, not typed into a field or the menu), the touch horn, a click of the pad's right stick.
import { padHorn } from '../pad-buttons.mjs';
import { money } from '../loops/ui.js';
import { KINDS, chooseRequest, createJudge, createMoments, cardKey, cardText, riderLine, routeFacts, stepJudge, tipFor, verdict, verdictLine } from './rules.mjs';
import { SIGHTS } from './sights.mjs';
import { createRecord } from './record.mjs';
import { createCard } from './card.js';
import { createPage } from './page.js';

/** The record is written this long (s) after a change at the latest. */
const WRITE_S = 2;
/** The rider says what they want this long after they get in (sim ticks): after the fare shift's own passenger toast. */
const ASK_AFTER = 270;
/** How long a boarding waits for the fare shift to tell the rider's mood (sim ticks). */
const MOOD_WAIT = 60;
/** A request whose fare went away without a drop-off (sim ticks) is let go quietly. */
const LOST_AFTER = 180;

export function attachFareRequests(ctx) {
  const record = createRecord(ctx.storage ?? null);
  const card = createCard();
  ctx.hud?.slot?.('left', card.node, { order: 12 });
  const page = createPage({ totals: () => record.totals() });

  let active = null; // { tripId, kind, judge, moment, quote, ticks, asked, lost, title }
  let pending = null; // { tripId, ticks, polled } a rider aboard, the mood not known yet
  let seenTrip = null; // the last trip whose boarding was handled
  let forced = null; // a test's chosen kind for the next rider (api.ask)
  let horns = 0, padHeld = false;
  const misses = []; // notes for requests not met, shown at the next quiet frame
  let lastDecision = null;

  // ------------------------------------------------------------------ the horn, as main.js reads it
  const field = (t) => t instanceof Element && (t.closest('input, textarea, select, [contenteditable="true"]') || globalThis.document?.getElementById('options')?.contains(t));
  const honk = () => { const s = ctx.state?.(); if (s?.driving && !s.menu) horns++; };
  globalThis.addEventListener?.('keydown', (e) => {
    if (e.repeat || e.altKey || e.ctrlKey || e.metaKey || (e.key ?? '').toLowerCase() !== 'h' || field(e.target)) return;
    honk();
  });
  try { globalThis.document?.querySelector('#touch [data-key="horn"]')?.addEventListener('pointerdown', honk); } catch { /* no touch layout */ }
  function pollPad() {
    let pressed = false;
    try { for (const pad of globalThis.navigator?.getGamepads?.() ?? []) if (padHorn(pad)) { pressed = true; break; } } catch { pressed = false; }
    if (pressed && !padHeld) honk();
    padHeld = pressed;
  }

  // ------------------------------------------------------------------ the rider gets in
  function moodNow(tripId) {
    try {
      if (!globalThis.document?.body?.classList.contains('sticky-shift')) return { known: true, mood: null };
      const cur = globalThis.__sticky?.info?.()?.shift?.current;
      if (cur?.tripId === tripId) return { known: true, mood: cur.mood ?? null };
    } catch { return { known: true, mood: null }; }
    return { known: false, mood: null };
  }
  function decide(g, mood) {
    const fare = g.fare;
    let rides = 1;
    try { rides = ctx.meter?.read?.().rides ?? 1; } catch { rides = 1; }
    const route = routeFacts(fare.streetRoute, fare.pickup?.s, fare.drop?.s, SIGHTS, typeof ctx.ground === 'function' ? ctx.ground : null);
    const driven = g.mode === 'driver' && !g.autopilot && fare.manual !== false;
    const facts = { tripId: fare.tripId, firstFare: rides === 0, driven, mood, last: record.last(), dry: record.dry(), route, allowance: fare.allowance ?? 0 };
    let choice = chooseRequest(facts);
    if (forced && driven && (forced !== 'scenic' || route.sight)) choice = { kind: forced, sight: forced === 'scenic' ? route.sight : null };
    forced = null;
    lastDecision = { tripId: fare.tripId, kind: choice.kind, why: choice.why ?? null, mood, sight: route.sight?.id ?? null, off: route.sight?.off ?? null, crest: route.crest };
    // (a fare the game drives can have no request: it does not count toward the dry run)
    if (driven) record.boarded(choice.kind);
    if (!choice.kind) return;
    const judge = createJudge(choice.kind, { car: g.car, fare, horns, sight: choice.sight });
    const title = choice.kind === 'scenic' && choice.sight ? KINDS.scenic.title + ' · ' + choice.sight.name : KINDS[choice.kind].title;
    active = { tripId: fare.tripId, kind: choice.kind, judge, moment: createMoments(), quote: fare.quoteCents ?? 0, ticks: 0, asked: false, lost: 0, title, line: riderLine(choice.kind, fare.tripId, choice.sight) };
  }

  // ------------------------------------------------------------------ the drop-off
  ctx.on?.((e) => {
    if (!active || e.tripId !== active.tripId) return;
    const a = active;
    active = null;
    if (e.mode === 'ride_along') return; // (the game drove: the rider lets it go)
    let paid = null;
    try { paid = ctx.get?.().fare ?? null; } catch { paid = null; }
    if (paid && paid.tripId !== a.tripId) paid = null;
    const met = verdict(a.judge, paid, Boolean(paid?.depleted) || e.cents === 0);
    const cents = met ? tipFor(a.kind, e.quote ?? a.quote) : 0;
    const id = 'request:' + a.tripId;
    const line = verdictLine(a.kind, a.tripId, met);
    if (!record.judged({ id, kind: a.kind, met, cents, title: a.title, line })) return;
    ctx.emit?.('request', { id: a.kind, tripId: a.tripId, title: a.title, met, cents });
    if (!met || cents <= 0) misses.push({ kind: a.kind, line, met });
  }, ['fare']);

  // ------------------------------------------------------------------ pay at a quiet moment
  const booking = new Set();
  const shiftCard = () => Boolean(globalThis.document?.body?.classList.contains('sticky-shift-card'));
  function settle() {
    for (const line of record.owed()) {
      if (booking.has(line.id)) continue;
      booking.add(line.id);
      let booked;
      try { booked = Promise.resolve(ctx.meter.adjust(line.id, line.cents)); } catch { booking.delete(line.id); continue; }
      booked.then(() => {
        if (!record.booked(line.id)) return;
        const k = KINDS[line.kind];
        ctx.notes?.note?.({ label: 'Rider\'s request', title: 'Met · tip ' + money(line.cents), line: '“' + line.line + '”', kind: 'request', tone: 'mint', glyph: k?.glyph ?? '★', key: 'request', priority: 1 });
      }, () => {}).finally(() => booking.delete(line.id));
    }
    while (misses.length) {
      const m = misses.shift(), k = KINDS[m.kind];
      ctx.notes?.note?.({ label: 'Rider\'s request', title: m.met ? 'Met' : 'Not this time', line: '“' + m.line + '”', kind: 'request', tone: 'blue', glyph: k?.glyph ?? '·', key: 'request', priority: 0 });
    }
  }

  // ------------------------------------------------------------------ the frame
  let wrote = 0, shownKey = -1;
  const leaving = () => record.flush();
  globalThis.addEventListener?.('pagehide', leaving);
  globalThis.document?.addEventListener?.('visibilitychange', () => { if (globalThis.document.hidden) leaving(); });

  function frame(f) {
    const g = f.g, fare = g?.fare, s = f.state;
    // A rider just got in.
    if (fare?.phase === 'drop' && fare.tripId && fare.tripId !== seenTrip && !active) { seenTrip = fare.tripId; pending = { tripId: fare.tripId, ticks: 0, polled: -99 }; }
    if (pending) {
      if (fare?.tripId !== pending.tripId || fare.phase !== 'drop') pending = null;
      else {
        pending.ticks += f.ticks;
        // (the fare shift sets the rider's mood in its own frame: ask it every few ticks, not every frame)
        let mood = null, known = pending.ticks >= MOOD_WAIT;
        if (!known && pending.ticks - pending.polled >= 6) { pending.polled = pending.ticks; const m = moodNow(pending.tripId); known = m.known; mood = m.mood; }
        // (a rider another module has (regulars/: 'rider:<tripId>') asks for nothing here)
        if (known) { const trip = pending.tripId; pending = null; if (!ctx.claimed?.('rider:' + trip)) decide(g, mood); }
      }
    }
    if (active) {
      if (fare?.tripId === active.tripId && fare.phase === 'drop') {
        active.lost = 0;
        // (the game took the wheel: Ride along or the autopilot drives now; the rider lets the request go)
        if (g.mode === 'tour' || g.autopilot) { active = null; card.hide(); }
        else {
          if (active.kind === 'quiet' && s.driving && !s.menu) pollPad();
          stepJudge(active.judge, g.car, fare, horns, f.ticks);
          active.ticks += f.ticks;
          if (!active.asked && active.ticks >= ASK_AFTER) {
            active.asked = true;
            const k = KINDS[active.kind];
            // (on the calm screen of a fare the card alone says it, for a moment: a note would come after the ride)
            if (!s.calm) ctx.notes?.note?.({ label: 'Rider\'s request', title: active.title, line: '“' + active.line + '”', kind: 'request', tone: k.tone, glyph: k.glyph, key: 'request', priority: 1, ms: 4600 });
          }
          card.now(active.moment(active.judge, active.asked, f.ticks));
        }
      } else if (fare?.tripId !== active.tripId && (active.lost += f.ticks) > LOST_AFTER) active = null;
    }
    if (active && s.fare === 'drop' && fare?.tripId === active.tripId) {
      const key = cardKey(active.judge);
      if (key !== shownKey || !card.isShown()) { shownKey = key; card.show(cardText(active.judge), KINDS[active.kind].tone, KINDS[active.kind].glyph); }
    } else { card.hide(); shownKey = -1; }
    // Tips and notes wait for a quiet moment: no race, no Playground run or card, no shift result card.
    if ((misses.length || record.hasOwed()) && !s.racing && !s.run && !s.card && !shiftCard()) settle();
    if (record.dirty() && f.t - wrote >= WRITE_S) { wrote = f.t; record.flush(); }
  }

  return {
    frame,
    /** For tests and pictures: the request aboard, the last choice, the record. */
    info: () => ({
      active: active && { tripId: active.tripId, kind: active.kind, state: active.judge.state, title: active.title, line: active.line, asked: active.asked, card: cardText(active.judge) },
      pending: pending && { tripId: pending.tripId, ticks: pending.ticks },
      last: lastDecision, horns, card: card.info(), owed: record.owed().map((o) => o.id), totals: record.totals(),
    }),
    /** Test hook: the next rider who gets in asks for `kind` (any of rules.mjs KINDS; not on a fare the game drives). */
    ask(kind) { forced = KINDS[kind] ? kind : null; return forced; },
    summary() {
      const t = record.totals();
      return [{ id: 'requests-met', label: 'Requests met', value: t.met, of: t.asked, ...(t.tips ? { detail: money(t.tips) + ' in tips' } : {}) }];
    },
    sections: [{ id: 'requests', title: 'Requests', order: 15, badge: page.badge, render: page.render }],
  };
}
