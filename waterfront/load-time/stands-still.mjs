// A start that stands still (issue 897, 2026-12-30). One visit in Firefox stood at the loading photo for five minutes: no file was refused, no
// error came, and the player was told nothing. A request without an answer, or a step that never ends, reports itself to nobody.
//
// So while somebody waits, the page looks once a second at all that can come: bytes, files, the steps of the start, and what the photo still
// waits for (./bar.js). When nothing of it has changed for 20 looks, the photo says so and offers to load the page anew, and every file that has
// not come is asked for once more, beside its first request (the event 'fc-again': onceMore below, askAgain in ./second-try.mjs). Looks are counted,
// not seconds: a long task is one look, not a stopped start, and nobody looks at a page in the background. A slow line that still moves gets no words,
// and more looks (patience).

/** Looks in a row that saw nothing new, at least. */
export const LOOKS = 20;
export const LOOK_MS = 1000;
/** Nobody hears of a script that is still on its way, and the game's own come side by side: so many bytes on the line. */
const UNHEARD = 3e6;
/** Bytes a second of a line that nobody knows yet: who comes back after a release has nearly all files in the browser's store, and still loads the new scripts. */
const UNKNOWN_LINE = 1.5e5;
/** So many looks on this line (bytes a second, ./line-seen.mjs lineSeen): twice the time of those scripts, for other files share the line. Pure. */
export const patience = (rate) => Math.min(120, Math.max(LOOKS, Math.ceil(2 * UNHEARD / (rate > 0 && rate < Infinity ? rate : UNKNOWN_LINE))));

/** The bytes of the packs that are in, of those that a worker reads too (../build.mjs). plan: __fcOpeningPlan. Pure. */
export const packsIn = (plan) => Object.values(plan?.seen ?? {}).reduce((sum, bytes) => sum + bytes, (plan?.got ?? 0) + (plan?.away ?? 0));

/** news(): text or number that changes with everything that comes. look(), once every LOOK_MS -> has the start stood still for looks() looks (again)? Pure. */
export function createWatch({ news, looks = () => LOOKS }) {
  let seen, quiet = -1; // (the first look only learns what is there)
  return {
    look() {
      let now = null;
      try { now = news(); } catch { /* (no news) */ }
      quiet = quiet >= 0 && now === seen ? quiet + 1 : 0;
      seen = now;
      if (quiet < looks()) return false;
      quiet = 0;
      return true;
    },
  };
}

/** The bar ends with the photo (./bar.js), and the game still asks for the rest of the city, at a start that came with its near streets only: a race picked out there
 *  waits for it. So while this is on its way, it too is asked for once more when nothing of it comes any more, without a word. coming: a promise of it. */
export function askWhile(coming, { news = () => packsIn(globalThis.__fcOpeningPlan), looking = () => !document.hidden && document.body.classList.contains('city-shown'), again = () => dispatchEvent(new Event('fc-again')) } = {}) {
  const watch = createWatch({ news, looks: () => patience() }), looker = setInterval(() => { if (looking() && watch.look()) again(); }, LOOK_MS), end = () => clearInterval(looker);
  coming.then(end, end);
}

/** Is this address a file that the start can wait for? The radio reads on beside a start that stands still, and so do the servers that count
 *  visits or players (the site's own host counts under /cdn-cgi/). page: the address of the page. Pure. */
export function ofTheStart(address, page) {
  try {
    const { origin, pathname } = new URL(address, page);
    return origin === new URL(page).origin && !/\.(mp3|m4a|ogg|opus|wav)$|^\/cdn-cgi\//i.test(pathname);
  } catch { return false; }
}

/** One line and one button under the bar, wherever it stands then (it begins in the start menu); they stay until the photo goes. again(): the button. */
export function createWords({ bar, doc = document, again = () => location.reload() }) {
  let parts = null;
  return {
    show() {
      if (parts) return;
      const line = doc.createElement('p'), button = doc.createElement('button');
      line.id = 'load-slow'; line.setAttribute('role', 'status'); line.textContent = 'This takes longer than usual.';
      button.id = 'load-retry'; button.type = 'button'; button.textContent = 'Try again'; button.onclick = () => again();
      parts = [line, button];
      bar.after(...parts);
    },
    remove() { for (const part of parts ?? []) part.remove(); parts = null; },
  };
}

/** A file of the page's first script. job(again, signal) -> a promise of it, or of null when it did not come. When nothing comes any more and the file is not in,
 *  the job is done once more beside the first, with '?again=1' for its address (a browser may let a second request for the same one wait for the first), the next
 *  time with '?again=2'. The first file that comes counts, null only when no other request is on its way or three have failed, and the slower ones are let go
 *  (signal). The listener goes too: with it the page would keep 40 MB of unpacked streets for the whole drive. This function's text goes into the page
 *  (../build.mjs), so it uses nothing from this file. */
export function onceMore(job) {
  return new Promise((done) => {
    const going = new Set();
    let asks = 0, lost = 0;
    const ask = () => {
      const own = new AbortController(), again = asks ? '?again=' + asks : '';
      asks++;
      going.add(own);
      job(again, own.signal).then((its) => {
        if (!going.delete(own) || (its == null && going.size && ++lost < 3)) return;
        removeEventListener('fc-again', ask);
        for (const slower of going) slower.abort();
        going.clear();
        done(its);
      });
    };
    addEventListener('fc-again', ask);
    ask();
  });
}
