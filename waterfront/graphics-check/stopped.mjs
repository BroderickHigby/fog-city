// What the game says when its graphics stop, and whether "Try again" starts it lighter (issue 913). A computer that lost them at Medium or
// High would only lose them again at the same place; a page that nobody sees says nothing (browsers take the graphics of such pages first).

import { inApp } from '../online-safety/accounts.mjs';

/** What helps when the browser has lost its graphics: WebKit may refuse every new picture until it is quit (bug 278010). In the apps nobody sees a browser. */
export const quitAndOpen = (app = inApp()) => `Quit the ${app ? 'game' : 'browser'} and open it again.`;

const STOPPED_KEY = 'fogcity.graphics.stopped', STOPPED_MS = 600000;
let stopped = false;
/** The graphics of this tab stopped a few minutes ago, and none have worked since: a browser that gives none now has lost them too (check.mjs).
 *  The tab keeps the time of it for its next page. Only for ten minutes: a browser may bring its tabs back on another day, and by then somebody may have turned graphics off. */
export const stoppedHere = () => { try { return Date.now() - (sessionStorage.getItem(STOPPED_KEY) ?? -Infinity) < STOPPED_MS; } catch { return false; } };
export function noteStopped(yes) {
  stopped = yes;
  try { if (yes) sessionStorage.setItem(STOPPED_KEY, String(Date.now())); else sessionStorage.removeItem(STOPPED_KEY); } catch { /* storage refused */ }
}
// (the time counts from the moment when the page goes: somebody may press Try again an hour after the stop)
globalThis.addEventListener?.('pagehide', () => { if (stopped) noteStopped(true); });

const LOOKS_MS = 5000;
let looksSince = -Infinity;
globalThis.document?.addEventListener?.('visibilitychange', () => { if (!document.hidden) looksSince = performance.now(); });
/** Nobody sees the page, or only since a moment: a tab that is opened again and a computer that wakes show a stop of the time before. */
export const nobodySees = () => document.hidden || performance.now() - looksSince < LOOKS_MS;

/**
 * Pure: main.js passes in what it knows.
 * @param {{ handheld?: boolean, lighter?: boolean }} quality the page's own (load-time/quality.js)
 * @param {{ ended: boolean, hidden: boolean }} now ended: the page has let pictures go once the chip held them, so the game cannot go on by itself
 * @returns {{ lighter: boolean, message: string }} lighter: the button calls startLighter() in place of an ordinary reload
 */
export function graphicsStopped(quality, { ended, hidden }) {
  // (a phone or tablet at Low has the smallest pictures already; a lighter start stays one)
  const lighter = !hidden && Boolean(quality.lighter || !quality.handheld);
  const start = lighter && !quality.lighter ? 'start with lighter graphics.' : ended ? 'restart the game.' : 'restart it.';
  if (ended && !hidden && quality.lighter) return { lighter, message: `The graphics stopped again. ${quitAndOpen()}` };
  return { lighter, message: ended ? `The graphics stopped. Press Try again to ${start}` : `The graphics paused. The game goes on by itself in a moment, or press Try again to ${start}` };
}
