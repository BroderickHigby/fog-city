// waterfront/big-tipper: the big tipper (issue 854). After a paid fare the player drove, now and then the rider tips big: a
// note says "Big tipper!", and a moment later what it paid; the tip goes to the wallet under its own line ('bigtip:<trip>').
// (waterfront/loops attaches this module: see loops/index.js for the contract.)
//
//   rules.mjs   how often (1 in 20, surely by the 30th), how much (twice the fare, $20 to $80), the words
//   record.mjs  'fog-city-bigtip.v1': fares since the last big tip, trips already paid
//
// It never changes a fare or its pay; it adds a line of its own. ?bigtip=1 makes the next paid fare a big tipper (tests).
// Tests: __fogLoops.module('bigtip').info().
import { BIG_TIP, bigTipCents, eligible, revealWords, rollBigTip } from './rules.mjs';
import { createBigTipRecord } from './record.mjs';

/** The second note follows the first after this long (ms): the reveal's moment of suspense. */
const REVEAL_MS = 1600;

export function attachBigTipper(ctx, { random = Math.random } = {}) {
  const record = createBigTipRecord(ctx.storage ?? null);
  let force = ctx.params?.get?.('bigtip') === '1', last = null;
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
    note({ ...words.first, ms: REVEAL_MS });
    setTimeout(() => note({ ...words.then, tone: 'mint', ms: 4200, key: 'bigtip-paid' }), REVEAL_MS);
  }, ['fare']);

  return {
    info: () => ({ ...record.data(), last, force, rules: BIG_TIP }),
  };
}
