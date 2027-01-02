// The loops' left column on the drive (waterfront/loops/hud.js createHud): of its cards and the notes, one thing shows at a
// time (issue 489). Which one is loops/front.mjs's call, its CARDS list and its arrange() and leads() used as they are;
// what is written here is hud.js's bookkeeping round them without its page: update(state) (the column's hidden, hold,
// card, calm and rest, once a frame before the modules), arrange(note) (arrangeCards, once a frame after the modules'
// frames: who is up, who waits behind), and the questions the modules and the notes ask of it, shows(id, cls),
// onScreen(id) and notesCovered(). `visible(id)` is what hud.js's CSS leaves on the screen of it: `.hold` hides all of
// the column but the notes (`[data-hold=keep]`), `.card` all of it, `[data-behind]` what waits; front() says which one
// thing that is, for the app, which draws the column's one place.
//
// A thing of the column is what its module slots there (hud.js `slot('left', node, { order })`): here { id, there()
// (its node is not hidden), has(cls) (its classes, for front.mjs's `with`), calm (`data-calm="now"`: it shows on a
// fare's calm screen), and drawn() where its own CSS shows less than a node not hidden (the gigs' line) }. The notes' layer (hud-notes, attachNotes's `place`) is never hidden.
//
// Not carried, as the headset has none of it: the game's own HUD hidden (`!hud || hud.hidden`: a menu over the game),
// the places of the column on a phone or a short window and the captions that reach over it there (coveredByCaption:
// CAPTION_OVER and BAYFM_OVER are a narrow page's), the ten-minute quiet and the calm screen (never on, loops state).
// `talking()` is the host's: somebody talks to the player in words (hud.js: Dax's and the narrator's caption, Dax's
// race card).
//
// Pure: no DOM, no clock, no Math.random.
import { NOTES, arrange, handsOn, leads } from '../../waterfront/loops/front.mjs';

/** front()'s answer: which one thing of the column the player sees now (0: none of it). */
export const LOOPS_FRONT = Object.freeze({ none: 0, [NOTES]: 1, 'request-card': 2, 'bigtip-card': 3, 'gigs-tracker': 4 });

/** The column. `talking()`: hud.js `const talking = () => Boolean(captionWords() || part('race-card'));`, the host's. */
export function createLoopsHud({ talking = () => false } = {}) {
  // (hud.js `const placed = []; // { node, id, order, up, behind, marked, has(class) }`: the notes' layer first, as loops/index.js
  // places it before the modules attach, then the modules' cards in MODULES order)
  const placed = [];
  // (hud.js `let hold = null, hidden = null, card = null, quiet = false, calm = false, rolling = false, rest = false;`)
  let hidden = null, hold = null, card = null, calm = false, rest = false;
  let front = null;
  const thing = (id) => placed.find((t) => t.id === id) ?? null;

  /** hud.js slot('left', node, { order }): `placed.push({ node, id: node.id, order, up: false, behind: false, marked: false, has: (c) => node.classList.contains(c) })`. */
  function slot(node) {
    placed.push({ node, id: node.id, up: false, there: false, behind: false, marked: false, has: (c) => Boolean(node.has?.(c)) });
  }
  slot({ id: NOTES, there: () => true, calm: false });

  /** hud.js update(state), once a frame before the modules: `const off = !hud || hud.hidden || q;` (the game's HUD never hides on
   *  the drive: off in the quiet alone), then the column's hold, card and calm, and `rest = Boolean(state?.rest);`. */
  function update(state) {
    hidden = Boolean(state?.quiet);
    hold = Boolean(state?.hold);
    card = Boolean(state?.card);
    calm = Boolean(state?.calm);
    rest = Boolean(state?.rest);
  }

  /**
   * hud.js arrangeCards, once a frame after the modules' own frames. `note`: 'up' while a note shows, 'going' while the last one
   * fades out (hud-notes/index.js: `old.classList.add('out'); setTimeout(() => old.remove(), 260);`), else null.
   */
  function arrangeCards(note = null) {
    // (`if (hidden) { front = null; return; }`)
    if (hidden) { front = null; return; }
    for (const t of placed) {
      // (`t.there = !t.node.hidden; t.up = t.there && (!calm || t.node.dataset.calm === 'now');`)
      t.there = Boolean(t.node.there());
      t.up = t.there && (!calm || Boolean(t.node.calm));
    }
    // (`front = arrange(placed, note, rest, talking());` and the marks: `t.node.toggleAttribute('data-behind', t.behind)`)
    front = arrange(placed, note, rest, talking());
    for (const t of placed) if (t.behind !== t.marked) t.marked = t.behind;
  }

  /** hud.js shows(node, cls): `if (hidden !== false || hold || card || (calm && node.dataset.calm !== 'now') || coveredByCaption()) return false;
   *  return leads(placed, node.id, cls, rest, talking());` */
  function shows(id, cls = null) {
    const t = thing(id);
    if (hidden !== false || hold || card || (calm && !t?.node.calm)) return false;
    return leads(placed, id, cls, rest, talking());
  }
  /** hud.js onScreen's part the column decides: `shows(node) && !node.hasAttribute('data-behind')`. */
  function standing(id) {
    const t = thing(id);
    return Boolean(t) && shows(id) && !t.marked;
  }
  /** The thing waits behind another now (hud.js: its node's data-behind, which the gigs' line reads). */
  const behind = (id) => Boolean(thing(id)?.marked);
  /** hud.js `const onScreen = (node) => !node.hidden && shows(node) && !node.hasAttribute('data-behind');` */
  const onScreen = (id) => Boolean(thing(id)?.node.there()) && standing(id);
  /** hud.js `const notesCovered = () => Boolean(front && handsOn(front.id, front.has)) || talking() || coveredByCaption();` */
  const notesCovered = () => Boolean(front && handsOn(front.id, front.has)) || Boolean(talking());

  /** What hud.js's CSS leaves of this thing on the screen: the column shown (`#loops-hud[hidden]`), not all of it hidden by a card
   *  of the game's (`#loops-hud.card .loops-col>*`) nor by the calm screen, the notes alone in a hold (`#loops-hud.hold
   *  .loops-col>:not([data-hold=keep])`), its node shown, and not waiting behind another (`.loops-col>[data-behind]`). */
  function visible(id) {
    const t = thing(id);
    if (!t || hidden !== false || card || (calm && !t.node.calm)) return false;
    if (hold && id !== NOTES) return false;
    // (`drawn()`: what the thing's own CSS shows of its node, where that is more than not hidden: the gigs' button shows only with a
    // line up, tracker.js `#gigs-tracker{...display:none...}` and `#gigs-tracker.one{display:block}`)
    return Boolean(t.node.drawn ? t.node.drawn() : t.node.there()) && !t.marked;
  }
  /** The one thing the player sees now (LOOPS_FRONT): the note while `noteUp` (a note card is up) and the notes are visible, else
   *  the card of the column that is. */
  function frontNow(noteUp = false) {
    if (noteUp && visible(NOTES)) return LOOPS_FRONT[NOTES];
    for (const t of placed) if (t.id !== NOTES && visible(t.id)) return LOOPS_FRONT[t.id] ?? 0;
    return LOOPS_FRONT.none;
  }

  return {
    slot, update, arrange: arrangeCards, shows, standing, behind, onScreen, notesCovered, visible, front: frontNow,
    info: () => ({ hidden, hold, card, calm, rest, front: front?.id ?? null, behind: placed.filter((t) => t.marked).map((t) => t.id), up: placed.filter((t) => t.up).map((t) => t.id) }),
  };
}
