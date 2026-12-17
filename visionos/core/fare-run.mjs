// The game's fare run round a taxi shift (waterfront/sticky, its S1, and waterfront/lively-fares).
//
// In the web game a fare offered starts a shift of five fares or five minutes (sticky/fare-run.mjs):
// each passenger has a mood and a line, the fare clock runs from the pick-up, and the pay adds a
// tip for speed (the clock's time left), a tip for style (the drifts, near misses, jumps and clean
// stops of combo.mjs) and a smooth-ride bonus, all scaled by the combo's multiplier (x2 from two
// moves, x3 from five, x4 from nine; a crash, a startled walker or a late fare ends the chain). The
// extra over the meter's own fare goes into the wallet under its own id (`meter.adjust('sticky:' +
// trip, extra)`). At its end a card says "Shift total $412" and the best kept on the device
// (sticky/store.mjs). Lively fares (lively-fares/show.mjs) puts on the pick-up and drop-off: the
// rider's line as a caption, the meter's flourish, the tip popping, the rating ("★★★★★ Fast!"), the
// parting line and the next fare's tag.
//
// Every rule is the game's own module: fare-run.mjs, combo.mjs, store.mjs and show.mjs run here as
// they are. What is written here is the glue the two page modules keep inline round them
// (sticky/index.js attachSticky: its frame's combo moves, fareFrame, askRider, endShift and the fare
// panel's words; lively-fares/index.js attachLivelyFares: its frame, readSticky and its cues). Each
// piece names the lines it mirrors, and visionos/tests/drift-guard.spec-node.mjs fails when they
// change; visionos/tests/fare-run.spec-node.mjs runs both page modules, untouched, on a stand-in
// page beside a shift and holds this to them tick by tick.
//
// The pages' frames run once a drawn frame, after main.js's; here once a tick, after the core's, on
// the page clock `ms` (the tick's own time). Not carried: the sticky's map pin and arrow (the app
// shows the fare's way as main.js's dashboard does), its passenger toast and pay box (the lively
// layer hides both and shows the same as its caption and tip pop), the ride along's stall put-back
// (ride-stall.mjs: the app's guided cab does not stall) and the card's buttons (the app's own end
// of a drive: a new shift, or the end of the drive).
//
// Pure: no DOM, no clock (the store's record of a shift is stamped with `wall`), no Math.random.
import { createStyle, stepStyle, multiplier, LABELS } from '../../waterfront/sticky/combo.mjs';
import { SHIFT, MOODS, moodFor, startShift, createShift, tickShift, boarded, styleEvents, settleFare, dropFare, shiftDollars, clockText } from '../../waterfront/sticky/fare-run.mjs';
import { createStore } from '../../waterfront/sticky/store.mjs';
import { createShow, stepShow } from '../../waterfront/lively-fares/show.mjs';

/**
 * The page modules' own numbers (a drift guard holds each to its line):
 * - askAfter: ms after a fare is paid before the next passenger is asked for (`setTimeout(askRider, 1400)`)
 * - askEvery: ms with no passenger and nothing asked before asking again (`performance.now() - seen.askAt > 6000`)
 * - cleanStop: s since the last knock for a stop at the kerb to count as a clean stop (`style.sinceHit > 6`)
 * - moveNote: ms the panel names a move (`until: now + 1800`)
 * - near: m round the taxi the traffic is looked at for a near miss (`Math.abs(c.x - g.car.x) > 30`)
 * - car: a traffic car's half length and width when its model gives none (`?? 2.3`, `?? .95`)
 * - urgent: s left on the fare clock from which the clock shows urgent (`cur.left < 12`)
 * - readEvery: ms between the lively layer's reads of the sticky loop (`now - stickyAt < 250`)
 * - frameMax: the longest frame either page steps (`Math.min(.1, ...)`)
 * - tip, rating, parting, next: s each lively piece stays (`flash(tip, 1.9)`, `flash(rating, 2.6)`,
 *   `say(..., 3.2)`, `flash(nextTag, 2.6)`); bills: the notes flying off a tip and off a plain fare
 * - flourish: s the meter's flag-down glow lasts (its CSS: `animation:lively-glow 1.2s`)
 * - unpaid: the passenger's name when the lively layer has no mood (`mood?.name ?? 'Passenger'`)
 */
export const FARE_RUN = Object.freeze({
  askAfter: 1400, askEvery: 6000, cleanStop: 6, moveNote: 1800, near: 30, car: Object.freeze({ hl: 2.3, hw: 0.95 }), urgent: 12, readEvery: 250, frameMax: 0.1,
  tip: 1.9, rating: 2.6, parting: 3.2, next: 2.6, bills: Object.freeze({ tip: 7, plain: 3 }), unpaid: 'Passenger', flourish: 1.2,
});

/** The fare panel's words (sticky/index.js hud) and the card's (endShift): a drift guard holds them. */
export const FARE_RUN_WORDS = Object.freeze({
  fareOf: (n, of) => 'Fare ' + n + ' of ' + of, shift: ' · shift ', lastFare: 'last fare',
  pickUp: 'Pick-up', find: 'Find a fare', tipFor: 'Tip for speed and style', moves: 'Drifts · near misses · jumps · clean stops',
  lost: ' · combo lost', times: ' · ×',
  fares: ' fares · ', total: 'Shift total ', newBest: 'New best!', best: 'Best ', between: '  ·  ',
  tip: 'Tip · fare ', paid: 'Fare paid', next: 'Next fare',
});

/** Where a fare run is (the frame's `run`): none begun, on (its panel shows), over (its card is up). */
export const FARE_RUN_STATES = Object.freeze({ none: 0, on: 1, over: 2 });

/** The page clock (ms) at a tick: the pages' performance.now() and frame time. */
export const runMs = (tick, dt) => tick * dt * 1000;

/**
 * `host`: { storage (the shift's: what the device keeps), request() (main.js requestRider: the
 * person hailing near, or one standing near, or the dispatch's), adjust(id, cents) (main.js
 * `meter.adjust`, the wallet's) }. `options`: { ms (the page clock as the shift starts), wall (the
 * time, ms since 1970, the store stamps a finished shift with: the app's clock as the shift
 * started, plus the shift's own time) }.
 */
export function createFareRun(host, options = {}) {
  const store = createStore(host.storage);
  const start = options.ms ?? 0, wall = options.wall ?? 0;
  let events = [];
  // ---- sticky/index.js S1: `let shift = createShift(), style = createStyle();`
  let shift = createShift(), style = createStyle();
  const seen = { trip: null, phase: null, receipt: null, askAt: 0 };
  // (the sticky's card: the shift's end card, up until the app starts a new drive)
  let card = null, moveNote = null, ms = start, last = start, asks = [], asked = 0, panel = null, panelKey = null, panelOn = false;
  // ---- lively-fares/index.js: `let show = createShow(), mood = null, pay = null, last = performance.now(), stickyAt = 0;`
  let show = createShow(), mood = null, pay = null, livelyLast = start, stickyAt = 0, log = [], sounds = 0;
  // (what the lively layer shows: { kind, ..., until } by the page clock)
  const shown = {};

  /** (sticky/index.js beginShift(false): a fare offered starts the shift; nothing is asked for) */
  function beginShift() {
    card = null;
    shift = startShift(store.read().bestShift);
    style = createStyle();
    events.push({ type: 'run', cue: 'begin' });
  }
  /** (sticky/index.js askRider: `if (g.mode === 'driver' && !g.walking && !g.target) act.requestRider();`) */
  function askRider(look) {
    const g = look();
    if (g.mode === 'driver' && !g.target) {
      asked++;
      events.push({ type: 'run', cue: 'ask', found: Boolean(host.request()) });
    }
    seen.askAt = ms;
  }
  /** (sticky/index.js endShift: the record kept, the card) */
  function endShift() {
    // (store.mjs stamps the shift with Date.now(): here the app's clock as the shift began, and the shift's own time)
    const clock = Date.now;
    Date.now = () => wall + (ms - start);
    let kept;
    try { kept = store.shift(shift.cents, shift.fares.length); } finally { Date.now = clock; }
    const { best, isBest } = kept;
    const W = FARE_RUN_WORDS;
    card = {
      line: shift.fares.length + W.fares + clockText(shift.t),
      title: W.total + shiftDollars(shift.cents),
      best: isBest ? W.newBest : W.best + shiftDollars(best),
      fares: shift.fares.map((f) => shiftDollars(f.total) + (f.multiplier > 1 ? ' ×' + f.multiplier : '')).join(W.between),
      cents: shift.cents, count: shift.fares.length, seconds: shift.t, isBest,
    };
    events.push({ type: 'run', cue: 'card', ...card });
    shift = { ...shift, on: false, shown: true };
  }

  /** (sticky/index.js fareFrame: the shift begun, the clock started, the pay with its tips, the next passenger asked for) */
  function fareFrame(g, look, dt, paused) {
    const fare = g.fare, phase = fare?.phase ?? null, trip = fare?.tripId ?? null;
    if (!shift.on && !card && trip && (phase === 'pickup' || phase === 'drop')) beginShift();
    const moves = [];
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
          const r = settleFare(shift, trip, g.receipt.amount);
          shift = r.shift;
          if (r.pay) {
            if (r.pay.extra) host.adjust('sticky:' + trip, r.pay.extra);
            events.push({ type: 'run', cue: 'pay', trip, ...r.pay });
          }
          // (the next passenger: asked for at once, near the drop-off)
          if (!shift.done) asks.push(ms + FARE_RUN.askAfter);
        }
      }
    }
    if (shift.on && shift.current && (!trip || trip !== shift.current.tripId || phase === 'expired')) shift = dropFare(shift, shift.current.tripId);
    seen.trip = trip; seen.phase = phase;
    if (moves.length) shift = styleEvents(shift, moves);
    if (!paused) shift = tickShift(shift, dt);
    if (shift.on && !shift.done && !g.target && !trip && ms - seen.askAt > FARE_RUN.askEvery) askRider(look);
    if (shift.on && shift.done) endShift();
  }

  /** (sticky/index.js tick, its S1: the combo's moves, then fareFrame; no race runs beside a shift) */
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
    fareFrame(g, look, dt, paused);
    hud(g);
  }

  /**
   * (sticky/index.js hud: the fare panel while a shift is on, worded with the frame's own `g` and
   * written again only when its key changes: a stop marked or not is not in the key)
   */
  function hud(g) {
    const on = shift.on && !card;
    panelOn = on;
    if (!on) return;
    const W = FARE_RUN_WORDS, cur = shift.current;
    const m = multiplier(shift.chain), mood = cur && MOODS.find((x) => x.id === cur.mood);
    const fareNo = Math.min(SHIFT.fares, shift.fares.length + 1), left = Math.max(0, SHIFT.seconds - shift.t);
    const note = moveNote && ms < moveNote.until ? moveNote.text : null;
    const key = [fareNo, Math.ceil(left), cur ? Math.ceil(cur.left) : '-', m, shift.cents, mood?.id, note ?? ''].join('|');
    if (panelKey === key) return;
    panelKey = key;
    panel = {
      fare: W.fareOf(fareNo, SHIFT.fares) + W.shift + (left > 0 ? clockText(left) : W.lastFare),
      total: shiftDollars(shift.cents),
      clock: cur ? clockText(cur.left) : (g.target ? W.pickUp : W.find), word: !cur, urgent: Boolean(cur && cur.left < FARE_RUN.urgent),
      combo: '×' + m, multiplier: m,
      moves: note ?? (cur ? W.tipFor : W.moves), move: Boolean(note),
      mood: mood ? mood.name + ': “' + mood.line + '”' : null,
    };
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
      case 'tip': shown.tip = { text: '+' + dollars(c.cents || c.total), small: c.cents ? W.tip + dollars(c.total) : W.paid, bills: c.cents > 0 ? FARE_RUN.bills.tip : FARE_RUN.bills.plain, until: ms + FARE_RUN.tip * 1000 }; break;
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
    // (the asks the sticky loop put off with setTimeout, due by now)
    while (asks.length && asks[0] <= ms) { asks.shift(); askRider(look); }
    const dt = Math.min(FARE_RUN.frameMax, Math.max(0, (ms - last) / 1000));
    last = ms;
    sticky(look, dt);
    lively(look);
  }

  /** The fare panel as the sticky's hud last wrote it (null while hidden): its words, and the lively layer's pieces showing now. */
  function text() {
    return panelOn && panel ? { ...panel } : null;
  }
  function lively_shown() {
    const up = (k) => (shown[k] && ms < shown[k].until ? (({ until, ...rest }) => rest)(shown[k]) : null);
    return { caption: up('caption'), tip: up('tip'), rating: up('rating'), next: up('next'), flourish: Boolean(up('flourish')) };
  }

  return {
    frame, text,
    /** What the lively layer shows now, the shift on or not: { caption, tip, rating, next, flourish }. */
    shown: lively_shown,
    /** The shift as the sticky loop's info() gives it. */
    info: () => ({ on: shift.on, done: shift.done, t: +shift.t.toFixed(1), fares: shift.fares.length, cents: shift.cents, chain: shift.chain, multiplier: multiplier(shift.chain), current: shift.current && { ...shift.current }, pays: shift.fares }),
    /** The lively layer's info(). */
    show: () => ({ stage: show.stage, trip: show.trip, count: show.count, cues: log.slice(), sounds, paid: show.paid }),
    /** The end card's words once the shift is over: { line, title, best, fares, cents, count, seconds, isBest }, or null. */
    result: () => card,
    /** The app ends the drive (the cab pulled up at the drive's end): a shift still on ends here, as its own end would. */
    end() { if (shift.on) endShift(); return card; },
    /** FARE_RUN_STATES: on while a shift is on and its card not up; over once its card is up. */
    state: () => (card ? FARE_RUN_STATES.over : shift.on ? FARE_RUN_STATES.on : FARE_RUN_STATES.none),
    asked: () => asked,
    takeEvents() { const out = events; events = []; return out; },
  };
}

/** (lively-fares/index.js dollars: cents as "$12.50") */
const dollars = (cents) => '$' + (cents / 100).toFixed(2);
