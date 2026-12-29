// The game's fare run round a taxi shift (waterfront/sticky, its S1, and waterfront/lively-fares).
//
// In the web game a fare taken starts a shift of five fares or five minutes (sticky/fare-run.mjs).
// The rides the player drives are short (short-rides.mjs: about 30 s for the first three in a
// row, never over 90), each paid ride in a row adds a quarter to the pay of the next (up to twice),
// and as one rider is paid the next waits just ahead for ten seconds (owner, 2026-12-25: "just
// taking crazy taxi"); nobody has to take them. Riders come only when the player asks (owner,
// 2026-12-24), and a shift with no rider asked for ends quietly 20 s after its last paid fare. Each
// passenger has a mood and a line, the fare clock runs from the pick-up, and the pay adds a tip
// for speed, a tip for style (the drifts, near misses, jumps and clean stops of combo.mjs) and a
// smooth-ride bonus, scaled by the combo's multiplier; with the bump meter (core/bump-meter.mjs)
// the tip is the meter's. The extra over the meter's own fare goes into the wallet under its own id
// (`meter.adjust('sticky:' + trip, extra)`). While a rider is aboard the ride box shows the money
// they pay if they arrive now and the clock (ride-box.mjs). At its end a card says "Shift total
// $412" for a player at the wheel of a standing cab (else a note at the top, and the drive goes on)
// and the best kept on the device (sticky/store.mjs). Lively fares (lively-fares/show.mjs) puts on
// the pick-up and drop-off: the rider's line as a caption, the meter's flourish, the tip popping
// with the ride's bumps, the rating ("★★★★★ Fast!"), the parting line and the next fare's tag.
//
// Every rule is the game's own module: fare-run.mjs, combo.mjs, store.mjs, ride-box.mjs's look,
// short-rides.mjs and show.mjs run here as they are. What is written here is the glue the two page
// modules keep inline round them (sticky/index.js attachSticky: its frame's combo moves,
// fareFrame, offerNext, askRider, endShift, stopShift and the ride box; lively-fares/index.js
// attachLivelyFares: its frame, readSticky and its cues). Each piece names the lines it mirrors,
// and visionos/tests/drift-guard.spec-node.mjs fails when they change;
// visionos/tests/fare-run.spec-node.mjs runs both page modules, untouched, on a stand-in page
// beside a shift and holds this to them tick by tick.
//
// The pages' frames run once a drawn frame, after main.js's; here once a tick, after the core's, on
// the page clock `ms` (the tick's own time). Not carried: the sticky's passenger toast and pay box
// (the lively layer hides the toast and shows the same as its caption and tip pop), the ride
// along's stall put-back (ride-stall.mjs: the app's guided cab does not stall), the daily shift
// and the missions that hold the loop (not on the headset), and the loops' sounds (the 'tick' and
// 'bank' cues are events the app may play).
//
// Pure: no DOM, no clock (the store's record of a shift is stamped with `wall`), no Math.random.
import { createStyle, stepStyle, multiplier, LABELS } from '../../waterfront/sticky/combo.mjs';
import { MOODS, moodFor, startShift, createShift, payFor, tickShift, bookedFare, unbookFare, boarded, styleEvents, settleFare, dropFare, shiftDollars, clockText, mayAskRider, shiftCardFits, shiftCardLeaves } from '../../waterfront/sticky/fare-run.mjs';
import { createStore } from '../../waterfront/sticky/store.mjs';
import { rowPay } from '../../waterfront/short-rides.mjs';
import { rideLook, lastTick } from '../../waterfront/sticky/ride-box.mjs';
import { priceFare } from '../../waterfront/taximeter.mjs';
import { resultLine } from '../../waterfront/bumps/rules.mjs';
import { createShow, stepShow } from '../../waterfront/lively-fares/show.mjs';

/**
 * The page modules' own numbers (a drift guard holds each to its line):
 * - askEvery: ms with no passenger after "Again" before asking again (`performance.now() - seen.askAt > 6000`)
 * - nextS, nextEveryMs: the next rider just ahead is offered for this long (s of the game) after a paid fare,
 *   tried this often (`const NEXT_S = 10, NEXT_EVERY_MS = 300;`)
 * - restMs: a shift ends this long after a paid fare when no other rider is asked for (`const REST_MS = 20_000;`)
 * - moodMs: the ride box names the rider's kind so long (`moodUntil = now + 6000`)
 * - noteMs: the shift's total stands as a note at the top so long, where no card fits (sticky FINISH_NOTE_MS)
 * - cleanStop: s since the last knock for a stop at the kerb to count as a clean stop (`style.sinceHit > 6`)
 * - moveNote: ms the panel names a move (`until: now + 1800`)
 * - near: m round the taxi the traffic is looked at for a near miss (`Math.abs(c.x - g.car.x) > 30`)
 * - car: a traffic car's half length and width when its model gives none (`?? 2.3`, `?? .95`)
 * - readEvery: ms between the lively layer's reads of the sticky loop (`now - stickyAt < 250`)
 * - frameMax: the longest frame either page steps (`Math.min(.1, ...)`)
 * - tip, rating, parting, next: s each lively piece stays (`flash(tip, 1.9)`, `flash(rating, 2.6)`,
 *   `say(..., 3.2)`, `flash(nextTag, 2.6)`); bills: the notes flying off a tip and off a plain fare
 * - flourish: s the meter's flag-down glow lasts (its CSS: `animation:lively-glow 1.2s`)
 * - unpaid: the passenger's name when the lively layer has no mood (`mood?.name ?? 'Passenger'`)
 */
export const FARE_RUN = Object.freeze({
  askEvery: 6000, nextS: 10, nextEveryMs: 300, restMs: 20000, moodMs: 6000, noteMs: 7000,
  cleanStop: 6, moveNote: 1800, near: 30, car: Object.freeze({ hl: 2.3, hw: 0.95 }), readEvery: 250, frameMax: 0.1,
  tip: 1.9, rating: 2.6, parting: 3.2, next: 2.6, bills: Object.freeze({ tip: 7, plain: 3 }), unpaid: 'Passenger', flourish: 1.2,
});

/** The ride box's words and the shift's card and note (sticky/index.js hud and endShift): a drift guard holds them. */
export const FARE_RUN_WORDS = Object.freeze({
  lost: ' · combo lost', times: ' · ×',
  fare: ' fare · ', fares: ' fares · ', total: 'Shift total ', newBest: 'New best!', best: 'Best ', between: '  ·  ',
  noteFare: ' fare', noteFares: ' fares', noteBest: ' · New best!', noteBestOf: ' · best ', noteKicker: 'Shift',
  tip: 'Tip · total ', paid: 'Fare paid', next: 'Next fare',
});

/** Where a fare run is (the frame's `run`): none begun (or ended with a note), on (its box shows), over (its card is up). */
export const FARE_RUN_STATES = Object.freeze({ none: 0, on: 1, over: 2 });

/** The page clock (ms) at a tick: the pages' performance.now() and frame time. */
export const runMs = (tick, dt) => tick * dt * 1000;

/**
 * `host`: { storage (the shift's: what the device keeps), request() (main.js requestRider: the
 * person hailing near, or one standing near, or the dispatch's), next() (main.js act.nextRider:
 * a rider booked just ahead), adjust(id, cents) (main.js `meter.adjust`, the wallet's), bumps
 * (the bump meter, core/bump-meter.mjs: its count(trip) and tip(trip), globalThis.__fogBumps) }.
 * `options`: { ms (the page clock as the shift starts), wall (the time, ms since 1970, the store
 * stamps a finished shift with: the app's clock as the shift started, plus the shift's own time) }.
 */
export function createFareRun(host, options = {}) {
  const store = createStore(host.storage);
  const start = options.ms ?? 0, wall = options.wall ?? 0;
  let events = [];
  // ---- sticky/index.js S1: `let shift = createShift(), style = createStyle();`
  let shift = createShift(), style = createStyle();
  const seen = { trip: null, phase: null, receipt: null, askAt: 0, asked: false, restAt: 0 };
  // (the sticky's card: the shift's end card, until the player drives off, gets a fare or starts anew; its note where no card fits)
  let card = null, note = null, moveNote = null, ms = start, last = start, asked = 0, panel = null, panelKey = null, panelOn = false;
  // (sticky/index.js: `let nextLeft = 0, nextTry = 0;` the next rider offered; `moodTrip, moodUntil`; the ride box's `trip, before, second`)
  let nextLeft = 0, nextTry = 0, moodTrip = null, moodUntil = 0, box = { trip: null, before: null, second: null };
  // ---- lively-fares/index.js: `let show = createShow(), mood = null, pay = null, last = performance.now(), stickyAt = 0;`
  let show = createShow(), mood = null, pay = null, livelyLast = start, stickyAt = 0, log = [], sounds = 0;
  // (what the lively layer shows: { kind, ..., until } by the page clock)
  const shown = {};

  /** store.mjs stamps a shift with Date.now(): here the app's clock as the shift began, and the shift's own time. */
  function keepShift() {
    const clock = Date.now;
    Date.now = () => wall + (ms - start);
    try { return store.shift(shift.cents, shift.fares.length); } finally { Date.now = clock; }
  }
  /** (sticky/index.js beginShift(ask): a fare offered starts the shift, nothing asked for; "Again" asks at once) */
  function beginShift(ask, look) {
    card = null;
    shift = startShift(store.read().bestShift);
    style = createStyle();
    events.push({ type: 'run', cue: 'begin' });
    if (ask) { seen.asked = true; askRider(look); }
  }
  /** (sticky/index.js askRider: `if (mayAskRider(get())) act.requestRider();`) */
  function askRider(look) {
    seen.askAt = ms;
    if (mayAskRider(look())) {
      asked++;
      events.push({ type: 'run', cue: 'ask', found: Boolean(host.request()) });
    }
  }
  /** (sticky/index.js offerNext: the next rider waits just ahead as soon as one is paid; nobody has to take them) */
  function offerNext(g, dt) {
    if (nextLeft <= 0) return;
    nextLeft -= dt;
    if (ms < nextTry) return;
    nextTry = ms + FARE_RUN.nextEveryMs;
    if (nextLeft <= 0 || !shift.on || shift.done || g.target) { nextLeft = 0; return; }
    if (mayAskRider(g)) events.push({ type: 'run', cue: 'offer', found: Boolean(host.next?.()) });
  }
  /** (sticky/index.js api.stopShift: the player let the rider out, or the shift rested: it ends without a card, nobody new is called) */
  function stopShift() {
    if (shift.on) { shift = createShift(); events.push({ type: 'run', cue: 'stop' }); }
    seen.asked = false;
  }
  /** (sticky/index.js endShift: the record kept; the card for a player at the wheel of a standing cab, else a note at the top) */
  function endShift(look) {
    const { best, isBest } = keepShift();
    const W = FARE_RUN_WORDS, n = shift.fares.length;
    if (!shiftCardFits(look())) {
      note = { kicker: W.noteKicker, title: W.total + shiftDollars(shift.cents), line: n + (n === 1 ? W.noteFare : W.noteFares) + (isBest ? W.noteBest : W.noteBestOf + shiftDollars(best)), until: ms + FARE_RUN.noteMs,
        cents: shift.cents, count: n, isBest };
      events.push({ type: 'run', cue: 'note', ...note });
      shift = createShift();
      return;
    }
    card = {
      line: n + (n === 1 ? W.fare : W.fares) + clockText(shift.t),
      title: W.total + shiftDollars(shift.cents),
      best: isBest ? W.newBest : W.best + shiftDollars(best),
      // (one fare: the total says it all)
      fares: n > 1 ? shift.fares.map((f) => shiftDollars(f.total) + (f.multiplier > 1 ? ' ×' + f.multiplier : '')).join(W.between) : null,
      cents: shift.cents, count: n, seconds: shift.t, isBest,
    };
    events.push({ type: 'run', cue: 'card', ...card });
    shift = { ...shift, on: false, shown: true };
  }

  /** (sticky/index.js fareFrame: the shift begun, the booking held, the clock started, the pay with its tips, the next rider offered, the rest) */
  function fareFrame(g, look, dt, paused) {
    const fare = g.fare, phase = fare?.phase ?? null, trip = fare?.tripId ?? null;
    if (card && shiftCardLeaves(g)) { card = null; shift = createShift(); events.push({ type: 'run', cue: 'card-gone' }); }
    if (!shift.on && !card && trip && (phase === 'pickup' || phase === 'drop')) beginShift(false, look);
    const moves = [];
    // (booked: a passenger waits at the curb; the shift does not end before this fare does)
    if (shift.on && phase === 'pickup' && trip) shift = bookedFare(shift, trip);
    if (shift.on && phase === 'drop' && shift.current?.tripId !== trip) {
      const metres = fare.drop && fare.pickup ? Math.abs(fare.drop.s - fare.pickup.s) : 800;
      shift = boarded(shift, { tripId: trip, metres, sequence: shift.fares.length });
      if (style.sinceHit > FARE_RUN.cleanStop) moves.push({ type: 'stop' });
    }
    if (g.receipt && g.receipt !== seen.receipt) {
      seen.receipt = g.receipt;
      if (shift.on && shift.current && trip === shift.current.tripId) {
        if (g.receipt.depleted) shift = dropFare(shift, trip);
        else {
          if (style.sinceHit > FARE_RUN.cleanStop) shift = styleEvents(shift, [{ type: 'stop' }]);
          // (the bump meter's count and its tip, as they stood on the screen: waterfront/bumps)
          const bumps = host.bumps?.count(trip) ?? null;
          if (bumps !== null) shift = { ...shift, current: { ...shift.current, bumps, tip: host.bumps.tip(trip) } };
          const r = settleFare(shift, trip, g.receipt.amount);
          shift = r.shift;
          if (r.pay) {
            if (r.pay.extra) host.adjust('sticky:' + trip, r.pay.extra);
            events.push({ type: 'run', cue: 'pay', trip, ...r.pay });
          }
          seen.restAt = ms;
          if (g.mode === 'driver') nextLeft = FARE_RUN.nextS;
        }
      }
    }
    // (the passenger left with no pay: called off, expired, or a new trip took its place; a booking gone)
    if (shift.on && shift.current && (!trip || trip !== shift.current.tripId || phase === 'expired')) shift = dropFare(shift, shift.current.tripId);
    if (shift.on && shift.booked && (trip !== shift.booked.tripId || phase !== 'pickup')) shift = unbookFare(shift, shift.booked.tripId);
    seen.trip = trip; seen.phase = phase;
    if (moves.length) shift = styleEvents(shift, moves);
    // (in Ride along the shift waits until the rider is out: fare-run.mjs tickShift)
    if (!paused) shift = tickShift(shift, dt, { tour: g.mode === 'tour' });
    // (a rider comes only when the player asks, owner 2026-12-24; after a paid fare the next waits just ahead)
    if (!paused) offerNext(g, dt);
    if (g.target || trip) seen.asked = false;
    if (!paused && seen.asked && shift.on && !shift.done && !g.target && !trip && ms - seen.askAt > FARE_RUN.askEvery) askRider(look);
    // (paid, and no new rider asked for: the shift is over, with no card in the way)
    if (shift.on && !shift.done && !seen.asked && !g.target && !shift.current && shift.fares.length && nextLeft <= 0 && ms - seen.restAt > FARE_RUN.restMs) { keepShift(); stopShift(); }
    if (shift.on && shift.done) endShift(look);
  }

  /** (sticky/index.js tick, its S1: the combo's moves, then fareFrame (not on the park ride); no race runs beside a shift) */
  function sticky(look, dt) {
    const g = look(), paused = false;
    const bodies = [];
    if (shift.on && g.vehicles) for (const v of g.vehicles) {
      const c = v.state;
      if (!v.active || v.taken || Math.abs(c.x - g.car.x) > FARE_RUN.near || Math.abs(c.z - g.car.z) > FARE_RUN.near) continue;
      bodies.push({ key: v.id, x: c.x, z: c.z, heading: c.heading, vx: Math.sin(c.heading) * c.speed, vz: -Math.cos(c.heading) * c.speed, hl: v.model?.dimensions?.halfLength ?? FARE_RUN.car.hl, hw: v.model?.dimensions?.halfWidth ?? FARE_RUN.car.hw });
    }
    const st = stepStyle(style, g.car, paused ? 0 : dt, bodies);
    style = st.style;
    if (shift.on && st.events.length) {
      shift = styleEvents(shift, st.events);
      const e = st.events.at(-1);
      moveNote = { text: LABELS[e.type] + (e.type === 'crash' || e.type === 'scare' ? FARE_RUN_WORDS.lost : FARE_RUN_WORDS.times + multiplier(shift.chain)), until: ms + FARE_RUN.moveNote };
      for (const m of st.events) events.push({ type: 'run', cue: 'move', move: m.type });
    }
    if (!g.fare?.parkRide) fareFrame(g, look, dt, paused);
    hud(g);
  }

  /**
   * (sticky/index.js hud: with a rider in the car the ride box, ride-box.mjs: the money they pay if
   * they arrive now, large, the fare clock, the combo with the rides in a row, a bar that runs out
   * from green over gold to red, the last move; the rider's kind for the first seconds. With no
   * rider only a move just made, with its combo. Written again only when its key changes.)
   */
  function hud(g) {
    const on = shift.on && !card;
    panelOn = on;
    if (!on) return;
    const cur = shift.current, m = multiplier(shift.chain), mood = cur && MOODS.find((x) => x.id === cur.mood);
    if (cur?.tripId !== moodTrip) { moodTrip = cur?.tripId; moodUntil = ms + FARE_RUN.moodMs; }
    const moodOn = Boolean(mood) && ms < moodUntil;
    const move = moveNote && ms < moveNote.until ? moveNote.text : '';
    const key = [cur ? Math.ceil(cur.left) : '-', m, cur && g.fare ? priceFare(g.fare) : shift.cents, moodOn, move].join('|');
    if (panelKey === key) return;
    panelKey = key;
    if (cur) {
      const cents = payFor(cur, priceFare(g.fare), shift.chain, shift.row).total, times = m * rowPay(shift.row);
      // (ride-box.mjs paint)
      if (box.trip !== cur.tripId) box = { trip: cur.tripId, before: null, second: null };
      const now = Math.ceil(cur.left), step = lastTick(now);
      if (now !== box.second) { box.second = now; if (step) events.push({ type: 'run', cue: 'tick', step }); }
      const look = rideLook({ left: cur.left, clock: cur.clock, cents, before: box.before });
      box.before = cents;
      panel = { ride: true, cash: shiftDollars(cents), cents, clock: clockText(cur.left), combo: '×' + Math.round(times * 10) / 10, times, level: look.level, share: Number(look.share.toFixed(3)), pop: look.pop,
        move, mood: moodOn ? mood.name : null };
      return;
    }
    // (no rider in the car: the arrow and the map say where to go, so only a move just made is told, with its combo; issue 488)
    panel = move ? { ride: false, combo: m > 1 ? '×' + m : null, times: m, move } : null;
  }

  /** (lively-fares/index.js readSticky: the passenger's mood and pay as the sticky loop has them) */
  function readSticky(force) {
    if (!force && ms - stickyAt < FARE_RUN.readEvery) return;
    stickyAt = ms;
    const cur = shift.current;
    if (show.trip) {
      const m = MOODS.find((x) => x.id === cur?.mood && cur?.tripId === show.trip) ?? (mood?.trip === show.trip ? mood : moodFor(show.trip));
      mood = { ...m, trip: show.trip };
      const p = shift.fares.find((x) => x.tripId === show.trip);
      pay = p ? { ...p, poorLine: MOODS.find((x) => x.id === p.mood)?.poor } : null;
    }
  }

  /** (lively-fares/index.js cue: what each cue puts up, and for how long) */
  function cue(c) {
    log.push({ type: c.type, at: Math.round(ms) });
    if (log.length > 40) log.shift();
    const W = FARE_RUN_WORDS;
    switch (c.type) {
      case 'caption': shown.caption = { who: c.who, text: '“' + c.text + '”', until: ms + c.seconds * 1000 }; break;
      case 'flourish': shown.flourish = { until: ms + FARE_RUN.flourish * 1000 }; break;
      // (with the bump meter: the whole pay, and the ride's one line with the passenger's face, bumps/rules.mjs resultLine)
      case 'tip': shown.tip = c.bumps !== undefined
        ? { text: '+' + dollars(c.total), small: resultLine(c.bumps, c.tip), face: c.face, bills: (c.tip ?? c.cents) > 0 ? FARE_RUN.bills.tip : FARE_RUN.bills.plain, until: ms + FARE_RUN.tip * 1000 }
        : { text: '+' + dollars(c.cents || c.total), small: c.cents ? W.tip + dollars(c.total) : W.paid, face: null, bills: (c.tip ?? c.cents) > 0 ? FARE_RUN.bills.tip : FARE_RUN.bills.plain, until: ms + FARE_RUN.tip * 1000 }; break;
      case 'sound': sounds++; break;
      case 'rating': shown.rating = { stars: c.text.slice(0, 5), word: c.word, until: ms + FARE_RUN.rating * 1000 }; break;
      case 'parting': shown.caption = { who: mood?.name ?? FARE_RUN.unpaid, text: '“' + c.text + '”', until: ms + FARE_RUN.parting * 1000 }; break;
      case 'next': shown.next = { text: W.next, until: ms + FARE_RUN.next * 1000 }; break;
    }
    const { type, ...rest } = c;
    events.push({ type: 'run', cue: type, ...rest, ...(type === 'parting' ? { who: shown.caption.who } : {}) });
  }

  /** (lively-fares/index.js frame) */
  function lively(look) {
    const dt = Math.min(FARE_RUN.frameMax, Math.max(0, (ms - livelyLast) / 1000));
    livelyLast = ms;
    const g = look();
    const tripId = g.fare?.tripId ?? null;
    if (tripId && tripId !== show.trip) { mood = null; pay = null; }
    readSticky(show.stage === 'ride' || show.stage === 'hop-out' || show.stage === 'paid' || show.stage === 'hop-in');
    const r = stepShow(show, { tripId, phase: g.fare?.phase ?? null, rider: g.rider ?? null, mood: show.trip && mood ? mood : (tripId ? moodFor(tripId) : null),
      pay: pay && pay.tripId === show.trip ? pay : null, target: Boolean(g.target) }, dt);
    show = r.show;
    if (show.trip && !mood) readSticky(true);
    for (const c of r.cues) cue(c);
  }

  /**
   * One frame of both pages, after the core's tick (`tick` its count, `dt` its length): the
   * sticky loop's (the passenger asked for when due, the combo, the fare run) and then the lively
   * layer's. `look()`: what main.js's `get()` hands them, read afresh for each: { mode ('driver',
   * or 'tour' while the assisted driver has the wheel), car, fare, target, receipt, rider (the
   * passenger's state), vehicles (the traffic's) }.
   */
  function frame(look, tick, tickDt) {
    ms = runMs(tick, tickDt);
    const dt = Math.min(FARE_RUN.frameMax, Math.max(0, (ms - last) / 1000));
    last = ms;
    sticky(look, dt);
    lively(look);
  }

  /** The ride box as the sticky's hud last wrote it (null while hidden or empty). */
  function text() {
    return panelOn && panel ? { ...panel } : null;
  }
  function lively_shown() {
    const up = (k) => (shown[k] && ms < shown[k].until ? (({ until, ...rest }) => rest)(shown[k]) : null);
    return { caption: up('caption'), tip: up('tip'), rating: up('rating'), next: up('next'), flourish: Boolean(up('flourish')),
      // (sticky/index.js showFinishNote: the shift's total at the top where no card fitted)
      note: note && ms < note.until ? (({ until, ...rest }) => rest)(note) : null };
  }

  return {
    frame, text,
    /** What the lively layer shows now, the shift on or not: { caption, tip, rating, next, flourish }. */
    shown: lively_shown,
    /** The shift as the sticky loop's info() gives it. */
    info: () => ({ on: shift.on, done: shift.done, t: +shift.t.toFixed(1), fares: shift.fares.length, cents: shift.cents, chain: shift.chain, row: shift.row, multiplier: multiplier(shift.chain), current: shift.current && { ...shift.current }, pays: shift.fares, gaveUp: shift.gaveUp ?? 0 }),
    /** The rides in a row behind the player: the next one's length and pay (sticky api.row, short-rides.mjs). */
    row: () => (shift.on && !shift.done ? shift.row : 0),
    /** The player let the rider out (sticky api.stopShift): the shift ends without a card, and nobody new is called. */
    stopShift,
    /** The passenger's mood by the loop, for the bump meter (bumps/index.js `who`), or null while it does not say. */
    moodOf: (trip) => (shift.current?.tripId === trip ? shift.current.mood : null),
    /** "Again" on the card (sticky beginShift(true)): a new shift that asks for its rider at once. */
    again: (look) => { beginShift(true, look); },
    /** "Drive free" on the card: it goes, and no shift is on. */
    dismiss: () => { if (card) { card = null; shift = createShift(); events.push({ type: 'run', cue: 'card-gone' }); } },
    /** The lively layer's info(). */
    show: () => ({ stage: show.stage, trip: show.trip, count: show.count, cues: log.slice(), sounds, paid: show.paid }),
    /** The end card's words once the shift is over: { line, title, best, fares, cents, count, seconds, isBest }, or null. */
    result: () => card,
    /** The app ends the drive (the cab pulled up at the drive's end): a shift still on ends here with its card, as its own end would. */
    end() {
      if (shift.on && !card) {
        const { best, isBest } = keepShift(), W = FARE_RUN_WORDS, n = shift.fares.length;
        card = { line: n + (n === 1 ? W.fare : W.fares) + clockText(shift.t), title: W.total + shiftDollars(shift.cents), best: isBest ? W.newBest : W.best + shiftDollars(best),
          fares: n > 1 ? shift.fares.map((f) => shiftDollars(f.total) + (f.multiplier > 1 ? ' ×' + f.multiplier : '')).join(W.between) : null, cents: shift.cents, count: n, seconds: shift.t, isBest };
        events.push({ type: 'run', cue: 'card', ...card });
        shift = { ...shift, on: false, shown: true };
      }
      return card;
    },
    /** FARE_RUN_STATES: on while a shift is on and its card not up; over once its card is up. */
    state: () => (card ? FARE_RUN_STATES.over : shift.on ? FARE_RUN_STATES.on : FARE_RUN_STATES.none),
    asked: () => asked,
    takeEvents() { const out = events; events = []; return out; },
  };
}

/** (lively-fares/index.js dollars: cents as "$12.50") */
const dollars = (cents) => '$' + (cents / 100).toFixed(2);
