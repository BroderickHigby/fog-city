// Does the visitor want the game yet, and is its start through?
//
// A page that asks for the city as it opens (an app, an invitation, a link with a start of its own) wants it from the first moment. A web visit
// that stops at the start menu (./online.js) wants it from the press on. Until then the game loads behind the menu (../load-time/early-game.mjs):
// nobody hears it, it answers no key and asks no server, and what went wrong is said at the press. (The count of visitors, the reports of
// faults and the question which app "Connect your Strava" signs in with go out before it too.)
// While the game begins like that it pauses between its parts. What runs by itself (a part's own loop of frames) begins when the start is
// through: before that a part may ask for one that is not made yet.

/** A gate, open at first. What waits for it runs when it opens, one after the other (`each`): one that fails does not stop the next. */
export function createGate(each = (run) => { Promise.resolve().then(run); }) {
  let open = true, waiting = [];
  return {
    isOpen: () => open,
    whenOpen(run) { if (open) run(); else waiting.push(run); },
    shut() { open = false; },
    /** -> a promise. With an `each` of microtasks (the usual one) all that waited has run when it is kept; with one task a part it has only been told to. */
    open() {
      open = true;
      const due = waiting;
      waiting = [];
      for (const run of due) each(run);
      return Promise.resolve();
    },
  };
}

/** What waited for the press begins one part a task: the press itself is answered first, and a race that starts with it does not stop for all of them at once. */
const oneATask = (run) => { setTimeout(run, 0); };
const asked = createGate(oneATask), answered = createGate(), through = createGate(), stands = createGate(oneATask);
export const { isOpen: isAsked, whenOpen: whenAsked } = asked;
/** The press has its answer on the screen, the loading photo with its bar. From then on the start holds the page as long as it likes, and not before: it is
 *  often in the middle of its work at the press, and on a slow computer the photo came 3.6 s later. */
export const { isOpen: isAnswered, whenOpen: whenAnswered } = answered;
/** The page's answer was drawn: a frame later. No frames come in a tab behind another one: there after this long (ms), */
export const ANSWER_MS = 100;
/** and in one that somebody looks at after this long at the latest: when the graphics process is busy, the frame with the photo comes late, and full speed would begin before it. */
export const LATE_MS = 1000;
/** The page offers the game first, and the visitor presses. whenAsked(run): then, and at once where the game is wanted already. */
export const offerGame = () => { asked.shut(); answered.shut(); stands.shut(); };
export function askForGame({ frame = globalThis.requestAnimationFrame, later = setTimeout } = {}) {
  asked.open(); stands.open();
  if (answered.isOpen()) return;
  // (what a frame asks for is done before it is drawn, and a timer comes behind it)
  frame?.(() => { later(answered.open, 0); });
  later(answered.open, globalThis.document?.hidden === false ? LATE_MS : ANSWER_MS);
}
/** main.js: the city shows. whenStands(run): what a drive needs soon and the city does not. Behind the start menu it begins when the city is
 *  complete there, so that a race that is asked for then has it already. With the press at the latest, and at once where the game is wanted already. */
export const { whenOpen: whenStands, open: cityStands } = stands;
/** main.js: the start of the game begins, and it is through. whenThrough(run): at once where no start is on its way. */
export const { whenOpen: whenThrough, shut: startBegins, open: startIsThrough } = through;

/** The game's keys (page-wide listeners that come after this one) are silent until both gates are open. Those of the first page come before it. */
export function holdKeys(page = window, gates = [asked, through]) {
  const hold = (e) => { if (!gates.every((gate) => gate.isOpen())) e.stopImmediatePropagation(); };
  for (const name of ['keydown', 'keyup']) page.addEventListener(name, hold);
}
