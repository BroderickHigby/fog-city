// How long a visitor plays, for the anonymous counts (analytics.mjs). PostHog has never received the
// message a page sends when it closes, so the game says the time while the player is still here: one
// `time_played` a minute, and one more when the page is hidden or left. The clock runs from the first
// start of the game and only while the page can be seen. `seconds` is the total of the visit so far,
// so the largest one is the time played, and a lost message costs a minute at most.

const REPORT_EVERY = 60; // seconds of play between two reports
const LEAST = 5; // a hidden page reports only this much new play, so switching tabs sends little

/** `send(seconds, leaving)` gets the total; `now()` is in milliseconds. Pure: the page's events come in as calls. */
export function createPlayClock({ send, now }) {
  let started = false, since = null, total = 0, told = 0;
  const settle = () => { if (since !== null) { const t = now(); total += Math.max(0, t - since) / 1000; since = t; } };
  const report = (leaving) => { told = total; send(Math.round(total), leaving); };
  return {
    /** The game started. Later starts of the same visit change nothing. */
    start(visible = true) { if (started) return; started = true; since = visible ? now() : null; },
    /** Call every few seconds. */
    tick() { settle(); if (total - told >= REPORT_EVERY) report(false); },
    /** The page went out of sight, or is being left. */
    hide() { settle(); since = null; if (total - told >= LEAST) report(true); },
    show() { if (started && since === null) since = now(); },
  };
}
