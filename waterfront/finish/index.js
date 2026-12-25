// The finish of a race (issue 560): the place stands large in the middle of the screen, confetti flies, a crowd cheers, and
// the money is under it. First, second and third get more of all of it. Then the next game has the screen (sticky/index.js
// waits SHOW_S for it). It hears every race of the player's own from the game's events ('race'); look.mjs says how each
// place looks and sounds. The confetti is some dozens of small elements that only move and turn (no layout, no canvas).
import { addStyle, el } from '../loops/ui.js';
import { createSound } from '../street-events/sound.js';
import { SHOW_S, celebrates, finishLook, payLine } from './look.mjs';

const CSS = `
#finish-show{position:fixed;inset:0;z-index:29;pointer-events:none;overflow:hidden;text-align:center;contain:strict}
#finish-show[hidden]{display:none}
#finish-show b{position:absolute;left:0;right:0;top:20%;font:900 clamp(96px,20vh,190px)/1 system-ui,-apple-system,sans-serif;letter-spacing:-.04em;color:var(--c);text-shadow:0 6px 0 rgba(0,0,0,.35),0 0 44px color-mix(in srgb,var(--c) 55%,transparent)}
#finish-show b sup{font-size:.42em;letter-spacing:0;margin-left:.04em;vertical-align:.9em;line-height:0}
#finish-show span{position:absolute;left:0;right:0;top:calc(20% + clamp(100px,21vh,200px));font:800 clamp(26px,5vh,44px)/1.1 system-ui,-apple-system,sans-serif;color:#fff;text-shadow:0 3px 12px rgba(0,0,0,.7);font-variant-numeric:tabular-nums}
#finish-show i{position:absolute;left:0;top:0;width:clamp(11px,1.1vw,20px);aspect-ratio:2/3;border-radius:2px;will-change:transform}
/* (one voice at a time: the race's own line and the notice wait until the place has gone) */
body.finish-show :is(#race-count.banner,#sticky-finish-note,#sticky-toast,#race-caption,#gigs-tracker,#hud-notes,#act-prompt){visibility:hidden}
@media (max-height:480px){#finish-show b{top:12%;font-size:92px}#finish-show span{top:calc(12% + 96px)}}
`;

export function attachFinish(ctx) {
  addStyle('finish-show', CSS);
  const place = el('b'), pay = el('span'), layer = el('div', { id: 'finish-show', attrs: { role: 'status' } }, place, pay);
  layer.hidden = true;
  document.body.append(layer);
  const sound = createSound(ctx, { car: () => null }), still = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
  let due = null, until = 0, shown = 0, last = null, pieces = [];

  function clear() {
    until = 0; layer.hidden = true;
    document.body.classList.remove('finish-show');
    for (const p of pieces) p.remove();
    pieces = [];
  }
  /** Confetti from both lower corners, up over the place and down through the picture. */
  function confetti(look) {
    const w = innerWidth, h = innerHeight;
    pieces = Array.from({ length: look.pieces }, (_, k) => {
      const left = k % 2 === 0, x0 = left ? -20 : w + 20, y0 = h * (0.62 + 0.2 * Math.random()), reach = w * (0.12 + 0.62 * Math.random()), x1 = left ? reach : w - reach, y1 = h * (0.02 + 0.4 * Math.random());
      const drift = (Math.random() - 0.5) * w * 0.12, turn = (Math.random() < 0.5 ? -1 : 1) * (400 + 700 * Math.random()), flat = 'rotate3d(1,.4,0,';
      const piece = el('i', { style: 'background:' + look.colors[k % look.colors.length] });
      piece.animate([
        { transform: `translate(${x0}px,${y0}px) rotate(0) ${flat}0deg)`, easing: 'cubic-bezier(.1,.7,.4,1)' },
        { transform: `translate(${x1}px,${y1}px) rotate(${turn * 0.4}deg) ${flat}${turn * 0.5}deg)`, offset: 0.3, easing: 'cubic-bezier(.4,0,.8,.6)' },
        { transform: `translate(${x1 + drift}px,${h + 30}px) rotate(${turn}deg) ${flat}${turn * 1.6}deg)` },
      ], { duration: (SHOW_S - 0.35) * 1000 * (0.75 + 0.25 * Math.random()), delay: 220 * Math.random(), fill: 'both' });
      return piece;
    });
    layer.append(...pieces);
  }
  function show(e, now) {
    clear();
    // (what it paid: the race has written its result by now, race/index.js)
    const r = ctx.race?.info?.().field?.result, look = finishLook(e.position, { small: Boolean(ctx.touchScreen?.matches) });
    const cents = (r?.reward ?? 0) + (r?.purse ?? 0) + Math.max(0, r?.prize ?? 0);
    layer.style.setProperty('--c', look.color);
    place.replaceChildren(look.number, el('sup', { text: look.suffix }));
    pay.textContent = payLine(cents);
    layer.hidden = false;
    document.body.classList.add('finish-show');
    sound.play(look.score);
    if (!still?.matches) {
      place.animate([{ transform: 'scale(2.6)', opacity: 0 }, { transform: 'scale(.92)', opacity: 1, offset: 0.7 }, { transform: 'scale(1)', opacity: 1 }], { duration: 340, easing: 'ease-out' });
      pay.animate([{ opacity: 0, transform: 'translateY(16px)' }, { opacity: 1, transform: 'none' }], { duration: 260, delay: 420, fill: 'both', easing: 'ease-out' });
      confetti(look);
    }
    layer.animate([{ opacity: 1 }, { opacity: 1, offset: 0.88 }, { opacity: 0 }], { duration: SHOW_S * 1000, fill: 'none' });
    ctx.act?.easeOff?.();
    until = now + SHOW_S; shown++; last = { place: e.position, cents, pieces: pieces.length, sound: look.score.id };
  }
  ctx.on((e) => { if (celebrates(e)) due = e; }, 'race');

  let clock = 0;
  return {
    frame({ dt = 0, state }) {
      clock += dt;
      if (due) { const e = due; due = null; show(e, clock); }
      // (over, or something else took the screen)
      else if (until && (clock > until || state?.menu || state?.mission)) {
        clear();
        // (one press leads to the next game: the offer of missions/, Y, A or a tap. Whoever drives on drives on)
        globalThis.__fogMissions?.soon?.(0.5);
      }
    },
    info: () => ({ on: until > 0, shown, last, sound: sound.info() }),
  };
}
