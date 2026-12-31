// The loading photo. From the moment the city is asked for until the game is ready to be seen, one poster (./pick.mjs POSTER,
// the same for every start) fills the screen, with a thin bar at the bottom (../load-time/bar.js) and nothing else: no menu,
// no words. Then it fades into the live street and lets go of its pixels. `?loadingPhoto=0` keeps the menu over the poster
// while the city loads, as before.
// It comes back when the game puts the player in another part of the city: a race that starts there, a jump on the map
// (coverGame, main.js). And at a start from the menu, when the city behind that is not complete yet (./curtain.mjs photoForStart).
// ./curtain.mjs says when it may go.
//
// When it starts:
//   - In the iPhone and Mac apps, which ask for the city as the page opens: before the first paint. index.html's own
//     first script sets `html.loading-photo` and the poster (window.__fcPoster, written by waterfront/build.mjs), so the
//     very first thing on screen is the poster.
//   - A link with its own start (./online.js load runs as the page opens): as soon as the menu script runs.
//   - A web visit, which loads the city behind the start menu (./online.js): at Start race, if the city is not ready yet. Until then the
//     same picture lies behind the menu (photoHides), and when the city is complete before anybody has pressed, the live street comes in there.
// It ends when the game shows (body.city-shown, main.js), or when the start fails (#game-recovery opens: the picture stays
// behind the dialog, the menu comes back).
//
// In the iPhone app the page's own ground is clear (style.css): the app shows the same poster under the page from its own
// first moment (opening-picture.json of the build names the file), until the page's copy is decoded and drawn.

/** The fade from the picture into the live game, ms (style.css has the same length). */
export const FADE_MS = 450;

/** Pure: is this page in an app, which asks for the city as it opens whatever its address says? As online.js offerPlatforms, and index.html. */
export const opensAtOnce = (protocol, ua = '') =>
  (/AppleWebKit/.test(ua) && /iPhone|iPad|Macintosh/.test(ua) && !/Safari|Chrome|CriOS|FxiOS/.test(ua)) || !/^https?:$/.test(protocol);

let current = null;

/**
 * Wire the loading photo of this page. `view`: the #loading-view picture, its src already set (or no src: no photo).
 * Returns { start(), again(), state(), finish(shown) }. Only one per page: ./online.js starts it through startLoadingPhoto().
 */
export function attachLoadingPhoto({ doc = globalThis.document, view = doc?.getElementById('loading-view'), off = false,
  later = (fn, ms) => setTimeout(fn, ms) } = {}) {
  const root = doc.documentElement;
  let state = 'idle'; // idle -> on -> out -> done (or idle -> done), and from there on again
  let picture = null, fade = 0; // the photo's file, for the next time; which fade is running
  const hasPicture = () => Boolean(view?.getAttribute('src')) && view.style.visibility !== 'hidden' && !view.hidden;
  const ready = () => doc.body?.classList.contains('city-shown');
  /** Nobody sees the game: the photo lies over all of it, in front of the start menu or behind it. */
  const hides = () => !off && !ready() && (state === 'on' || (state === 'idle' && hasPicture()));
  // (index.html's first script may have set the class for a picture this page does not show after all)
  if (off || !hasPicture()) root.classList.remove('loading-photo');

  /** The parts that stay on the picture: the bar, and the line and the button of a start in which nothing comes any more (where the page has them). */
  function dock() {
    let box = doc.getElementById('load-dock');
    if (!box) {
      box = doc.createElement('div');
      box.id = 'load-dock';
      view.after(box);
    }
    for (const id of ['load-bar', 'load-slow', 'load-retry']) {
      const part = doc.getElementById(id);
      if (part && part.parentElement !== box) box.append(part);
    }
  }
  function start() {
    if (off || state !== 'idle' || !hasPicture() || ready()) return false;
    state = 'on';
    root.classList.add('loading-photo');
    dock();
    return true;
  }
  /** In front of the game once more, until body.city-shown comes back (which the caller has taken away). */
  function again() {
    if (off || state === 'on' || !(picture || hasPicture())) return false;
    state = 'on';
    fade++;
    if (picture) view.src = picture; // (the browser has the file; its soft first view stands until it is decoded)
    view.hidden = false;
    root.classList.remove('loading-photo-out', 'photo-behind-out');
    root.classList.add('loading-photo', 'loading-photo-again');
    dock(); // (none yet where the city loaded behind the start menu: the light that runs along its line is all that moves here)
    return true;
  }
  function free() {
    if (!view) return;
    view.hidden = true;
    picture = view.getAttribute('src') ?? picture;
    view.removeAttribute('src');
  }
  function finish(shown) {
    if (state === 'out' || state === 'done') return;
    const was = state;
    if (!shown) {
      // A failed start: the dialog stands over the picture, the menu comes back behind it.
      state = 'done';
      root.classList.remove('loading-photo');
      return;
    }
    if (was !== 'on' && (off || !hasPicture())) { state = 'done'; free(); return; }
    // The picture stands over the live game, then fades. The classes change in the frame that shows the game.
    // (behind the start menu it lies under the game, and the game fades in over it: a race that is asked for in that moment does not wait)
    state = 'out';
    const mine = ++fade, out = was === 'on' ? 'loading-photo-out' : 'photo-behind-out';
    root.classList.add(out);
    root.classList.remove('loading-photo');
    later(() => {
      if (mine !== fade) return; // (it has come back meanwhile)
      state = 'done';
      root.classList.remove(out, 'loading-photo-again');
      free();
    }, FADE_MS + 60);
  }
  const recovery = doc.getElementById('game-recovery');
  const observer = typeof MutationObserver === 'function' ? new MutationObserver(() => {
    if (ready()) finish(true);
    else if (recovery?.open) finish(false);
  }) : null;
  if (doc.body) observer?.observe(doc.body, { attributes: true, attributeFilter: ['class'] });
  if (recovery) observer?.observe(recovery, { attributes: true, attributeFilter: ['open'] });
  if (root.classList.contains('loading-photo')) dock();
  current = { start, again, state: () => state, hides, finish };
  return current;
}

/** The city is being asked for (./online.js load): show the photo, if this page has one. */
export function startLoadingPhoto() {
  return current?.start() ?? false;
}

/** The game puts the player in another place (main.js): the photo stands in front until body.city-shown. */
export function coverGame() {
  return current?.again() ?? false;
}

/** Nothing of the photo is on the screen any more, its fade is over too: a race may count now (main.js). */
export const photoGone = (doc = globalThis.document) => !['loading-photo', 'loading-photo-out'].some((name) => doc?.documentElement.classList.contains(name));

/** Is the page in the photo now (../load-time/bar.js puts the bar under it)? */
export const inLoadingPhoto = (doc = globalThis.document) => Boolean(doc?.documentElement?.classList?.contains('loading-photo'));

/** Does the photo hide the whole game, in front of the start menu or behind it? What nobody sees yet may be unfinished, and take long frames. */
export const photoHides = () => current?.hides() ?? inLoadingPhoto();
