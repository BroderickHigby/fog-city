// The regular's card on the driving HUD (left column, order 11: over the rider's request, since a regular's rider
// asks for nothing else): while a regular is on the way to the cab, aboard, and saying goodbye at the drop-off.
// The badge (the regular's shape in their tone with a glyph on it: no face), the name and the line now; while
// the choice is up, the question, the two answers (buttons, and the keys 1 and 2) and the time left as a thin bar.
// A desktop: two rows. A short window and a phone held sideways: one row, and the answers alone (the question came
// just before, rules.mjs). A phone held upright: two rows. On a touch screen the buttons are 44 px.
// Cheap: show() writes the words only when the ride's rev changes, and the time bar in 1% steps.
import { addStyle, el, TONES } from '../loops/ui.js';

/** The game's phone layouts (waterfront/style.css, loops/hud.js) and a short desktop window. */
export const PHONE_LAND = '(pointer:coarse) and (max-height:480px) and (orientation:landscape)';
export const PHONE_PORT = '(pointer:coarse) and (max-width:460px) and (orientation:portrait)';
export const SHORT = '(pointer:fine) and (max-height:560px)';
/** Where a line is cut short (rules.mjs TUNE.narrow): the phones and a short window. */
export const NARROW = PHONE_LAND + ', ' + PHONE_PORT + ', ' + SHORT;

/** The badge shapes (cast.mjs shape), shared with the Career page. */
export const BADGE_CSS = `
.rg-badge{flex:none;position:relative;box-sizing:border-box;width:22px;height:22px;display:grid;place-items:center;background:var(--t,#f7c774);color:#16272b;font:800 12px/1 system-ui,-apple-system,"Segoe UI",sans-serif;font-style:normal;user-select:none}
.rg-badge[data-shape=hex]{clip-path:polygon(25% 3%,75% 3%,100% 50%,75% 97%,25% 97%,0 50%)}
.rg-badge[data-shape=chip]{border-radius:6px}
.rg-badge[data-shape=circle]{border-radius:50%}
.rg-badge[data-shape=diamond]{clip-path:polygon(50% 0,100% 50%,50% 100%,0 50%)}
.rg-badge[data-shape=shield]{clip-path:polygon(0 0,100% 0,100% 58%,50% 100%,0 58%);padding-bottom:3px}
.rg-badge[data-shape=loaf]{border-radius:50% 50% 24% 24%/64% 64% 30% 30%;padding-top:2px}
.rg-badge.rg-out{background:none;color:#a9b8b4;border:1.5px dashed rgba(255,255,255,.35);border-radius:50%;clip-path:none}
`;

const CSS = `
#regular-card{--t:${TONES.gold};position:relative;display:block;box-sizing:border-box;width:100%;padding:7px 11px 7px 9px;border-radius:12px;background:rgba(15,26,29,.8);box-shadow:0 4px 18px rgba(0,0,0,.22);color:#f8f1df;font:500 13px/1.3 system-ui,-apple-system,"Segoe UI",sans-serif;pointer-events:none;overflow:hidden}
#regular-card[hidden]{display:none}
#regular-card .rg-top{display:flex;align-items:flex-start;gap:8px}
#regular-card .rg-text{flex:1;min-width:0;padding-top:2px;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;text-shadow:0 1px 2px rgba(0,0,0,.5)}
#regular-card .rg-name{font-weight:700;color:var(--t);margin-right:6px}
#regular-card.rg-m-wait .rg-name{display:none}
#regular-card.rg-m-wait .rg-say{font-weight:700}
#regular-card.rg-m-idle .rg-say,#regular-card .rg-sub{color:#a9b8b4}
#regular-card.rg-q .rg-say{font-weight:700}
#regular-card .rg-sub{padding:1px 0 0 30px;font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#regular-card .rg-sub:empty{display:none}
#regular-card .rg-ask{display:none;gap:6px;margin-top:6px}
#regular-card.rg-m-ask .rg-ask{display:flex}
#regular-card .rg-btn{appearance:none;flex:1 1 0;min-width:0;display:flex;align-items:center;gap:6px;margin:0;padding:5px 8px;border:1px solid rgba(255,255,255,.24);border-radius:9px;background:rgba(255,255,255,.08);color:#f8f1df;font:600 12.5px/1.2 system-ui,-apple-system,"Segoe UI",sans-serif;text-align:left;pointer-events:auto;cursor:pointer;-webkit-tap-highlight-color:transparent;touch-action:manipulation}
#regular-card .rg-btn:hover{background:rgba(255,255,255,.16)}
#regular-card .rg-btn:active{background:var(--t);color:#16272b}
#regular-card .rg-btn kbd{flex:none;min-width:9px;padding:1px 4px;border-radius:4px;background:var(--t);color:#16272b;font:800 11px/1.3 system-ui,sans-serif;text-align:center}
#regular-card .rg-btn span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#regular-card .rg-time{display:none;position:absolute;left:0;right:0;bottom:0;height:2px;background:rgba(255,255,255,.1)}
#regular-card.rg-m-ask .rg-time{display:block}
#regular-card .rg-time>i{display:block;height:100%;background:var(--t);transform-origin:left center}
@media (pointer:coarse){
  #regular-card .rg-btn{min-height:44px;padding:4px 10px;font-size:13px}
  #regular-card .rg-btn kbd{display:none}
}
@media ${PHONE_LAND}, ${SHORT}{
  #regular-card{padding:4px 10px 4px 8px;background:rgba(15,26,29,.86)}
  #regular-card .rg-text{-webkit-line-clamp:1;white-space:nowrap;text-overflow:ellipsis;display:block}
  #regular-card .rg-sub{display:none}
}
@media ${PHONE_LAND}, ${PHONE_PORT}, ${SHORT}{
  #regular-card.rg-m-line .rg-name{display:none}
}
/* A phone held sideways (the strip above the game's own lines is 55 px high) and a short window (the Playground button
   is just under the gig list): the answers stand alone, the question came just before them (rules.mjs). */
@media ${PHONE_LAND}, ${SHORT}{
  #regular-card.rg-m-ask{padding:3px 4px 5px}
  #regular-card.rg-m-ask .rg-top{display:none}
  #regular-card.rg-m-ask .rg-ask{margin-top:0;gap:4px}
}
/* Where room is short the regular's card wins over the gig line, a rider's request (never both), a happening and the
   relic radar; on a phone held sideways a note wins over it, and the ride waits meanwhile (index.js). (These follow
   loops/hud.js for the other cards: the lead may move them there.) */
@media (pointer:coarse){
  #loops-hud .loops-col[data-slot=left]:has(>#regular-card:not([hidden]))>:is([data-order="15"],[data-order="20"]){display:none}
}
@media ${PHONE_LAND}{
  #loops-hud .loops-col[data-slot=left]:has(>#regular-card:not([hidden]))>:is([data-order="10"],[data-order="12"],[data-order="15"],[data-order="20"]){display:none}
  #loops-hud .loops-col[data-slot=left]:has(>#hud-notes .note:not(.out))>#regular-card{display:none}
}
@media ${SHORT}{
  #loops-hud .loops-col[data-slot=left]:has(>#regular-card:not([hidden]))>[data-order="15"]{display:none}
}
`;

/** A badge element for a regular (the card's and the Career page's). `out`: an outline for one not met yet. */
export function badgeNode({ shape = 'circle', glyph = '', tone = 'gold', out = false } = {}) {
  addStyle('regulars-badge-css', BADGE_CSS);
  return el('i', { class: 'rg-badge' + (out ? ' rg-out' : ''), data: { shape }, style: { '--t': TONES[tone] ?? TONES.gold }, text: out ? '?' : glyph, attrs: { 'aria-hidden': 'true' } });
}

const media = (q) => { try { return globalThis.matchMedia?.(q) ?? null; } catch { return null; } };

/** `onAnswer(index)`: a button was pressed (index.js answers the ride). */
export function createCard({ onAnswer = () => {} } = {}) {
  addStyle('regulars-badge-css', BADGE_CSS);
  addStyle('regular-card-css', CSS);
  const badge = el('i', { class: 'rg-badge', attrs: { 'aria-hidden': 'true' } });
  const name = el('b', { class: 'rg-name' }), say = el('span', { class: 'rg-say' });
  const sub = el('div', { class: 'rg-sub' });
  const words = [el('span'), el('span')];
  const buttons = words.map((w, i) => el('button', { class: 'rg-btn', type: 'button', tabIndex: -1, data: { i: String(i) } }, el('kbd', { text: String(i + 1) }), w));
  for (const b of buttons) b.addEventListener('click', (e) => { e.preventDefault(); b.blur(); onAnswer(Number(b.dataset.i)); });
  const bar = el('i');
  const node = el('div', { id: 'regular-card', hidden: true, attrs: { role: 'status', 'aria-live': 'polite' } },
    el('div', { class: 'rg-top' }, badge, el('div', { class: 'rg-text' }, name, say)), sub, el('div', { class: 'rg-ask' }, ...buttons), el('i', { class: 'rg-time' }, bar));
  const narrowQ = media(NARROW), landQ = media(PHONE_LAND);
  let shown = false, rev = null, share = -1, view = null, notes = null;

  function write(v) {
    // (mode classes have a prefix: the game's own style.css has a global .line)
    const cls = 'rg-m-' + v.mode + (v.question ? ' rg-q' : '');
    if (node.className !== cls) node.className = cls;
    if (view?.tone !== v.tone) node.style.setProperty('--t', TONES[v.tone] ?? TONES.gold);
    if (view?.shape !== v.shape) badge.dataset.shape = v.shape;
    if (view?.glyph !== v.glyph) badge.textContent = v.glyph;
    if (view?.name !== v.name) name.textContent = v.name;
    const said = v.mode === 'idle' ? v.sub : v.text, under = v.mode === 'wait' ? v.sub : '';
    if (say.textContent !== said) say.textContent = said;
    if (sub.textContent !== under) sub.textContent = under;
    if (v.mode === 'ask') v.answers.forEach((a, i) => { if (words[i].textContent !== a) words[i].textContent = a; });
    view = v;
  }
  /** Show a view (rules.mjs cardOf, or the goodbye line) at `viewRev` (a number: the caller asks rev() first); null hides. */
  function show(v, viewRev) {
    if (!v) return hide();
    if (!shown) { node.hidden = false; shown = true; }
    if (viewRev !== rev) { rev = viewRev; write(v); if (v.mode === 'ask') time(v.share); else share = -1; }
    return true;
  }
  /** The choice's time left (0 to 1): the bar moves in 1% steps. */
  function time(left) {
    const q = Math.max(0, Math.min(100, Math.round(left * 100)));
    if (q !== share) { share = q; bar.style.transform = 'scaleX(' + q / 100 + ')'; }
  }
  function hide() {
    if (shown) { node.hidden = true; shown = false; rev = null; }
    return false;
  }
  return {
    node, show, time, hide,
    /** The rev of the view shown (null: hidden). */
    rev: () => rev,
    isShown: () => shown,
    /** Is a line cut short here (rules.mjs TUNE.narrow)? */
    narrow: () => Boolean(narrowQ?.matches),
    /** Does a note cover the card (a phone held sideways: one thing at a time in the strip)? DOM only, no layout. */
    covered() {
      if (!landQ?.matches) return false;
      if (!notes?.isConnected) notes = globalThis.document?.getElementById('hud-notes') ?? null;
      return Boolean(notes?.querySelector('.note:not(.out)'));
    },
    info: () => ({ shown, mode: shown ? view?.mode ?? null : null, name: view?.name ?? null, text: shown ? say.textContent : null, sub: sub.textContent, answers: view?.mode === 'ask' ? words.map((w) => w.textContent) : null, share: share < 0 ? null : share / 100 }),
  };
}
