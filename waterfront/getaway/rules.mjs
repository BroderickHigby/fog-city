// Getaway driver, what it is worth and what it says. Pure.
//
// The stranger's bag is the whole game: $500 are in it when they jump in. Each ram of the black cars knocks some of it out of the
// window; an empty bag is the end. Get rid of all four cars and what is left is yours.
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const GAME = Object.freeze({
  /** The cars that hunt you, what is in the bag, and what a ram costs (dollars). */
  cars: 4, bag: 500, ram: 40,
  /** The longest it goes on (s): by then they are far from their office. */
  mostS: 180,
  /** So much left (dollars) with all of them out: three stars. */
  three: 320,
});

/** How it ended: 'free' (all are out), 'range' (the time is up and you still drive), 'empty' (nothing left) or 'caught' (you stood still). */
export function settle({ how, bag, seconds, out }) {
  if (how === 'empty') return { won: false, title: 'They got it back!', line: 'Ram them first!' };
  if (how === 'caught') return { won: false, title: 'Caught!', line: 'Never stop!' };
  const cash = clamp(Math.round(bag), 0, GAME.bag), kept = '$' + cash + ' left in the bag';
  if (how === 'range') return { won: true, title: 'You got away!', stars: 1, cash, lines: [kept, out + ' of ' + GAME.cars + ' cars out'] };
  return { won: true, title: 'You lost them!', stars: bag >= GAME.three ? 3 : 2, cash, lines: [kept, 'All ' + GAME.cars + ' in ' + clock(seconds)] };
}
/** "1:07" */
export const clock = (s) => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');

/**
 * The words in the middle for what just happened (missions/chase/pack.mjs), or null: most of it is seen, not said. `out`: how many are
 * out now; `hits`: how many of them the player has struck so far (the first times one draws level, it says what to do).
 */
export function shout(event, { out = 0, hits = 0, horns = 0 } = {}) {
  switch (event.type) {
    case 'horn': return hits === 0 && horns <= 3 ? 'Ram it!' : null;
    case 'ram': return '-$' + GAME.ram;
    case 'knock': return event.gone ? null : 'Hit!';
    case 'out': return out >= GAME.cars ? null : event.how === 'jump' ? 'Wrecked!' : out + ' down!';
    case 'lost': return out >= GAME.cars ? null : 'Lost one!';
    default: return null;
  }
}
