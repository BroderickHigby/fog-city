// The live check (smoke.mjs) is red when the rest of the city is not in within its time. In Safari's engine on a machine without a
// graphics chip that wait goes almost only into drawing pictures, so a slow machine can cause it with a good site (2026-12-30: 165 to
// 379 s on GitHub's machines, limit 420 s). This says plainly when that wait is the only thing wrong. The check stays red.
import { execFileSync } from 'node:child_process';
import { LIMIT_MB, largestPage } from './webkit-memory.mjs';

/** Watches the memory of WebKit's page processes on Linux: { stop() -> the highest in MB, or null when none was seen }. */
export function watchMemory(everyMs = 5000, list = () => execFileSync('ps', ['-eo', 'rss=,comm='], { encoding: 'utf8' })) {
  let peak = 0;
  const look = () => { try { peak = Math.max(peak, largestPage(list())); } catch { /* no ps: the memory stays unknown */ } };
  const timer = setInterval(look, everyMs);
  timer.unref();
  return { stop() { clearInterval(timer); look(); return peak || null; } };
}

/**
 * The plain words for a visit whose only fault is that wait, or null when anything else is wrong too.
 * late: that wait ran out; waitedMs; state: the last look at the page; errors, missing: page errors and files that did not come; peakMB.
 */
export function onlyLate({ browser, late, waitedMs, state, errors = [], missing = [], peakMB = null }) {
  if (browser !== 'webkit' || !late || errors.length || missing.length) return null;
  if (!state || state.failed || state.failure || state.mode !== 'driver' || (state.rest?.tries ?? 0) > 0) return null;
  if (peakMB !== null && peakMB > LIMIT_MB) return null;
  const memory = peakMB === null ? 'its memory was not measured' : `its highest memory was ${peakMB} MB (limit ${LIMIT_MB} MB)`;
  return `ONLY THE TIME: in Safari's engine the rest of the city was not in after ${Math.round(waitedMs / 1000)} s. The page answered, the car could be driven, ` +
    `no error, no missing file; ${memory}. A slow machine without a graphics chip can cause this. A slower game looks the same: compare with the other browsers and the run before.`;
}

/** A page did not answer a question for `asked` ms and the visit has failed. Waits up to `more` ms longer, only to say if it was slow or is stuck. */
export async function slowOrStuck(answer, asked, more = 90_000, { report, started } = {}) {
  const from = Date.now();
  const stuck = Symbol('no reply');
  let timer, state, how;
  const end = new Promise((done) => { timer = setTimeout(() => done(stuck), more); });
  try {
    state = await Promise.race([answer, end]);
    how = state === stuck ? 'stuck' : 'slow';
  } catch { how = 'gone'; }
  finally { clearTimeout(timer); }
  // Only the winner can update the report. Keep the last on-time state for the verdict.
  if (how === 'slow' && report) {
    const runnerMs = Math.round(performance.now() - started);
    const { elapsedMs, stateMs, restPending, rest } = state ?? {};
    report.lateRead = { runnerMs, stateMs, elapsedMs, restPending, tries: rest?.tries, marks: rest?.marks };
  }
  const seconds = Math.round((asked + Date.now() - from) / 1000);
  if (how === 'slow') return `SLOW, NOT STUCK: the page answered again after ${seconds} s. The visit still fails.`;
  if (how === 'gone') return `THE PAGE IS GONE: it closed after ${seconds} s without an answer. This is a real fault, or the machine has no memory left.`;
  return `STUCK: no answer for ${seconds} s. This is most likely a real fault, not a slow machine.`;
}
