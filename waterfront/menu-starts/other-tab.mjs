// The game in two tabs of one browser.
//
// The game loads behind its start menu and reads the player's records then (the career, the feats, the streets driven, the side jobs), and it
// writes them as a whole. Somebody who opens the page twice, plays in one tab and presses Start race in the other one later would write the old
// records over the new ones. So a tab in which somebody plays leaves word, and a tab that still shows its start menu loads again when the player
// comes back to it: its files are in the browser's store by then, and nobody has begun anything in it.
// "Plays" is: the start menu has closed. The Options, or a start that was taken back, are no play yet.
// (Not covered: two tabs that are both past their start menu, also when they are played in turn. The one that writes last wins, as before.)

/** The word in the browser's store: when somebody played last, in whichever tab. */
export const PLAYED = 'fogcity.played';
const GLANCE_MS = 3000, ANEW_MS = 15000;

/** Once, before the page reads a record and before anything else hears a press (grid.js). The arguments are the browser's; a test has its own. */
export function followOtherTabs({ page = window, intro = page.document.getElementById('intro'), store = localStore(), now = Date.now, anew = () => page.location.reload(), Watch = globalThis.MutationObserver } = {}) {
  const { document } = page;
  const read = () => { try { return store?.getItem(PLAYED) ?? null; } catch { return null; } };
  const known = read();
  let plays = false, since = -Infinity, asked = -Infinity;
  /** Somebody has played in another tab since this one read its records. */
  const old = () => !plays && read() !== known;
  /** What was played here since the last word counts. A glance at this tab is no play, and a hidden tab stands still: closing it later is no news. */
  const say = () => {
    if (!plays || now() - since < GLANCE_MS) return;
    since = now();
    try { store?.setItem(PLAYED, String(since)); } catch { /* the browser keeps nothing */ }
  };
  // (not while the other tab is in front: a second city would be built beside the race. And once: a page that is on its way gets its time. One that
  // the player has stopped is asked for again later)
  const look = () => { if (document.hidden || !document.hasFocus() || !old() || now() - asked < ANEW_MS) return; asked = now(); anew(); };
  // Nothing begins with old records: not with the click that brings this window to the front, and not with the A of a controller, which two
  // windows side by side both hear. A link still leads away.
  const hold = (e) => {
    if (!old() || e.target?.closest?.('a[href]')) return;
    e.stopImmediatePropagation();
    if (e.type === 'click') e.preventDefault();
    look();
  };
  for (const name of ['click', 'keydown']) page.addEventListener(name, hold, true);
  for (const name of ['focus', 'pageshow', 'storage']) page.addEventListener(name, look);
  for (const name of ['blur', 'pagehide']) page.addEventListener(name, say);
  document.addEventListener('visibilitychange', () => { if (document.hidden) { say(); since = Infinity; } else { since = now(); look(); } });
  new Watch((_, watch) => {
    if (!intro.hidden) return;
    watch.disconnect();
    plays = true; since = -Infinity; say();
  }).observe(intro, { attributes: true, attributeFilter: ['hidden'] });
}

function localStore() { try { return globalThis.localStorage ?? null; } catch { return null; } }
