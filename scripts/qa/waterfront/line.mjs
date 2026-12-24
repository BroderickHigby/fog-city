// A shared download line for a test server (scripts/serve-waterfront.mjs `line`). Every answer of the
// server goes through it, so the whole page downloads at `mbps`: its workers too, and WebKit, which has no
// DevTools throttle. (Installed Google Chrome does not apply the DevTools throttle to a worker's fetches:
// 4.4 MB came in 0.09 s there on 2026-12-23. Playwright's Chromium does.)
//   - Each answer starts `latencyMs` after its request (one round trip, as the DevTools throttle adds).
//   - The speed is split evenly between the answers that are sending, as a busy link splits it between
//     its connections. The budget follows the clock, so a busy server loses no speed to late timers.
//   const line = createLine({ mbps: 12 });
//   line.send(res, 200, headers, body);   // in place of res.writeHead(200, headers).end(body)
export function createLine({ mbps, latencyMs = 40, tickMs = 4 } = {}) {
  if (!(mbps > 0)) throw Error('createLine needs mbps > 0');
  const rate = mbps * 125_000 / 1000; // bytes per ms
  const flows = new Set();
  const stats = { mbps, latencyMs, answers: 0, bytes: 0 };
  let timer = null, last = 0, spare = 0;

  function tick() {
    const now = performance.now();
    // (at most 50 ms of budget at once: a stalled server does not get a burst afterwards)
    let budget = spare + Math.min(50, now - last) * rate;
    last = now;
    while (budget >= 1) {
      const ready = [...flows].filter((flow) => !flow.blocked);
      if (!ready.length) break;
      const share = Math.max(1, Math.floor(budget / ready.length));
      for (const flow of ready) {
        const n = Math.min(share, flow.body.length - flow.at, Math.floor(budget));
        if (n <= 0) continue;
        const chunk = flow.body.subarray(flow.at, flow.at + n);
        flow.at += n;
        budget -= n;
        stats.bytes += n;
        if (!flow.res.write(chunk)) {
          flow.blocked = true;
          flow.res.once('drain', () => { flow.blocked = false; });
        }
        if (flow.at >= flow.body.length) finish(flow);
      }
    }
    spare = flows.size ? Math.min(budget, rate * tickMs) : 0;
    if (!flows.size) stop();
  }
  function finish(flow) {
    flows.delete(flow);
    flow.res.end();
  }
  function stop() {
    clearInterval(timer);
    timer = null;
  }
  function start() {
    if (timer) return;
    last = performance.now();
    spare = 0;
    timer = setInterval(tick, tickMs);
  }

  return {
    stats,
    /** Answer `res` with `status`, `headers` and `body` (a Buffer; empty or absent for none) over the line. */
    send(res, status, headers, body = null) {
      stats.answers++;
      setTimeout(() => {
        if (res.destroyed) return;
        res.writeHead(status, headers);
        if (!body?.length) { res.end(); return; }
        const flow = { res, body, at: 0, blocked: false };
        flows.add(flow);
        res.once('close', () => flows.delete(flow));
        start();
      }, latencyMs);
    },
  };
}
