// A mission on the screen: its start card, the goal box, the arrow, the words in the middle, the result. Little to read (owner,
// 2026-12-24: "it needs to be easy to understand how it works"): an icon, a name, two or three words that say what to do.
//
//   start card   the icon, the name, the goal, for as long as the mission's own card time (run.mjs RUN.cardS). Then "GO!"
//   goal box     top left, under the cash, which always shows (issue 579): the goal, one live text, up to six small signs that go out one by one
//                (cars to lose), a bar, and an ×, which is the sign of the key that ends it (X, and the controller's X held down. In a mission with
//                guns X fires: key E ends that one, and stands beside the ×)
//   arrow        top middle: to the target, with its distance
//   flash        one or two words in the middle ("Too close!")
//   result       the title, one to three stars, the pay, at most three short lines, "Retry" and "Next: ..."
//
// Everything else of the game's screen is away while it runs (the body's class mission-live). A box is built once; from then on only its
// text and its numbers change (a frame that changes nothing writes nothing).
import { addStyle, el, money } from '../loops/ui.js';
import { holding, nameOf, withName } from '../key-names.mjs';
import { buttonCap } from '../control-hints/button-cap.js';
import { countdownText } from '../units.mjs';
import { iconSvg } from './icons.mjs';

const CSS = `
#mission-hud{position:fixed;inset:0;z-index:33;pointer-events:none;font:600 14px/1.25 system-ui,-apple-system,"Segoe UI",sans-serif;color:#fff;--k:#ff4f8b}
#mission-hud [hidden]{display:none!important}
#mission-hud svg{display:block;width:100%;height:100%}
#mission-hud .box{position:absolute;left:26px;top:64px;display:grid;grid-template-columns:auto 1fr auto;align-items:center;gap:0 10px;min-width:230px;max-width:min(360px,calc(100vw - 42px));padding:8px 6px 8px 10px;border-radius:14px;background:rgba(12,16,22,.86);box-shadow:inset 0 0 0 2px var(--k),0 8px 24px rgba(0,0,0,.35);pointer-events:auto}
#mission-hud .box .icon{width:36px;height:36px;padding:6px;border-radius:50%;background:var(--k);color:#10151b;box-sizing:border-box}
#mission-hud .goal{font:800 20px/1.1 system-ui;letter-spacing:-.01em;text-wrap:balance}
#mission-hud .under{display:flex;align-items:center;gap:10px;min-height:18px}
#mission-hud .live{font:700 14px/1.3 system-ui;color:#dfe7ea;font-variant-numeric:tabular-nums;white-space:nowrap}#mission-hud .live:empty{display:none}
#mission-hud .signs{display:flex;gap:4px}#mission-hud .signs:empty{display:none}
#mission-hud .signs i{width:22px;height:15px;color:#ff5a4d;transition:color .25s,opacity .25s}
#mission-hud .signs i.next{color:#6d7680;opacity:.7}#mission-hud .signs i.blind{color:#f7c774}
#mission-hud .signs i.out{color:#63d68f;animation:mission-pop .45s cubic-bezier(.2,1.6,.4,1)}
#mission-hud .stop{width:44px;height:44px;margin:-4px 0;padding:0;border:0;border-radius:12px;background:none;color:#c6d0d5;font:700 22px/1 system-ui;cursor:pointer}
#mission-hud .stop:is(:hover,:focus-visible){background:rgba(255,255,255,.12);color:#fff}
#mission-hud .stop.named::after{content:"E";margin-left:5px;padding:1px 5px;border-radius:4px;background:#c6d0d5;color:#12171c;font:800 12px/1.2 system-ui}
#mission-hud .bar{grid-column:1/-1;height:7px;margin:7px 4px 1px 0;border-radius:4px;background:rgba(255,255,255,.16);overflow:hidden}
#mission-hud .bar i{display:block;height:100%;width:100%;transform-origin:0 50%;border-radius:4px;background:var(--k)}#mission-hud .bar.hot i{background:#ff4a38}
#mission-hud .arrow{position:absolute;left:50%;top:max(16px,var(--pad-top,0px));width:56px;height:56px;margin-left:-28px;color:var(--k)}
#mission-hud .arrow svg{filter:drop-shadow(0 3px 6px rgba(0,0,0,.6))}
#mission-hud .arrow span{position:absolute;top:58px;left:50%;transform:translateX(-50%);padding:2px 10px;border-radius:999px;background:rgba(12,16,22,.82);font-size:13px;white-space:nowrap;font-variant-numeric:tabular-nums}
#mission-hud .flash{position:absolute;left:50%;top:min(30%,calc(36% - 44px));transform:translate(-50%,-50%);font:900 italic 46px/1 system-ui;letter-spacing:-.02em;text-align:center;white-space:nowrap;color:#fff;text-shadow:0 3px 0 rgba(0,0,0,.45),0 6px 22px rgba(0,0,0,.6);opacity:0}
#mission-hud .flash.end{top:17%}
/* the start card and the result */
#mission-card{position:fixed;left:50%;top:26%;z-index:34;transform:translate(-50%,-50%);display:flex;align-items:center;gap:18px;padding:16px 26px 16px 18px;border-radius:22px;background:rgba(12,16,22,.92);box-shadow:inset 0 0 0 3px var(--k),0 18px 50px rgba(0,0,0,.45);color:#fff;pointer-events:none;font-family:system-ui,-apple-system,"Segoe UI",sans-serif}
#mission-card[hidden],#mission-result[hidden]{display:none}
#mission-card .icon{flex:none;width:84px;height:84px;padding:14px;box-sizing:border-box;border-radius:50%;background:var(--k);color:#10151b}#mission-card svg,#mission-result svg{display:block;width:100%;height:100%}
#mission-card small{display:block;font:800 14px/1.2 system-ui;letter-spacing:.1em;text-transform:uppercase;color:var(--k)}
#mission-card b{display:block;margin-top:3px;font:900 38px/1.02 system-ui;letter-spacing:-.02em;white-space:nowrap}
#mission-result{position:fixed;left:50%;top:50%;z-index:34;transform:translate(-50%,-50%);box-sizing:border-box;width:min(430px,calc(100vw - 32px));padding:20px 22px 18px;border-radius:24px;background:rgba(12,16,22,.94);box-shadow:inset 0 0 0 3px var(--k),0 22px 70px rgba(0,0,0,.55);color:#fff;text-align:center;font:600 15px/1.3 system-ui,-apple-system,"Segoe UI",sans-serif;pointer-events:auto}
/* (what became of the car is the best of the result: on a computer the card stands beside it, on a screen held upright above it) */
@media (min-height:600px){#mission-result{top:31%}}
@media (min-height:600px) and (min-width:1000px){#mission-result{--w:min(430px,34vw);width:var(--w);left:calc(100% - var(--w) / 2 - clamp(16px,5vw,110px));top:44%}}
#mission-result h2{margin:0 34px;font:900 34px/1.05 system-ui;letter-spacing:-.02em;text-wrap:balance}
#mission-result .stars{display:flex;justify-content:center;gap:8px;margin:10px 0 2px}#mission-result .stars i{width:46px;height:46px;color:#39434d}#mission-result .stars i.on{color:#ffd23c;animation:mission-pop .5s cubic-bezier(.2,1.6,.4,1) backwards;filter:drop-shadow(0 3px 8px rgba(255,190,40,.5))}
#mission-result .pay{font:900 34px/1.1 system-ui;color:#8df0b0;font-variant-numeric:tabular-nums}
#mission-result p{margin:4px 0 0;color:#cfd8dc}
#mission-result p.dax{color:#ff7cbf;font:italic 700 18px/1.25 system-ui}
#mission-result .steps{display:flex;justify-content:center;gap:7px;margin-top:12px}#mission-result .steps i{width:11px;height:11px;border-radius:50%;background:#39434d}#mission-result .steps i.done{background:#8df0b0}#mission-result .steps i.next{background:var(--n,#f7c774);box-shadow:0 0 0 3px rgba(255,255,255,.18)}
#mission-result .row{display:grid;grid-template-columns:1fr minmax(58%,auto);gap:10px;margin-top:16px}#mission-result .row.one{grid-template-columns:1fr}
#mission-result .row button{min-height:52px;padding:6px 12px;border-radius:14px;border:2px solid #46525d;background:#232d37;color:#fff;font:800 17px/1.15 system-ui;cursor:pointer}
#mission-result .row button:is(:hover,:focus-visible){border-color:#fff;outline:0}
#mission-result .row button.main{border-color:var(--n,#f7c774);background:var(--n,#f7c774);color:#12171c}
#mission-result .x{position:absolute;right:8px;top:8px;width:44px;height:44px;padding:0;border:0;border-radius:12px;background:none;color:#9fb0bd;font:700 24px/1 system-ui;cursor:pointer}#mission-result .x:hover{color:#fff}
@keyframes mission-pop{0%{transform:scale(.2);opacity:0}60%{transform:scale(1.25);opacity:1}100%{transform:none}}
/* The offer: a card of the left column that is a button (loops/hud.js). */
#mission-offer{position:relative;display:flex;align-items:center;gap:10px;box-sizing:border-box;width:100%;min-height:52px;padding:6px 10px 6px 8px;border:0;border-radius:14px;background:rgba(12,16,22,.9);box-shadow:inset 0 0 0 2px var(--t);color:#fff;font:600 13px/1.25 system-ui,-apple-system,"Segoe UI",sans-serif;text-align:left;cursor:pointer;pointer-events:auto}
#mission-offer[hidden]{display:none}
#mission-offer .icon{flex:none;width:36px;height:36px;padding:6px;box-sizing:border-box;border-radius:50%;background:var(--t);color:#10151b}#mission-offer svg{display:block;width:100%;height:100%}
#mission-offer span{flex:1;min-width:0}#mission-offer b{display:block;font:800 16px/1.15 system-ui,-apple-system,"Segoe UI",sans-serif;text-wrap:balance}#mission-offer small{display:block;color:#cfd8dc;font:600 12.5px/1.25 system-ui,-apple-system,"Segoe UI",sans-serif}
#mission-offer em{font-style:normal;white-space:nowrap}
/* (a phone has less room beside the words, and held sideways a low strip: the name alone, also while the car stands) */
/* (a long goal would take a third line on a phone: the start card says it) */
@media (pointer:coarse){#mission-offer{gap:8px;padding:5px 8px 5px 7px}#mission-offer .icon{width:32px;height:32px;padding:5px}#mission-offer small.long{display:none}}
@media (pointer:coarse) and (max-height:480px) and (orientation:landscape){#mission-offer small{display:none}}
/* What the mission has the screen to itself for. The small map stays: it shows the streets and who is after you. What it says under them
   (the next turn of a way that is not the mission's, a rider at the curb) goes. */
body.mission-live :is(#place,#race-start,#race-start-hint,#mp-open,#sticky-next,#sticky-arrow,#bayfm-line,#caption-toggle,#race-caption,#act-hint,#act-prompt,#album-photo-btn,#pg-arrow,#hail,#navcard .navtext){display:none!important}
body.mission-paid #reset-hint{display:none!important}
body:is(.mission-getaway,.mission-robotaxi,.mission-bomb) #touch-interact{display:none!important}
/* Bomb on board is about one number, the speed: it is large, and red while it is too low (mission-hot: the bar is hot). */
body.mission-bomb #hud #meter{transform-origin:100% 100%;scale:1.35}@media (pointer:coarse){body.mission-bomb #hud #meter{transform-origin:0 100%}}
body.mission-bomb.mission-hot #hud #meter{background:#d8291a;border-color:#ff8a7a}body.mission-bomb.mission-hot #hud #meter :is(#speed,small){color:#fff}
@media (pointer:coarse){
  /* (the cash is 26 px high, the box 49: while a mission has the screen the small map, which begins 53 px under the top, goes down under both) */
  #mission-hud .box{left:var(--pad-left,12px);top:calc(var(--pad-top,10px) + 30px);min-width:0;max-width:none;padding:3px 0 5px 8px;gap:0 8px}
  #mission-hud .box .icon{width:30px;height:30px;padding:5px}#mission-hud .goal{font-size:15px;white-space:nowrap}#mission-hud .under{min-height:15px}#mission-hud .live{font-size:13px}
  #mission-hud .bar{height:5px;margin:2px 8px 0 0}#mission-hud .stop{margin:-5px 0}
  body.mission-live:not(.mission-paid) #hud #navcard{top:calc(var(--pad-top,10px) + 84px)}
}
@media (max-height:480px){
  #mission-hud .arrow{width:42px;height:42px;margin-left:-21px}#mission-hud .arrow span{top:43px;font-size:12px}
  #mission-hud .flash{top:calc(36% - 34px);font-size:34px}
  #mission-card{top:34%;gap:14px;padding:10px 20px 10px 12px}#mission-card .icon{width:62px;height:62px;padding:10px}#mission-card b{font-size:29px}#mission-card small{font-size:12px}
  #mission-result{padding:12px 18px 12px}#mission-result h2{font-size:26px}#mission-result .stars{margin:5px 0 0}#mission-result .stars i{width:36px;height:36px}#mission-result .pay{font-size:27px}#mission-result p{margin-top:2px;font-size:14px}#mission-result .row{margin-top:9px}#mission-result .row button{min-height:46px}
}
@media (max-width:640px) and (pointer:fine){#mission-hud .box{left:14px;top:48px}} /* (a narrow window: the cash is higher there) */
@media (max-width:460px){
  #mission-card{flex-direction:column;text-align:center;gap:8px;padding:16px 22px}#mission-card b{white-space:normal;font-size:31px;text-wrap:balance}#mission-hud .flash{font-size:32px}
  /* (held upright the arrow goes under the box) */
  #mission-hud .arrow{top:calc(var(--pad-top,10px) + 82px)}
}
@media (prefers-reduced-motion:reduce){#mission-hud *,#mission-card *,#mission-result *{animation:none!important}}
`;
const STAR = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 1.600l3.100 6.700 7.300.9-5.400 5 1.400 7.200L12 17.800l-6.400 3.600L7 14.200l-5.400-5 7.300-.9z"/></svg>';
const CAR = '<svg viewBox="0 0 22 15" fill="currentColor" aria-hidden="true"><path d="M5.200 1h9.200c.8 0 1.500.4 1.900 1l2 3.300 1.700.6c.7.2 1.200.9 1.200 1.700v3.900h-2.200a2.600 2.600 0 0 1-5.200 0H8a2.600 2.600 0 0 1-5.200 0H.8V7.200L3 2.300C3.400 1.500 4.200 1 5.200 1z"/></svg>';
const ARROW = '<svg viewBox="0 0 56 56" aria-hidden="true"><path d="M28 5 48 42 28 33 8 42z" fill="currentColor" stroke="#fff" stroke-width="3" stroke-linejoin="round"/></svg>';
const icon = (name, className = 'icon') => { const i = el('i', { class: className }); i.innerHTML = iconSvg(name); return i; };
const drawing = (svg, className = '') => { const i = el('i', { class: className }); i.innerHTML = svg; return i; };

/** `act`: { stop(), retry(), next(), close(), take() } what the buttons do. `slot(node)`: the offer's place among the loops' cards. */
export function createHud({ act, slot = null, doc = globalThis.document }) {
  addStyle('missions-css', CSS);
  // ---------------------------------------------------------------- while it runs
  const face = el('i', { class: 'icon' }), goal = el('div', { class: 'goal' }), live = el('span', { class: 'live' }), signs = el('span', { class: 'signs' });
  const stop = el('button', { class: 'stop', type: 'button', text: '×', title: 'Stop the mission', attrs: { 'aria-label': 'Stop the mission', 'aria-keyshortcuts': 'X' }, on: { click: () => act.stop() } });
  const fill = el('i'), bar = el('div', { class: 'bar', hidden: true }, fill);
  const box = el('div', { class: 'box' }, face, el('div', null, goal, el('div', { class: 'under' }, signs, live)), stop, bar);
  const needle = drawing(ARROW), far = el('span'), arrow = el('div', { class: 'arrow', hidden: true }, needle, far);
  const flash = el('div', { class: 'flash' });
  const layer = el('div', { id: 'mission-hud', hidden: true }, box, arrow, flash);
  const order = el('b'), card = el('div', { id: 'mission-card', hidden: true }), sheet = el('div', { id: 'mission-result', hidden: true, attrs: { role: 'dialog', 'aria-label': 'How it went' } });
  doc.body.append(layer, card, sheet);
  // ---------------------------------------------------------------- the offer
  // (also on the way to a rider, when the screen is calm and the loops' other cards are away)
  const play = el('em', { class: 'lp-go' }), offer = el('button', { id: 'mission-offer', type: 'button', hidden: true, class: 'lp-tap', data: { calm: 'now' }, on: { click: () => act.take() } });
  slot?.(offer);

  let to = null, row = null, turned = null, told = '', offered = null, held = null, sign = [], buttons = { retry: null, next: null, main: null };
  const body = doc.body.classList;
  const write = (node, text) => { if (node.textContent !== text) node.textContent = text; };
  /** With a controller in hand its buttons are drawn on the result's own two: A on the big one, Y on the other (issue 518). */
  function caps(device) {
    for (const b of [buttons.retry, buttons.next]) if (b) b.replaceChildren(b.firstChild, ...(device === 'pad' ? [' ', buttonCap(document, b === buttons.main ? 'A' : 'Y', device)] : []));
  }
  /** The button of the result that a key or the pad means: 'main' (the big one), 'second' (the other one), 'retry' or 'next'; null where there is none. */
  const named = (what) => sheet.hidden ? null : (what === 'second' ? (buttons.main === buttons.retry ? buttons.next : buttons.retry) : buttons[what]) ?? null;
  /** The words in the middle: they slam in, stand and go, on the browser's own clock. */
  function say(text, seconds = 1.2, color = '#fff', end = false) {
    flash.getAnimations().forEach((a) => a.cancel());
    write(flash, text); flash.style.color = color; flash.classList.toggle('end', end);
    const at = 'translate(-50%,-50%) ';
    flash.animate([{ opacity: 0, transform: at + 'scale(2.1)' }, { opacity: 1, transform: at + 'scale(.94)', offset: Math.min(0.4, 0.14 / seconds) }, { opacity: 1, transform: at + 'scale(1)', offset: Math.min(0.5, 0.22 / seconds) }, { opacity: 1, transform: at + 'scale(1)', offset: 0.82 }, { opacity: 0, transform: at + 'scale(1.08)' }],
      { duration: seconds * 1000, easing: 'ease-out' });
  }
  function dress(r) { row = r; for (const n of [layer, card, sheet]) n.style.setProperty('--k', r.color); face.innerHTML = iconSvg(r.icon); stop.setAttribute('aria-keyshortcuts', r.guns ? 'E' : 'X'); held = null; }
  const api = {
    // ---------------------------------------------------------------- what run.mjs calls
    card(r, why = null) {
      dress(r); api.offer(null);
      body.remove('mission-paid', 'mission-hot'); bar.classList.remove('hot'); body.add('mission-live', 'mission-' + r.id);
      sheet.hidden = true; layer.hidden = false; box.hidden = true; arrow.hidden = true; to = null; bar.hidden = true; signs.replaceChildren(); sign = []; write(live, '');
      write(order, r.goal); card.replaceChildren(icon(r.icon), el('div', null, el('small', { text: why ?? r.name }), order));
      card.hidden = false;
      card.animate([{ opacity: 0, transform: 'translate(-50%,-50%) scale(.6)' }, { opacity: 1, transform: 'translate(-50%,-50%) scale(1.05)', offset: 0.6 }, { opacity: 1, transform: 'translate(-50%,-50%) scale(1)' }], { duration: 320, easing: 'ease-out' });
    },
    go(word) { card.hidden = true; box.hidden = false; say(word ?? 'GO!', 0.9, row?.color); },
    /** (While the start card is up it says the same: "Retry" of the last part may want another number.) */
    goal(text, loud) { write(goal, text); if (!card.hidden) write(order, text); if (loud) say(text, 1.6); },
    live: (text) => write(live, text),
    bar(v, hot) {
      if ((v === null) !== bar.hidden) bar.hidden = v === null;
      if (v === null) return;
      const w = 'scaleX(' + v.toFixed(3) + ')';
      if (fill.style.transform !== w) fill.style.transform = w;
      if (bar.classList.contains('hot') !== hot) { bar.classList.toggle('hot', hot); body.toggle('mission-hot', hot); }
    },
    /** Small signs, one each: 'next' (not here yet), 'on', 'blind' (it does not see you), 'out' (done). */
    signs(list) {
      if (sign.length !== list.length) { signs.replaceChildren(...list.map(() => drawing(CAR))); sign = list.map(() => ''); }
      list.forEach((s, i) => { if (sign[i] !== s) { sign[i] = s; signs.children[i].className = s; } });
    },
    target(p) { to = p; if (!p) arrow.hidden = true; },
    flash: (text, seconds, color) => say(text, seconds, color),
    /** (How it ended, above what there is to see.) */
    over(out) { say(out.title, 1.5, out.won ? '#8df0b0' : '#ff8a7a', true); arrow.hidden = true; to = null; },
    /** `more`: { next: the row that "Next" starts, best, dax: what he says about it, on: the story goes on also when it was lost, steps: its chapters } */
    result(r, out, { next = null, best = false, dax = null, on = false, steps = [] } = {}) {
      const ahead = Boolean(next) && (out.won || on);
      layer.hidden = true; body.remove('mission-hot'); bar.classList.remove('hot'); body.add('mission-paid');
      const button = (text, fn, className = '') => el('button', { type: 'button', class: className, text, on: { click: fn } });
      const retry = button(next && out.won ? 'Again' : 'Retry', () => act.retry(), ahead || out.won ? '' : 'main'), go = next && button('Next: ' + next.name, () => act.next(), ahead ? 'main' : '');
      buttons = { retry, next: go, main: ahead ? go : retry };
      sheet.style.setProperty('--n', ahead ? next.color : '#f7c774');
      const stars = [1, 2, 3].map((n) => { const s = drawing(STAR, n <= out.stars ? 'on' : ''); s.style.animationDelay = 0.12 + n * 0.16 + 's'; return s; });
      sheet.replaceChildren(...[
        el('button', { type: 'button', class: 'x', text: '×', title: 'Drive on', attrs: { 'aria-label': 'Drive on' }, on: { click: () => act.close() } }),
        el('h2', { text: out.title }),
        out.won ? el('div', { class: 'stars', attrs: { role: 'img', 'aria-label': out.stars + ' of 3 stars' } }, ...stars) : null,
        out.cents ? el('div', { class: 'pay', text: '+' + money(out.cents) }) : null,
        ...(dax ? [el('p', { class: 'dax', text: '“' + dax + '”' })] : [best ? 'Your best yet' : null, ...out.lines].filter(Boolean).slice(0, 3).map((t) => el('p', { text: t }))),
        steps.length ? el('div', { class: 'steps', attrs: { 'aria-label': 'Story: ' + steps.filter((s) => s === 'done').length + ' of ' + steps.length } }, ...steps.map((s) => el('i', { class: s }))) : null,
        el('div', { class: go ? 'row' : 'row one' }, retry, go),
      ].filter(Boolean));
      caps(holding());
      sheet.hidden = false;
      sheet.animate([{ opacity: 0, transform: 'translate(-50%,-42%) scale(.94)' }, { opacity: 1, transform: 'translate(-50%,-50%)' }], { duration: 240, easing: 'ease-out' });
    },
    clear() {
      layer.hidden = card.hidden = sheet.hidden = true; to = null; buttons = { retry: null, next: null, main: null };
      flash.getAnimations().forEach((a) => a.cancel());
      bar.classList.remove('hot'); if (row) body.remove('mission-live', 'mission-paid', 'mission-hot', 'mission-' + row.id);
      row = null;
    },
    // ---------------------------------------------------------------- what index.js calls
    /** The offer: { row, text } or null. One line while the car rolls (loops/hud.js .lp-more): the icon, the name, the key. */
    offer(o) {
      const key = o ? o.row.id + '|' + o.text : null;
      if (key !== offered) {
        if (o) {
          offer.style.setProperty('--t', o.row.color);
          offer.replaceChildren(icon(o.row.icon), el('span', null, el('b', { text: o.row.name }), el('small', { class: o.text.length > 22 ? 'lp-more long' : 'lp-more', text: o.text })), play);
          offer.setAttribute('aria-label', 'Play ' + o.row.name);
        }
        offered = key; offer.hidden = !o;
      }
      // (the player may take up the controller while it stands there. "Play [X]": the button drawn as itself, an oval, owner 2026-12-28)
      if (o) { const device = holding(), name = nameOf('Y', 'X', device); if (play.dataset.cap !== device + name) { play.dataset.cap = device + name; play.replaceChildren('Play', ...(name ? [' ', buttonCap(document, name, device)] : [])); } }
    },
    offered: () => !offer.hidden,
    /** Each frame: the arrow turns to the target. `me`: { x, z }, `look`: the way the camera looks (radians clockwise from north). */
    frame(me, look) {
      const device = holding();
      if (device !== held) { held = device; stop.classList.toggle('named', Boolean(row?.guns) && device === 'keys'); caps(device); }
      if (!to || !me) return;
      const dx = to.x - me.x, dz = to.z - me.z, d = Math.hypot(dx, dz), deg = Math.round(((Math.atan2(dx, -dz) - look) * 180) / Math.PI);
      if (arrow.hidden) arrow.hidden = false;
      if (deg !== turned) { turned = deg; needle.style.transform = 'rotate(' + deg + 'deg)'; }
      // (while the start card says where to go, the arrow only points: twelve words on the screen at most, issue 573)
      const text = !card.hidden ? '' : to.label ? to.label + ' · ' + countdownText(d) : countdownText(d);
      if (text !== told) write(far, told = text);
    },
    /** The key or the pad on the result: 'main' (the big button), 'second' (the other one, if there is one), 'retry', 'next' or 'close'. True when it was one. */
    press(what) {
      if (what === 'close' && !sheet.hidden) { act.close(); return true; }
      const b = named(what);
      b?.click();
      return Boolean(b);
    },
    /** Does the result have that button now? (A press that does not count yet, from a car that still drives, is the card's all the same.) */
    has: (what) => Boolean(named(what)),
    up: () => ({ card: !card.hidden, box: !layer.hidden && !box.hidden, result: !sheet.hidden, offer: !offer.hidden }),
    nodes: { layer, card, sheet, offer },
  };
  return api;
}
