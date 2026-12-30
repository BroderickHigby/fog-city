// Getaway driver, what it is worth and what it says. Pure.
//
// The stranger's bag is the whole game: $500 are in it when they jump in. Each ram of the black cars knocks some of it out of the
// window, and whoever stands still has a hand in the bag. An empty bag is the end. Get rid of all four cars and what is left is yours.
// They are hard to get rid of: they ram, cut in front and brake, and throw spike strips that flatten your tires.
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const GAME = Object.freeze({
  /** The cars that hunt you, what is in the bag, what a ram costs, and what standing still costs (dollars, each `grabS` seconds). */
  cars: 4, bag: 500, ram: 35, grab: 100, grabS: 3,
  /** The longest it goes on (s): by then they are far from their office. */
  mostS: 180,
  /** So much left (dollars) with all of them out: three stars. */
  three: 350,
});

/** How they hunt (missions/chase/pack.mjs rules): three at once from the start and all four soon, rams that follow one another fast and
 *  hard, four knocks (two hard ones) to put one out, and they look for you a long time. One at a time goes past you, cuts in and brakes, and as it cuts in
 *  it throws a spike strip across your way: `spikes` in a hunt. */
export const HUNTERS = Object.freeze({
  together: [[0, 3], [12, 4]], catchUp: 16, up: 11,
  restS: [0.5, 1.1], firstS: 0.2, hornS: 0.3, ramV: 5.5, rams: 3, turnS: 12, tailS: 0.5, readyV: 8,
  hits: 6, hard: 9, trade: true, sightM: 170, blindS: 9,
  block: true, blockFirst: 7, blockRest: 5, spikes: 5,
});
/** How heavy one of them is for the player's car (kg; the player's is 1,400): a ram throws you about. */
export const HUNTER_KG = 1500;
/** A spike strip: so wide across the street and so deep (m); it lies so long (s). Flat tires: so long (s), held under so much speed (m/s:
 *  29 mph), braking it down by so much a tick (m/s), and the nose wanders (rad/s). */
export const SPIKES = Object.freeze({ wide: 5.6, deep: 0.5, lieS: 30, flatS: 15, most: 13, dv: 0.22, wobble: 0.05 });

/** Did the car go over the strip between `from` and `to` ({ x, z }, the car's middle)? A strip: { x, z, heading } (the way across which
 *  it lies). The car is 2 m wide. */
export function overStrip(strip, from, to) {
  const f = [Math.sin(strip.heading), -Math.cos(strip.heading)], r = [Math.cos(strip.heading), Math.sin(strip.heading)];
  const a0 = (from.x - strip.x) * f[0] + (from.z - strip.z) * f[1], a1 = (to.x - strip.x) * f[0] + (to.z - strip.z) * f[1];
  const half = SPIKES.deep / 2 + 0.3;
  if (!(Math.abs(a1) < half || (a0 < 0) !== (a1 < 0)) || Math.abs(a1 - a0) > 12) return false;
  const k = a1 === a0 ? 1 : Math.max(0, Math.min(1, a0 / (a0 - a1))), x = from.x + (to.x - from.x) * k, z = from.z + (to.z - from.z) * k;
  return Math.abs((x - strip.x) * r[0] + (z - strip.z) * r[1]) < SPIKES.wide / 2 + 1;
}

/** What is in the bag when it ends. The ram that puts the last of them out does not take the last of the money: who has lost all four
 *  never wins "$0". `had`: what was in it at the end of the moment before. */
export const left = (how, bag, had) => (how === 'free' && bag <= 0 ? had : bag);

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
    case 'spikes': return 'Spikes!';
    case 'flat': return 'Flat tires!';
    default: return null;
  }
}
