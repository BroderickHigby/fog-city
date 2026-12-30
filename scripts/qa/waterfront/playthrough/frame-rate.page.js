// The meter of the scenario frame-rate: the milliseconds from one drawn frame to the next on the real clock, and for each stop
// (longer than STOP_MS of frame-pair.mjs) where it was and what ran in it.
// pt.meter.start(stop): counts from the next frame on; stop: how long a frame is a stop, ms. The bots' look for covered words rests meanwhile: it reads the whole screen once a second.
// pt.meter.stop(): { times: [ms, ...], stops: [{ t, ms, x, z, why }], builds: [[part, step, ms], ...] }, t in seconds since the start.
// `builds`: the long steps of the game's own start queue in this time (air-perf/start-queue.js), by the name of the part.
// The view `wholeCity`: whether the rest of the city is in.
// Runs in the page before the game, with `pt` in reach (session.mjs addonScript).
/* global pt */
{
  const look = pt.screen.covered, long = [];
  const slowSteps = () => { try { return window.__airPerf.info().startQueue.slow; } catch { return []; } };
  let on = false, least = 100, first = 0, last = 0, built = 0, times = [], stops = [];
  // What ran in the long frames, as Chrome tells it. (Safari's engine has no such list: `why` is empty there)
  try {
    new PerformanceObserver((list) => { if (on) for (const e of list.getEntries()) long.push({ from: e.startTime, to: e.startTime + e.duration, scripts: e.scripts.map((s) => [Math.round(s.duration), s.sourceFunctionName || s.invoker || '', (s.sourceURL || '').replace(/^.*\//, '').replace(/\?.*$/, ''), s.sourceCharPosition]) }); })
      .observe({ type: 'long-animation-frame', buffered: false });
  } catch { /* no such entries in this browser */ }
  const tick = () => {
    requestAnimationFrame(tick);
    if (!on) return;
    const t = pt.realNow();
    if (!first) first = t;
    else {
      const ms = t - last;
      times.push(+ms.toFixed(1));
      if (ms > least) { const i = window.__waterfront.info(), p = i.onFoot ?? i.car; stops.push({ t: +((last - first) / 1000).toFixed(1), ms: Math.round(ms), x: Math.round(p.x), z: Math.round(p.z), from: last, to: t }); }
    }
    last = t;
  };
  requestAnimationFrame(tick);
  /** True once every tile of the city is in the game (the start comes first, load-time/start-area.mjs). */
  pt.views.wholeCity = () => (window.__fcStartArea?.info().pending ?? false) === false;
  pt.meter = {
    start(stop) { least = stop; times = []; stops = []; long.length = 0; first = last = 0; built = slowSteps().length; pt.screen.covered = () => []; on = true; return true; },
    stop() {
      on = false; pt.screen.covered = look;
      const why = ({ from, to }) => long.filter((e) => e.to > from && e.from < to).flatMap((e) => e.scripts).sort((a, b) => b[0] - a[0]).slice(0, 4).map(([ms, fn, file, at]) => `${fn} ${file}:${at} ${ms} ms`);
      return { times, stops: stops.map(({ from, to, ...s }) => ({ ...s, why: why({ from, to }) })), builds: slowSteps().slice(built) };
    },
  };
}
