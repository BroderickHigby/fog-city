// Getaway driver, what it is worth and what it says. Pure.
//
// The stranger's bag is the whole game: $500 are in it when they jump in. Each ram of the black cars knocks some of it out of the
// window, and whoever stands still has a hand in the bag. An empty bag is the end. Get rid of all four cars and what is left is yours.
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const GAME = Object.freeze({
  /** The cars that hunt you, what is in the bag, what a ram costs, and what standing still costs (dollars, each `grabS` seconds). */
  cars: 4, bag: 500, ram: 25, grab: 100, grabS: 3,
  /** The longest it goes on (s): by then they are far from their office. */
  mostS: 180,
  /** So much left (dollars) with all of them out: three stars. */
  three: 350,
});

/** How it ended: 'free' (all are out), 'range' (the time is up and you still drive), 'empty' (nothing left; `by`: the last of it went
 *  with a 'ram' or a 'grab'). */
export function settle({ how, by = 'ram', bag, seconds, out }) {
  if (how === 'empty') return by === 'grab' ? { won: false, title: 'Caught!', line: 'Never stop!' } : { won: false, title: 'They got it back!', line: 'Ram them first!' };
  const cash = clamp(Math.round(bag), 0, GAME.bag), kept = '$' + cash + ' left in the bag';
  if (how === 'range') return { won: true, title: 'You got away!', stars: 1, cash, lines: [kept, out + ' of ' + GAME.cars + ' cars out'] };
  return { won: true, title: 'You lost them!', stars: bag >= GAME.three ? 3 : 2, cash, lines: [kept, 'All ' + GAME.cars + ' in ' + clock(seconds)] };
}
/** "1:07" */
export const clock = (s) => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');

/**
 * The words in the middle for what just happened (missions/chase/pack.mjs), or null: most of it is seen, not said. `out`: how many are
 * out now; `hits`: how many of them the player has struck so far. Until the player has struck two, a car that draws level says what to
 * do and on which side.
 */
export function shout(event, { out = 0, hits = 0 } = {}) {
  switch (event.type) {
    case 'horn': return hits >= 2 || !event.side ? null : event.side < 0 ? '\u00ab Ram it!' : 'Ram it! \u00bb';
    case 'ram': return '-$' + GAME.ram;
    case 'grab': return '-$' + GAME.grab;
    case 'knock': return event.gone ? null : 'Hit!';
    case 'out': return out >= GAME.cars ? null : event.how === 'jump' ? 'Wrecked!' : out + ' down!';
    case 'lost': return out >= GAME.cars ? null : 'Lost one!';
    default: return null;
  }
}
