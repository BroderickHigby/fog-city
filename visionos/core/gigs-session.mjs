// Gigs on the drive (waterfront/gigs): three open goals at a time, one small, one medium, one large. Each names one thing
// the drive already has (fares, a race, a Playground medal, a banked flow chain), counts it from the drive's events and pays
// cash when done (into the wallet under 'gig:<record>:<n>'); then a new gig takes its slot. In-game money only.
//
// Every rule is the game's own module, run as it is: the 58 templates, what each counts and pays and when it can be dealt
// (templates.mjs), how an event moves a gig, the seeded deal, the record under the game's key in the drive's one store
// (rules.mjs createGigs, 'fog-city-gigs.v1'), what the game has on offer for a deal (offer.mjs readOffer, roadTotals). What is
// written here is the glue gigs/index.js attachGigs keeps round them (the events heard on the bus, the pay booked, the 'gig'
// event and the note, the deal when a slot wants one, the record written every few seconds) and the one line tracker.js
// draws in the HUD's left column (createTracker without its page: which gig's line is up, for how long, what it says), each
// piece naming the lines it mirrors; visionos/tests/drift-guard.spec-node.mjs fails when they change, and
// visionos/tests/gigs.spec-node.mjs runs the game's own attachGigs beside this on the same drive.
//
// Differences: a new record's seed is the host's (the page draws one from crypto; the drive's is seeded, so that a drive
// replays); the offer is read from the drive (the loops it runs, its Playground's list and bests, the cab), where the game
// reads its page's globals; the drive has no postcard album, daily shift or rivals, so those gigs are never dealt, nor
// the streets' and relics' (their loops are not on the headset); the road totals are counted at once, where the page
// waits for an idle moment; the game's HUD is never hidden on the drive. Not carried: the Gigs page of the Career panel
// (all three gigs, the swap, the way to a gig's place), which the headset has no panel for, and so no click on the line.
//
// Pure: no DOM, no clock, no Math.random.
import { money, TONES } from '../../waterfront/loops/ui.js';
import { readOffer, roadTotals } from '../../waterfront/gigs/offer.mjs';
import { createGigs } from '../../waterfront/gigs/rules.mjs';
import { SIZE_NAME, SIZES, TYPES, progressText, share, titleOf } from '../../waterfront/gigs/templates.mjs';
import { LINE_TICKS, SIZE_TONE } from '../../waterfront/gigs/tracker.js';

/** gigs/index.js: `const WRITE_S = 2, IDLE_WRITE_S = 30;` */
export const GIGS = Object.freeze({ writeS: 2, idleWriteS: 30 });

/**
 * tracker.js's look: `#gigs-tracker{...background:rgba(15,26,29,.8);...}`, the size's tone on the line's bar and name
 * (SIZE_TONE: small blue, medium gold, large violet), mint when done (`.gt-line.done{--t:${TONES.mint}}`), the lights
 * (`const GLOW = [{ opacity: 0.55 }, { opacity: 0 }];` 900 ms ease-out, `const POP = [{ transform: 'scale(1.3)' }, ...]` 380 ms
 * cubic-bezier(.2,.9,.3,1.5) on the count, `const RISE = [{ transform: 'translateY(7px)', opacity: 0 }, ...]` 320 ms on the title;
 * pop and rise none with Reduce Motion, the bar's fill in .35 s ease-out).
 */
export const GIGS_TRACKER = Object.freeze({ tone: SIZE_TONE, done: TONES.mint, glowMs: 900, glowFrom: 0.55, popMs: 380, popScale: 1.3, popEasing: Object.freeze([0.2, 0.9, 0.3, 1.5]),
  riseMs: 320, riseFrom: 7, barMs: 350 });

/**
 * tracker.js createTracker without its page. `gigs`: the rules (rules.mjs createGigs). Its node for the HUD column: always there
 * (the button is never hidden: `.one` shows it), its classes `one` (a line is up) and `paid` (that line's gig is done).
 * `version` moves with every change of what it shows.
 */
export function createGigsTracker({ gigs }) {
  // (`const rows = SIZES.map((size) => { ... return { size, line, ..., n: 0, have: 0, done: false, text: '', counted: '', scale: -1, shown: false, word: '', fresh: false }; })`,
  // with the line's classes (`on`, `done`, `single`) and its lights, counted)
  // (and the app's own two readings of when a line comes up: the lights counted as the frame began, g0 p0 s0, so a light the
  // page played in the frame that brought its line up (it shows, running) is told from one played while the row stood hidden)
  const rows = SIZES.map((size) => ({ size, on: false, single: false, glows: 0, pops: 0, rises: 0, g0: 0, p0: 0, s0: 0,
    n: 0, have: 0, done: false, text: '', counted: '', scale: -1, shown: false, word: '', fresh: false }));
  // (the node's classes `one` and `paid`)
  const cls = { one: false, paid: false };
  let drawn = -1, version = 0;
  // (each time a line comes up on the screen, and the lights it came with: the app plays those as it appears; told at the end of a
  // frame, as the page shows it: two gigs paid by one race bring up the medium one's line and then at once the large one's, and
  // only that one is seen)
  let ups = 0, came = { glows: 0, pops: 0, rises: 0 };
  // (`let one = -1, left = 0; const waiting = [];`)
  let one = -1, left = 0;
  const waiting = [];
  const moved = () => { version++; };
  // (`const play = (a) => { if (a) { a.cancel(); a.play(); } };`: each light played is counted; pop and rise are the app's to skip
  // with Reduce Motion, as `still` makes them null)
  const glow = (r) => { r.glows++; moved(); };
  const pop = (r) => { r.pops++; moved(); };
  const rise = (r) => { r.rises++; moved(); };
  const paid = (on) => { if (cls.paid !== on) { cls.paid = on; moved(); } };

  // (`function word(r, text) { if (r.word !== text) { r.word = text; r.tag.textContent = text; } }`)
  function word(r, text) { if (r.word !== text) { r.word = text; moved(); } }
  function showOne(i) {
    // (`if (one >= 0) rows[one].line.classList.remove('on'); one = i; left = LINE_TICKS; rows[i].line.classList.add('on');
    // node.classList.add('one'); node.classList.toggle('paid', rows[i].done);`)
    if (one >= 0) rows[one].on = false;
    one = i; left = LINE_TICKS;
    rows[i].on = true;
    cls.one = true;
    cls.paid = rows[i].done;
    moved();
  }
  function clearOne() {
    // (`if (one >= 0) rows[one].line.classList.remove('on'); one = -1; left = 0; waiting.length = 0; node.classList.remove('one', 'paid');`)
    if (one >= 0) rows[one].on = false;
    one = -1; left = 0; waiting.length = 0;
    cls.one = false; cls.paid = false;
    moved();
  }
  /** tracker.js cue(i, urgent): a row has news: now when nothing is shown, at once when it is done, else after the line that is up. */
  function cue(i, urgent) {
    // (`if (one === i) { left = LINE_TICKS; node.classList.toggle('paid', rows[i].done); return; }`)
    if (one === i) { left = LINE_TICKS; paid(rows[i].done); return; }
    // (`if (one < 0 || urgent) { const at = waiting.indexOf(i); if (at >= 0) waiting.splice(at, 1); showOne(i); return; }`)
    if (one < 0 || urgent) { const at = waiting.indexOf(i); if (at >= 0) waiting.splice(at, 1); showOne(i); return; }
    // (`if (!waiting.includes(i)) waiting.push(i);`)
    if (!waiting.includes(i)) waiting.push(i);
  }

  /** tracker.js draw(), line for line: what the page writes is what moves `version` here. */
  function draw() {
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i], g = gigs.slot(r.size);
      if (!g) {
        // (`if (r.shown) { r.shown = false; r.line.hidden = true; r.n = 0; }`)
        if (r.shown) { r.shown = false; r.n = 0; moved(); }
        continue;
      }
      if (!r.shown) { r.shown = true; moved(); }
      // (`if (g.done !== r.done) { r.done = g.done; r.line.classList.toggle('done', g.done); }`)
      if (g.done !== r.done) { r.done = g.done; moved(); }
      const isNew = g.n !== r.n;
      if (isNew) {
        const text = titleOf(g);
        if (text !== r.text) { r.text = text; moved(); }
        // (`r.line.classList.toggle('single', g.need <= 1);`)
        if (r.single !== (g.need <= 1)) { r.single = g.need <= 1; moved(); }
        // (`if (r.fresh) { r.fresh = false; word(r, 'New gig'); play(r.glow); play(r.rise); cue(i, false); } else word(r, 'Gig');`)
        if (r.fresh) { r.fresh = false; word(r, 'New gig'); glow(r); rise(r); cue(i, false); } else word(r, 'Gig');
      }
      const before = isNew ? 0 : r.have;
      // (`const counted = g.done ? '+' + money(g.cents) : progressText(g);`)
      const counted = g.done ? '+' + money(g.cents) : progressText(g);
      if (counted !== r.counted) { r.counted = counted; moved(); }
      // (`const scale = g.done ? 1 : share(g);`)
      const scale = g.done ? 1 : share(g);
      if (scale !== r.scale) { r.scale = scale; moved(); }
      if (!isNew && g.have !== before) {
        // (`play(r.glow); play(r.pop);`)
        glow(r); pop(r);
        // (`const half = g.need / 2; if (g.done) { word(r, 'Gig done'); cue(i, true); } else if (before === 0 || (before < half && g.have >= half)) { word(r, 'Gig'); cue(i, false); }`)
        const half = g.need / 2;
        if (g.done) { word(r, 'Gig done'); cue(i, true); }
        else if (before === 0 || (before < half && g.have >= half)) { word(r, 'Gig'); cue(i, false); }
      }
      r.n = g.n; r.have = g.have;
    }
  }

  return {
    /** tracker.js frame(ticks, showing): `behind`, the column's data-behind on its node. */
    frame(ticks, showing, behind = false) {
      const was = one;
      for (const r of rows) { r.g0 = r.glows; r.p0 = r.pops; r.s0 = r.rises; }
      // (`const v = gigs.version(); if (v !== drawn) { drawn = v; draw(); }`)
      const v = gigs.version();
      if (v !== drawn) { drawn = v; draw(); }
      // (`if (one >= 0 && showing && ticks > 0 && !node.hasAttribute('data-behind')) { left -= ticks; if (left <= 0) { if (waiting.length) showOne(waiting.shift()); else clearOne(); } }`)
      if (one >= 0 && showing && ticks > 0 && !behind) {
        left -= ticks;
        if (left <= 0) { if (waiting.length) showOne(waiting.shift()); else clearOne(); }
      }
      if (one >= 0 && one !== was) { const r = rows[one]; ups++; came = { glows: r.g0, pops: r.p0, rises: r.s0 }; moved(); }
    },
    /** tracker.js `dealt(sizes) { for (const r of rows) if (sizes.includes(r.size)) r.fresh = true; }` */
    dealt(sizes) { for (const r of rows) if (sizes.includes(r.size)) r.fresh = true; },
    has: (c) => Boolean(cls[c]),
    version: () => version,
    /** tracker.js info() without the click (the headset has no Gigs page to open): { one, waiting, lines }. */
    info: () => ({
      one: one >= 0 ? rows[one].size : null, waiting: waiting.map((i) => rows[i].size),
      lines: rows.filter((r) => r.shown).map((r) => ({ size: r.size, name: SIZE_NAME[r.size], title: r.text, count: r.counted, done: r.done, word: r.word })),
    }),
    /**
     * What the app draws: the one line up (`.one`: the node shows, `.gt-line.on`: that row), or null. { size, name, word (why it
     * came: 'New gig', 'Gig', 'Gig done'), title, count, done (mint, a tick before the title), single (no bar), scale (the bar's
     * fill, 0 to 1), tone (its size's, mint when done), glows, pops, rises (the lights played on that row, counted), up (how many
     * times a line has come up: a new one each time), came ({ glows, pops, rises } as the frame that brought it up began: the
     * lights past these were played as it came, so they show as it appears; a light played while its row stood hidden does not) }.
     */
    text() {
      if (one < 0) return null;
      const r = rows[one];
      return { size: r.size, name: SIZE_NAME[r.size], word: r.word, title: r.text, count: r.counted, done: r.done, single: r.single, scale: r.scale,
        tone: r.done ? TONES.mint : SIZE_TONE[r.size], glows: r.glows, pops: r.pops, rises: r.rises, up: ups, came: { ...came } };
    },
  };
}

/**
 * The gigs. `host`: { storage (the drive's one store), seed (a new record's, a whole number), meter ({ adjust(id, cents) }: the
 * wallet), on(fn, types), emit(type, detail) (the drive's bus), note(n) (the HUD's notes), modules() (the loops the drive runs, as
 * `__fogLoops.modules()`), playground ({ list(), state() } as `__fogPlayground`'s, or null), car() ({ x, z }), roads (the drive's
 * road graph), shows(cls) (the HUD column shows the tracker, or would with the class `cls`: hud.js shows(tracker.node, cls)),
 * behind() (the column keeps the tracker behind another thing now: its data-behind) }.
 */
export function createGigsSession(host = {}) {
  // (index.js: `const gigs = createGigs({ storage: ctx.storage ?? null, seed: newSeed() });`)
  const gigs = createGigs({ storage: host.storage ?? null, seed: host.seed ?? 1 });
  // (the notes it gave, for the tests)
  const said = [];
  const note = (n) => { said.push(n); if (said.length > 24) said.shift(); try { host.note?.(n); } catch { /* the notes are optional */ } };

  // ---------------------------------------------------------------- what the game has on offer
  // (`let totals = null; (globalThis.requestIdleCallback ?? ((fn) => setTimeout(fn, 1500)))(() => { try { totals = roadTotals(ctx.roads); } catch { totals = null; } });`:
  // at once on the drive)
  let totals = null;
  try { totals = roadTotals(host.roads); } catch { totals = null; }
  /** index.js offerNow(): `return readOffer({ loops: g.__fogLoops, playground: g.__fogPlayground, album: g.__album, daily: g.__daily, progress: g.fogCityProgress, car, totals });` */
  function offerNow() {
    let car = null;
    try { car = host.car?.() ?? null; } catch { car = null; }
    return readOffer({ loops: { modules: () => host.modules?.() ?? [] }, playground: host.playground ?? null, album: null, daily: null, progress: null, car, totals });
  }

  // ---------------------------------------------------------------- the views
  // (`const tracker = createTracker({ gigs, open: () => ctx.panel?.open?.('gigs') ?? false }); ctx.hud?.slot?.('left', tracker.node, { order: 10 });`)
  const tracker = createGigsTracker({ gigs });

  // ---------------------------------------------------------------- pay
  const booking = new Set();
  /** index.js book(): every pay line the record still owes; the wallet takes an id once, so asking twice pays once. */
  function book() {
    for (const line of gigs.owed()) {
      if (booking.has(line.id)) continue;
      booking.add(line.id);
      let booked;
      try { booked = Promise.resolve(host.meter.adjust(line.id, line.cents)); } catch { booking.delete(line.id); continue; }
      booked.then(() => { gigs.settled(line.id); }, () => {}).finally(() => booking.delete(line.id));
    }
  }

  host.on?.((e) => {
    for (const moved of gigs.event(e)) {
      if (!moved.done) continue;
      const g = moved.gig, title = titleOf(g);
      book();
      // (`ctx.emit?.('gig', { id: gigs.payId(g), title, size: moved.size, cents: g.cents });`)
      host.emit?.('gig', { id: gigs.payId(g), title, size: moved.size, cents: g.cents });
      // (`if (moved.size === 'L' || !ctx.hud?.shows?.(tracker.node, 'paid')) ctx.notes?.note?.({ title: 'Paid ' + money(g.cents), line: title, kind: 'gig', tone: 'mint', glyph: '✓', priority: moved.size === 'L' ? 2 : 1 });`)
      if (moved.size === 'L' || !host.shows?.('paid')) note({ title: 'Paid ' + money(g.cents), line: title, kind: 'gig', tone: 'mint', glyph: '✓', priority: moved.size === 'L' ? 2 : 1 });
    }
  }, TYPES);

  // ---------------------------------------------------------------- the frame
  /** index.js deal(). */
  function deal() {
    const paid = SIZES.filter((size) => gigs.slot(size)?.done), sizes = gigs.deal(offerNow());
    if (!sizes.length) return;
    // (`tracker.dealt(sizes.filter((size) => paid.includes(size)));`: one that takes a paid one's place is news on the road)
    tracker.dealt(sizes.filter((size) => paid.includes(size)));
  }
  // (`let started = false, hud = null, wrote = 0, wroteTicks = gigs.ticks();`)
  let started = false, wrote = 0, wroteTicks = gigs.ticks();
  const write = () => { wroteTicks = gigs.ticks(); gigs.flush(); };
  // (`const leaving = () => { if (gigs.dirty() || gigs.ticks() !== wroteTicks) write(); };`: the app's pause, as the page's pagehide)
  const leaving = () => { if (gigs.dirty() || gigs.ticks() !== wroteTicks) write(); };

  /** index.js frame(f). */
  function frame(f) {
    if (!started) {
      // (the first frame: `started = true; ... tracker.setClickable(career); book();`: no Gigs page to open on the headset)
      started = true;
      book();
    }
    // (`const showing = !f.state.hold && !(hud && hud.hidden);`: the game's HUD is never hidden on the drive)
    const showing = !f.state.hold;
    // (`if (gigs.step(f.ticks, showing)) deal();`)
    if (gigs.step(f.ticks, showing)) deal();
    tracker.frame(f.ticks, showing, Boolean(host.behind?.()));
    // (`if (f.t - wrote >= WRITE_S && (gigs.dirty() || (f.t - wrote >= IDLE_WRITE_S && gigs.ticks() !== wroteTicks))) { wrote = f.t; write(); }`)
    if (f.t - wrote >= GIGS.writeS && (gigs.dirty() || (f.t - wrote >= GIGS.idleWriteS && gigs.ticks() !== wroteTicks))) { wrote = f.t; write(); }
  }

  return {
    frame,
    flush: leaving,
    /** index.js `info: () => ({ ...gigs.info(), tracker: tracker.info(), page: page.isOpen() })` (no page on the headset). */
    info: () => ({ ...gigs.info(), tracker: tracker.info(), page: false }),
    /** index.js `offer: () => offerNow()`. */
    offer: () => offerNow(),
    /** index.js summary(): the Career panel's lines. */
    summary() {
      const t = gigs.totals();
      const detail = SIZES.filter((s) => t.sizes[s] > 0).map((s) => t.sizes[s] + ' ' + SIZE_NAME[s].toLowerCase()).join(' · ');
      return [
        { id: 'gigs-done', label: 'Gigs done', value: t.done, ...(detail ? { detail } : {}) },
        { id: 'gig-pay', label: 'Gig pay', value: money(t.paidCents) },
      ];
    },
    /** The tracker's node for the HUD column (hud.js slot: its id, always there (a button, never hidden), its classes; not
     *  data-calm="now"; drawn only with a line up: `#gigs-tracker.one{display:block}`). */
    node: Object.freeze({ id: 'gigs-tracker', there: () => true, has: (c) => tracker.has(c), calm: false, drawn: () => tracker.has('one') }),
    tracker: () => tracker.text(),
    version: () => tracker.version(),
    record: () => gigs.record(),
    said: () => said.slice(),
  };
}
