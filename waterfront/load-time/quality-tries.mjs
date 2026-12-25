// The way back up from Low (2026-12-25). The frame-rate watch (air-perf/governor.js) starts the next visit one level lower when
// a drive stays slow. One slow drive must not keep a computer at Low for ever: after smooth visits at Low, Medium gets a try.
// A try that is slow again sends the computer back to Low, and so does one without a normal end: Medium needs more memory, and
// a page that the browser or the system stopped must not come back at the same level. The next try then comes later each time.
//
// localStorage fogcity.quality.auto.tries = { failed, smooth, try }
//   failed   tries in a row that did not work
//   smooth   smooth visits at Low since then
//   try      'next': the next visit is one; 'open': this visit is one; 'good': it is one, and it runs smoothly
// Pure but for the storage passed in. quality.js begins and ends a visit, the watch reports what it saw.

export const TRIES_KEY = 'fogcity.quality.auto.tries';
/** Smooth visits at Low before Medium gets its next try, after 0, 1, 2, ... tries that did not work. */
export const SMOOTH_VISITS = Object.freeze([1, 3, 6, 12, 24]);

const count = (n) => (Number.isInteger(n) && n > 0 ? n : 0);

/** @param {{ getItem: (key: string) => string | null, setItem: (key: string, value: string) => void }} storage */
export function createTries(storage, levelKey) {
  const read = () => {
    let t = null;
    try { t = JSON.parse(storage.getItem(TRIES_KEY) ?? 'null'); } catch { /* storage refused, or not ours */ }
    return t && typeof t === 'object' ? { failed: count(t.failed), smooth: count(t.smooth), try: ['next', 'open', 'good'].includes(t.try) ? t.try : null } : null;
  };
  const level = () => { try { return storage.getItem(levelKey); } catch { return null; } };
  const write = (t, next = null) => {
    try {
      storage.setItem(TRIES_KEY, JSON.stringify({ failed: t.failed, smooth: t.smooth, ...(t.try ? { try: t.try } : {}) }));
      if (next) storage.setItem(levelKey, next);
    } catch { /* storage refused: every visit begins at the level of its graphics chip */ }
  };
  const failed = (t) => write({ failed: (t?.failed ?? 0) + 1, smooth: 0, try: null }, 'low');
  return {
    /** A page starts, and nobody chose its quality. Before the level is read. */
    begin() {
      const t = read();
      // (a Low from before this rule may come from one slow first drive: it gets its try at once)
      if (t === null) { if (level() === 'low') write({ failed: 0, smooth: 0, try: 'open' }, 'medium'); }
      else if (t.try === 'next') write({ ...t, try: 'open' });
      else this.stopped(); // (the try before had no normal end)
    },
    /** A try whose page, or whose graphics, did not come to a normal end. */
    stopped() {
      const t = read();
      if (t?.try === 'open' || t?.try === 'good') failed(t);
    },
    /** The page is left the ordinary way. A try that was too short to tell is made again. */
    end() {
      const t = read();
      if (t?.try === 'open') write({ ...t, try: 'next' });
      else if (t?.try === 'good') write({ failed: 0, smooth: 0, try: null });
    },
    /** The watch: this visit runs smoothly, at Low or above it. Once in a visit. */
    smooth(at) {
      const t = read() ?? { failed: 0, smooth: 0, try: null };
      if (at !== 'low') { if (t.try === 'open') write({ ...t, try: 'good' }); return; }
      if (level() !== 'low') return; // (Low by the graphics chip or by a try that is on its way, not by the watch)
      const smooth = t.smooth + 1;
      if (smooth >= SMOOTH_VISITS[Math.min(t.failed, SMOOTH_VISITS.length - 1)]) write({ failed: t.failed, smooth: 0, try: 'next' }, 'medium');
      else write({ ...t, smooth });
    },
    /** The watch: this visit stays too slow for its level, the next one starts at `next`. */
    lower(next) {
      if (next === 'low') failed(read());
      else { try { storage.setItem(levelKey, next); } catch { /* storage refused */ } }
    },
    info: () => ({ level: level(), ...read() }),
  };
}
