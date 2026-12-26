// The browser can take the graphics away from a page. In play that is a stop: one sentence and one button. But iOS also takes
// them while the player is in another app, to give the memory to others. Then nothing went wrong for the player: the game opens
// again, behind its loading picture, when they come back.
const BACK_MS = 4000;  // so long after the return the loss still belongs to the time away
const ONCE_MS = 60000; // a second loss within this time is a stop: never start again and again
const KEY = 'fogcity.phone.reopened';

/** page: the document. store: sessionStorage, or null. reopen: loads the page again. fail: shows the sentence and the button. */
export function watchGraphics({ canvas, page, store = null, reopen, fail, clock = () => Date.now() }) {
  let back = -Infinity, waits = false;
  page.addEventListener('visibilitychange', () => {
    if (page.hidden) return;
    back = clock();
    if (waits) reopen();
  });
  canvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault();
    const away = page.hidden || clock() - back < BACK_MS, before = Number(store?.getItem(KEY) ?? -Infinity);
    if (!away || clock() - before < ONCE_MS) return fail(new Error('graphics lost'));
    store?.setItem(KEY, String(clock()));
    if (page.hidden) waits = true; else reopen();
  });
}
