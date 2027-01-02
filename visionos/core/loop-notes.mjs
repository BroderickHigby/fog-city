// The game's short notes on the drive (waterfront/hud-notes: "New rank", "Back pay", a prize in the garage): one small
// card at a time, the rest waiting their turn, none of them shown while the game is busy. The loops speak through this
// one queue (loops/index.js hands each module `ctx.notes`), so two of them never cover each other.
//
// The queue is the game's own (hud-notes/queue.mjs createNoteQueue: priorities, waiting, the stale routine notes
// dropped, a key that merges). What is written here is hud-notes/index.js's layer without its page: its frame
// (`draw(queue.tick(ms, { hold, covered }))`), the card's words (the kind's label, KIND_LABEL) and its tone (TONES),
// and what loops/index.js adds round it: `say` (a note waits in createHeldNotes while the ten-minute loop's quiet or a
// calm fare has the screen: neither is on the headset, so a note goes straight to the queue) and `notes.dismiss()` when
// a race takes the screen. The notes' frame runs before the loops' (hud-notes/index.js asks for its animation frame
// while loops/index.js attaches, before the loops ask for theirs): a note a loop says shows on the next frame, as the
// game shows it. Its clock is the drive's (ms of sim time), where the page's is performance.now().
//
// visionos/tests/career.spec-node.mjs runs the game's own hud-notes/index.js beside this on the same drive; the
// drift guard pins the lines named here.
//
// Pure: no DOM, no clock, no Math.random.
import { createNoteQueue } from '../../waterfront/hud-notes/queue.mjs';

/** hud-notes/index.js `const TONES = Object.freeze({ gold: '#f7c774', ... })`, the card's accent by the note's tone. */
export const NOTE_TONES = Object.freeze({ gold: '#f7c774', mint: '#96f3d1', violet: '#b99bff', blue: '#62b8ff', coral: '#ff8a6b', pink: '#ff5fb4' });
/** hud-notes/index.js `const KIND_LABEL = Object.freeze({ rank: 'Career', gig: 'Gig', ... })`, the small line over the title. */
export const NOTE_LABELS = Object.freeze({ rank: 'Career', gig: 'Gig', street: 'Streets', district: 'Streets', relic: 'Relic', flow: 'Flow', challenge: 'Challenge', info: '' });
/** hud-notes/index.js draw(null): the card that goes fades out and is taken away this long after (ms): `old.classList.add('out'); setTimeout(() => old.remove(), 260);`. */
export const NOTE_OUT_MS = 260;

/**
 * The notes: note(n, ms) queues (hud-notes/index.js `note(n)`: `queue.push(n, performance.now())`); frame(ms, { hold,
 * covered }) is its layer's frame; card() is what the card shows now, or null; version moves each time another note
 * comes up or the card goes.
 */
export function createLoopNotes() {
  const queue = createNoteQueue();
  let shownSeq = -1, version = 0, shown = 0;
  let card = null, outAt = null;
  // (hud-notes/index.js draw(n): a note already up is left as it is; another takes its place; none takes the card away)
  function draw(n) {
    if (!n) {
      if (card) { card = null; version++; }
      shownSeq = -1;
      return;
    }
    if (n.seq === shownSeq) return;
    shownSeq = n.seq;
    const label = n.label ?? NOTE_LABELS[n.kind] ?? '';
    card = { seq: n.seq, kind: n.kind, label, title: n.title, line: n.line ?? '', glyph: n.glyph ?? '', tone: NOTE_TONES[n.tone] ?? NOTE_TONES.gold, count: n.count, ms: n.ms };
    shown++;
    version++;
  }
  return {
    note: (n, ms) => queue.push(n, ms),
    /** hud-notes/index.js `const frame = (ms) => { ...; draw(queue.tick(ms, { hold, covered: under })); ... }` */
    frame(ms, { hold = false, covered = false } = {}) {
      const had = card;
      draw(queue.tick(ms, { hold: Boolean(hold), covered: Boolean(covered) }));
      // (the card that went fades out: loops/hud.js arrangeCards reads it as 'going' until it is taken away)
      if (had && !card) outAt = ms;
    },
    /** loops/hud.js arrangeCards: `note = t.node.querySelector('.note:not(.out)') ? 'up' : t.node.querySelector('.note') ? 'going' : null;` */
    state: (ms) => (card ? 'up' : outAt !== null && ms - outAt < NOTE_OUT_MS ? 'going' : null),
    card: () => card,
    version: () => version,
    drop: (key) => queue.drop(key),
    dismiss: () => queue.dismiss(),
    clear: () => queue.clear(),
    /** hud-notes/index.js api.info(), and how many notes have come up. */
    info: () => ({ showing: queue.current() ? { title: queue.current().title, line: queue.current().line, kind: queue.current().kind, count: queue.current().count } : null, waiting: queue.size(), shown }),
  };
}
