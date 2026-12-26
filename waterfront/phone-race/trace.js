// A short line about the game once a second, for tests on a real phone: seconds, frames, what is drawn, how much is
// loaded. The app writes it into its own log (window.webkit), 600 letters of each line; in a browser the last lines go into the
// page's storage every SAVE lines, so what happened before a stop can be read after it. Nothing leaves the device. (`tell` hears
// the steps: visitors.mjs.)
const KEY = 'fogcity.phone.trace', KEEP = 180, SAVE = 5;

export function createTrace({ on = true, page = globalThis, tell = null } = {}) {
  const began = performance.now(), lines = [];
  const app = page.webkit?.messageHandlers?.fogCity; // (macos/Sources/PageBridge.swift)
  let frames = 0, worst = 0, busy = 0, most = 0, last = 0, step = 'open', sent = 0;
  function send(line) {
    if (!on) return;
    lines.push(line); if (lines.length > KEEP) lines.shift();
    try {
      if (app) app.postMessage({ kind: 'trace', detail: JSON.stringify(line) });
      else if (sent++ % SAVE === 0 || line.step === 'fail') localStorage.setItem(KEY, JSON.stringify(lines));
    } catch { /* the log and the storage are optional */ }
  }
  const at = () => +((performance.now() - began) / 1000).toFixed(1);
  return {
    before: () => { try { return JSON.parse(localStorage.getItem(KEY) ?? 'null'); } catch { return null; } },
    /** A step of the loading, or anything worth a line of its own. */
    step(name, more = {}) { step = name; send({ t: at(), step: name, ...more }); tell?.(name, more); },
    /** A line beside the steps: the lines after it still belong to the step before. */
    note(name, more = {}) { send({ t: at(), step: name, ...more }); },
    /** Every drawn frame: `ms` since the one before, `work` ms that the page itself was busy; `more` gives the numbers of the line. (page: the middle of a second, most: its busiest frame.) */
    frame(ms, more, work = 0) {
      frames++; busy += work; if (ms > worst) worst = ms; if (work > most) most = work;
      const now = performance.now();
      if (now - last < 1000) return;
      const fps = last ? Math.round(frames * 1000 / (now - last)) : 0;
      send({ t: at(), step, fps, worst: Math.round(worst), page: +(busy / frames).toFixed(1), most: Math.round(most), ...more() });
      frames = 0; worst = 0; busy = 0; most = 0; last = now;
    },
    lines: () => [...lines],
  };
}
