// The start downloads in two waves. The 'world' mark waits for the race taxi and the sky picture (and for the
// street pack and records, which the page asks for at Play Online). The Ferry Building preview, the signal poles
// and the walkers' animation are first used at the 'city' mark, after the streets are built: 1 to 3 s of work
// in which the line had little to carry. Asked for together with the taxi, they took 1.67 of the 3.46 MB that
// shared the line with it, and the taxi came in last (2026-12-24, cloud at 12 Mbit/s: the taxi 4.34 to 6.75 s,
// 'world' at 7.01 s). Now they are asked for once the taxi and the sky picture are in (main.js, city.js,
// build.mjs), and the loading bar counts them in its `late` part (opening-plan.mjs).

/**
 * Resolves (to nothing) once each of `urls` has finished downloading (its resource timing entry is in), once
 * `settled` settles (the loads that read those files, worked or failed), or after `limitMs`: whichever comes
 * first. Empty entries in `urls` are left out; with none left, or without PerformanceObserver, it waits for
 * `settled` or the time limit.
 */
export function afterDownloads(urls, { settled = null, limitMs = 12_000, base = globalThis.document?.baseURI } = {}) {
  return new Promise((resolve) => {
    let observer = null;
    const done = () => {
      clearTimeout(timer);
      observer?.disconnect();
      observer = null;
      resolve();
    };
    const timer = setTimeout(done, limitMs);
    if (settled) Promise.resolve(settled).then(done, done);
    const left = new Set();
    for (const url of urls) {
      if (!url) continue;
      try { left.add(new URL(url, base).href); } catch { /* (an address the page cannot read: settled decides) */ }
    }
    if (!left.size || typeof PerformanceObserver !== 'function') return;
    try {
      observer = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) left.delete(entry.name);
        if (!left.size) done();
      });
      observer.observe({ type: 'resource', buffered: true });
    } catch {
      observer = null;
    }
  });
}
