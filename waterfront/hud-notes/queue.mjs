// The order of the HUD's short notes (waterfront/hud-notes): one note on screen at a time, the rest wait.
// Pure: no DOM, no clock (the caller passes the time in ms).
//
// A note says what has just happened, in a few words: never how something works (issue 489; the Career pages say that).
// A note: { title, line?, kind?, tone?, glyph?, ms?, key?, priority?, moment? }
//   key       two waiting notes with the same key become one (the later text wins, `count` says how many)
//   priority  0 routine (a stop of a convoy), 1 normal (a relic, a banked chain), 2 big (a new rank, a gig paid)
//   ms        how long it stays (default by priority)
//   moment    true: only good at its moment ("Over 15 mph"). Shown like any other; but where the loops hold their notes
//             for the end of a fare (loops/quiet.mjs), it is dropped.
// While the game is busy (a race, a challenge run, a menu) nothing new is shown: notes wait, and the
// routine ones that waited too long are dropped rather than shown late.

export const NOTE_MS = Object.freeze([2600, 3400, 5200]);
/** A routine note that has waited this long (ms) is dropped: it is no longer news. */
export const STALE_MS = 20_000;
export const MAX_WAITING = 8;
/** A note that something covers before it was on the screen this long (ms) was not read: it comes again. */
export const READ_MS = 1500;

const clampPriority = (p) => Math.max(0, Math.min(2, Number.isFinite(p) ? Math.round(p) : 1));

export function createNoteQueue() {
  let waiting = [], showing = null, seq = 0;

  /** Add a note at time `t`. Returns the note as queued (with its defaults), or null when it has no title. */
  function push(note, t) {
    if (!note || typeof note.title !== 'string' || !note.title.trim()) return null;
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
    if (showing && t >= showing.until) showing = null;
    if (showing && covered && t - showing.shown < READ_MS) {
      if (!showing.moment) waiting.push(showing);
      showing = null;
    }
    waiting = waiting.filter((w) => w.priority > 0 || t - w.since < STALE_MS);
    if (!showing && !hold && !covered && waiting.length) {
      waiting.sort((a, b) => b.priority - a.priority || a.seq - b.seq);
      const next = waiting.shift();
      showing = { ...next, shown: t, until: t + next.ms };
    }
    return showing;
  }

  /** The player has done what the notes with this key say, or it is no longer so: they go, from the screen too. */
  function drop(key) {
    if (!key) return;
    waiting = waiting.filter((w) => w.key !== key);
    if (showing?.key === key) dismiss();
  }

  /** Take the note off the screen now (the player tapped it, or the HUD went away). */
  function dismiss() { showing = null; }
  const clear = () => { waiting = []; dismiss(); };
  return { push, tick, drop, dismiss, clear, size: () => waiting.length, current: () => showing };
}
