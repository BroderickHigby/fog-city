// The end of the story: Dax has lost the last race. Once the place has had the screen (finish/), one card says so: the city is the
// player's, and so is his pink car. More confetti than anywhere else, and one button: drive it.
import { addStyle, el } from '../loops/ui.js';
import { deviceInHand, onTouch, withKey } from '../key-names.mjs';

const CAR = 'dax-spider', CHANGE_S = 15; // (his car; getting into it takes at most so long, s)
const CSS = `
#story-end{position:fixed;left:50%;top:50%;z-index:35;transform:translate(-50%,-50%);box-sizing:border-box;width:min(460px,calc(100vw - 32px));padding:24px 22px 20px;border-radius:26px;background:rgba(12,16,22,.95);box-shadow:inset 0 0 0 3px var(--k),0 22px 60px rgba(0,0,0,.6);color:#fff;text-align:center;font:600 15px/1.3 system-ui,-apple-system,"Segoe UI",sans-serif}
#story-end[hidden]{display:none}
#story-end h2{margin:0;font:900 42px/1.02 system-ui;letter-spacing:-.02em;color:#ffd23e;text-wrap:balance}
#story-end p{margin:10px 0 0;color:var(--k);font:italic 700 19px/1.25 system-ui;text-wrap:balance}
#story-end .row{display:grid;grid-template-columns:1.5fr 1fr;gap:10px;margin-top:18px}
#story-end button{min-height:54px;padding:6px 12px;border-radius:14px;border:2px solid #46525d;background:#232d37;color:#fff;font:800 17px/1.15 system-ui;cursor:pointer}
#story-end button:is(:hover,:focus-visible){border-color:#fff;outline:0}
#story-end button.main{border-color:var(--k);background:var(--k);color:#12171c}
body.story-end :is(#mission-offer,#gigs-tracker,#hud-notes,#gun-hint,#race-start,#album-photo-btn,#act-prompt,#act-hint,#race-caption,#bayfm-line,#caption-toggle,#sticky-next,#hail,#touch-interact){visibility:hidden}
@media (max-height:480px){#story-end{padding:14px 18px}#story-end h2{font-size:32px}#story-end p{font-size:16px;margin-top:5px}#story-end .row{margin-top:10px}}
`;

export function createEnding(ctx, { color = () => null, doc = globalThis.document } = {}) {
  let due = null, sheet = null, shown = 0, gone = false;
  const progress = () => globalThis.fogCityProgress ?? null, give = () => { progress()?.grant?.('car', CAR, 'story'); };
  function close() { sheet?.remove(); sheet = null; doc.body.classList.remove('story-end'); }
  let changing = 0; // (so long this may still take, s)
  /** Into his car. Until the player sits in it the card counts as up: it is put down beside theirs, and so into the ring of the last race. */
  function drive() {
    const done = () => { changing = 0; };
    close(); changing = CHANGE_S;
    Promise.resolve(progress()?.drive?.(CAR)).then(done, done);
  }
  function show(line) {
    addStyle('story-end-css', CSS);
    // (the race's own result says the same with numbers: it goes)
    ctx.race?.stop?.(ctx.get().car);
    give();
    const button = el('button', { type: 'button', class: 'main', text: !onTouch() && deviceInHand() === 'pad' ? 'Drive his car · A' : withKey('Drive his car', 'Y'), on: { click: drive } });
    sheet = el('div', { id: 'story-end', attrs: { role: 'dialog', 'aria-label': 'The end of the story' } },
      el('h2', { text: 'San Francisco is yours' }), line ? el('p', { text: '“' + line + '”' }) : null,
      el('div', { class: 'row' }, button, el('button', { type: 'button', text: 'Drive on', on: { click: close } })));
    sheet.style.setProperty('--k', color() ?? '#ff7cbf');
    doc.body.append(sheet);
    doc.body.classList.add('story-end');
    shown++;
    sheet.animate([{ opacity: 0, transform: 'translate(-50%,-42%) scale(.9)' }, { opacity: 1, transform: 'translate(-50%,-50%)' }], { duration: 300, easing: 'ease-out' });
  }
  globalThis.addEventListener?.('keydown', (event) => {
    if (!sheet || event.repeat || event.metaKey || event.ctrlKey || event.altKey) return;
    const key = event.key.toLowerCase();
    if (key === 'y' || key === 'enter') sheet.querySelector('.main').click(); else if (key === 'escape' || key === 'x') close(); else return;
    event.preventDefault(); event.stopImmediatePropagation();
  }, true);
  return {
    /** The last race is won. `line`: what Dax says. The card comes when the place has gone. */
    due(line) { if (gone) give(); else due = { line, left: 0.6 }; },
    frame(dt, state) {
      if (changing > 0) changing = Math.max(0, changing - dt);
      if (due && !doc.body.classList.contains('finish-show') && (due.left -= dt) <= 0) { const { line } = due; due = null; show(line); }
      else if (sheet && (state.racing || state.run || state.intro || state.mission)) close();
    },
    /** The missions are switched off (missions/index.js off): no card comes, and nobody waits for one. The car that was won is the player's. */
    off() { gone = true; if (due) give(); due = null; changing = 0; if (sheet) close(); },
    /** The card is up or on its way, or the player gets into his car: nothing else is offered. */
    on: () => sheet !== null || due !== null || changing > 0,
    up: () => sheet !== null,
    /** The controller's A and B. */
    press(what) { if (!sheet) return false; if (what === 'main') sheet.querySelector('.main').click(); else close(); return true; },
    info: () => ({ up: sheet !== null, due: due !== null, shown }),
  };
}
