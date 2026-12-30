// A start that stands still (issue 897, 2026-12-30). One visit in Firefox stood at the loading photo for five minutes: no file was refused, no
// error came, and the player was told nothing. A request without an answer, or a step that never ends, reports itself to nobody.
//
// So while somebody waits, the page looks once a second at all that can come: bytes, files, the steps of the start, and what the photo still
// waits for (./bar.js). When nothing of it has changed for LOOKS looks, the photo says so and offers to load the page anew. The start goes on
// meanwhile, and the words go when something comes after all. Looks are counted, not seconds: a long task or a page in the background is one
// look, not a stopped start. A slow line that still moves gets no words.

/** Looks in a row that saw nothing new. */
export const LOOKS = 20;
export const LOOK_MS = 1000;

/** news(): text or number that changes with everything that comes. look(), once every LOOK_MS -> does the start stand still? Pure. */
export function createWatch({ news, looks = LOOKS }) {
  let seen, quiet = -1; // (the first look only learns what is there)
  return {
    look() {
      let now = null;
      try { now = news(); } catch { /* (no news) */ }
      quiet = quiet >= 0 && now === seen ? quiet + 1 : 0;
      seen = now;
      return quiet >= looks;
    },
  };
}

/** Is this address a file that the start can wait for? The radio reads on beside a start that stands still, and so do the servers that count
 *  visits or players. page: the address of the page. Pure. */
export function ofTheStart(address, page) {
  try {
    const { origin, pathname } = new URL(address, page);
    return origin === new URL(page).origin && !/\.(mp3|m4a|ogg|opus|wav)$/i.test(pathname);
  } catch { return false; }
}

/** One line and one button under the bar, made when they are first needed. box: where they stand. again(): the button. */
export function createWords({ box, doc = document, again = () => location.reload() }) {
  let parts = null;
  return {
    show(on) {
      if (on && !parts) {
        const line = doc.createElement('p'), button = doc.createElement('button');
        line.id = 'load-slow'; line.setAttribute('role', 'status'); line.textContent = 'This takes longer than usual.';
        button.id = 'load-retry'; button.type = 'button'; button.textContent = 'Try again'; button.onclick = () => again();
        parts = [line, button];
        box.append(...parts);
      }
      for (const part of parts ?? []) part.hidden = !on;
    },
    remove() { for (const part of parts ?? []) part.remove(); parts = null; },
  };
}
