// What the game says when its graphics stop, and whether "Try again" starts it lighter (issue 913). A computer that lost them at Medium or
// High would only lose them again at the same place; a page that nobody sees says nothing (browsers take the graphics of such pages first).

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
  // (WebKit may refuse every new picture until the browser is quit, once it has stopped one: bug 278010)
  if (ended && !hidden && quality.lighter) return { lighter, message: 'The graphics stopped again. Quit the browser and open it again.' };
  return { lighter, message: ended ? `The graphics stopped. Press Try again to ${start}` : `The graphics paused. The game goes on by itself in a moment, or press Try again to ${start}` };
}
