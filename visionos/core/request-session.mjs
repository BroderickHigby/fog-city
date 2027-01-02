// The riders' requests on the drive (waterfront/fare-requests): when a rider gets into the cab the player drives, they
// may ask for one thing on the way (the scenic way past a sight, to be there early, not to spill their drink, quiet for
// their call, a little air, a drift). A card on the HUD says it and how it goes; at the drop-off the request is judged,
// and met it pays a tip line of its own ('request:<trip>') into the wallet, met or not it tells the bus ('request', the
// career's XP) and leaves a short note.
//
// Every rule is the game's own module, run as it is: which rider asks for what (rules.mjs chooseRequest from the trip's
// id, the fare's own route past the sights of sights.mjs and over its crests, the mood of the fare run's rider), the judge
// frame by frame (createJudge, stepJudge), the verdict and the tip (verdict, tipFor), the words (riderLine, verdictLine,
// cardText), the calm screen's moments (createMoments) and the record under the game's key in the drive's one store
// (record.mjs). What is written here is the glue fare-requests/index.js attachFareRequests keeps round them (the rider
// got in, the mood asked of the fare run, the decision, the drop-off heard on the bus, the tips booked and the notes at a
// quiet moment, the frame) and the card card.js draws (createCard's writes-only-what-changed, without its page), each
// piece naming the lines it mirrors; visionos/tests/drift-guard.spec-node.mjs fails when they change, and
// visionos/tests/requests.spec-node.mjs runs the game's own attachFareRequests beside this on the same drive.
//
// Differences: the frame runs once a tick (the page's once a drawn frame, with the ticks since the last); the horn is
// counted as the drive's horn() is pressed (the app calls it for the same inputs main.js reads: the keyboard's H and the
// controller's horn button), where index.js counts the page's keydown and polls the pad; the fare run's shift and its
// rider's mood are the drive's fare run's (core/fare-run.mjs info(): the page's `sticky-shift` class and
// `__sticky.info().shift.current`), and its end card the fare run's (the page's `sticky-shift-card` class). Not
// carried: the Requests page of the Career panel (the headset has no panel yet) and the regulars, who claim their riders
// (regulars/ does not run on the drive: nobody is claimed).
//
// Pure: no DOM, no clock, no Math.random.
import { KINDS, chooseRequest, createJudge, createMoments, cardKey, cardText, riderLine, routeFacts, stepJudge, tipFor, verdict, verdictLine } from '../../waterfront/fare-requests/rules.mjs';
import { SIGHTS } from '../../waterfront/fare-requests/sights.mjs';
import { createRecord } from '../../waterfront/fare-requests/record.mjs';
import { money, TONES } from '../../waterfront/loops/ui.js';

/**
 * index.js `const WRITE_S = 2;`, `const ASK_AFTER = 270;`, `const MOOD_WAIT = 60;`, `const LOST_AFTER = 180;`; card.js's
 * pop when a request is met (`node.animate?.(POP, { duration: 320, easing: 'ease-out' })`, POP scale 1.05 to none).
 */
export const REQUESTS = Object.freeze({ writeS: 2, askAfter: 270, moodWait: 60, lostAfter: 180, popMs: 320, popScale: 1.05 });
/** loops/ui.js TONES, the card's `--t` (card.js: the kind's tone; `.met` mint; a missed request's value coral). */
export const REQUEST_TONES = TONES;

/**
 * card.js createCard without its page: the words of rules.mjs cardText() in the kind's tone, written only when they
 * change. `version` moves when anything the card shows changes; `pops` counts its pop (a request met while shown).
 */
export function createRequestCard() {
  let shown = false, lastTitle = null, lastValue = null, lastGoal = null, lastState = null, lastTone = null, lastGlyph = null, lastNow = null;
  let version = 0, pops = 0;
  /** card.js show(text, tone, mark). */
  function show(text, tone = 'gold', mark = '') {
    if (!text) return hide();
    if (!shown) { shown = true; version++; }
    if (text.title !== lastTitle) { lastTitle = text.title; version++; }
    if (text.value !== lastValue) { lastValue = text.value; version++; }
    if (text.goal !== lastGoal) { lastGoal = text.goal; version++; }
    if (mark !== lastGlyph) { lastGlyph = mark; version++; }
    if (tone !== lastTone) { lastTone = tone; version++; }
    if (text.state !== lastState) {
      // (`const popped = lastState === 'open' && text.state === 'met';`)
      const popped = lastState === 'open' && text.state === 'met';
      lastState = text.state;
      version++;
      if (popped) pops++;
    }
    return true;
  }
  /** card.js hide(). */
  function hide() {
    if (shown) { shown = false; version++; }
    return false;
  }
  /** card.js now(on): the calm screen's moment (`node.dataset.calm`), which the headset never has: kept, not drawn. */
  function now(on) { if (on !== lastNow) lastNow = on; }
  return {
    show, hide, now, isShown: () => shown, version: () => version,
    info: () => ({ shown, now: Boolean(lastNow), title: lastTitle, value: lastValue, goal: lastGoal, state: lastState }),
    /** What the app draws: null while hidden. `tone`: the kind's (TONES name); `glyph`: the kind's mark. */
    text: () => (shown ? { title: lastTitle, value: lastValue, goal: lastGoal, state: lastState, tone: lastTone, glyph: lastGlyph, pops } : null),
  };
}

/**
 * The requests. `host`: { storage (the drive's one store), meter ({ adjust(id, cents), read() }: the wallet), on(fn, types)
 * and emit(type, detail) (the drive's bus), note(n) (the HUD's notes), ground(x, z), get() ({ fare }: the game's state
 * now, main.js get()), state() (the loops' state of this frame), sticky() (a fare run's shift is on), current() (its
 * rider: { tripId, mood }), shiftCard() (its end card is up), claimed(key) (another loop has the rider) }.
 */
export function createRequestSession(host = {}) {
  // (index.js attachFareRequests: `const record = createRecord(ctx.storage ?? null); const card = createCard();`)
  const record = createRecord(host.storage ?? null);
  const card = createRequestCard();
  // (the notes it gave, the last few: for the tests, which hold them against the game's)
  const said = [];
  const note = (n) => { said.push(n); if (said.length > 24) said.shift(); host.note?.(n); };

  let active = null; // { tripId, kind, judge, moment, quote, ticks, asked, lost, title }
  let pending = null; // { tripId, ticks, polled } a rider aboard, the mood not known yet
  let seenTrip = null; // the last trip whose boarding was handled
  let forced = null; // a test's chosen kind for the next rider (api.ask)
  let horns = 0;
  const misses = []; // notes for requests not met, shown at the next quiet frame
  let lastDecision = null;

  // ------------------------------------------------------------------ the horn, as main.js reads it
  // (`const honk = () => { const s = ctx.state?.(); if (s?.driving && !s.menu) horns++; };`: the drive's horn() for each press)
  const honk = () => { const s = host.state?.(); if (s?.driving && !s.menu) horns++; };

  // ------------------------------------------------------------------ the rider gets in
  function moodNow(tripId) {
    try {
      // (`if (!globalThis.document?.body?.classList.contains('sticky-shift')) return { known: true, mood: null };`)
      if (!host.sticky?.()) return { known: true, mood: null };
      // (`const cur = globalThis.__sticky?.info?.()?.shift?.current;`)
      const cur = host.current?.();
      if (cur?.tripId === tripId) return { known: true, mood: cur.mood ?? null };
    } catch { return { known: true, mood: null }; }
    return { known: false, mood: null };
  }
  function decide(g, mood) {
    const fare = g.fare;
    let rides = 1;
    try { rides = host.meter?.read?.().rides ?? 1; } catch { rides = 1; }
    const route = routeFacts(fare.streetRoute, fare.pickup?.s, fare.drop?.s, SIGHTS, typeof host.ground === 'function' ? host.ground : null);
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
  host.on?.((e) => {
    if (!active || e.tripId !== active.tripId) return;
    const a = active;
    active = null;
    if (e.mode === 'ride_along') return; // (the game drove: the rider lets it go)
    let paid = null;
    try { paid = host.get?.().fare ?? null; } catch { paid = null; }
    if (paid && paid.tripId !== a.tripId) paid = null;
    const met = verdict(a.judge, paid, Boolean(paid?.depleted) || e.cents === 0);
    const cents = met ? tipFor(a.kind, e.quote ?? a.quote) : 0;
    const id = 'request:' + a.tripId;
    const line = verdictLine(a.kind, a.tripId, met);
    if (!record.judged({ id, kind: a.kind, met, cents, title: a.title, line })) return;
    host.emit?.('request', { id: a.kind, tripId: a.tripId, title: a.title, met, cents });
    if (!met || cents <= 0) misses.push({ kind: a.kind, line, met });
  }, ['fare']);

  // ------------------------------------------------------------------ pay at a quiet moment
  const booking = new Set();
  // (`const shiftCard = () => Boolean(globalThis.document?.body?.classList.contains('sticky-shift-card'));`)
  const shiftCard = () => Boolean(host.shiftCard?.());
  function settle() {
    for (const line of record.owed()) {
      if (booking.has(line.id)) continue;
      booking.add(line.id);
      let booked;
      try { booked = Promise.resolve(host.meter.adjust(line.id, line.cents)); } catch { booking.delete(line.id); continue; }
      booked.then(() => {
        if (!record.booked(line.id)) return;
        const k = KINDS[line.kind];
        note({ label: 'Rider\'s request', title: 'Met · tip ' + money(line.cents), line: '“' + line.line + '”', kind: 'request', tone: 'mint', glyph: k?.glyph ?? '★', key: 'request', priority: 1 });
      }, () => {}).finally(() => booking.delete(line.id));
    }
    while (misses.length) {
      const m = misses.shift(), k = KINDS[m.kind];
      note({ label: 'Rider\'s request', title: m.met ? 'Met' : 'Not this time', line: '“' + m.line + '”', kind: 'request', tone: 'blue', glyph: k?.glyph ?? '·', key: 'request', priority: 0 });
    }
  }

  // ------------------------------------------------------------------ the frame
  // (`const leaving = () => record.flush();` on pagehide and on visibilitychange to hidden: the drive's flush())
  let wrote = 0, shownKey = -1;

  /** index.js frame(f): `f` { dt, ticks, t, g, state } as loops/index.js hands it. */
  function frame(f) {
    const g = f.g, fare = g?.fare, s = f.state;
    // A rider just got in.
    if (fare?.phase === 'drop' && fare.tripId && fare.tripId !== seenTrip && !active) { seenTrip = fare.tripId; pending = { tripId: fare.tripId, ticks: 0, polled: -99 }; }
    if (pending) {
      if (fare?.tripId !== pending.tripId || fare.phase !== 'drop') pending = null;
      else {
        pending.ticks += f.ticks;
        // (the fare shift sets the rider's mood in its own frame: ask it every few ticks, not every frame)
        let mood = null, known = pending.ticks >= REQUESTS.moodWait;
        if (!known && pending.ticks - pending.polled >= 6) { pending.polled = pending.ticks; const m = moodNow(pending.tripId); known = m.known; mood = m.mood; }
        // (a rider another module has (regulars/: 'rider:<tripId>') asks for nothing here)
        if (known) { const trip = pending.tripId; pending = null; if (!host.claimed?.('rider:' + trip)) decide(g, mood); }
      }
    }
    if (active) {
      if (fare?.tripId === active.tripId && fare.phase === 'drop') {
        active.lost = 0;
        // (the game took the wheel: Ride along or the autopilot drives now; the rider lets the request go)
        if (g.mode === 'tour' || g.autopilot) { active = null; card.hide(); }
        else {
          // (`if (active.kind === 'quiet' && s.driving && !s.menu) pollPad();`: the controller's horn reaches honk() through horn())
          stepJudge(active.judge, g.car, fare, horns, f.ticks);
          active.ticks += f.ticks;
          if (!active.asked && active.ticks >= REQUESTS.askAfter) {
            active.asked = true;
            const k = KINDS[active.kind];
            // (on the calm screen of a fare the card alone says it, for a moment: a note would come after the ride)
            if (!s.calm) note({ label: 'Rider\'s request', title: active.title, line: '“' + active.line + '”', kind: 'request', tone: k.tone, glyph: k.glyph, key: 'request', priority: 1, ms: 4600 });
          }
          card.now(active.moment(active.judge, active.asked, f.ticks));
        }
      } else if (fare?.tripId !== active.tripId && (active.lost += f.ticks) > REQUESTS.lostAfter) active = null;
    }
    if (active && s.fare === 'drop' && fare?.tripId === active.tripId) {
      const key = cardKey(active.judge);
      if (key !== shownKey || !card.isShown()) { shownKey = key; card.show(cardText(active.judge), KINDS[active.kind].tone, KINDS[active.kind].glyph); }
    } else { card.hide(); shownKey = -1; }
    // Tips and notes wait for a quiet moment: no race, no Playground run or card, no shift result card.
    if ((misses.length || record.hasOwed()) && !s.racing && !s.run && !s.card && !shiftCard()) settle();
    if (record.dirty() && f.t - wrote >= REQUESTS.writeS) { wrote = f.t; record.flush(); }
  }

  return {
    frame,
    /** The horn pressed (the drive's horn()): index.js honk. */
    honk,
    /** The record written now (index.js `leaving`: the page hidden; the drive paused or left). */
    flush: () => record.flush(),
    card: () => card.text(),
    version: () => card.version(),
    /** The card's node for the HUD column (hud.js slot: its id, whether it is shown, its classes, card.js now(on)'s `data-calm`). */
    node: Object.freeze({ id: 'request-card', there: () => card.isShown(), has: () => false, get calm() { return card.info().now; } }),
    /** index.js info(): the request aboard, the last choice, the record. */
    info: () => ({
      active: active && { tripId: active.tripId, kind: active.kind, state: active.judge.state, title: active.title, line: active.line, asked: active.asked, card: cardText(active.judge) },
      pending: pending && { tripId: pending.tripId, ticks: pending.ticks },
      last: lastDecision, horns, card: card.info(), owed: record.owed().map((o) => o.id), totals: record.totals(),
    }),
    /** Test hook (index.js ask): the next rider who gets in asks for `kind` (not on a fare the game drives). */
    ask(kind) { forced = KINDS[kind] ? kind : null; return forced; },
    /** The notes it gave, the oldest first (the last 24). */
    said: () => said.slice(),
    /** index.js summary(). */
    summary() {
      const t = record.totals();
      return [{ id: 'requests-met', label: 'Requests met', value: t.met, of: t.asked, ...(t.tips ? { detail: money(t.tips) + ' in tips' } : {}) }];
    },
  };
}
