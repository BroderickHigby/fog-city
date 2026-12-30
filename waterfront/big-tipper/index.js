// waterfront/big-tipper: the big tipper (issue 854). After a paid fare the player drove, now and then the rider tips big: a
// card on the HUD says "Big tipper!", and a moment later what it paid; the tip goes to the wallet under its own line
// ('bigtip:<trip>'). The card is what the rider does at the drop-off, so it shows on a fare's calm screen too, where the notes
// wait until the shift is over (loops/quiet.mjs). Without a HUD (tests, a page with no loops HUD) it says it in two notes.
// (waterfront/loops attaches this module: see loops/index.js for the contract.)
//
//   rules.mjs   how often (1 in 20, surely by the 30th), how much (twice the fare, $20 to $80), the words
//   record.mjs  'fog-city-bigtip.v1': fares since the last big tip, trips already paid
//   card.js     the card: "Big tipper!", then the amount; its time runs only while it is on the screen
//
// It never changes a fare or its pay; it adds a line of its own. ?bigtip=1 makes the next paid fare a big tipper (tests).
// Tests: __fogLoops.module('bigtip').info().
import { BIG_TIP, REVEAL, bigTipCents, eligible, revealStep, revealWords, rollBigTip } from './rules.mjs';
import { createBigTipRecord } from './record.mjs';
import { createBigTipCard } from './card.js';

/** Without a card, the second note follows the first after this long (ms): the reveal's moment of suspense. */
const REVEAL_MS = REVEAL.first * 1000;

export function attachBigTipper(ctx, { random = Math.random, card = null, now = () => (globalThis.performance?.now?.() ?? Date.now()) / 1000 } = {}) {
  const record = createBigTipRecord(ctx.storage ?? null);
  let force = ctx.params?.get?.('bigtip') === '1', last = null;
  // (the card, where there is a HUD to put it on; `show`: the reveal in progress, { words, born (s: when the rider paid), seen (s on the
  // screen), met (it has been on the screen), late })
  const tipCard = card ?? (ctx.hud?.slot && globalThis.document ? createBigTipCard() : null);
  if (tipCard) ctx.hud?.slot?.('left', tipCard.node, { order: 9 });
  let show = null;
  const note = (n) => { try { ctx.notes?.note?.({ kind: 'bigtip', label: 'Fare', tone: 'gold', glyph: '$', key: 'bigtip', priority: 1, ...n }); } catch { /* the notes are optional */ } };

  ctx.on?.((e) => {
    if (e.type !== 'fare' || !eligible(e) || !e.tripId || record.has(e.tripId)) return;
    if (!rollBigTip(record.data(), random(), { force })) { record.plain(); return; }
    force = false;
    const cents = bigTipCents(e.cents);
    if (!record.tipped(e.tripId, cents)) return;
    last = { tripId: e.tripId, cents, fare: e.cents };
    try { Promise.resolve(ctx.meter?.adjust?.('bigtip:' + e.tripId, cents)).catch(() => {}); } catch { /* the wallet line can be retried by nothing: it is a gift */ }
    const words = revealWords(cents);
    if (tipCard) { show = { words, born: now(), seen: 0, met: false, late: false }; return; }
    note({ ...words.first, ms: REVEAL_MS });
    setTimeout(() => note({ ...words.then, tone: 'mint', ms: REVEAL.then * 1000, key: 'bigtip-paid' }), REVEAL_MS);
  }, ['fare']);

  function frame(f) {
    if (!show || !tipCard) return;
    const t = now();
    // (never on the screen for a minute and a half, such as a race that took the car at once: one note says it, and the card goes)
    if (!show.met && t - show.born > REVEAL.giveUp) { note({ ...show.words.then, tone: 'mint', key: 'bigtip-paid' }); tipCard.show(null); show = null; return; }
    tipCard.show(revealStep(show.seen, show.met ? show : { late: t - show.born > REVEAL.late }), show.words);
    // (the time runs on the game's own ticks, and only while the player sees the card: not behind another card, a menu, a race)
    if (ctx.hud?.onScreen?.(tipCard.node)) {
      if (!show.met) { show.met = true; show.late = t - show.born > REVEAL.late; tipCard.show(revealStep(0, show), show.words); }
      show.seen += Math.min(REVEAL.frameMost, Math.max(0, Number(f?.ticks) || 0) / 60);
    }
    if (!revealStep(show.seen, show)) { tipCard.show(null); show = null; }
  }

  return {
    frame,
    info: () => ({ ...record.data(), last, force, rules: BIG_TIP, card: tipCard?.info?.() ?? null, showing: show && { seen: show.seen, late: show.late } }),
  };
}
