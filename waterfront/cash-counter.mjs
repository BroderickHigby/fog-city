// The money at the top of the screen (owner, 2026-12-25: "you should have the money displayed at the top as well"). It is there
// at all times; when some comes or goes, the number counts to the new sum, grows for a moment and turns green or red.
// cashAt() is pure.
export const COUNT_S = .8;

/** What the number shows `t` seconds after a change from `from` to `to` (cents). */
export function cashAt(from, to, t) {
  if (!(t < COUNT_S)) return to;
  return Math.round(from + (to - from) * (1 - (1 - Math.max(0, t) / COUNT_S) ** 3));
}

export const CASH_CSS = `
#earnings{display:inline-block;transform-origin:left center}
@keyframes cash-up{0%{transform:scale(1)}25%{transform:scale(1.35);color:#7dffb0}100%{transform:scale(1)}}
@keyframes cash-down{0%{transform:scale(1)}25%{transform:scale(1.2);color:#ff6a57}100%{transform:scale(1)}}
@keyframes cash-aside{0%,60%{opacity:0}100%{opacity:1}}
#earnings.up{animation:cash-up 1s ease-out}#earnings.down{animation:cash-down 1s ease-out}
#earnings:is(.up,.down)~*{animation:cash-aside 1s ease-out}
@media (prefers-reduced-motion:reduce){#earnings,#earnings~*{animation:none!important}}`;

/** node: the number's element; text(cents): its words. Returns paint(cents, seconds): call it often, it writes only a change. */
export function createCashCounter(node, text) {
  let shown = null, from = 0, to = null, t0 = 0;
  return function paint(cents, seconds) {
    if (to === null) { to = from = cents; t0 = -Infinity; }
    if (cents !== to) {
      from = shown ?? to; to = cents; t0 = seconds;
      node.classList.remove('up', 'down');
      void node.offsetWidth; // (the same animation starts again)
      node.classList.add(to > from ? 'up' : 'down');
    }
    const now = cashAt(from, to, seconds - t0);
    if (now === shown) return;
    shown = now;
    node.textContent = text(now);
  };
}
