// When the mirror pass costs too much, and when to try it again. Pure: times come in as numbers.
//
// Every 2 s it reads the 75th percentile frame interval and the 90th percentile GPU time of the pass.
// Over budget goes one step down the ladder; past the last step the pass rests. Two rules keep a slow
// start from deciding the whole session (measured 2026-12-24: the first 6.6 s after loading turned the
// mirror off for good on a Mac that then ran at 58 fps):
//  - the first `settleMs` of running are not judged;
//  - enough good windows in a row climb one step back, from rest to the cheapest step first. Each
//    failure after a climb asks for a longer good run, and after `tries` failures it stays where it is.
export const RECOVER = Object.freeze({ settleMs: 10000, windowMs: 2000, samples: 20, goodMs: 18, goodWindows: 4, backoff: 3, tries: 3 });

const percentile = (list, p) => list.slice().sort((a, b) => a - b)[Math.floor(list.length * p)];

export function createGovernor({ steps, frameBudgetMs, budgetMs, recover = RECOVER }) {
  const frames = [], gpus = [];
  let step = 0, resting = false, reason = null, started = null, opened = null;
  let good = 0, need = recover.goodWindows, climbed = false, failures = 0;
  let frameP75 = null, gpuP90 = null;
  const clear = () => { frames.length = 0; gpus.length = 0; };
  return {
    get step() { return step; },
    get resting() { return resting; },
    info: () => ({ step, reason, frameP75, gpuP90, failures }),
    /** One frame interval (ms) while the pass runs or rests over a wet road. */
    frame(ms) { frames.push(ms); },
    gpu(ms) { gpus.push(ms); },
    /** Every frame; judges once per window. */
    tick(now) {
      if (!frames.length && !gpus.length) { opened = now; return; }
      started ??= now;
      opened ??= now;
      if (now - started < recover.settleMs) { opened = now; clear(); return; }
      if (now - opened < recover.windowMs) return;
      opened = now;
      const gpu = gpus.length >= recover.samples ? percentile(gpus, 0.9) : null;
      const interval = frames.length >= recover.samples ? percentile(frames, 0.75) : null;
      clear();
      if (gpu !== null) gpuP90 = +gpu.toFixed(3);
      if (interval !== null) frameP75 = +interval.toFixed(2);
      const over = !resting && gpu !== null && gpu > budgetMs ? `${gpu.toFixed(2)} ms GPU p90`
        : interval !== null && interval > frameBudgetMs ? `${interval.toFixed(1)} ms frame p75` : null;
      if (over) {
        good = 0;
        if (resting) return;
        if (climbed) { climbed = false; failures++; need *= recover.backoff; }
        if (step + 1 < steps) step++;
        else { resting = true; reason = `over budget (${over})`; }
        return;
      }
      if (interval === null || interval > recover.goodMs) { good = 0; return; }
      good++;
      if (good < need || failures >= recover.tries || (!resting && step === 0)) return;
      good = 0; climbed = true;
      if (resting) { resting = false; reason = null; } else step--;
    },
  };
}
