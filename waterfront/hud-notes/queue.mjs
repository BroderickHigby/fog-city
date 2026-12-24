// The order of the HUD's short notes (waterfront/hud-notes): one note on screen at a time, the rest wait.
// Pure: no DOM, no clock (the caller passes the time in ms).
//
// A note: { title, line?, kind?, tone?, glyph?, ms?, key?, priority?, intro?, moment? }
//   key       two waiting notes with the same key become one (the later text wins, `count` says how many)
//   priority  0 routine (a stop of a convoy), 1 normal (a relic, a banked chain), 2 big (a new rank, a gig paid)
//   ms        how long it stays (default by priority)
//   intro     true: a first-time explainer ("Gigs pay cash"). They come one at a time, minutes apart, and in a calm
//             moment, never right behind another note (owner, 2026-12-24: "way too much text"): push() refuses one that
//             comes too soon, and its module asks again later (introReady).
//   moment    true: only good at its moment ("Over 15 mph"). Shown like any other; but where the loops hold their notes
//             for the end of a fare (loops/quiet.mjs), it is dropped.
// While the game is busy (a race, a challenge run, a menu) nothing new is shown: notes wait, and the
// routine ones that waited too long are dropped rather than shown late.

export const NOTE_MS = Object.freeze([2600, 3400, 5200]);
/** A routine note that has waited this long (ms) is dropped: it is no longer news. */
export const STALE_MS = 20_000;
export const MAX_WAITING = 8;
/** A first-time explainer comes at least this long (ms) after the one before it... */
export const INTRO_GAP_MS = 150_000;
/** ...and this long after any other note has left the screen. */
export const INTRO_CALM_MS = 8000;
/** A note that something covers before it was on the screen this long (ms) was not read: it comes again. */
export const READ_MS = 1500;

const clampPriority = (p) => Math.max(0, Math.min(2, Number.isFinite(p) ? Math.round(p) : 1));

export function createNoteQueue() {
  let waiting = [], showing = null, seq = 0, now = 0, lastIntro = -Infinity, calmFrom = -Infinity;

  /** May a first-time explainer go out at time `t`? Nothing on screen, nothing waiting, a calm moment since the last note,
   *  and the last explainer minutes ago. */
  const introReady = (t) => !showing && !waiting.length && t - calmFrom >= INTRO_CALM_MS && t - lastIntro >= INTRO_GAP_MS;

  /** Add a note at time `t`. Returns the note as queued (with its defaults), or null when it has no title or is an
   *  explainer that comes too soon. */
  function push(note, t) {
    if (!note || typeof note.title !== 'string' || !note.title.trim()) return null;
    if (note.intro) { if (!introReady(t)) return null; lastIntro = t; }
    const priority = clampPriority(note.priority ?? 1);
    const n = { kind: 'info', tone: 'gold', line: '', glyph: '', ...note, priority, ms: Math.max(800, note.ms ?? NOTE_MS[priority]), since: t, count: 1, seq: seq++ };
    if (n.key) {
      const same = waiting.findIndex((w) => w.key === n.key);
      if (same >= 0) {
        n.count = waiting[same].count + 1; n.since = waiting[same].since; n.seq = waiting[same].seq;
        waiting[same] = n;
        return n;
      }
    }
    waiting.push(n);
    // (too many waiting: the oldest of the lowest priority goes)
    while (waiting.length > MAX_WAITING) {
      const low = Math.min(...waiting.map((w) => w.priority));
      waiting.splice(waiting.findIndex((w) => w.priority === low), 1);
    }
    return n;
  }

  /**
   * The note to show at time `t`: the one on screen until its time is up, then the next by priority and age.
   * `hold` (the game is busy): the note on screen stays its time, nothing new starts.
   * `covered`: a card or a caption stands in the note's place. A note that was not read yet waits for its turn again (one
   * that was only good at its moment does not).
   */
  function tick(t, { hold = false, covered = false } = {}) {
    now = t;
    if (showing && t >= showing.until) { showing = null; calmFrom = t; }
    if (showing && covered && t - showing.shown < READ_MS) {
      if (!showing.moment) waiting.push(showing);
      showing = null; calmFrom = t;
    }
    waiting = waiting.filter((w) => w.priority > 0 || t - w.since < STALE_MS);
    if (!showing && !hold && !covered && waiting.length) {
      waiting.sort((a, b) => b.priority - a.priority || a.seq - b.seq);
      const next = waiting.shift();
      showing = { ...next, shown: t, until: t + next.ms };
    }
    return showing;
  }

  /** Take the note off the screen now (the player tapped it, or the HUD went away). */
  function dismiss() { if (showing) calmFrom = now; showing = null; }
  const clear = () => { waiting = []; dismiss(); };
  return { push, tick, introReady, dismiss, clear, size: () => waiting.length, current: () => showing };
}
