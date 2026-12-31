// The end of the Hawk Hill ride (issue 877): a clock from the Welcome Center to the top, and a card at the summit with
// the time, the best time kept on this device, and two ways on: ride it again, or go back to the city.
// The clock is plain state (createFinishClock) so the spec can drive it without a page; the card is the page's part.

/** The clock starts once a rider is this far along and moving (m, m/s)... */
export const GO_S = 110, GO_SPEED = 0.5;
/** ...and stops this far short of the road's end (m): the wall across the summit stands 2.5 m short (ride.mjs END_BACK). */
export const STOP_BACK = 6;
const BEST_KEY = 'fogcity.hawkHill.best';

/** `length`: the ride's length (m). step(s, speed, now) → null, or { seconds, best, newBest } once, at the finish. */
export function createFinishClock(length, storage = null) {
  let started = null, done = false;
  const readBest = () => { const v = Number(storage?.getItem?.(BEST_KEY)); return v > 0 ? v : null; };
  return {
    step(s, speed, now) {
      if (done) return null;
      if (started === null) { if (s >= GO_S && s < length - STOP_BACK && speed > GO_SPEED) started = now; return null; }
      if (s < GO_S - 20) { started = null; return null; }                  // (back at the start: the next try counts from there)
      if (s < length - STOP_BACK) return null;
      done = true;
      const seconds = (now - started) / 1000, was = readBest(), newBest = was === null || seconds < was;
      if (newBest) try { storage?.setItem?.(BEST_KEY, String(seconds)); } catch { /* private mode: the card still shows */ }
      return { seconds, best: newBest ? seconds : was, newBest };
    },
    reset() { started = null; done = false; },
    get running() { return started !== null && !done; },
  };
}

/** 754.2 → '12:34' */
export const clockText = (seconds) => { const t = Math.round(seconds), m = Math.floor(t / 60); return `${m}:${String(t % 60).padStart(2, '0')}`; };

/** The card at the top. onAgain / onCity: the two buttons. Returns { show(result), hide(), element }. */
export function createFinishCard({ onAgain, onCity }) {
  const el = document.createElement('section');
  el.id = 'hawk-finish';
  el.hidden = true;
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', 'Hawk Hill finish');
  el.innerHTML = `<h2>Top of Hawk Hill</h2>
    <p class="hf-time"></p><p class="hf-best"></p>
    <div class="hf-buttons"><button type="button" class="hf-again">Ride again</button><button type="button" class="hf-city">Back to the city</button></div>`;
  const css = document.createElement('style');
  css.textContent = `#hawk-finish{position:fixed;left:50%;top:22%;transform:translateX(-50%);z-index:40;min-width:280px;padding:20px 26px;border-radius:14px;
    background:rgba(16,20,26,.88);color:#f4f1e8;font:500 15px/1.4 system-ui,sans-serif;text-align:center;box-shadow:0 8px 30px rgba(0,0,0,.35)}
    #hawk-finish h2{margin:0 0 8px;font-size:20px}#hawk-finish .hf-time{margin:0;font-size:34px;font-weight:700;font-variant-numeric:tabular-nums}
    #hawk-finish .hf-best{margin:2px 0 14px;opacity:.8}#hawk-finish .hf-buttons{display:flex;gap:10px;justify-content:center}
    #hawk-finish button{font:inherit;padding:9px 16px;border-radius:9px;border:0;background:#e8eaee;color:#14181e;cursor:pointer}
    #hawk-finish button.hf-again{background:#f0a23a}`;
  document.head.append(css);
  document.body.append(el);
  el.querySelector('.hf-again').addEventListener('click', () => { el.hidden = true; onAgain(); });
  el.querySelector('.hf-city').addEventListener('click', () => { el.hidden = true; onCity(); });
  return {
    element: el,
    show({ seconds, best, newBest }) {
      el.querySelector('.hf-time').textContent = clockText(seconds);
      el.querySelector('.hf-best').textContent = newBest ? 'Your best time on this device' : `Best: ${clockText(best)}`;
      el.hidden = false;
      el.querySelector('.hf-again').focus({ preventScroll: true });
    },
    hide() { el.hidden = true; },
  };
}
