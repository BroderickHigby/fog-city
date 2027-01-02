// The big tipper on the drive (waterfront/big-tipper, issue 854): after a paid fare the player drove, now and then the
// rider tips big. A card in the HUD's left column says "Big tipper!", and a moment later what it paid; the tip goes to the
// wallet under its own line ('bigtip:<trip>'). About one paid fare in 20, surely by the 30th since the last; twice the
// fare, $20 to $80 in steps of $5. In-game money only.
//
// Every rule is the game's own module, run as it is: how often and how much, the words and the reveal's steps (rules.mjs
// BIG_TIP, rollBigTip, bigTipCents, revealWords, revealStep, REVEAL) and the record under the game's key in the drive's one
// store (record.mjs 'fog-city-bigtip.v1'). What is written here is the glue big-tipper/index.js attachBigTipper keeps round
// them (the paid fare heard on the bus, the roll, the wallet's line, the reveal's frame, whose time runs only while the
// card is on the screen) and the card card.js draws (createBigTipCard's show(step, words), written only when the step
// changes, without its page), each piece naming the lines it mirrors; visionos/tests/drift-guard.spec-node.mjs fails when
// they change, and visionos/tests/bigtip.spec-node.mjs runs the game's own attachBigTipper beside this on the same drive.
//
// Differences: the roll's dice are the host's (the page's Math.random; the drive's are seeded, so that a drive replays);
// the clock is the loops' own (seconds of sim time, where the page's is performance.now()); whether the card is on the
// screen is the drive's HUD column's (core/loops-hud.mjs onScreen, hud.js's); the frame runs once a tick (`f.ticks` 1).
// The way without a card (two notes, the second a setTimeout later) is the game's for a page with no loops HUD: the drive
// always has the card, as the game on a page with a HUD does.
//
// Pure: no DOM, no clock, no Math.random.
import { BIG_TIP, REVEAL, bigTipCents, eligible, revealStep, revealWords, rollBigTip } from '../../waterfront/big-tipper/rules.mjs';
import { createBigTipRecord } from '../../waterfront/big-tipper/record.mjs';
import { TONES } from '../../waterfront/loops/ui.js';

/**
 * card.js: `#bigtip-card{--t:${TONES.gold};...}`, `#bigtip-card.paid{--t:${TONES.mint}}` (the amount in mint), and its entrance
 * at each step (`const IN = [{ transform: 'scale(.92)', opacity: 0 }, { transform: 'none', opacity: 1 }];`,
 * `node.animate?.(IN, { duration: 260, easing: 'cubic-bezier(.2,1.4,.4,1)' })`, none with Reduce Motion).
 */
export const BIG_TIP_CARD = Object.freeze({ tone: TONES.gold, paid: TONES.mint, inMs: 260, inScale: 0.92, easing: Object.freeze([0.2, 1.4, 0.4, 1]) });

/**
 * card.js createBigTipCard without its page: show(step, words) with step 'first' | 'then' | null (hidden), words = revealWords().
 * `version` moves each time the step changes; `pops` counts the entrances (each step shown; the app plays them unless Reduce
 * Motion is on, as card.js's `still`).
 */
export function createBigTipCard() {
  // (`let shown = null;`, the title and line the card holds: kept while it is hidden, as its text nodes keep theirs)
  let shown = null, title = '', line = '', paid = false, version = 0, pops = 0;
  /** card.js show(step, words). */
  function show(step, words) {
    // (`if (step === shown) return;`)
    if (step === shown) return;
    shown = step;
    version++;
    // (`if (!step) { node.hidden = true; return; }`)
    if (!step) return;
    // (`const w = words?.[step] ?? {}; title.textContent = w.title ?? ''; line.textContent = w.line ?? '';`)
    const w = words?.[step] ?? {};
    title = w.title ?? '';
    line = w.line ?? '';
    // (`node.classList.toggle('paid', step === 'then');` and `if (!still) try { node.animate?.(IN, ...) }`)
    paid = step === 'then';
    pops++;
  }
  return {
    show,
    /** Its node is shown (card.js `node.hidden` false). */
    there: () => Boolean(shown),
    /** Its classes (`paid`: kept while it is hidden, as the node keeps it). */
    has: (c) => c === 'paid' && paid,
    version: () => version,
    /** card.js `info: () => ({ step: shown, title: title.textContent, line: line.textContent })` */
    info: () => ({ step: shown, title, line }),
    /** What the app draws: null while hidden. `paid`: the amount (`.paid`, mint). */
    text: () => (shown ? { step: shown, title, line, paid: shown === 'then', pops } : null),
  };
}

/**
 * The big tipper. `host`: { storage (the drive's one store), meter ({ adjust(id, cents) }: the wallet), on(fn, types) (the
 * drive's bus), note(n) (the HUD's notes), random() (the dice, in [0, 1)), force (index.js's `?bigtip=1`: the next paid fare
 * is one), now() (the loops' clock, s), onScreen() (the card is on the screen now: the HUD column's onScreen) }.
 */
export function createBigTipSession(host = {}) {
  // (index.js: `const record = createBigTipRecord(ctx.storage ?? null);` and `let force = ctx.params?.get?.('bigtip') === '1', last = null;`)
  const record = createBigTipRecord(host.storage ?? null);
  let force = Boolean(host.force), last = null;
  const random = typeof host.random === 'function' ? host.random : () => 1;
  const now = typeof host.now === 'function' ? host.now : () => 0;
  // (`const tipCard = card ?? (ctx.hud?.slot && globalThis.document ? createBigTipCard() : null);`: the drive has the HUD)
  const tipCard = createBigTipCard();
  let show = null;
  // (the notes it gave: for the tests, which hold them against the game's)
  const said = [];
  // (`const note = (n) => { try { ctx.notes?.note?.({ kind: 'bigtip', label: 'Fare', tone: 'gold', glyph: '$', key: 'bigtip', priority: 1, ...n }); } catch { } };`)
  const note = (n) => {
    const full = { kind: 'bigtip', label: 'Fare', tone: 'gold', glyph: '$', key: 'bigtip', priority: 1, ...n };
    said.push(full);
    if (said.length > 24) said.shift();
    try { host.note?.(full); } catch { /* the notes are optional */ }
  };

  host.on?.((e) => {
    // (`if (e.type !== 'fare' || !eligible(e) || !e.tripId || record.has(e.tripId)) return;`)
    if (e.type !== 'fare' || !eligible(e) || !e.tripId || record.has(e.tripId)) return;
    // (`if (!rollBigTip(record.data(), random(), { force })) { record.plain(); return; }`)
    if (!rollBigTip(record.data(), random(), { force })) { record.plain(); return; }
    force = false;
    const cents = bigTipCents(e.cents);
    if (!record.tipped(e.tripId, cents)) return;
    last = { tripId: e.tripId, cents, fare: e.cents };
    // (`try { Promise.resolve(ctx.meter?.adjust?.('bigtip:' + e.tripId, cents)).catch(() => {}); } catch { }`)
    try { Promise.resolve(host.meter?.adjust?.('bigtip:' + e.tripId, cents)).catch(() => {}); } catch { /* the wallet line can be retried by nothing: it is a gift */ }
    const words = revealWords(cents);
    // (`if (tipCard) { show = { words, born: now(), seen: 0, met: false, late: false }; return; }`)
    show = { words, born: now(), seen: 0, met: false, late: false };
  }, ['fare']);

  /** index.js frame(f). */
  function frame(f) {
    if (!show) return;
    const t = now();
    // (`if (!show.met && t - show.born > REVEAL.giveUp) { note({ ...show.words.then, tone: 'mint', key: 'bigtip-paid' }); tipCard.show(null); show = null; return; }`)
    if (!show.met && t - show.born > REVEAL.giveUp) { note({ ...show.words.then, tone: 'mint', key: 'bigtip-paid' }); tipCard.show(null); show = null; return; }
    // (`tipCard.show(revealStep(show.seen, show.met ? show : { late: t - show.born > REVEAL.late }), show.words);`)
    tipCard.show(revealStep(show.seen, show.met ? show : { late: t - show.born > REVEAL.late }), show.words);
    // (`if (ctx.hud?.onScreen?.(tipCard.node)) {`)
    if (host.onScreen?.()) {
      if (!show.met) { show.met = true; show.late = t - show.born > REVEAL.late; tipCard.show(revealStep(0, show), show.words); }
      // (`show.seen += Math.min(REVEAL.frameMost, Math.max(0, Number(f?.ticks) || 0) / 60);`)
      show.seen += Math.min(REVEAL.frameMost, Math.max(0, Number(f?.ticks) || 0) / 60);
    }
    // (`if (!revealStep(show.seen, show)) { tipCard.show(null); show = null; }`)
    if (!revealStep(show.seen, show)) { tipCard.show(null); show = null; }
  }

  return {
    frame,
    /** index.js `info: () => ({ ...record.data(), last, force, rules: BIG_TIP, card: tipCard?.info?.() ?? null, showing: show && { seen: show.seen, late: show.late } })` */
    info: () => ({ ...record.data(), last, force, rules: BIG_TIP, card: tipCard.info(), showing: show && { seen: show.seen, late: show.late } }),
    /** The card's node for the HUD column (hud.js slot: its id, whether it is shown, its classes, data-calm="now"). */
    node: Object.freeze({ id: 'bigtip-card', there: () => tipCard.there(), has: (c) => tipCard.has(c), calm: true }),
    card: () => tipCard.text(),
    version: () => tipCard.version(),
    said: () => said.slice(),
  };
}
