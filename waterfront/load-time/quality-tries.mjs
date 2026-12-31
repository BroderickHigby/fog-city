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
// localStorage fogcity.quality.auto.tries = { failed, smooth, try, light }
//   failed   tries in a row that did not work
//   smooth   smooth visits at Low since then
//   try      'next': the next visit is one; 'open': this visit is one; 'good': it is one, and it runs smoothly
//   light    true: the graphics stopped, and no try has been good since
// Pure but for the storage passed in. quality.js begins and ends a visit, the watch reports what it saw.

export const TRIES_KEY = 'fogcity.quality.auto.tries';
/** Smooth visits at Low before Medium gets its next try, after 0, 1, 2, ... tries that did not work. */
export const SMOOTH_VISITS = Object.freeze([1, 3, 6, 12, 24]);

const count = (n) => (Number.isInteger(n) && n > 0 ? n : 0);
const text = (t) => JSON.stringify({ failed: t.failed, smooth: t.smooth, ...(t.try ? { try: t.try } : {}), ...(t.light ? { light: true } : {}) });

/** @param {{ getItem: (key: string) => string | null, setItem: (key: string, value: string) => void, removeItem: (key: string) => void }} storage */
export function createTries(storage, levelKey) {
  // (storage refused: every visit begins at the level of its graphics chip)
  const get = (key) => { try { return storage.getItem(key); } catch { return null; } };
  const put = (key, value) => { try { if (value === null) storage.removeItem(key); else storage.setItem(key, value); } catch { /* refused */ } };
  const read = () => {
    let t = null;
    try { t = JSON.parse(get(TRIES_KEY) ?? 'null'); } catch { /* not ours */ }
    return t && typeof t === 'object' ? { failed: count(t.failed), smooth: count(t.smooth), try: ['next', 'open', 'good'].includes(t.try) ? t.try : null, ...(t.light === true && { light: true }) } : null;
  };
  /** Writes the tries and the level (undefined: left alone) -> puts back what was there; false when another page has written since. */
  function write(tries, level) {
    const keys = [...(tries ? [TRIES_KEY] : []), ...(level ? [levelKey] : [])], before = keys.map(get);
    if (tries) put(TRIES_KEY, text(tries));
    if (level) put(levelKey, level);
    const after = keys.map(get);
    return () => keys.every((key, i) => get(key) === after[i]) && keys.every((key, i) => { put(key, before[i]); return true; });
  }
  const failed = (t, light = t?.light) => write({ failed: (t?.failed ?? 0) + 1, smooth: 0, try: null, light }, 'low');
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
      else if (running(t)) failed(t); // (the try before had no normal end)
      counted = light();
    },
    /** The level that begin() will leave. (The first page works ahead for it, before anybody has asked for the game.) */
    next() { const t = read(), level = get(levelKey); return running(t) ? 'low' : t === null && level === 'low' ? 'medium' : level; },
    trying: () => mine,
    light,
    /** The graphics of the page stopped while somebody saw it. ended: the game cannot go on. */
    stopped(ended = false) {
      const t = read();
      if (!ended && !(mine && running(t))) return;
      // (one that was too slow first is lighter from now on too; a lighter one that lost them again was not a smooth one)
      if (counted || light()) write({ failed: 0, ...t, smooth: 0, try: null, light: true }, 'low');
      else failed(t, ended || t.light);
      counted = true;
    },
    /** The page is left the ordinary way, or nobody sees it any more. A try that was too short to tell is made again. */
    end() {
      const t = read();
      if (mine && running(t)) seenAgain = write(t.try === 'open' ? { ...t, try: 'next' } : { failed: 0, smooth: 0, try: null });
    },
    /** The page is seen again: its try goes on. */
    again() { mine = seenAgain?.() ?? mine; seenAgain = null; },
    /** The watch: this visit runs smoothly, at Low or above it. Once in a visit. */
    smooth(at) {
      const t = read() ?? { failed: 0, smooth: 0, try: null };
      // (a try is at Medium, or at Low with whole pictures where the graphics chip gets no more)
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
      if (next !== 'low') return write(null, next);
      const back = failed(read());
      counted = true;
      return () => { const done = back(); if (done) counted = false; return done; };
    },
    /** The watch: this visit is fast enough for High, and the next one starts there -> takes that back. */
    raise: () => write(null, 'high'),
    info: () => ({ level: get(levelKey), ...read() }),
  };
}
