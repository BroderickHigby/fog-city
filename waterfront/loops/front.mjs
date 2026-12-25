// Which card of the left column shows (owner, 2026-12-24: no piles of labels, above all on a phone). A module only says
// that its card has something to say (its `hidden`). Of all that have, the first of CARDS shows; the others stand behind
// it and come back by themselves when it goes. Pure: hud.js reads the cards once a frame, asks here and marks the ones
// behind (data-behind).
//
// Beside the one card stand the gig line and the notes. A phone held sideways has a strip with room for one thing only:
// there the gig line takes its place in the list, and a note goes before every card but one the player's hands are on.
//
// A new card needs its line here (front.spec-node.mjs looks for cards that have none).

/** The cards, first wins. `with`: only while the card has this class. `hands`: the player's hands are on it, or it says
 *  what just happened (in the strip the notes wait for it, hud.js cardsHoldNotes()). `strip`: in the list only on a phone
 *  held sideways. */
export const CARDS = Object.freeze([
  // the player's hands are on it (no two of them meet)
  { id: 'grip-card', hands: true }, // at the grip of a cable car
  { id: 'viewer-card', with: 'look', hands: true }, // a look through a coin viewer
  { id: 'mixer-card', with: 'run', hands: true }, // out of the foggy mixer before the call
  // how that went, for a few seconds: said here, so in no note (leads())
  { id: 'viewer-card', with: 'over', hands: true },
  { id: 'mixer-card', with: 'over', hands: true },
  // what a rider says now
  { id: 'regular-card' },
  { id: 'request-card' },
  // a delivery on its way: the temperature and the clock (a note waits while the driver has to act: too hot, a jolt), then
  // how it went
  { id: 'cold-card', with: 'urgent', hands: true },
  { id: 'cold-card', with: 'run' },
  { id: 'cold-card', with: 'over', hands: true },
  { id: 'hap-card', with: 'pass', hands: true }, // in a slow zone: under 15 mph, how far
  // something to do right here, with a button (so it goes before what is far away): a mission the radio calls out, for a few seconds
  { id: 'mission-offer' },
  { id: 'viewer-card' },
  { id: 'mixer-card' },
  { id: 'cold-card' },
  // somewhere in the city: how it ended, its news (a few seconds each), then the way there and the clock
  { id: 'hap-card', with: 'over', hands: true },
  { id: 'lost-line', with: 'over', hands: true },
  { id: 'gigs-tracker', with: 'paid', strip: true, hands: true },
  { id: 'hap-card', with: 'news', hands: true },
  { id: 'lost-line', with: 'news', hands: true },
  { id: 'hap-card' },
  { id: 'lost-line' },
  { id: 'gigs-tracker', with: 'one', strip: true },
  { id: 'relic-radar' },
].map(Object.freeze));

/** The place of a card in the list as it is now: `has(class)` reads its classes. -1: not a card (the notes). */
export function placeOf(id, has, strip = false) {
  for (let i = 0; i < CARDS.length; i++) {
    const c = CARDS[i];
    if (c.id === id && (strip || !c.strip) && (!c.with || has(c.with))) return i;
  }
  return -1;
}
/** Are the player's hands on this card now, or does it say what just happened? */
export function handsOn(id, has, strip = false) {
  const i = placeOf(id, has, strip);
  return i >= 0 && Boolean(CARDS[i].hands);
}

/**
 * Set `behind` on every thing of the column: { id, up (it has something to say), has(class) }.
 * `strip`: a phone held sideways. `note` (read only in the strip): 'up' while a note shows, 'going' while the last one
 * fades out (a regular's ride, which waited for it, comes back then: regulars/card.js covered()), else null.
 * Returns the card in front, or null.
 */
export function arrange(things, strip = false, note = null) {
  let first = null, place = CARDS.length;
  for (const t of things) {
    if (!t.up) continue;
    const i = placeOf(t.id, t.has, strip);
    if (i >= 0 && i < place) { place = i; first = t; }
  }
  const alone = Boolean(first && CARDS[place].hands);
  for (const t of things) {
    if (t === first) t.behind = strip && !alone && (note === 'up' || (note === 'going' && t.id !== 'regular-card'));
    else if (strip) t.behind = t.id === NOTES ? alone : Boolean(first || note);
    else t.behind = Boolean(first) && placeOf(t.id, t.has) >= 0;
  }
  return first;
}
/**
 * Is the card `id` the one in front, or would it be if it had something to say (as it is now, or with the class `cls`:
 * 'over', how it ended)? What a card says, its module does not say again in a note (owner, 2026-12-24: less on the
 * screen); a note says it only while the card can not.
 */
export function leads(things, id, cls = null, strip = false) {
  const me = things.find((t) => t.id === id);
  const mine = me ? placeOf(id, cls ? (c) => c === cls : me.has, strip) : -1;
  return !things.some((t) => {
    if (t === me || !t.up) return false;
    const i = placeOf(t.id, t.has, strip);
    return i >= 0 && i < mine;
  });
}
/** The id of the notes' layer (hud-notes/). */
export const NOTES = 'hud-notes';
