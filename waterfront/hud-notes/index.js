// The HUD's short notes: one small card at a time on the left of the screen ("New rank", "Relic found",
// "Gig paid"). The loops (waterfront/career, gigs, flow, streets-driven, relics) all speak through
// this one queue, so two of them never cover each other and none of them covers the road for long.
//
//   import { note } from '../hud-notes/index.js';
//   note({ title: 'Relic found', line: 'Kibblr dial-up modem · 7 of 50', kind: 'relic', tone: 'violet', glyph: 'R', priority: 1 });
//
// A note sent before the layer exists waits in the queue. While the game is busy (a race on the grid or
// running, a Playground run, a menu, the start screen) nothing new is shown (queue.mjs). The card is
// text only: it takes no clicks and never holds the keyboard.
import { createNoteQueue } from './queue.mjs';

const TONES = Object.freeze({ gold: '#f7c774', mint: '#96f3d1', violet: '#b99bff', blue: '#62b8ff', coral: '#ff8a6b', pink: '#ff5fb4' });
const CSS = `
#hud-notes{position:fixed;left:16px;top:176px;z-index:31;pointer-events:none;width:min(300px,calc(100vw - 32px));font:500 14px/1.3 system-ui,-apple-system,"Segoe UI",sans-serif;color:#f8f1df}
#hud-notes .note{display:flex;gap:10px;align-items:center;background:rgba(15,26,29,.9);border-left:4px solid var(--t,#f7c774);border-radius:12px;padding:9px 13px 10px 11px;box-shadow:0 6px 24px rgba(0,0,0,.35);animation:hud-note-in .28s ease-out}
#hud-notes .note.out{opacity:0;transform:translateX(-10px);transition:opacity .25s,transform .25s}
#hud-notes .glyph{flex:none;width:28px;height:28px;border-radius:50%;background:var(--t,#f7c774);color:#16272b;font:800 13px/28px system-ui;text-align:center}
#hud-notes .glyph:empty{display:none}
#hud-notes small{display:block;color:var(--t,#f7c774);text-transform:uppercase;letter-spacing:.12em;font-size:10.5px;font-weight:700}
#hud-notes b{display:block;font:700 16px/1.2 system-ui}
#hud-notes span{display:block;color:#d9e0dc;font-size:13px}
@keyframes hud-note-in{from{opacity:0;transform:translateX(-14px)}to{opacity:1;transform:none}}
@media (prefers-reduced-motion:reduce){#hud-notes .note{animation:none}}
/* Phones: under the place name and the shift total on the left, narrow, clear of the steering thumb. Held sideways the
   note stands in the strip above the game's own lines (the fare step, Bay FM; loops/hud.js): the label and the title (two
   small lines when it is long), no glyph, so it is never taller than the strip. */
@media (pointer:coarse) and (max-height:480px) and (orientation:landscape){#hud-notes{top:96px;left:max(16px,env(safe-area-inset-left));width:230px}#hud-notes span,#hud-notes .glyph{display:none}#hud-notes .note{padding:5px 11px 6px 10px}#hud-notes .note>div{min-width:0}#hud-notes small{font-size:9.5px;line-height:12px;letter-spacing:.08em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}#hud-notes b{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;font-size:13.5px;line-height:1.15}}
@media (pointer:coarse) and (max-width:460px) and (orientation:portrait){#hud-notes{top:calc(var(--pad-top,10px) + 122px);left:var(--pad-left,12px);width:min(250px,calc(100vw - 24px))}}
`;
const KIND_LABEL = Object.freeze({ rank: 'Career', gig: 'Gig', street: 'Streets', district: 'Streets', relic: 'Relic', flow: 'Flow', challenge: 'Challenge', info: '' });

const queue = createNoteQueue();
let layer = null, card = null, shownSeq = -1, busy = () => false, started = false;

/** Queue a note (see queue.mjs for the fields). Safe to call before the layer exists and outside a page. */
export function note(n) {
  return queue.push(n, typeof performance !== 'undefined' ? performance.now() : 0);
}

/** May a first-time explainer (a note with `intro: true`) go out now? Not while the game is busy, only in a calm moment,
 *  and not within minutes of the last one (queue.mjs introReady). */
export function mayIntroduce() {
  let held = true;
  try { held = Boolean(busy()); } catch { held = true; }
  return !held && queue.introReady(performance.now());
}

function draw(n) {
  if (!n) {
    if (card) { const old = card; card = null; old.classList.add('out'); setTimeout(() => old.remove(), 260); }
    shownSeq = -1;
    return;
  }
  if (n.seq === shownSeq) return;
  shownSeq = n.seq;
  card?.remove();
  card = document.createElement('div');
  card.className = 'note';
  card.dataset.kind = n.kind;
  card.style.setProperty('--t', TONES[n.tone] ?? TONES.gold);
  const glyph = document.createElement('i'); glyph.className = 'glyph'; glyph.textContent = n.glyph ?? '';
  const text = document.createElement('div');
  const label = n.label ?? KIND_LABEL[n.kind] ?? '';
  if (label) text.append(Object.assign(document.createElement('small'), { textContent: label }));
  text.append(Object.assign(document.createElement('b'), { textContent: n.title }));
  if (n.line) text.append(Object.assign(document.createElement('span'), { textContent: n.line }));
  card.append(glyph, text);
  layer.append(card);
}

/**
 * Start the layer (once). `busy()` true holds new notes back (waterfront/loops gives it: a race, a run, a menu);
 * `covered()` true while something stands in the notes' place (a note not read yet comes again).
 * `place(layer)` puts the layer somewhere else than at the end of `host` (the loops' HUD column: loops/hud.js).
 * Returns { info() } for tests and pictures.
 */
export function attachNotes({ busy: isBusy = () => false, covered = () => false, host = document.body, place = null } = {}) {
  busy = isBusy;
  if (!started) {
    started = true;
    const style = document.createElement('style'); style.id = 'hud-notes-css'; style.textContent = CSS;
    document.head.append(style);
    layer = document.createElement('div'); layer.id = 'hud-notes'; layer.setAttribute('role', 'status'); layer.setAttribute('aria-live', 'polite');
    if (place) place(layer); else host.append(layer);
    const frame = (ms) => {
      let hold = true, under = false;
      try { hold = Boolean(busy()); under = Boolean(covered()); } catch { hold = true; }
      draw(queue.tick(ms, { hold, covered: under }));
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }
  return api;
}

const api = Object.freeze({
  note,
  info: () => ({ showing: queue.current() ? { title: queue.current().title, line: queue.current().line, kind: queue.current().kind, count: queue.current().count } : null, waiting: queue.size() }),
  dismiss: () => queue.dismiss(),
  clear: () => queue.clear(),
});
export const notes = api;
