// waterfront/regulars: riders who come back. Six regulars (cast.mjs), each with a story of four rides: a few lines
// along the fare, one choice with two answers, and the answers change the tip, later rides and the ending. A
// regular takes one of the game's own fares (main.js books it; the 3D rider is the game's own body): when a fare
// the player drives is booked, rules.mjs chooseRegular says whether its rider is a regular and which one, and the
// rider is claimed at once ('rider:<tripId>', so fare-requests/ asks for nothing on that ride). At the drop-off
// (the game's 'fare' event with the same tripId) the ride is told: the event 'regular' (career XP), a tip line of
// its own ('regular:<id>:<n>'), the goodbye line on the card, then a note. (waterfront/loops attaches this
// module: see loops/index.js.)
//
//   cast.mjs    the six regulars and their stories
//   rules.mjs   which fare and which regular, the beats of a ride, the tip, the XP
//   record.mjs  the record (localStorage 'fog-city-regulars.v1'): the stories, the gap, tips owed and paid
//   card.js     the HUD card (left column, order 11) while a regular is on the way, aboard and saying goodbye
//   page.js     the Regulars page of the Career panel
//
// Never in Ride along or with the autopilot (the story is told to the driver, and the game's own driving may not
// be watched): a regular's fare switched to Ride along on the way holds the lines, and a drop-off in Ride along
// does not count (the regular rides again later). Today's shift runs its own riders (daily/): no regulars there.
// What it never does: change the fare's pay, clock, rider or route, steer the car, or pay during a race, a
// Playground run or card, or the fare shift's result card (a tip waits in the record, owed, and is booked at the
// first quiet frame after the goodbye; a reload in between pays it then, once).
import { money } from '../loops/ui.js';
import { CAST, RIDES, regularOf } from './cast.mjs';
import { TUNE, chooseRegular, openCast, progressOf, createRide, boardRide, arriveRide, stepRide, answerRide, finishRide, cardOf, chunks, pieceTicks } from './rules.mjs';
import { STORAGE_KEY, createRecord } from './record.mjs';
import { createCard } from './card.js';
import { createPage } from './page.js';

/** The record is written this long (s) after a change at the latest. */
const WRITE_S = 2;
/** A ride whose fare went away (no fare, without a drop-off) is let go after this long (sim ticks). */
const LOST_AFTER = 180;

export function attachRegulars(ctx) {
  const record = createRecord(ctx.storage ?? null);
  const card = createCard({ onAnswer: (i) => answer(i) });
  ctx.hud?.slot?.('left', card.node, { order: 11 });

  let ride = null; // { x (rules.mjs ride), tripId, id, lost }
  let bye = null; // the goodbye after a drop-off: { id, parts, part, t, view, n }
  let seenTrip = null; // the last trip decided at its booking
  let forced = null; // a test's regular for the next fare (api.next)
  let lastDecision = null;
  let byes = 0, serial = 0;
  const later = []; // notes without a tip line (no tip, a ride that did not count), shown at the next quiet frame
  const mine = new Set(record.owed().map((o) => o.id)); // the tip lines whose note this tab shows (its own, and a reload's)

  const page = createPage({ record, aboard: () => ride?.id ?? null, again: (id) => { const ok = record.again(id); if (ok) record.flush(); return ok; } });

  // ------------------------------------------------------------------ a fare is booked: is the rider a regular?
  function decide(g, fare) {
    let rides = 1;
    try { rides = ctx.meter?.read?.().rides ?? 1; } catch { rides = 1; }
    const driven = g.mode === 'driver' && !g.autopilot && fare.manual !== false;
    const states = record.states();
    const pick = chooseRegular({ tripId: fare.tripId, driven, firstFare: rides === 0, gap: record.gap(), met: record.met(), last: record.last(), open: openCast(states), forced, metres: fare.drop && fare.pickup ? Math.abs(fare.drop.s - fare.pickup.s) : undefined });
    forced = null;
    lastDecision = { tripId: fare.tripId, id: pick.id, why: pick.why };
    if (!pick.id) return;
    const key = 'rider:' + fare.tripId;
    if (typeof ctx.claim === 'function' && !ctx.claim(key, 'regulars')) { lastDecision = { ...lastDecision, id: null, why: 'rider claimed by ' + ctx.claimed?.(key) }; return; }
    const s = states[pick.id];
    ride = { x: createRide({ id: pick.id, step: s.step + 1, round: s.round, answers: s.answers, tripId: fare.tripId, n: s.n + 1 }), tripId: fare.tripId, id: pick.id, lost: 0, serial: ++serial };
  }
  function letGo() {
    if (!ride) return;
    ctx.release?.('rider:' + ride.tripId, 'regulars');
    record.missed(ride.id);
    ride = null;
  }

  // ------------------------------------------------------------------ the answers: buttons, keys 1 and 2
  function answer(i) {
    if (!ride || !answerRide(ride.x, i)) return false;
    return true;
  }
  const field = (t) => t instanceof Element && (t.closest('input, textarea, select, [contenteditable="true"]') || globalThis.document?.getElementById('options')?.contains(t));
  globalThis.addEventListener?.('keydown', (e) => {
    if (!ride || ride.x.phase !== 'ask' || e.repeat || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || field(e.target)) return;
    const i = e.key === '1' ? 0 : e.key === '2' ? 1 : -1;
    if (i < 0 || ctx.state?.()?.hold || !card.isShown()) return;
    if (answer(i)) e.preventDefault();
  });

  // ------------------------------------------------------------------ the drop-off
  ctx.on?.((e) => {
    if (!ride || e.tripId !== ride.tripId) {
      // (a plain fare the player drove: one more since the last regular)
      if (e.mode === 'drive' && e.tripId) record.plain();
      return;
    }
    const r = ride;
    ride = null;
    ctx.release?.('rider:' + r.tripId, 'regulars');
    const reg = regularOf(r.id);
    if (e.mode === 'ride_along' || r.x.phase === 'wait') {
      record.missed(r.id);
      later.push({ label: 'Regular', title: reg.name + ' will ride again', line: 'Drive the fare yourself to hear the story.', tone: reg.tone, glyph: reg.glyph, priority: 0 });
      return;
    }
    let paid = null;
    try { paid = ctx.get?.().fare ?? null; } catch { paid = null; }
    const late = Boolean(paid?.tripId === r.tripId && paid.depleted) || e.cents === 0;
    const out = finishRide(r.x);
    const cents = late ? 0 : out.cents;
    const stories = record.totals().stories + (out.ending && !record.regular(r.id).endings.length ? 1 : 0);
    const next = out.step < RIDES ? reg.rides[out.step].title : null;
    const note = out.ending
      ? { title: out.title, line: (cents ? 'Tip ' + money(cents) + ' · ' : '') + stories + ' of ' + CAST.length + ' stories told' }
      : { title: out.title + ' · ' + (cents ? 'tip ' + money(cents) : 'no tip this time'), line: 'Next ride: ' + next };
    const line = record.rode({ ...out, cents, title: note.title, line: note.line });
    if (!line) return; // (told already: in another tab)
    record.flush();
    ctx.emit?.('regular', { id: out.id, step: out.step, title: out.title, choice: out.choice, cents, xp: out.xp, ending: out.ending ?? null });
    if (cents > 0) mine.add(line.id);
    else later.push({ label: out.ending ? 'Story ended' : 'Regular', ...note, tone: reg.tone, glyph: reg.glyph, priority: out.ending ? 2 : 1 });
    byes++;
    bye = { id: r.id, tripId: r.tripId, n: byes, parts: chunks(out.outro, card.narrow() ? TUNE.narrow : TUNE.wide), part: 0, t: 0, text: out.outro,
      view: { mode: 'line', name: reg.name, tone: reg.tone, shape: reg.shape, glyph: reg.glyph, sub: '', answers: null, share: 1, question: false } };
  }, ['fare']);

  // ------------------------------------------------------------------ pay at a quiet moment
  const booking = new Set();
  const shiftCard = () => Boolean(globalThis.document?.body?.classList.contains('sticky-shift-card'));
  function noteFor(o) {
    const reg = regularOf(o.rid);
    return { label: o.ending ? 'Story ended' : 'Regular', title: o.title, line: o.line, kind: 'regular', tone: reg?.tone ?? 'gold', glyph: reg?.glyph ?? '', key: 'regulars', priority: o.ending ? 2 : 1, ...(o.ending ? { ms: 6500 } : {}) };
  }
  function settle() {
    for (const o of record.owed()) {
      if (booking.has(o.id)) continue;
      booking.add(o.id);
      let booked;
      try { booked = Promise.resolve(ctx.meter.adjust(o.id, o.cents)); } catch { booking.delete(o.id); continue; }
      booked.then(() => {
        if (!record.booked(o.id)) return;
        record.flush();
        if (mine.delete(o.id)) ctx.notes?.note?.(noteFor(o));
      }, () => {}).finally(() => booking.delete(o.id));
    }
    while (later.length) {
      const n = later.shift();
      ctx.notes?.note?.({ kind: 'regular', key: 'regulars', ...n });
    }
  }

  // ------------------------------------------------------------------ the frame
  let wrote = 0, coverT = 0, covered = false;
  const leaving = () => record.flush();
  globalThis.addEventListener?.('pagehide', leaving);
  globalThis.document?.addEventListener?.('visibilitychange', () => { if (globalThis.document.hidden) leaving(); });
  // (another tab wrote the record: its rides count here too)
  globalThis.addEventListener?.('storage', (e) => { if (e.key === STORAGE_KEY && e.newValue) record.absorb(e.newValue); });

  function frame(f) {
    const g = f.g, fare = g?.fare, s = f.state;
    // A fare booked: decided once, on the way to its rider (a fare first seen with its rider aboard is no regular's:
    // fare-requests/ may have asked already).
    if (fare?.tripId && fare.tripId !== seenTrip && (fare.phase === 'pickup' || fare.phase === 'drop')) {
      seenTrip = fare.tripId;
      if (ride && ride.tripId !== fare.tripId) letGo();
      if (!ride && fare.phase === 'pickup') decide(g, fare);
    }
    // (on a phone held sideways a note covers the card: the ride waits for it, a few frames apart)
    if ((ride || bye) && (coverT += f.ticks) >= 10) { coverT = 0; covered = card.covered(); }
    if (ride) {
      if (fare?.tripId === ride.tripId) {
        ride.lost = 0;
        if (fare.phase === 'drop') boardRide(ride.x);
        else if (fare.phase === 'complete') arriveRide(ride.x);
        if (fare.phase === 'drop' || ride.x.phase !== 'wait') {
          const live = g.mode === 'driver' && !g.autopilot && !g.walking && !g.riding && !s.hold && !covered;
          stepRide(ride.x, { p: progressOf(fare, g.car), live, max: card.narrow() ? TUNE.narrow : TUNE.wide }, f.ticks);
        }
      } else if ((ride.lost += f.ticks) > LOST_AFTER) letGo();
    }
    // (the goodbye waits while the game holds the HUD, a note covers the card, or the fare shift shows its result card)
    const byeHeld = bye && (s.hold || covered || shiftCard());
    if (bye && !byeHeld && (bye.t += f.ticks) >= pieceTicks(bye.parts[bye.part])) {
      bye.t = 0;
      if (++bye.part >= bye.parts.length) bye = null;
    }
    // The card: the ride on its way and aboard, then the goodbye. (A view is made only when its words change.)
    if (ride && fare?.tripId === ride.tripId && (fare.phase === 'pickup' || fare.phase === 'drop' || ride.x.phase !== 'wait')) {
      const k = ride.serial * 1e6 + ride.x.rev;
      if (k !== card.rev()) card.show(cardOf(ride.x), k);
      else if (ride.x.phase === 'ask') card.time(1 - ride.x.waited / TUNE.wait);
    } else if (bye && !byeHeld) {
      const k = -(bye.n * 1000 + bye.part) - 1;
      if (k !== card.rev()) card.show({ ...bye.view, text: bye.parts[bye.part] ?? '' }, k);
    } else card.hide();
    // Tips and notes wait for a quiet moment: no race, no Playground run or card, no shift result card, no goodbye.
    if ((later.length || record.hasOwed()) && !bye && !s.racing && !s.run && !s.card && !shiftCard()) settle();
    if (record.dirty() && f.t - wrote >= WRITE_S) { wrote = f.t; record.flush(); }
  }

  return {
    frame,
    /** For tests and pictures: the ride aboard, the goodbye, the last decision, the record. */
    info: () => ({
      ride: ride && { id: ride.id, tripId: ride.tripId, step: ride.x.step, round: ride.x.round, n: ride.x.n, phase: ride.x.phase, text: ride.x.text, part: ride.x.part, parts: ride.x.parts.length, t: ride.x.t, answer: ride.x.answer, quiet: ride.x.quiet, waited: ride.x.waited, heard: ride.x.heard },
      bye: bye && { id: bye.id, text: bye.text, part: bye.part, of: bye.parts.length },
      last: lastDecision, forced, card: card.info(),
      record: { gap: record.gap(), last: record.last(), met: record.met(), owed: record.owed().map((o) => o.id), totals: record.totals(), states: record.states() },
    }),
    /** The regular who rides this trip (on the way, aboard or saying goodbye), else null: for a fare card that names
     *  its rider (the fare shift names a mood). */
    rider(tripId) {
      const id = tripId && ride?.tripId === tripId ? ride.id : tripId && bye?.tripId === tripId ? bye.id : null;
      const c = id ? regularOf(id) : null;
      return c ? { id: c.id, name: c.name, tone: c.tone, glyph: c.glyph } : null;
    },
    /** Test hook: the next fare the player drives is this regular's (one whose story is open). */
    next(id) { forced = regularOf(id) ? id : null; return forced; },
    /** Test hook: answer the choice now (0 or 1), as the buttons and the keys 1 and 2 do. */
    answer: (i) => answer(i),
    summary() {
      const t = record.totals();
      if (!t.rides) return [];
      return [{ id: 'regulars-stories', label: 'Regulars\' stories', value: t.stories, of: t.of, ...(t.tips ? { detail: money(t.tips) + ' in tips' } : {}) }];
    },
    sections: [{ id: 'regulars', title: 'Regulars', order: 13, badge: page.badge, render: page.render }],
  };
}
