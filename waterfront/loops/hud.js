// Where the loops may draw on the driving HUD. Three places, so five modules never cover each other
// or the road:
//
//   left    a column under the place name and the shift total: the gig tracker, the relic radar, then the
//           notes (hud-notes). Small text lines only: this is the driver's side of the road.
//   right   a column under the Photo and Menu buttons (where the fare combo sits in a shift): the flow chain,
//           only while a chain is alive.
//   chips   inside the HUD's shift-total box (.shift-meter), after the ride count: the rank chip. The box is a
//           flex row; a chip is one small item in it and is hidden with it.
//
//   const box = ctx.hud.slot('left', el('div', { id: 'gigs-tracker' }), { order: 10 });
//
// All of it, the chips too, is hidden while the ten-minute loop has the screen (state.quiet, quiet.mjs). On any other
// fare or shift (state.calm) the columns show only a child marked data-calm="now": a rider's request or a regular's line
// for the moment it is said, and a regular's question while it waits for the answer. The game hides its place name and
// shift total then, so on a computer the left column starts at the top.
// The two columns are hidden while the game holds the HUD (state.hold: the start screen, a menu, a race,
// a Playground run or card), with the driving HUD itself, in photo mode and in trailer shots; the notes stay
// (they hold their own queue), except over a Playground card. A slot child with data-hold="keep" stays shown
// in a hold. Nothing in the columns takes a click unless it sets pointer-events:auto itself. With ?perf=1 the
// test line sits where the left column begins, so the column starts lower (on a desktop only: the phone places
// win over it).
//
// On a touch screen the left column starts under the street card (its small map and "Find a fare"), and the right
// column steps aside while the game's own lines (the fare step, Bay FM's caption button) show under the Playground
// button; on a phone held upright the left column goes under the Playground button while a fare moves it under the
// street card, under the Playground's "Clear waypoint" button while that shows, and steps aside while Bay FM's caption
// is opened (the notes wait: coveredByCaption());
// on a phone held sideways the left column has only the strip in the top middle above the game's own lines (63 px
// down), so it shows one thing at a time: a note alone (the gig line and the relic radar step aside), else the gig line,
// else the radar (hud-notes keeps a note to two short lines there).
//
// More cards join the left column, each only while it has something to say: a regular's ride (order 11) or a rider's
// request (12, never both: a regular's rider asks nothing), the cable car at the grip (13), a lost item on its way back
// (14), a live happening (15) and a coin viewer in reach or in a look (16). Where room is short they win over the others
// in this order: the cable car at the grip and a viewer's look (each has the button its run needs, and the two never
// meet: one is on a cable car, one on foot), a note, a regular's ride or a request, the happening, a viewer in reach, the
// lost item, the gig line, the relic radar.
//   - every touch screen: a regular's ride, a request, the grip or a look sends the lost item, the happening and the radar
//     aside (the lost item's clock stops in a fare, a happening's too), and a happening sends the radar aside;
//   - a phone held sideways: the one thing shown is the first of that order; while the grip or a look shows, the notes
//     wait too (cardsHoldNotes()), so none runs out unseen;
//   - a short desktop window: a regular's ride, a request, the grip or a look sends the lost item and the happening aside.
//
// Two more rules keep the columns off the game's own HUD:
//   - a short desktop window (560 px high or less): the Playground button and the "Next" line sit under the
//     left column, so a left child from order 20 on (the relic radar, the notes) moves to the right column;
//   - the race caption (Dax's and Bay FM's lines, top middle) wins while it shows: on a narrow desktop window
//     the left column hides, on a phone held sideways all but its first child (the gig line) hide, on a phone
//     held upright the right column moves down under it. coveredByCaption() tells the notes to wait meanwhile.
import { addStyle, el } from './ui.js';

const CSS = `
#loops-hud{position:fixed;inset:0;z-index:31;pointer-events:none;font:500 13px/1.3 system-ui,-apple-system,"Segoe UI",sans-serif;color:#f8f1df}
#loops-hud[hidden]{display:none}
#loops-hud .loops-col{position:absolute;display:flex;flex-direction:column;gap:8px;width:min(300px,calc(100vw - 32px))}
#loops-hud .loops-col[data-slot=left]{left:16px;top:112px;align-items:flex-start}
#loops-hud.perf .loops-col[data-slot=left]{top:138px}
#loops-hud .loops-col[data-slot=right]{right:16px;top:132px;align-items:flex-end}
#loops-hud.hold .loops-col>:not([data-hold=keep]){display:none}
#loops-hud.card .loops-col>*,#loops-hud.calm .loops-col>:not([data-calm=now]){display:none}
#loops-hud .loops-col>*{max-width:100%}
#loops-hud .loops-col #hud-notes{position:static;width:100%}
#loops-chips{display:contents}
#loops-chips[hidden]{display:none}
/* Every touch screen (a tablet too): the street card with its small map and "Find a fare" sits under the place name, so the
   left column starts under the card, never over it (the gig tracker is a button: it would take the card's taps). The
   phone places below win on a phone. (--pad-top and --map-height are the game's touch layout, style.css, on body.) */
@media (pointer:coarse){
  #loops-hud .loops-col[data-slot=left],#loops-hud.perf .loops-col[data-slot=left]{top:calc(var(--pad-top,10px) + var(--map-height,74px) + 158px);left:var(--pad-left,16px)}
  /* (the game's own lines, the fare step and Bay FM's caption button, stand on the right under the Playground button,
     where the right column is: the flow card steps aside while they show; on a phone held sideways they are apart) */
  body:has(#hud-messages>:is(#notice,#caption-toggle):not([hidden])) #loops-hud .loops-col[data-slot=right]{visibility:hidden}
  /* (a regular's ride, a rider's request, the grip or a viewer's look sends the lost item, a happening and the relic radar
     aside; a happening sends the radar aside) */
  #loops-hud .loops-col[data-slot=left]:has(>:is(#regular-card,#request-card,#grip-card):not([hidden]),>#viewer-card.look:not([hidden]))>:is([data-order="14"],[data-order="15"],[data-order="20"]),
  #loops-hud .loops-col[data-slot=left]:has(>#hap-card:not([hidden]))>[data-order="20"]{display:none}
}
/* Phones. Landscape: the street card fills the left side under the header, so the left column is at the top in the
   middle; the right column is under the Menu, Photo and Playground buttons. Portrait: under the street card. */
@media (pointer:coarse) and (max-height:480px) and (orientation:landscape){
  #loops-hud .loops-col[data-slot=left],#loops-hud.perf .loops-col[data-slot=left]{top:8px;left:50%;transform:translateX(-50%);width:min(270px,38vw);align-items:center}
  #loops-hud .loops-col[data-slot=right]{top:112px;right:max(16px,env(safe-area-inset-right));width:210px}
  body:has(#race-caption:not([hidden])) #loops-hud .loops-col[data-slot=left]>:not(:first-child){visibility:hidden}
  body:has(#hud-messages>:is(#notice,#caption-toggle):not([hidden])) #loops-hud .loops-col[data-slot=right]{visibility:visible}
  /* (the column has the strip above the game's own lines, 63 px down: the fare step, a signal, Bay FM. One thing at a
     time there, the first of: the grip or a viewer's look, a note, a regular's ride or a request, a happening, a viewer
     in reach, the lost item, the gig line, the radar. A note covers a regular's ride only until it starts to go: the
     ride waits for the same (regulars/card.js covered())) */
  #loops-hud .loops-col[data-slot=left]:has(>#grip-card:not([hidden]))>:not(#grip-card),
  #loops-hud .loops-col[data-slot=left]:has(>#viewer-card.look:not([hidden]))>:not(#viewer-card),
  #loops-hud .loops-col[data-slot=left]:has(>#hud-notes .note)>:is([data-order="10"],[data-order="12"],[data-order="14"],[data-order="15"],[data-order="20"],#viewer-card:not(.look)),
  #loops-hud .loops-col[data-slot=left]:has(>#hud-notes .note:not(.out))>#regular-card,
  #loops-hud .loops-col[data-slot=left]:has(>:is(#regular-card,#request-card):not([hidden]))>:is([data-order="10"],[data-order="14"],[data-order="15"],[data-order="16"],[data-order="20"]),
  #loops-hud .loops-col[data-slot=left]:has(>#hap-card:not([hidden]))>:is([data-order="10"],[data-order="14"],[data-order="20"],#viewer-card:not(.look)),
  #loops-hud .loops-col[data-slot=left]:has(>#viewer-card:not([hidden]))>:is([data-order="10"],[data-order="14"],[data-order="20"]),
  #loops-hud .loops-col[data-slot=left]:has(>#lost-line:not([hidden]))>:is([data-order="10"],[data-order="20"]),
  #loops-hud .loops-col[data-slot=left]:has(>#gigs-tracker.one)>[data-order="20"]{display:none}
}
@media (pointer:coarse) and (max-width:460px) and (orientation:portrait){
  #loops-hud .loops-col[data-slot=left],#loops-hud.perf .loops-col[data-slot=left]{top:232px;left:10px;width:min(250px,calc(100vw - 20px))}
  #loops-hud .loops-col[data-slot=right]{top:112px;right:10px;width:min(190px,calc(50vw - 14px))}
  body:has(#race-caption:not([hidden])) #loops-hud .loops-col[data-slot=right]{top:214px}
  /* (in a fare the Playground button moves under the street card, down to about 234 px: the column goes under it) */
  body:has(#trip-meter:not([hidden])) #loops-hud .loops-col[data-slot=left]{top:calc(var(--pad-top,10px) + var(--map-height,74px) + 164px)}
  /* (the Playground's "Clear waypoint" button is in the middle at 240 px: the column goes under it, never over it,
     since the gig tracker is a button and would take its taps) */
  body:has(#pg-way:not([hidden])) #loops-hud .loops-col[data-slot=left]{top:278px}
  /* (Bay FM's caption, opened, reaches down over the column: the column steps aside, the notes wait meanwhile) */
  body:has(#caption-toggle[aria-expanded=true]:not([hidden])) #loops-hud .loops-col[data-slot=left]{visibility:hidden}
}
/* A short desktop window: the Playground button sits under the left column's gig list and a rider's request. */
@media (pointer:fine) and (max-height:560px){
  #loops-hud .loops-col[data-slot=left]:has(>:is(#regular-card,#request-card,#grip-card):not([hidden]),>#viewer-card.look:not([hidden]))>:is([data-order="14"],[data-order="15"]){display:none}
}
/* The calm screen of a fare on a computer: the place name and the shift total are gone, the rider's words take their place. */
@media (pointer:fine){#loops-hud.calm .loops-col[data-slot=left]{top:18px}}
/* A narrow desktop window: the race caption (top middle, up to 520 px wide) reaches over the left column. */
@media (pointer:fine) and (max-width:1150px){
  body:has(#race-caption:not([hidden])) #loops-hud .loops-col[data-slot=left]{visibility:hidden}
}
`;
/** Where the race caption reaches over a column (see the rules above): the notes wait while it shows there. */
const CAPTION_OVER = '(pointer:fine) and (max-width:1150px), (pointer:coarse) and (max-height:480px) and (orientation:landscape)';
/** Where Bay FM's caption, opened by its button, reaches over the left column (a phone held upright): the notes wait. */
const BAYFM_OVER = '(pointer:coarse) and (max-width:460px) and (orientation:portrait)';
/** A short desktop window: the left column's lower children move to the right column. */
const SHORT = '(pointer:fine) and (max-height:560px)';
/** A phone held sideways: one thing at a time in the strip, and the grip or a viewer's look holds the notes back. */
const PHONE_SIDEWAYS = '(pointer:coarse) and (max-height:480px) and (orientation:landscape)';
/** The first order (inclusive) of the left children that move right on a short window. */
const SHORT_FROM = 20;

export function createHud({ $ = (id) => document.getElementById(id), perf = false } = {}) {
  addStyle('loops-hud-css', CSS);
  const cols = { left: el('div', { class: 'loops-col', data: { slot: 'left' } }), right: el('div', { class: 'loops-col', data: { slot: 'right' } }) };
  const layer = el('div', { id: 'loops-hud', class: perf ? 'perf' : '', hidden: true }, cols.left, cols.right);
  document.body.append(layer);
  const chips = el('span', { id: 'loops-chips' });
  const meter = $('hud')?.querySelector('.shift-meter');
  if (meter) meter.append(chips); else layer.append(chips);
  const hosts = { ...cols, chips };
  let hold = null, hidden = null, card = null, quiet = false, calm = false;
  const media = (q) => { try { return globalThis.matchMedia?.(q) ?? null; } catch { return null; } };
  const short = media(SHORT), over = media(CAPTION_OVER), bayOver = media(BAYFM_OVER), sideways = media(PHONE_SIDEWAYS);
  const placed = []; // [node, home slot name, order]

  /** The column a node goes in now: its own, or the right one for a lower left child on a short window. */
  const hostOf = (name, order) => hosts[name === 'left' && order >= SHORT_FROM && short?.matches ? 'right' : name];
  function insert(host, node, order) {
    const after = [...host.children].find((c) => c !== node && Number(c.dataset.order ?? 50) > order);
    host.insertBefore(node, after ?? null);
  }

  /** Put `node` in a slot ('left', 'right' or 'chips'). Lower `order` comes first; the notes are at 100. Returns the node. */
  function slot(name, node, { order = 50 } = {}) {
    if (!hosts[name]) throw new Error('No HUD slot "' + name + '"');
    node.dataset.order = String(order);
    insert(hostOf(name, order), node, order);
    if (name === 'left') placed.push([node, name, order]);
    return node;
  }
  // (a window made shorter or taller: the lower left children change column)
  short?.addEventListener?.('change', () => { for (const [node, name, order] of placed) if (node.parentNode !== hostOf(name, order)) insert(hostOf(name, order), node, order); });

  /** Once a frame: show or hide the columns with the game's state. In the quiet of the ten-minute loop (quiet.mjs)
   *  nothing of the loops shows: not the columns, not the notes, not the chips in the shift total. In the calm of an
   *  ordinary fare only what the rider says now shows. */
  function update(state) {
    const hud = $('hud');
    const q = Boolean(state?.quiet);
    if (q !== quiet) { quiet = q; chips.hidden = q; }
    const off = !hud || hud.hidden || q;
    if (off !== hidden) { hidden = off; layer.hidden = off; }
    const h = Boolean(state?.hold);
    if (h !== hold) { hold = h; layer.classList.toggle('hold', h); }
    const c = Boolean(state?.card);
    if (c !== card) { card = c; layer.classList.toggle('card', c); }
    const k = Boolean(state?.calm);
    if (k !== calm) { calm = k; layer.classList.toggle('calm', k); }
  }

  let caption = null, toggle = null;
  /** The race caption, or Bay FM's opened caption, shows where it covers a column (the notes wait meanwhile). Cheap: no
   *  layout is read. */
  function coveredByCaption() {
    if (over?.matches) {
      if (!caption?.isConnected) caption = $('race-caption');
      if (caption && !caption.hidden) return true;
    }
    if (bayOver?.matches) {
      if (!toggle?.isConnected) toggle = $('caption-toggle');
      return Boolean(toggle && !toggle.hidden && toggle.getAttribute('aria-expanded') === 'true');
    }
    return false;
  }

  let grip = null, viewer = null;
  /** A phone held sideways shows the cable car at the grip, or a viewer's look, alone: the notes wait meanwhile (a note
   *  shown there would run out unseen). Cheap: no layout is read. */
  function cardsHoldNotes() {
    if (!sideways?.matches) return false;
    if (!grip?.isConnected) grip = $('grip-card');
    if (grip && !grip.hidden) return true;
    if (!viewer?.isConnected) viewer = $('viewer-card');
    return Boolean(viewer && !viewer.hidden && viewer.classList.contains('look'));
  }

  return { slot, update, coveredByCaption, cardsHoldNotes, layer, info: () => ({ hidden: layer.hidden, hold: Boolean(hold), card: Boolean(card), quiet, calm, short: Boolean(short?.matches), left: cols.left.children.length, right: cols.right.children.length, chips: chips.children.length }) };
}
