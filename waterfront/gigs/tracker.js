// The gig tracker on the driving HUD (waterfront/gigs): one row under the place name, a title and a count, for
// one of the three open gigs: the one that moved last, else the one nearest to done (templates.mjs leadOf; owner,
// 2026-12-24: "way too much text"). It lights up for a moment when it moves; a finished one shows its pay until
// the next gig takes its place. A click (or Tab and Enter) opens the Gigs page of the Career panel, with all
// three. On a phone nothing is shown all the time: the row comes for a few seconds when a gig is new, gets its
// first step, passes half way or is done.
//
// Cheap by design: the frame compares one number (the rules' version) and writes to the page only what
// changed; the lights are compositor animations made once; nothing here measures the page.
import { addStyle, el, money, TONES } from '../loops/ui.js';
import { SIZES, SIZE_NAME, leadOf, progressText, share, titleOf } from './templates.mjs';

/** A phone's one line stays this long (sim ticks, 3.5 s). */
export const LINE_TICKS = 210;
/** The game's two phone layouts (waterfront/style.css, loops/hud.js). */
export const PHONE = '(pointer:coarse) and (max-height:480px) and (orientation:landscape), (pointer:coarse) and (max-width:460px) and (orientation:portrait)';
export const SIZE_TONE = Object.freeze({ S: TONES.blue, M: TONES.gold, L: TONES.violet });

const CSS = `
#gigs-tracker{appearance:none;display:block;width:fit-content;max-width:100%;margin:0;padding:3px 0;border:0;border-radius:10px;background:rgba(15,26,29,.8);color:#f8f1df;font:500 13px/1.25 system-ui,-apple-system,"Segoe UI",sans-serif;text-align:left;pointer-events:none;cursor:default;box-shadow:0 4px 18px rgba(0,0,0,.22);-webkit-tap-highlight-color:transparent}
#gigs-tracker.can{pointer-events:auto;cursor:pointer}
#gigs-tracker.can:hover,#gigs-tracker.can:focus-visible{background:rgba(15,26,29,.88)}
#gigs-tracker:focus{outline:none}
#gigs-tracker:focus-visible{outline:2px solid #f7c774;outline-offset:2px}
#gigs-tracker .gt-line{--t:var(--size);position:relative;display:none;align-items:baseline;gap:8px;padding:3px 11px 4px 12px;overflow:hidden}
#gigs-tracker .gt-line.lead{display:flex}
#gigs-tracker .gt-line::before{content:"";position:absolute;left:0;top:4px;bottom:5px;width:3px;border-radius:0 2px 2px 0;background:var(--t)}
#gigs-tracker .gt-line[hidden]{display:none}
#gigs-tracker .gt-glow{position:absolute;inset:0;background:var(--t);opacity:0;pointer-events:none}
#gigs-tracker .gt-name,#gigs-tracker .gt-tag{position:relative;flex:none;font-style:normal;font-size:10.5px;font-weight:700;letter-spacing:.13em;text-transform:uppercase;color:var(--t)}
#gigs-tracker .gt-tag{display:none}
#gigs-tracker .gt-title{position:relative;flex:1;min-width:0;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;font-weight:600;text-shadow:0 1px 2px rgba(0,0,0,.5)}
#gigs-tracker .gt-count{position:relative;flex:none;color:#d9e0dc;font-weight:600;font-variant-numeric:tabular-nums}
#gigs-tracker .gt-bar{position:absolute;left:12px;right:11px;bottom:1px;height:2px;border-radius:1px;background:rgba(255,255,255,.14);overflow:hidden}
#gigs-tracker .gt-bar>i{display:block;height:100%;background:var(--t);transform-origin:0 50%;transform:scaleX(0);transition:transform .35s ease-out}
#gigs-tracker .gt-line.single .gt-bar{display:none}
#gigs-tracker .gt-line.done{--t:${TONES.mint}}
#gigs-tracker .gt-line.done .gt-count{color:${TONES.mint};font-weight:800}
#gigs-tracker .gt-line.done .gt-title::before{content:"\\2713\\00a0";color:${TONES.mint};font-weight:800}
@media (prefers-reduced-motion:reduce){#gigs-tracker .gt-bar>i{transition:none}}
/* A short window: the game's Playground button and its "Next" line stand above the map from the bottom, so the
   line keeps to one row (a long title ends in an ellipsis; the Gigs page has it whole). */
@media (pointer:fine) and (max-height:600px){#gigs-tracker .gt-title{-webkit-line-clamp:1}}
/* Phones: nothing all the time. The line comes for a moment, with a word that says why it came. */
@media ${PHONE}{
  #gigs-tracker{display:none;width:100%;padding:2px 0;background:rgba(15,26,29,.86)}
  #gigs-tracker.one{display:block}
  #gigs-tracker .gt-name,#gigs-tracker .gt-line,#gigs-tracker .gt-line.lead{display:none}
  #gigs-tracker .gt-line.on{display:flex;flex-wrap:wrap;row-gap:0;padding-block:3px}
  #gigs-tracker .gt-tag{display:block;flex-basis:100%;line-height:1.1;letter-spacing:.1em}
  #gigs-tracker .gt-title{-webkit-line-clamp:3}
  #gigs-tracker .gt-line.done .gt-title::before{content:none}
}
`;

const GLOW = [{ opacity: 0.55 }, { opacity: 0 }];
const POP = [{ transform: 'scale(1.3)' }, { transform: 'scale(1)' }];
const RISE = [{ transform: 'translateY(7px)', opacity: 0 }, { transform: 'none', opacity: 1 }];

/**
 * Build the tracker. `gigs`: the rules (rules.mjs createGigs); `open()`: open the Gigs page, true when it did.
 * Returns { node, frame(ticks, showing), dealt(sizes), setClickable(on), info() }.
 */
export function createTracker({ gigs, open = () => false, media = globalThis.matchMedia?.(PHONE) ?? null } = {}) {
  addStyle('gigs-tracker-css', CSS);
  const still = Boolean(globalThis.matchMedia?.('(prefers-reduced-motion:reduce)').matches);
  // (an animation made once and kept idle: a light costs no new object while driving)
  const idle = (node, frames, options) => {
    if (!node.animate) return null;
    try { const a = node.animate(frames, options); a.cancel(); return a; } catch { return null; }
  };
  const play = (a) => { if (a) { a.cancel(); a.play(); } };

  const rows = SIZES.map((size) => {
    const glow = el('i', { class: 'gt-glow' }), tag = el('em', { class: 'gt-tag' }), title = el('span', { class: 'gt-title' }), count = el('b', { class: 'gt-count' }), fill = el('i');
    const line = el('span', { class: 'gt-line', hidden: true, style: { '--size': SIZE_TONE[size] }, data: { size } }, glow, el('em', { class: 'gt-name', text: 'Gig' }), tag, title, count, el('span', { class: 'gt-bar' }, fill));
    return {
      size, line, tag, title, count, fill,
      glow: idle(glow, GLOW, { duration: 900, easing: 'ease-out' }),
      pop: still ? null : idle(count, POP, { duration: 380, easing: 'cubic-bezier(.2,.9,.3,1.5)' }),
      rise: still ? null : idle(title, RISE, { duration: 320, easing: 'ease-out' }),
      // (what the page shows now: a write happens only when one of these changes)
      n: 0, have: 0, done: false, text: '', counted: '', scale: -1, shown: false, word: '', fresh: false,
    };
  });
  const node = el('button', { id: 'gigs-tracker', type: 'button', tabIndex: -1, attrs: { 'aria-label': 'Gigs' } }, rows.map((r) => r.line));
  node.addEventListener('click', () => {
    // (the keys stay with the car: a click must not leave the focus on the HUD)
    node.blur();
    if (clickable) open();
  });

  let clickable = false, phone = Boolean(media?.matches), drawn = -1;
  // (a computer's one line: the row shown, and the row that moved last)
  let lead = -1, moved = -1;
  // (a phone's one line: the row shown, the ticks it has left, and the rows waiting their turn)
  let one = -1, left = 0;
  const waiting = [];
  const onMedia = () => { phone = Boolean(media.matches); setClickable(clickable); clearOne(); };
  try { media?.addEventListener?.('change', onMedia); } catch { /* an old browser: the layout of the load stays */ }

  function setClickable(on) {
    clickable = Boolean(on);
    const can = clickable && !phone;
    node.classList.toggle('can', can);
    node.tabIndex = can ? 0 : -1;
    node.setAttribute('aria-label', can ? 'Gigs: open the list' : 'Gigs');
    node.title = can ? 'All three gigs' : '';
  }

  function word(r, text) { if (r.word !== text) { r.word = text; r.tag.textContent = text; } }
  function showOne(i) {
    if (one >= 0) rows[one].line.classList.remove('on');
    one = i; left = LINE_TICKS;
    rows[i].line.classList.add('on');
    node.classList.add('one');
    node.classList.toggle('paid', rows[i].done);
  }
  function clearOne() {
    if (one >= 0) rows[one].line.classList.remove('on');
    one = -1; left = 0; waiting.length = 0;
    node.classList.remove('one', 'paid');
  }
  /** A row has news for a phone: now when nothing is shown, at once when it is done, else after the line that is up. */
  function cue(i, urgent) {
    if (!phone) return;
    if (one === i) { left = LINE_TICKS; node.classList.toggle('paid', rows[i].done); return; }
    if (one < 0 || urgent) { const at = waiting.indexOf(i); if (at >= 0) waiting.splice(at, 1); showOne(i); return; }
    if (!waiting.includes(i)) waiting.push(i);
  }

  function draw() {
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i], g = gigs.slot(r.size);
      if (!g) {
        if (r.shown) { r.shown = false; r.line.hidden = true; r.n = 0; }
        continue;
      }
      if (!r.shown) { r.shown = true; r.line.hidden = false; }
      // (first: a new gig in the place of a paid one must not come up as paid)
      if (g.done !== r.done) { r.done = g.done; r.line.classList.toggle('done', g.done); }
      const isNew = g.n !== r.n;
      if (isNew) {
        if (moved === i) moved = -1;
        const text = titleOf(g);
        if (text !== r.text) { r.text = text; r.title.textContent = text; }
        r.line.classList.toggle('single', g.need <= 1);
        if (r.fresh) { r.fresh = false; word(r, 'New gig'); play(r.glow); play(r.rise); cue(i, false); } else word(r, 'Gig');
      }
      const before = isNew ? 0 : r.have;
      const counted = g.done ? '+' + money(g.cents) : progressText(g);
      if (counted !== r.counted) { r.counted = counted; r.count.textContent = counted; }
      const scale = g.done ? 1 : share(g);
      if (scale !== r.scale) { r.scale = scale; r.fill.style.transform = 'scaleX(' + scale.toFixed(3) + ')'; }
      if (!isNew && g.have !== before) {
        moved = i;
        play(r.glow); play(r.pop);
        // (a phone hears of the first step, of half way, and of the end)
        const half = g.need / 2;
        if (g.done) { word(r, 'Gig done'); cue(i, true); }
        else if (before === 0 || (before < half && g.have >= half)) { word(r, 'Gig'); cue(i, false); }
      }
      r.n = g.n; r.have = g.have;
    }
    const next = leadOf(rows.map((r) => gigs.slot(r.size)), moved);
    if (next !== lead) { rows[lead]?.line.classList.remove('lead'); rows[next]?.line.classList.add('lead'); lead = next; }
  }

  return {
    node,
    /** Once a drawn frame. `ticks`: sim ticks since the last; `showing`: the HUD column is on screen. */
    frame(ticks, showing) {
      const v = gigs.version();
      if (v !== drawn) { drawn = v; draw(); }
      if (one >= 0 && showing && ticks > 0) {
        left -= ticks;
        if (left <= 0) { if (waiting.length) showOne(waiting.shift()); else clearOne(); }
      }
    },
    /** These slots were just dealt a gig: their lines come in with a light (and are news for a phone). */
    dealt(sizes) { for (const r of rows) if (sizes.includes(r.size)) r.fresh = true; },
    setClickable,
    info: () => ({
      clickable: clickable && !phone, phone, lead: lead >= 0 ? rows[lead].size : null, one: one >= 0 ? rows[one].size : null, waiting: waiting.map((i) => rows[i].size),
      lines: rows.filter((r) => r.shown).map((r) => ({ size: r.size, name: SIZE_NAME[r.size], title: r.text, count: r.counted, done: r.done, word: r.word })),
    }),
  };
}
