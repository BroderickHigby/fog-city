// The way back up from Low (2026-12-25). The frame-rate watch (air-perf/governor.js) starts the next visit one level lower when
// a drive stays slow. One slow drive must not keep a computer at Low for ever: after smooth visits at Low, Medium gets a try.
// A try that is slow again sends the computer back to Low, and so does one without a normal end: Medium needs more memory, and
// a page that the browser or the system stopped must not come back at the same level. The next try then comes later each time.
// What happens to a page that nobody sees says nothing: browsers stop such pages first. A try ends when its page is hidden, as
// if it were left, and goes on when the page is seen again (2026-12-29).
//
// Graphics that stop end the game, so a level at which that happened counts as a try that did not work, whatever the visit was. The
// next visits are at Low then, and take smaller pictures too ("light"), until a try was good (issue 913). One visit counts once.
//
// High draws more than the step up in a visit at Medium has shown: more pixels. So a visit at High may be too slow for a computer
// that is quick at Medium, or its graphics may stop there. High is then a try as well, after 3, 6, 12, 24 quick visits at Medium
// (issue 969).
//
// localStorage fogcity.quality.auto.tries = { failed, smooth, try, light, high, quick, top }
//   failed   tries in a row that did not work
//   smooth   smooth visits at Low since then
//   try      'next': the next visit is one; 'open': this visit is one; 'good': it is one, and it runs smoothly
//   light    true: the graphics stopped, and no try has been good since
//   high     visits at High in a row that did not work
//   quick    visits at Medium since then that were fast enough for High
//   top      true: the try is one of High
// Pure but for the storage passed in. quality.js begins and ends a visit, the watch reports what it saw.

export const TRIES_KEY = 'fogcity.quality.auto.tries';
/** Smooth visits at Low before Medium gets its next try, and quick ones at Medium before High does, after 0, 1, 2, ... tries that did not work. */
export const SMOOTH_VISITS = Object.freeze([1, 3, 6, 12, 24]);

const count = (n) => (Number.isInteger(n) && n > 0 ? n : 0);
const text = (t) => JSON.stringify({
  failed: t.failed, smooth: t.smooth, ...(t.try ? { try: t.try } : {}), ...(t.light ? { light: true } : {}), ...(t.high ? { high: t.high, quick: t.quick } : {}), ...(t.try && t.top ? { top: true } : {}),
});

/** @param {{ getItem: (key: string) => string | null, setItem: (key: string, value: string) => void, removeItem: (key: string) => void }} storage */
export function createTries(storage, levelKey) {
  // (storage refused: every visit begins at the level of its graphics chip)
  const get = (key) => { try { return storage.getItem(key); } catch { return null; } };
  const put = (key, value) => { try { if (value === null) storage.removeItem(key); else storage.setItem(key, value); } catch { /* refused */ } };
  const read = () => {
    let t = null;
    try { t = JSON.parse(get(TRIES_KEY) ?? 'null'); } catch { /* not ours */ }
    return t && typeof t === 'object' ? {
      failed: count(t.failed), smooth: count(t.smooth), try: ['next', 'open', 'good'].includes(t.try) ? t.try : null, ...(t.light === true && { light: true }),
      ...(count(t.high) && { high: t.high, quick: count(t.quick) }), ...(t.top === true && { top: true }),
    } : null;
  };
  /** Writes the tries and the level (undefined: left alone) -> puts back what was there; false when another page has written since. */
  function write(tries, level) {
    const keys = [...(tries ? [TRIES_KEY] : []), ...(level ? [levelKey] : [])], before = keys.map(get);
    if (tries) put(TRIES_KEY, text(tries));
    if (level) put(levelKey, level);
    const after = keys.map(get);
    return () => keys.every((key, i) => get(key) === after[i]) && keys.every((key, i) => { put(key, before[i]); return true; });
  }
  const none = { failed: 0, smooth: 0, try: null };
  const failed = (t, light = t?.light) => write({ ...none, ...t, failed: (t?.failed ?? 0) + 1, smooth: 0, try: null, light }, 'low');
  const failedAtHigh = (t) => write({ ...none, ...t, try: null, high: (t?.high ?? 0) + 1, quick: 0 }, 'medium');
  const running = (t) => t?.try === 'open' || t?.try === 'good';
  let mine = false, seenAgain = null, counted = false; // (this page is the try; what puts it back when the page is seen again; this visit did not work, or is lighter already)
  /** Whether a visit at Low takes smaller pictures too. (Asked before begin() as well, like next().) */
  const light = () => { const t = read(); return t?.light === true && (get(levelKey) === 'low' || (running(t) && !mine)); };
  return {
    /** A page starts, and nobody chose its quality. Before the level is read. */
    begin() {
      const t = read();
      // (a Low from before this rule may come from one slow first drive: it gets its try at once)
      mine = t === null ? get(levelKey) === 'low' : t.try === 'next';
      if (mine) write({ failed: 0, smooth: 0, ...t, try: 'open' }, t === null ? 'medium' : undefined);
      else if (running(t)) (t.top ? failedAtHigh(t) : failed(t)); // (the try before had no normal end)
      counted = light();
    },
    /** The level that begin() will leave. (The first page works ahead for it, before anybody has asked for the game.) */
    next() { const t = read(), level = get(levelKey); return running(t) ? (t.top ? 'medium' : 'low') : t === null && level === 'low' ? 'medium' : level; },
    /** Whether this visit is a try of Medium. (At its beginning. A try of High is a visit at High like any other.) */
    trying: () => mine && !read()?.top,
    light,
    /** The graphics of the page stopped while somebody saw it. ended: the game cannot go on. at: the level that the page began at. */
    stopped(ended = false, at = null) {
      const t = read();
      if (!ended && !(mine && running(t))) return;
      // (one that did not work first is lighter from now on too; a lighter one that lost them again was not a smooth one)
      if (counted || light()) write({ ...t, failed: t?.failed || 1, smooth: 0, try: null, light: true }, 'low');
      else if (!ended && t.top) failedAtHigh(t);
      // (High did not work either, unless the watch has said so already in this visit)
      else failed(at === 'high' && get(levelKey) !== 'medium' ? { ...t, high: (t?.high ?? 0) + 1, quick: 0 } : t, ended || t.light);
      counted = true;
    },
    /** The page is left the ordinary way, or nobody sees it any more. A try that was too short to tell is made again. */
    end() {
      const t = read();
      if (mine && running(t)) seenAgain = write(t.try === 'open' ? { ...t, try: 'next' } : t.top ? { ...t, try: null, high: 0 } : { ...t, ...none, light: false });
    },
    /** The page is seen again: its try goes on. */
    again() { mine = seenAgain?.() ?? mine; seenAgain = null; },
    /** The watch: this visit runs smoothly, at Low or above it. Once in a visit. */
    smooth(at) {
      const t = read() ?? none;
      // (a try is at Medium or High, or at Low with whole pictures where the graphics chip gets no more)
      if (mine && t.try === 'open') return void write({ ...t, try: 'good' });
      if (at !== 'low' || get(levelKey) !== 'low') return; // (Low by the graphics chip or by a try that is on its way, not by the watch)
      const smooth = t.smooth + 1;
      if (smooth >= SMOOTH_VISITS[Math.min(t.failed, SMOOTH_VISITS.length - 1)]) write({ ...t, smooth: 0, try: 'next' }, 'medium');
      else write({ ...t, smooth });
    },
    /** The watch: this visit is too slow for its level, the next one starts at `next` -> takes that back. (Said before, as when
     *  the graphics stopped first: it counts once.) */
    lower(next) {
      if (get(levelKey) === next) return () => false;
      if (next !== 'low') return failedAtHigh(read());
      const back = failed(read());
      counted = true;
      return () => { const done = back(); if (done) counted = false; return done; };
    },
    /** The watch: this visit is fast enough for High, and the next one starts there. (After a High that did not work: the next one
     *  after some more such visits.) -> takes that back. */
    raise() {
      const t = read();
      if (!t?.high) return write(null, 'high');
      const quick = t.quick + 1;
      if (running(t) || quick < SMOOTH_VISITS[Math.min(t.high, SMOOTH_VISITS.length - 1)]) return write({ ...t, quick });
      return write({ ...t, quick, try: 'next', top: true }, 'high');
    },
    info: () => ({ level: get(levelKey), ...read() }),
  };
}
