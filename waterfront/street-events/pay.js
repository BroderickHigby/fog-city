// Money you can see: what a street event pays counts up over the car ("+$7") and, when the event is over, flies to the cash
// at the top of the screen. The same for every other line of the wallet (a gig, a rank): paid means seen. Only the pay of a ride
// has its own place, big in the middle of the screen (lively-fares): while it stands there, no other money flies over it.
// Two small texts outside the HUD, moved by the browser's own animations: nothing is written each frame.
//
//   const pay = createPay(ctx, { sound });
//   pay.add(cents)     more for the event that runs: the sum over the car jumps
//   pay.bank()         it is over: the sum flies to the cash and is booked (one line of the wallet, 'happening:se-...')
//   pay.saw({ id, cents })   a line the wallet took from another part of the game: it flies too
//   pay.rideEnds()     a ride has ended: no money flies while its pay stands there
import { CASH } from './sounds.mjs';

const CSS = `
#street-pay { position: fixed; inset: 0; z-index: 24; pointer-events: none; overflow: hidden; contain: strict; }
#street-pay b { position: absolute; left: 0; top: 0; opacity: 0; font: 800 24px/1 system-ui, sans-serif; color: #ffe27a; letter-spacing: -.01em; white-space: nowrap;
  text-shadow: 0 2px 0 #6b4300, 0 0 10px #0009, 0 0 2px #000; will-change: transform, opacity; }
#street-pay b.sum { font-size: 34px; }
@media (max-height: 480px) { #street-pay b.sum { font-size: 28px; } #street-pay b { font-size: 20px; } }
`;
/** "+$7", "+$18.40". */
export const plus = (cents) => '+$' + (cents % 100 ? (cents / 100).toFixed(2) : String(Math.round(cents / 100)));
const newId = () => { try { return crypto.randomUUID().slice(0, 13); } catch { return Date.now().toString(36) + Math.round(performance.now() * 1000).toString(36); } };
/** At most so many lines fly at once, one after another, and a sum fades after this long without more (s). */
const FLYERS = 3, FADE_S = 2.2;
/** A flight takes this long and lands at this share of it; the next one starts so much later (ms). */
const FLIGHT_MS = 820, LANDS = 0.92, APART_MS = 240;
/** So long the pay of a ride and its stars stand in the middle of the screen, where the money takes off (ms). */
const RIDE_MS = 3500;

export function createPay(ctx, { sound, doc = globalThis.document }) {
  const layer = doc.createElement('div'), style = doc.createElement('style');
  layer.id = 'street-pay'; layer.setAttribute('aria-hidden', 'true');
  style.textContent = CSS;
  const sum = doc.createElement('b'), flyers = Array.from({ length: FLYERS }, () => doc.createElement('b'));
  sum.className = 'sum';
  layer.append(sum, ...flyers);
  doc.head.append(style); doc.body.append(layer);
  let total = 0, quiet = 0, next = 0, banked = 0, shown = null, nextAt = 0, landing = null, rideTill = 0;
  const mine = new Set();

  const over = () => [innerWidth / 2, innerHeight * 0.36]; // (over the car, under the top row)
  /** Where the cash is on the screen (its middle), or the top left corner when the screen shows none. */
  function cash() {
    const r = doc.getElementById('earnings')?.getBoundingClientRect();
    return r?.width ? [r.x + r.width / 2, r.y + r.height / 2] : [60, 24];
  }
  const at = ([x, y], k = 1) => `translate(${x.toFixed(0)}px, ${y.toFixed(0)}px) translate(-50%, -50%) scale(${k})`;
  function send(cents, delay, from = over()) {
    const el = flyers[next++ % FLYERS], to = cash(), up = [(from[0] * 2 + to[0]) / 3, Math.min(from[1], to[1]) * 0.7 + 20];
    el.getAnimations().forEach((a) => a.cancel());
    el.textContent = plus(cents);
    el.animate([
      { transform: at(from, 1.15), opacity: 1 }, { transform: at(from, 1.35), opacity: 1, offset: 0.16 }, { transform: at(up, 1.1), opacity: 1, offset: 0.55 },
      { transform: at(to, 0.7), opacity: 1, offset: LANDS }, { transform: at(to, 0.5), opacity: 0 },
    ], { duration: FLIGHT_MS, delay, easing: 'cubic-bezier(.45,.05,.55,.95)' });
  }
  function fly(cents) {
    // (two lines paid in one moment, a gig and its rank, go one behind the other, not one on top of the other)
    const now = performance.now(), delay = Math.max(0, nextAt - now), lands = delay + FLIGHT_MS * LANDS;
    nextAt = now + delay + APART_MS;
    if (now >= rideTill) send(cents, delay);
    // (and the cash takes it: a hop in the color of the money)
    landing = doc.getElementById('earnings')?.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.45)', color: '#ffe27a', offset: 0.3 }, { transform: 'scale(1)' }], { duration: 320, delay: lands - 40, easing: 'ease-out' }) ?? null;
    sound.play(CASH, null, { after: (lands - 60) / 1000 });
  }
  const clear = () => { for (const el of flyers) el.getAnimations().forEach((a) => a.cancel()); };
  /** A ride ends: its pay takes the middle of the screen. The game says so (env.js) a moment before the wallet has the first line of it. */
  const rideEnds = () => { rideTill = performance.now() + RIDE_MS; clear(); };
  /** Nothing in the air any more, at once. */
  function ground() { clear(); landing?.cancel(); landing = null; nextAt = 0; }
  function hide() {
    if (shown === null) return;
    shown = null;
    sum.getAnimations().forEach((a) => a.cancel());
  }
  return {
    rideEnds,
    add(cents) {
      if (!(cents > 0)) return;
      total += Math.round(cents); quiet = 0;
      const text = plus(total), first = shown === null;
      if (text !== shown) sum.textContent = shown = text;
      sum.getAnimations().forEach((a) => a.cancel());
      sum.animate([{ transform: at(over(), first ? 0.5 : 1.35), opacity: 1 }, { transform: at(over(), 1), opacity: 1 }], { duration: 170, easing: 'ease-out', fill: 'forwards' });
    },
    total: () => total,
    /** The event is over: book what it paid. Returns the cents. */
    bank() {
      const cents = total;
      total = 0; hide();
      if (!cents) return 0;
      const id = 'happening:se-' + newId();
      mine.add(id); if (mine.size > 20) mine.delete(mine.values().next().value);
      banked += cents;
      fly(cents);
      void ctx.meter?.adjust?.(id, cents);
      return cents;
    },
    /** Nothing may show now (a race, the ten-minute loop): what has been earned is booked without a picture. */
    settle() {
      const cents = total;
      total = 0; hide(); ground();
      if (cents) { banked += cents; const id = 'happening:se-' + newId(); mine.add(id); void ctx.meter?.adjust?.(id, cents); }
    },
    /** A line that somebody else booked flies too. Not with a ride: its pay stands in the middle of the screen, with the bonus in it, and what comes with
     *  it (a rank, a gig, a big tip) has a card or a line of its own. The cash takes each of them all the same, with its hop and its sound. */
    saw({ id, cents, ride }) {
      if (ride || id.startsWith('sticky:')) rideEnds();
      if (cents > 0 && !mine.has(id)) fly(cents);
    },
    /** Each frame: a sum that has stood still for a while fades (it stays earned, and is booked at the end). */
    frame(dt) {
      if (shown === null || (quiet += dt) < FADE_S) return;
      hide();
    },
    info: () => ({ total, banked, shown }),
  };
}
