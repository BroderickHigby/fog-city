// The game's own career (waterfront/career/index.js attachCareer) and its HUD notes (hud-notes/index.js) in Node, for the
// tests to run beside the drive core's career-session.mjs and loop-notes.mjs: the same modules under the same glue, on a
// page small enough to read back what the rank chip and the note card show (tools/game-page.mjs).
//
// The notes' layer is the game's one per page and per process (hud-notes/index.js starts it once): it lives on one page
// here for every career made, its queue cleared for each. The page's clock is the drive's (`host.now()`, ms), set before
// each of the game's frames and each fact the bus hands it.
import { attachCareer } from '../../waterfront/career/index.js';
import { attachNotes, notes } from '../../waterfront/hud-notes/index.js';
import { createPage, under } from './game-page.mjs';

let page = null, layer = null;
// (the notes' `covered()` of the career made last: attachNotes keeps the first one it was handed, so it asks through here)
let coveredNow = () => false;

/** What the page's note card shows (hud-notes/index.js draw: the card that is not on its way out), or null. */
function cardOf() {
  const card = [...(layer?.children ?? [])].reverse().find((n) => !n.classList.contains('out')) ?? null;
  if (!card) return null;
  const [glyph, text] = card.children;
  const small = text.children.find((n) => n.tagName === 'SMALL'), b = text.children.find((n) => n.tagName === 'B'), span = text.children.find((n) => n.tagName === 'SPAN');
  return { kind: card.dataset.kind, label: small?.textContent ?? '', title: b?.textContent ?? '', line: span?.textContent ?? '', glyph: glyph.textContent, tone: card.style['--t'] };
}

/**
 * The game's career, made as loops/index.js attaches it. `host`: { storage, meter ({ adjust, read }), on(fn, types) (the
 * drive's bus), door (the garage's progress door, fogCityProgress), challenges() ([{ id, name }], __fogPlayground.list()),
 * roads, busy() (the notes' busy: loops/index.js's facts as the drive has them), covered() (the notes' covered: hud.notesCovered,
 * false when not given), now() (ms) }. Returns { career (its API),
 * chip() (what the chip shows: its number, bar and gain, and chip.info()), note() (the card and notes.info()), emitted (its
 * `rank` events), frame(f) (its frame), notesFrame(ms) (the notes' layer's animation frame) }.
 */
export function gameCareer(host) {
  page ??= createPage();
  page.define('fogCityProgress', host.door ?? undefined);
  page.define('__fogPlayground', { list: () => host.challenges?.() ?? [] });
  const emitted = [];
  let chip = null;
  page.now = host.now();
  const career = page.run(() => {
    // (loops/index.js: `attachNotes({ busy: () => state.hold || ..., covered: hud.notesCovered, place: ... })`, then the modules)
    coveredNow = host.covered ?? (() => false);
    attachNotes({ busy: host.busy, covered: () => coveredNow(), place: (node) => { layer = node; } });
    notes.clear();
    const ctx = {
      storage: host.storage ?? null, meter: host.meter ?? null, roads: host.roads,
      // (loops/index.js `notes: { note: say, drop: notes.drop }`: `say` is note() outside the quiet and the calm)
      notes: { note: (n) => notes.note(n), drop: notes.drop },
      emit: (type, detail) => { emitted.push({ ...detail, type }); },
      on: (fn, types) => host.on((e) => { page.now = host.now(); page.run(() => fn(e)); }, types),
      hud: { slot: (side, node) => { chip = node; } },
      get: () => ({ menuOpen: false }),
    };
    return attachCareer(ctx, { pages: () => [] });
  });
  // (chip.js: button > [star, b (the rank), i.bar > i (the fill, --p), glow, gain])
  const num = () => chip.children[1], fill = () => chip.children[2].children[0], gain = () => chip.children[4];
  return {
    career,
    emitted,
    chip: () => { page.now = host.now(); return page.run(() => ({ text: num().textContent, p: Number(fill().style['--p'] ?? 0), gainText: gain().textContent, aria: chip.attributes['aria-label'] ?? '', ...career.info().chip })); },
    info: () => { page.now = host.now(); return page.run(() => career.info()); },
    note: () => ({ card: cardOf(), ...notes.info() }),
    frame(f) { page.now = host.now(); page.run(() => career.frame(f)); },
    notesFrame(ms) { page.frame(ms); },
    elements: () => [...under(page.document.body)].length,
  };
}
