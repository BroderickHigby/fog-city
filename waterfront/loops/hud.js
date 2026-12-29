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
// street card, under the waypoint's label (the Playground's) while that shows, and steps aside while Bay FM's caption
// is opened (the notes wait: coveredByCaption());
// on a phone held sideways the left column has only the strip in the top middle above the game's own lines (63 px
// down): a card is 55 px high at most, and a name that does not fit takes a second small line there.
//
// ONE THING AT A TIME (issue 489): of the left column's cards and the notes one shows, on a computer as on a phone. The
// order is in front.mjs; arrange() marks the others data-behind once a frame, after the modules' own frames, and they come
// back by themselves. A note goes before every card but one that the player's hands are on (the grip, a look, a delivery
// that needs the throttle) or that says what has just happened: that one holds the notes back (notesCovered()), so no note
// runs out unseen. Offers wait for the quiet minute after a game (state.rest), and notes and offers wait while somebody
// talks in words on the screen (Dax's and Bay FM's caption, Dax's offer of a race; not while the caption is a speaker's name alone). While the car rolls (state.rolling)
// every card and every note has one line.
//
// More cards join the left column, each only while it has something to say: a mission's offer (order 6), a regular's ride
// (11) or a rider's request (12, never both: a regular's rider asks nothing), the cable car at the grip (13), a lost item
// on its way back (14), a live happening (15), a coin viewer in reach or in a look (16), a cold chain offer or run (17), a
// challenge at its marker (18) or the foggy mixer (21: its offer at the bar, then the run with the call clock).
//
// Two more rules keep the columns off the game's own HUD:
//   - a short desktop window (560 px high or less): the Playground button and the "Next" line sit under the
//     left column, so a left child from order 20 on (the relic radar, the notes) moves to the right column;
//   - the race caption (Dax's and Bay FM's lines, top middle) wins while it shows: on a narrow desktop window and on a
//     phone held sideways, where it reaches over the left column, that column hides; on a phone held upright the right
//     column moves down under it.
import { addStyle, el } from './ui.js';
import { NOTES, arrange, goesOn, handsOn, leads, offersHere, offerDue, standsHere } from './front.mjs';

const CSS = `
#loops-hud{position:fixed;inset:0;z-index:31;pointer-events:none;font:500 13px/1.3 system-ui,-apple-system,"Segoe UI",sans-serif;color:#f8f1df}
#loops-hud[hidden]{display:none}
#loops-hud .loops-col{position:absolute;display:flex;flex-direction:column;gap:8px;width:min(300px,calc(100vw - 32px))}
#loops-hud .loops-col[data-slot=left]{left:16px;top:100px;align-items:flex-start}
#loops-hud.perf .loops-col[data-slot=left]{top:126px}
#loops-hud .loops-col[data-slot=right]{right:16px;top:132px;align-items:flex-end}
#loops-hud.hold .loops-col>:not([data-hold=keep]){display:none}
#loops-hud.card .loops-col>*,#loops-hud.calm .loops-col>:not([data-calm=now]){display:none}
#loops-hud .loops-col>*{max-width:100%}
#loops-hud .loops-col #hud-notes{position:static;width:100%}
#loops-chips{display:contents}
#loops-chips[hidden]{display:none}
/* (one thing at a time: front.mjs) */
#loops-hud .loops-col>[data-behind]{display:none}
/* (nobody reads a second line at the wheel: it is there once the car stands) */
#loops-hud.rolling :is(#hud-notes span,.lp-more){display:none}
/* (a guest who has the player on a touch screen stands where the thumbs' controls are: mixer/card.js) */
body.mixer-held :is(#touch,#touch-interact){visibility:hidden}
/* An offer from somewhere in the city (offer.mjs): its card is a button, and this says so. (--t is the card's tone.) */
#loops-hud .lp-go{flex:none;align-self:center;padding:1px 9px 2px;border-radius:9px;background:var(--t);color:#12171c;font-size:11.5px;font-weight:800;line-height:1.35}
#loops-hud .lp-go[hidden]{display:none}
/* (a thin card that is a button has room for a finger above and below it; such a card may not clip: no overflow:hidden) */
@media (pointer:coarse){#loops-hud .lp-tap::after{content:"";position:absolute;inset:-8px 0}}
/* Every touch screen (a tablet too): the street card with its small map and "Find a fare" sits under the place name, so the
   left column starts under the card, never over it (the gig tracker is a button: it would take the card's taps). The
   phone places below win on a phone. (The --pad and --map sizes are the game's touch layout, style.css, on body: --pad-top
   is under the notch.) */
@media (pointer:coarse){
  #loops-hud .loops-col[data-slot=left],#loops-hud.perf .loops-col[data-slot=left]{top:calc(var(--pad-top,10px) + var(--map-height,74px) + 158px);left:var(--pad-left,16px)}
  /* (the game's own lines, the fare step and Bay FM's caption button, stand on the right under the map button,
     where the right column is: the flow card steps aside while they show; on a phone held sideways they are apart) */
  body:has(#hud-messages>:is(#notice,#caption-toggle):not([hidden])) #loops-hud .loops-col[data-slot=right]{visibility:hidden}
}
/* Phones. Landscape: the street card fills the left side under the header, so the left column is at the top in the
   middle; the right column is under the Menu, Photo and map buttons. Portrait: under the street card. */
@media (pointer:coarse) and (max-height:480px) and (orientation:landscape){
  /* (in the top row between the place name and the buttons: Race, Photo, Menu, and Multiplayer when the game is online) */
  #loops-hud{--place:225px;--buttons:203px}body:has(#mp-open) #loops-hud{--buttons:287px}
  #loops-hud .loops-col[data-slot=left],#loops-hud.perf .loops-col[data-slot=left]{top:8px;left:calc(var(--pad-left,12px) + var(--place) + 8px);right:calc(var(--pad-right,12px) + var(--buttons) + 8px);width:auto;max-width:270px;margin-inline:auto;align-items:center}
  #loops-hud .loops-col[data-slot=right]{top:112px;right:max(16px,env(safe-area-inset-right));width:210px}
  body:has(#race-caption:not([hidden],.name-only)) #loops-hud .loops-col[data-slot=left]{visibility:hidden}
  body:has(#hud-messages>:is(#notice,#caption-toggle):not([hidden])) #loops-hud .loops-col[data-slot=right]{visibility:visible}
}
/* (a small one: the place name and the cash are no wider than the street card under them) */
@media (pointer:coarse) and (max-height:480px) and (max-width:740px) and (orientation:landscape){#loops-hud{--place:148px}#hud header{max-width:148px}}
@media (pointer:coarse) and (max-width:460px) and (orientation:portrait){
  #loops-hud .loops-col[data-slot=left],#loops-hud.perf .loops-col[data-slot=left]{top:calc(var(--pad-top,10px) + 222px);left:var(--pad-left,12px);width:min(250px,calc(100vw - 24px))}
  /* (under the words of the arrow to the player's own point: playground/) */
  body:has(#pg-arrow:not([hidden])) #loops-hud .loops-col[data-slot=left],body:has(#pg-arrow:not([hidden])) #loops-hud.perf .loops-col[data-slot=left]{top:calc(var(--pad-top,10px) + 272px)}
  #loops-hud .loops-col[data-slot=right]{top:calc(var(--pad-top,10px) + 102px);right:var(--pad-right,12px);width:min(190px,calc(50vw - 16px))}
  body:has(#race-caption:not([hidden])) #loops-hud .loops-col[data-slot=right]{top:calc(var(--pad-top,10px) + 204px)}
  /* (Bay FM's caption, opened, reaches down over the column: the column steps aside, the notes wait meanwhile) */
  body:has(#caption-toggle[aria-expanded=true]:not([hidden])) #loops-hud .loops-col[data-slot=left]{visibility:hidden}
}
/* The calm screen of a fare on a computer: the place name and the shift total are gone, the rider's words take their place. */
@media (pointer:fine){#loops-hud.calm .loops-col[data-slot=left]{top:18px}}
/* Dax's race offer stands at the top right, a finish note at the top: the cards there wait while one is up. */
body:has(#race-card:not([hidden])) #loops-hud .loops-col[data-slot=right]{visibility:hidden}
@media (pointer:coarse){body:has(#sticky-finish-note) #loops-hud .loops-col{visibility:hidden}}
/* A narrow desktop window: the race caption (top middle, up to 520 px wide) reaches over the left column. */
@media (pointer:fine) and (max-width:1150px){
  body:has(#race-caption:not([hidden],.name-only)) #loops-hud .loops-col[data-slot=left]{visibility:hidden}
}
`;
/** Where the race caption reaches over the left column (see the rules above): what is said there is not seen. */
const CAPTION_OVER = '(pointer:fine) and (max-width:1150px), (pointer:coarse) and (max-height:480px) and (orientation:landscape)';
/** Where Bay FM's caption, opened by its button, reaches over the left column (a phone held upright). */
const BAYFM_OVER = '(pointer:coarse) and (max-width:460px) and (orientation:portrait)';
/** A short desktop window: the left column's lower children move to the right column. */
const SHORT = '(pointer:fine) and (max-height:560px)';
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
  let hold = null, hidden = null, card = null, quiet = false, calm = false, rolling = false, rest = false;
  const media = (q) => { try { return globalThis.matchMedia?.(q) ?? null; } catch { return null; } };
  const short = media(SHORT), over = media(CAPTION_OVER), bayOver = media(BAYFM_OVER);
  // (every node whose home is the left column: front.mjs fills up and behind)
  const placed = []; // { node, id, order, up, behind, marked, has(class) }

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
    if (name === 'left') placed.push({ node, id: node.id, order, up: false, behind: false, marked: false, has: (c) => node.classList.contains(c) });
    return node;
  }
  // (a window made shorter or taller: the lower left children change column)
  short?.addEventListener?.('change', () => { for (const { node, order } of placed) if (node.parentNode !== hostOf('left', order)) insert(hostOf('left', order), node, order); });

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
    const r = Boolean(state?.rolling);
    if (r !== rolling) { rolling = r; layer.classList.toggle('rolling', r); }
    rest = Boolean(state?.rest);
  }

  // (the game's own words on the screen, each looked up once)
  const parts = new Map();
  function part(id) {
    let node = parts.get(id);
    if (!node?.isConnected) parts.set(id, (node = $(id)));
    return node && !node.hidden ? node : null;
  }
  /** Somebody talks to the player in words: Dax's and Bay FM's caption, Dax's offer of a race. Offers and notes wait. Cheap: no
   *  layout is read. */
  const talking = () => Boolean(captionWords() || part('race-card'));
  /** The caption, when there is something to read in it. (The story's voices are heard, and only the speaker's name shows: story-voices/.) */
  const captionWords = () => { const node = part('race-caption'); return node && !node.classList.contains('name-only') ? node : null; };
  /** The race caption, or Bay FM's opened caption, shows where it covers the left column. Cheap: no layout is read. */
  const coveredByCaption = () => Boolean((over?.matches && captionWords()) || (bayOver?.matches && part('caption-toggle')?.getAttribute('aria-expanded') === 'true'));

  let front = null;
  /** Once a frame, after the modules' own frames: one thing shows (front.mjs). Cheap: no layout is read. */
  function arrangeCards() {
    if (hidden) { front = null; return; }
    let note = null;
    for (const t of placed) {
      t.there = !t.node.hidden;
      t.up = t.there && (!calm || t.node.dataset.calm === 'now');
      if (t.id === NOTES) note = t.node.querySelector('.note:not(.out)') ? 'up' : t.node.querySelector('.note') ? 'going' : null;
    }
    front = arrange(placed, note, rest, talking());
    for (const t of placed) if (t.behind !== t.marked) { t.marked = t.behind; t.node.toggleAttribute('data-behind', t.behind); }
  }
  /** Does this card show now, or would it with the class `cls` ('over': how it ended)? What a card says is not said again in
   *  a note: a module asks here, and makes a note only while the card can not say it (a fare's calm screen, a menu, a
   *  race, another card in front). Cheap: no layout is read. */
  function shows(node, cls = null) {
    if (hidden !== false || hold || card || (calm && node.dataset.calm !== 'now') || coveredByCaption()) return false;
    return leads(placed, node.id, cls, rest, talking());
  }
  /** Is this card on the screen now? (shows() asks who has the front; a note covers the front card for its few seconds, and
   *  what the card says then is not read.) Cheap: no layout is read. */
  const onScreen = (node) => !node.hidden && shows(node) && !node.hasAttribute('data-behind');
  /** Is the notes' place taken now: by a card that the player's hands are on, or that says what has just happened, or by somebody
   *  who talks? A note there would run out unseen. Cheap: no layout is read. */
  const notesCovered = () => busyHands() || talking() || coveredByCaption();
  /** Does an offer stand on the screen that key Y takes (a mission, a challenge, a delivery, a viewer, the mixer)? Then the key is
   *  that button's, and the story's next chapter waits (missions/index.js). Cheap: no layout is read. */
  const offering = () => Boolean(front && offersHere(front.id, front.has) && onScreen(front.node));
  /** Is such an offer there, also while it waits for somebody who talks? The story's next chapter, which has the key Y too, waits then
   *  (missions/index.js). `here`: one that stands where the player is; the controller's X calls no rider then (main.js). Cheap: no
   *  layout is read. */
  const waiting = () => hidden === false && offerDue(placed), here = () => hidden === false && standsHere(placed);
  /** Are the player's hands on the card in front (the grip, a look through a viewer, the mixer)? Then nobody is talked to (main.js). */
  const busyHands = () => Boolean(front && handsOn(front.id, front.has));
  /** Is the card in front something the player took up (a delivery, a look, a slow zone), going on or just over? */
  const playing = () => Boolean(front && goesOn(front.id, front.has));

  return { slot, shows, onScreen, offering, waiting, here, handsOn: busyHands, update, arrange: arrangeCards, notesCovered, playing, layer, info: () => ({ hidden: layer.hidden, hold: Boolean(hold), card: Boolean(card), quiet, calm, rest, rolling, front: front?.id ?? null, short: Boolean(short?.matches), left: cols.left.children.length, right: cols.right.children.length, chips: chips.children.length }) };
}
