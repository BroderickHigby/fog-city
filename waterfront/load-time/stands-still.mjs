// A start that stands still (issue 897, 2026-12-30). One visit in Firefox stood at the loading photo for five minutes: no file was refused, no
// error came, and the player was told nothing. A request without an answer, or a step that never ends, reports itself to nobody.
//
// So while somebody waits, the page looks once a second at all that can come: bytes, files, the steps of the start, and what the photo still
// waits for (./bar.js). When nothing of it has changed for LOOKS looks, the photo says so and offers to load the page anew, and every file that has
// not come is asked for once more, beside its first request (the event 'fc-again': onceMore below, askAgain in ./second-try.mjs). Looks are counted,
// not seconds: a long task or a page in the background is one look, not a stopped start. A slow line that still moves gets no words.

/** Looks in a row that saw nothing new. */
export const LOOKS = 20;
export const LOOK_MS = 1000;

/** news(): text or number that changes with everything that comes. look(), once every LOOK_MS -> has the start stood still for `looks` looks (again)? Pure. */
export function createWatch({ news, looks = LOOKS }) {
  let seen, quiet = -1; // (the first look only learns what is there)
  return {
    look() {
      let now = null;
      try { now = news(); } catch { /* (no news) */ }
      quiet = quiet >= 0 && now === seen ? quiet + 1 : 0;
      seen = now;
      return quiet > 0 && quiet % looks === 0;
    },
  };
}

/** Is this address a file that the start can wait for? The radio reads on beside a start that stands still, and so do the servers that count
 *  visits or players (the site's own host counts under /cdn-cgi/). page: the address of the page. Pure. */
export function ofTheStart(address, page) {
  try {
    const { origin, pathname } = new URL(address, page);
    return origin === new URL(page).origin && !/\.(mp3|m4a|ogg|opus|wav)$|^\/cdn-cgi\//i.test(pathname);
  } catch { return false; }
}

/** One line and one button under the bar, made when they are needed; they stay until the photo goes. box: where they stand. again(): the button. */
export function createWords({ box, doc = document, again = () => location.reload() }) {
  let parts = null;
  return {
    show() {
      if (parts) return;
      const line = doc.createElement('p'), button = doc.createElement('button');
      line.id = 'load-slow'; line.setAttribute('role', 'status'); line.textContent = 'This takes longer than usual.';
      button.id = 'load-retry'; button.type = 'button'; button.textContent = 'Try again'; button.onclick = () => again();
      parts = [line, button];
      box.append(...parts);
    },
    remove() { for (const part of parts ?? []) part.remove(); parts = null; },
  };
}

/** job(again) -> a promise: a file of the page's first script. When nothing comes any more and it is not in, the job is done once more, with '?again=1' for
 *  its address (a browser may let a second request for the same one wait for the first). The first that ends counts. This function's text goes into the
 *  page (../build.mjs), so it uses nothing from this file. */
export function onceMore(job) {
  return new Promise((done) => {
    let over = false;
    const end = (its) => { over = true; done(its); };
    addEventListener('fc-again', () => { if (!over) job('?again=1').then(end); }, { once: true });
    job('').then(end);
  });
}
