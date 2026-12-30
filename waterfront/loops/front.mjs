// Which thing of the left column shows: one at a time, on every screen (issue 489). A module only says that its card has
// something to say (its `hidden`). Of all that have, the first of CARDS shows; the others wait behind it and come back by
// themselves when it goes. A note goes before every card but one that the player's hands are on. Pure: hud.js reads the
// cards once a frame, asks here and marks the ones that wait (data-behind).
//
// What comes by itself from somewhere in the city is an offer. Offers wait for a quiet minute after a game (quiet.mjs
// createRest), and while Dax or Bay FM is talking (their caption is text too, and the controller's A answers Dax then).
//
// A new card needs its line here (front.spec-node.mjs looks for cards that have none).

/** The cards, first wins. `with`: only while the card has this class.
 *  `hands`: the player's hands are on it, or it says what just happened: the notes wait for it (hud.js notesCovered()).
 *  `on`: something the player took up is going on, or says how it went: the quiet minute begins when it has gone.
 *  `offer`: it came by itself, or ('here') it is what the player has come to: that one does not wait for the quiet minute. */
export const CARDS = Object.freeze([
  // the player's hands are on it (no two of them meet)
  { id: 'grip-card', hands: true, on: true }, // at the grip of a cable car
  { id: 'viewer-card', with: 'look', hands: true, on: true }, // a look through a coin viewer
  { id: 'mixer-card', with: 'run', hands: true, on: true }, // out of the foggy mixer before the call
  // how that went, for a few seconds: said here, so in no note (leads())
  { id: 'viewer-card', with: 'over', hands: true, on: true },
  { id: 'mixer-card', with: 'over', hands: true, on: true },
  // what a rider says now
  { id: 'regular-card' },
  { id: 'request-card' },
  { id: 'bigtip-card', hands: true }, // a rider tips big at the drop-off: a few seconds, and no note over it
  // a delivery on its way: the temperature and the clock (a note waits while the driver has to act: too hot, a jolt), then
  // how it went
  { id: 'cold-card', with: 'urgent', hands: true, on: true },
  { id: 'cold-card', with: 'run', on: true },
  { id: 'cold-card', with: 'over', hands: true, on: true },
  { id: 'hap-card', with: 'pass', hands: true, on: true }, // in a slow zone: under 15 mph, how far
  // something to do right here, with a button (so it goes before what is far away): a mission the radio calls out for a few
  // seconds (it keeps the quiet minute itself, missions/starts.mjs; the notes wait for it: after a race the news of a new rank
  // held the next game back for ten seconds), then what the player has come to
  { id: 'mission-offer', hands: true, offer: 'here' },
  { id: 'pg-offer', offer: 'here' }, // a challenge at its marker
  { id: 'viewer-card', offer: 'here' },
  { id: 'mixer-card', offer: 'here' },
  { id: 'cold-card', offer: 'here' },
  // somewhere in the city: how it ended, its news (a few seconds each), then the way there and the clock
  { id: 'hap-card', with: 'over', hands: true, on: true },
  { id: 'lost-line', with: 'over', hands: true, on: true },
  { id: 'gigs-tracker', with: 'paid', hands: true },
  { id: 'hap-card', with: 'news', hands: true },
  { id: 'lost-line', with: 'news', hands: true, offer: true }, // (what a rider left behind)
  { id: 'hap-card', with: 'mine' }, // (the player goes there: their waypoint stands at it)
  { id: 'lost-line', with: 'mine' },
  { id: 'hap-card', offer: true },
  { id: 'lost-line', offer: true },
  { id: 'gigs-tracker', with: 'one', offer: true },
  { id: 'relic-radar', offer: true },
].map(Object.freeze));

/** The place of a card in the list as it is now: `has(class)` reads its classes. -1: not a card (the notes). */
export function placeOf(id, has) {
  for (let i = 0; i < CARDS.length; i++) if (CARDS[i].id === id && (!CARDS[i].with || has(CARDS[i].with))) return i;
  return -1;
}
/** Does this card (as it is now) have the flag `flag` in the list? */
const is = (id, has, flag) => { const i = placeOf(id, has); return i >= 0 && Boolean(CARDS[i][flag]); };
/** Are the player's hands on this card now, or does it say what just happened? */
export const handsOn = (id, has) => is(id, has, 'hands');
/** Is it something the player took up, going on or just over? */
export const goesOn = (id, has) => is(id, has, 'on');
/** Is it the offer of something right here, with a button that key Y (the controller's X) presses? */
export const offersHere = (id, has) => { const i = placeOf(id, has); return i >= 0 && CARDS[i].offer === 'here'; };
/** Is such an offer there, seen or not (`there`: it waits while somebody talks, and a fare's calm screen shows no mission)? Key Y is its
 *  own from its first moment on: a press that comes too early does nothing, and does not take the player across the city to the story's
 *  next chapter. */
export const offerDue = (things) => things.some((t) => t.there && offersHere(t.id, t.has));
/** The same for what stands where the player is: a challenge at its marker, a delivery, a viewer. The controller's X is its own then, too.
 *  A mission is called out anywhere: while it waits unseen, X calls a rider as ever. */
export const standsHere = (things) => things.some((t) => t.there && t.id !== 'mission-offer' && offersHere(t.id, t.has));
/** Does the card at place `i` of the list wait now? `quiet`: the minute after a game; `talk`: somebody is talking. */
const waits = (i, quiet, talk) => i >= 0 && Boolean(CARDS[i].offer) && (talk || (quiet && CARDS[i].offer !== 'here'));

/**
 * Set `behind` on every thing of the column: { id, up (it has something to say), has(class) }.
 * `note`: 'up' while a note shows, 'going' while the last one fades out (a regular's ride, which waited for it, comes back
 * then: regulars/card.js covered()), else null. `quiet`: the minute after a game; `talk`: somebody is talking.
 * Returns the card in front, or null.
 */
export function arrange(things, note = null, quiet = false, talk = false) {
  let first = null, place = CARDS.length;
  for (const t of things) {
    if (!t.up) continue;
    const i = placeOf(t.id, t.has);
    if (i >= 0 && i < place && !waits(i, quiet, talk)) { place = i; first = t; }
  }
  const alone = Boolean(first && CARDS[place].hands);
  for (const t of things) {
    if (t === first) t.behind = !alone && (note === 'up' || (note === 'going' && t.id !== 'regular-card'));
    else if (t.id === NOTES) t.behind = alone;
    else t.behind = Boolean(first || note) || waits(placeOf(t.id, t.has), quiet, talk);
  }
  return first;
}
/**
 * Is the card `id` the one in front, or would it be if it had something to say (as it is now; or with the class `cls`:
 * 'over', how it ended; '' for none)? What a card says, its module does not say again in a note (owner, 2026-12-24: less
 * on the screen); a note says it only while the card can not.
 */
export function leads(things, id, cls = null, quiet = false, talk = false) {
  const me = things.find((t) => t.id === id);
  const mine = me ? placeOf(id, cls !== null ? (c) => c === cls : me.has) : -1;
  if (waits(mine, quiet, talk)) return false;
  return !things.some((t) => {
    if (t === me || !t.up) return false;
    const i = placeOf(t.id, t.has);
    return i >= 0 && i < mine && !waits(i, quiet, talk);
  });
}
/** The id of the notes' layer (hud-notes/). */
export const NOTES = 'hud-notes';
