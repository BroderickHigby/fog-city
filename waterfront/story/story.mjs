// The story (issue 573): one order for the big games of the city, one reason for each, and always one that comes next. Pure.
//
// The player is the last human cab driver of San Francisco. Dax wants robots to drive every car, and bets $1,000 that the player loses
// (the opening race). His engineer walks out, his robotaxi goes wild, he sends a cake that ticks, his gold lies on Alcatraz, he pushes
// the button that turns everybody into a robot, and in the end it is the player against Dax.
//
// Little is told, and nothing has to be read: `why` stands where a mission is offered, `dax` is what he says once it is won.
// A chapter is over when it is won, or when it was begun TRIES times: nobody has to win one, or finish one, to see the next.
export const CHAPTERS = Object.freeze([
  { id: 'getaway', why: 'Dax’s engineer quits. Help her run!', dax: 'She took my whole roadmap!' },
  { id: 'robotaxi', why: 'Dax’s first robotaxi went wild', dax: 'It was only a beta!' },
  { id: 'bomb', why: 'Dax sent you a gift. It ticks.', dax: 'You kept my cake?' },
  { id: 'heist', why: 'Dax hides his gold on Alcatraz', dax: 'That gold was my runway!' },
  { id: 'robot-night', why: 'Dax pushed the robot button', dax: 'Fine. You and me. One race.' },
  { id: 'last-race', why: 'Dax against you. His car is the prize.', dax: 'Fine. Take the Spider. I’m pivoting to scooters.' },
].map(Object.freeze));
/** At most so many words in a line of the story, and letters on its card. */
export const LIMITS = Object.freeze({ words: 8, letters: 40 });
/** Begun so often without a win, a chapter is over (the last race never is: only a win ends the story). */
export const TRIES = 2;
export const LAST = 'last-race';
const KEY = 'fogcity.story.v1';

/** `store`: localStorage or null. `on: false`: there is no story, and every question about it is answered with null. */
export function createStory(store = null, { on = true, chapters = CHAPTERS } = {}) {
  let kept = { tries: {}, won: {} };
  try {
    const read = JSON.parse(store?.getItem(KEY) ?? 'null');
    if (read && typeof read === 'object') for (const c of chapters) {
      if (read.won?.[c.id] === true) kept.won[c.id] = true;
      if (Number.isInteger(read.tries?.[c.id]) && read.tries[c.id] > 0) kept.tries[c.id] = read.tries[c.id];
    }
  } catch { /* damaged, or a private window: it begins again */ }
  const write = () => { try { store?.setItem(KEY, JSON.stringify(kept)); } catch { /* this session only */ } };
  const known = (id) => chapters.find((c) => c.id === id) ?? null;
  const passed = (id) => kept.won[id] === true || (id !== LAST && (kept.tries[id] ?? 0) >= TRIES);
  const over = () => kept.won[LAST] === true;
  /** The chapter that comes next among those that are here (`has(id)`), or null: the story is over, or nothing of it is left. */
  const next = (has = () => true) => (on && !over() ? chapters.find((c) => !passed(c.id) && has(c.id)) ?? null : null);
  return {
    next, over, passed,
    /** May the last race be offered yet? Once every other chapter that is here is over, and from then on. */
    lastOpen: (has) => on && (over() || chapters.every((c) => c.id === LAST || passed(c.id) || !has(c.id))),
    why: (id) => (on && !kept.won[id] ? known(id)?.why ?? null : null),
    /**
     * A mission has ended, won or not (one that was left counts as a try). Returns what Dax says about it, or null: he speaks at the
     * first win of a chapter only.
     */
    ended(id, won) {
      const c = on ? known(id) : null;
      if (!c || kept.won[id]) return null;
      if (won) kept.won[id] = true; else kept.tries[id] = (kept.tries[id] ?? 0) + 1;
      write();
      return won ? c.dax : null;
    },
    /** For the small row of dots: one word for each chapter that is here, 'done' | 'next' | 'open'. */
    steps(has = () => true) {
      const now = next(has);
      return on ? chapters.filter((c) => has(c.id)).map((c) => (passed(c.id) ? 'done' : c === now ? 'next' : 'open')) : [];
    },
    /** The story from its beginning. */
    again() { kept = { tries: {}, won: {} }; write(); },
  };
}
