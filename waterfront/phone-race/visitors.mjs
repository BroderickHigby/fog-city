// The website's anonymous counts of the small race, as the full game sends them (../analytics.mjs: to whom, and when nothing
// is sent): a start and how long it took, races, results, faults, and a page that the browser stopped. It hears the steps of
// the trace (trace.js), so the race itself knows nothing of it. The apps have none of this: build.mjs leaves this file out.
import { startAnalytics, track } from '../analytics.mjs';
import { CRASH_REPORT, createRunRecord, restartReport, takeLastRun } from '../crash-report.mjs';
import { MAX_ERROR_REPORTS, failureReport } from '../failure-report.mjs';

const MODE = 'small_race';

/**
 * Returns tell(step, more) for createTrace, or null in an app. piece: of the street (tour.mjs). raced: the races on the page before
 * this one; then this page is no new start of the game.
 */
export function createVisitors({ page = globalThis, send = track, start = startAnalytics, every = setInterval, piece = 'piers', raced = 0 } = {}) {
  if (!page.__ahead) return null;
  const say = (...it) => { try { send(...it); } catch { /* a count never stops the race */ } }, ms = () => Math.round(page.performance.now()), marks = {};
  const courseOf = (back) => ['small-race', piece !== 'piers' && piece, back && 'back'].filter(Boolean).join('-');
  let store = null; try { store = page.sessionStorage; } catch { /* storage is optional */ }
  const stopped = restartReport(takeLastRun(store)), run = createRunRecord(store), begin = () => run.begin({ mode: MODE, weather: 'day', quality: MODE, racing });
  let stage = 'open', title = 0, races = raced, racing = false, faults = 0;
  const fault = (kind, error) => { if (faults++ < MAX_ERROR_REPORTS) say('js_error', { ...failureReport(kind, error, { stage }), mode: MODE }); };
  page.addEventListener('error', (e) => { if (e.error || e.message) fault('uncaught', e.error ?? e.message); });
  page.addEventListener('unhandledrejection', (e) => fault('unhandled_rejection', e.reason));
  page.addEventListener('pagehide', () => run.end());
  page.addEventListener('pageshow', (e) => { if (e.persisted) begin(); });
  every(() => run.beat({ racing }), CRASH_REPORT.beatMs);
  begin();
  if (stopped) say('unexpected_restart', stopped);
  const heard = {
    ready() {
      if (title) return;
      title = ms();
      const paint = Math.round(page.performance.getEntriesByName?.('first-contentful-paint')[0]?.startTime ?? 0) || null;
      if (!raced) say('load_timing', { mode: MODE, playableMs: title, firstPaintMs: paint, hidden: Boolean(page.document?.hidden), ...marks });
      start({ soon: true }); // (behind the title: nothing loads while a race runs)
    },
    whole() { const now = ms(); if (!raced) say('load_settled', { mode: MODE, settledMs: now, sincePlayableMs: now - title }); },
    race({ back } = {}) {
      racing = true;
      if (!races++) say('game_start', { mode: MODE, area: 'default', picked: false });
      say('race_start', { course: courseOf(back), rematch: races > 1 });
    },
    finish({ place, seconds, back }) { racing = false; say('race_finish', { course: courseOf(back), rematch: races > 1, won: place === 1, how: 'finish', position: place, seconds }); },
    fail({ why }) {
      const kind = title ? 'game_failed' : 'load_failed';
      say(kind, { ...failureReport(kind, { message: why }, { stage, env: { ms: ms() } }), mode: MODE });
      start({ soon: true }); run.end();
    },
    reopen() { fault('graphics_lost', { message: 'The browser took the graphics away' }); },
    away() { run.end(); }, // (a page that waits in the background may go at any time)
    back() { begin(); },
  };
  return (step, more = {}) => {
    heard[step]?.(more);
    if (!title) marks['at_' + step.replaceAll('-', '_')] ??= ms();
    if (step !== 'away' && step !== 'back') stage = step;
  };
}
