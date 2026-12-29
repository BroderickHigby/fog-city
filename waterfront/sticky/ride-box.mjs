// The box of a ride (owner, 2026-12-24: "With the time to drop off, you can still show like the money, but it needs to look
// really cool ... a lot more exciting"). The money you get if you arrive now, large: it climbs with each move and combo,
// and runs down with the clock and with dents. A bar runs out under it, from green over gold to red. The nodes are built
// once and only what changed is written, so the bar and the pops move smoothly.
// rideLook() is pure.

const LAST = 10; // s: the clock beats and ticks
/** The tick for a whole second of the last ten: 1 to 5, a step higher every two seconds; 0 for none. */
export const lastTick = (seconds) => (seconds >= 1 && seconds <= LAST ? 1 + Math.floor((LAST - seconds) / 2) : 0);
/** What the pay note shows t (0 to 1) of the way through its count up from the fare to the whole pay (cents). */
export const countUp = (from, to, t) => (t >= 1 ? to : Math.round(from + (to - from) * (1 - (1 - Math.max(0, t)) ** 3)));

/** cur: the shift's ride { left, clock }; cents: the pay now; before: the cents shown before (null at the start). */
export function rideLook({ left, clock, cents, before = null }) {
  const share = clock > 0 ? Math.max(0, Math.min(1, left / clock)) : 0;
  const level = left <= 0 ? 'late' : left <= LAST ? 'hot' : share < .5 ? 'warm' : 'cool';
  // (the slow run-down of the tip with the clock is no news: only a jump of a dollar or more pops)
  const change = before === null ? 0 : cents - before;
  return { share, level, pop: change >= 100 ? 'up' : change <= -100 ? 'down' : null };
}

export const RIDE_BOX_CSS = `#sticky-fare .ride .row{align-items:center}
#sticky-fare .ride .cash{font:800 40px/1 system-ui;letter-spacing:-.02em;font-variant-numeric:tabular-nums;color:#ffd35c;text-shadow:0 0 18px #ffb52e99;transform-origin:left center}
#sticky-fare .ride .clock{font:800 24px/1 system-ui;font-variant-numeric:tabular-nums;color:#f4efe0}
#sticky-fare .ride .bar{height:8px;margin:9px 0 2px;border-radius:9px;background:#ffffff24;overflow:hidden}
#sticky-fare .ride .bar i{display:block;height:100%;border-radius:9px;transform-origin:left;transition:transform 1s linear,background-color .6s;background:#5fe3a1}
#sticky-fare .ride[data-level=warm] .bar i{background:#ffc53d}#sticky-fare .ride:is([data-level=hot],[data-level=late]) .bar i{background:#ff5a47}
#sticky-fare .ride:is([data-level=hot],[data-level=late]) .clock{color:#ff8a78}
#sticky-fare .ride .combo[data-times="1"]{display:none}
@keyframes ride-up{0%{transform:scale(1)}30%{transform:scale(1.28);color:#fff6cf}100%{transform:scale(1)}}
@keyframes ride-down{0%,60%{transform:translateX(0);color:#ff6a57}15%{transform:translateX(-5px)}30%{transform:translateX(5px)}45%{transform:translateX(-3px)}}
@keyframes ride-beat{50%{transform:scale(1.16)}}
#sticky-fare .ride .cash.up{animation:ride-up .5s ease-out}#sticky-fare .ride .cash.down{animation:ride-down .6s ease-out}
#sticky-fare .ride[data-level=hot] .clock{animation:ride-beat 1s ease-in-out infinite}
#sticky-fare:has(.ride[data-level=hot]){box-shadow:0 0 0 2px #ff5a47,0 6px 24px #ff5a4766}
@media (pointer:coarse){#sticky-fare .ride .cash{font-size:27px}#sticky-fare .ride .clock{font-size:17px}#sticky-fare .ride .bar{height:6px;margin:5px 0 1px}}
@media (prefers-reduced-motion:reduce){#sticky-fare .ride *{animation:none!important}}`;

export function createRideBox(doc = document) {
  const node = (tag, cls) => Object.assign(doc.createElement(tag), { className: cls });
  const box = node('div', 'ride'), row = node('div', 'row'), cash = node('b', 'cash'), combo = node('span', 'combo x1'), clock = node('span', 'clock');
  const bar = node('div', 'bar'), fill = doc.createElement('i'), moves = node('div', 'moves');
  bar.append(fill); row.append(cash, combo, clock); box.append(row, bar, moves);
  let trip = null, before = null, second = null;
  const put = (n, text) => { if (n.textContent !== text) n.textContent = text; };
  return {
    el: box,
    /** ride: { tripId, left, clock }, cents, cashText, clockText, m (the combo and the rides in a row, 1 to 8), move (the last move's words). */
    paint(ride, { cents, cashText, clockText, m, move = '', tick }) {
      if (trip !== ride.tripId) { trip = ride.tripId; before = null; second = null; }
      // (a whole second of the last ten: one tick)
      const now = Math.ceil(ride.left), step = lastTick(now);
      if (now !== second) { second = now; if (step) tick?.(step); }
      const look = rideLook({ left: ride.left, clock: ride.clock, cents, before });
      before = cents;
      if (look.pop) { cash.classList.remove('up', 'down'); void cash.offsetWidth; cash.classList.add(look.pop); }
      put(cash, cashText); put(clock, clockText); put(combo, '×' + Math.round(m * 10) / 10); combo.dataset.times = m; put(moves, move);
      const cls = 'combo x' + Math.min(4, Math.floor(m));
      if (combo.className !== cls) combo.className = cls;
      if (box.dataset.level !== look.level) box.dataset.level = look.level;
      fill.style.transform = 'scaleX(' + look.share.toFixed(3) + ')';
    },
  };
}
