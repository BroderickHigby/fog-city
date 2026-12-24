// The loading photo. From the moment the city is asked for until the game's first frame, the start's picture (./pick.mjs,
// set by ./index.js) fills the screen, with a thin bar at the bottom (../load-time/bar.js) and nothing else: no menu, no
// words. The picture was taken where the game starts, so at the first frame it fades into the live street, and then lets
// go of its pixels. `?loadingPhoto=0` keeps the menu over the picture while the city loads, as before.
//
// When it starts:
//   - In the iPhone and Mac apps, which ask for the city as the page opens: before the first paint. index.html's own
//     first script sets `html.loading-photo`, and for the plain start the picture too (window.__fcFirstStill, written by
//     waterfront/build.mjs), so the very first thing on screen is the picture.
//   - A link with its own start (./online.js load runs as the page opens): as soon as the menu script runs.
//   - A web visit that waits at the platform choice (./online.js): at Play Online.
// It ends at the first frame (body.city-ready, start-menu.js firstFrame), or when the start fails (#game-recovery opens:
// the picture stays behind the dialog, the menu comes back).
//
// In the iPhone app the page's own ground is clear (style.css): the app shows the same picture under the page from its own
// first moment (opening-picture.json of the build names the file), until the page's copy is decoded and drawn.

/** The fade from the picture into the live game, ms (style.css has the same length). */
export const FADE_MS = 450;

/**
 * The URL options that change neither the street nor the light of the default start: with only these, index.html's first
 * script shows the picture before the menu script runs. (An iPhone short of memory opens with quality, texMax and raceCars.)
 */
export const PLAIN_OPTIONS = Object.freeze(['ref', 'fbclid', 'gclid', 'ttclid', 'analytics', 'mp', 'board', 'mute', 'quality', 'texMax', 'raceCars']);

/** Pure: is this address the plain start (the default start, in its default light)? Mirrors index.html. */
export const plainStart = (params) => [...params.keys()].every((k) => k.startsWith('utm_') || PLAIN_OPTIONS.includes(k));

/** Pure: is this page in an app, which asks for the city as it opens whatever its address says? As online.js offerPlatforms, and index.html. */
export const opensAtOnce = (protocol, ua = '') =>
  (/AppleWebKit/.test(ua) && /iPhone|iPad|Macintosh/.test(ua) && !/Safari|Chrome|CriOS|FxiOS/.test(ua)) || !/^https?:$/.test(protocol);

let current = null;

/**
 * Wire the loading photo of this page. `view`: the #loading-view picture, its src already set (or no src: no photo).
 * Returns { start(), state(), finish(shown) }. Only one per page: ./online.js starts it through startLoadingPhoto().
 */
export function attachLoadingPhoto({ doc = globalThis.document, view = doc?.getElementById('loading-view'), off = false,
  later = (fn, ms) => setTimeout(fn, ms) } = {}) {
  const root = doc.documentElement;
  let state = 'idle'; // idle -> on -> out -> done (or idle -> done)
  const hasPicture = () => Boolean(view?.getAttribute('src')) && view.style.visibility !== 'hidden' && !view.hidden;
  const ready = () => doc.body?.classList.contains('city-ready');
  // (index.html's first script may have set the class for a picture this page does not show after all)
  if (off || !hasPicture()) root.classList.remove('loading-photo');

  /** The two parts that stay on the picture: the bar, and the button to load again when nothing has come for a while (where the page has one). */
  function dock() {
    let box = doc.getElementById('load-dock');
    if (!box) {
      box = doc.createElement('div');
      box.id = 'load-dock';
      view.after(box);
    }
    for (const id of ['load-bar', 'load-retry']) {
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
  function free() {
    if (!view) return;
    view.hidden = true;
    view.removeAttribute('src');
  }
  function finish(shown) {
    if (state === 'out' || state === 'done') return;
    const was = state;
    observer?.disconnect();
    if (!shown) {
      // A failed start: the dialog stands over the picture, the menu comes back behind it.
      state = 'done';
      root.classList.remove('loading-photo');
      return;
    }
    if (was !== 'on') { state = 'done'; free(); return; }
    // The picture stands over the live game, then fades. The classes change in the frame that shows the game.
    state = 'out';
    root.classList.add('loading-photo-out');
    root.classList.remove('loading-photo');
    later(() => { state = 'done'; root.classList.remove('loading-photo-out'); free(); }, FADE_MS + 60);
  }
  const recovery = doc.getElementById('game-recovery');
  const observer = typeof MutationObserver === 'function' ? new MutationObserver(() => {
    if (ready()) finish(true);
    else if (recovery?.open) finish(false);
  }) : null;
  if (doc.body) observer?.observe(doc.body, { attributes: true, attributeFilter: ['class'] });
  if (recovery) observer?.observe(recovery, { attributes: true, attributeFilter: ['open'] });
  if (root.classList.contains('loading-photo')) dock();
  current = { start, state: () => state, finish };
  return current;
}

/** The city is being asked for (./online.js load): show the photo, if this page has one. */
export function startLoadingPhoto() {
  return current?.start() ?? false;
}

/** Is the page in the photo now (../load-time/bar.js puts the bar under it)? */
export const inLoadingPhoto = (doc = globalThis.document) => Boolean(doc?.documentElement.classList.contains('loading-photo'));
