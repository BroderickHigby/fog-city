// The game's own big tipper (waterfront/big-tipper/index.js attachBigTipper) with its own card (card.js createBigTipCard) in
// Node, for the tests to run beside the drive core's bigtip-session.mjs: the same module under the same glue, on a page small
// enough to read back what the card shows (tools/game-page.mjs). The card's entrances are counted where card.js plays them
// (`node.animate?.(IN, ...)`).
import { attachBigTipper } from '../../waterfront/big-tipper/index.js';
import { createBigTipCard } from '../../waterfront/big-tipper/card.js';
import { createPage } from './game-page.mjs';

/**
 * The game's big tipper, made as loops/index.js attaches it. `host`: { storage, meter ({ adjust }), on(fn, types) (the drive's
 * bus), random() (the dice), force (`?bigtip=1`), now() (s), standing() (the HUD column's part of hud.js onScreen:
 * `shows(node) && !node.hasAttribute('data-behind')`; the card's own `hidden` is the page's) }. Returns { tipper (its API), card()
 * (what the card shows: { step, title, line, paid, pops } or null), info() (card.js info()), paid (the wallet's lines: [id,
 * cents]), said (its notes), frame(f) }.
 */
export function gameBigTip(host) {
  const page = createPage();
  const paid = [], said = [];
  let pops = 0;
  const made = page.run(() => {
    const card = createBigTipCard();
    card.node.animate = () => { pops++; };
    const ctx = {
      storage: host.storage ?? null, params: new URLSearchParams(host.force ? 'bigtip=1' : ''),
      on: (fn, types) => host.on((e) => page.run(() => fn(e)), types),
      notes: { note: (n) => said.push(n) },
      meter: { adjust: (id, cents) => { paid.push([id, cents]); return host.meter?.adjust?.(id, cents); } },
      hud: { slot: () => {}, onScreen: (node) => !node.hidden && Boolean(host.standing?.()) },
    };
    return { card, tipper: attachBigTipper(ctx, { random: host.random, card, now: host.now }) };
  });
  // (card.js: div#bigtip-card > div.bt-top > [i.bt-badge, span.bt-text > [b.bt-title, span.bt-line]])
  const shown = () => {
    const node = made.card.node;
    if (node.hidden) return null;
    const info = made.card.info();
    return { step: info.step, title: info.title, line: info.line, paid: node.classList.contains('paid'), pops };
  };
  return {
    tipper: made.tipper,
    node: made.card.node,
    card: shown,
    info: () => page.run(() => made.tipper.info()),
    paid,
    said,
    frame(f) { page.run(() => made.tipper.frame(f)); },
  };
}
