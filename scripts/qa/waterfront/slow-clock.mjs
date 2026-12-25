// A page whose clock runs `k` times slower: the game then plays as it does on a computer that is k times faster than this one.
// Without a graphics chip a frame of the game takes some 60 to 200 ms. Its 3-2-1 count of three seconds then lasts half a
// minute, and a drive shows nothing of what a player with 60 frames a second meets. With the slow clock the page believes that
// the frame took 17 to 50 ms, and all that it measures and times fits together: frames, timers, downloads (give the line
// k times fewer Mbit/s), the counted cost of graphics programs. Styles that the browser moves by itself (a fade) keep the real time.
//
// An init script of Playwright: await context.addInitScript(slowClock, k), before every other one. In the page
// window.__clockSpeed(k) changes the speed from that moment on (1: the real one).
export function slowClock(k) {
  const now0 = performance.now.bind(performance), began = Date.now(), later = setTimeout, every = setInterval;
  let realAt = 0, pageAt = 0; // (the page's time at the last change of the speed)
  const raf = requestAnimationFrame.bind(window), now = () => pageAt + (now0() - realAt) / k, FRAME_MS = 1000 / 60, from = now();
  performance.now = now;
  Date.now = () => Math.round(began + now() - from);
  window.__clockSpeed = (next) => { pageAt = now(); realAt = now0(); k = next; };
  window.setTimeout = (fn, ms = 0, ...args) => later(fn, ms * k, ...args);
  window.setInterval = (fn, ms = 0, ...args) => every(fn, ms * k, ...args);
  let list = new Map(), id = 0, last = -Infinity, on = false;
  const beat = () => {
    // (no more than 60 frames a second of the page's own time)
    if (now0() - last < FRAME_MS * k - 3) { raf(beat); return; }
    last = now0(); on = false;
    const go = list, t = now();
    list = new Map();
    for (const fn of go.values()) { try { fn(t); } catch (error) { reportError(error); } }
    if (list.size && !on) { on = true; raf(beat); }
  };
  window.requestAnimationFrame = (fn) => { list.set(++id, fn); if (!on) { on = true; raf(beat); } return id; };
  window.cancelAnimationFrame = (n) => { list.delete(n); };
}
