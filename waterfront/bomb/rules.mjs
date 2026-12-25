// Bomb on board: when it goes off, what it pays and what it says. Pure.
//
// One rule, and it is the goal on the screen: stay above the speed. The bar is the fuse. Above the line it grows back; under the line it
// burns, the slower you are the faster, and when nothing of it is left: boom. A corner costs half of it. A yellow gate makes it whole at
// once. Three parts, each a little faster than the one before.
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const GAME = Object.freeze({
  /** The speed to stay above in each part (mph), and how long a part is (s). */
  lines: Object.freeze([50, 60, 70]), partS: 40,
  /** A whole fuse lasts so long just under the line, so long at a standstill, and takes so long to grow back (s). */
  nearS: 9, stillS: 7.5, growS: 4,
  /** It burns once the car has been above the line, or so long after "Floor it!"; and not in the first moments of a new part (s). */
  armS: 10, graceS: 3,
  /** So long under the line before it says so (s); and the last seconds are counted. */
  slowS: 0.3, countS: 3,
  /** What the cake is worth, and a gate, in dollars; so many gates are two stars, so many three. */
  cash: 250, gate: 15, most: 450, two: 6, three: 12,
});

/** The number that the speedometer shows. */
export const mphOf = (car) => Math.hypot(car?.speed ?? 0, car?.lateral ?? 0) * 2.23694;
/** So long a whole fuse lasts at this speed (s). */
export const lasts = (mph, line) => GAME.stillS + (GAME.nearS - GAME.stillS) * clamp(mph / line, 0, 1);

/**
 * The fuse. `step(dt, mph, line)`, each tick, says what happened: 'armed' (from now on it can burn), 'slow' (it burns), 3, 2, 1 (the
 * seconds that are left at this speed), 'boom', or null.
 */
export function createFuse() {
  let left = 1, armed = false, calm = 0, under = 0, waited = 0, told = false, count = GAME.countS + 1, over = false;
  return {
    get left() { return left; },
    get burning() { return under > 0 && !over; },
    armed: () => armed,
    step(dt, mph, line) {
      if (over) return null;
      const above = Math.round(mph) >= line;
      if (!armed) {
        if (!above && (waited += dt) < GAME.armS) return null;
        armed = true;
        return above ? 'armed' : null;
      }
      calm = Math.max(0, calm - dt);
      if (above || calm > 0) {
        left = Math.min(1, left + dt / GAME.growS); under = 0; told = false; count = GAME.countS + 1;
        return null;
      }
      under += dt;
      const lastS = lasts(mph, line);
      left = Math.max(0, left - dt / lastS);
      if (left <= 1e-9) { left = 0; over = true; return 'boom'; }
      if (!told && under >= GAME.slowS) { told = true; return 'slow'; }
      const n = Math.ceil(left * lastS);
      if (told && n < count && n <= GAME.countS) return (count = n);
      return null;
    },
    /** A gate: whole again. */
    fill() { if (!over) { left = 1; count = GAME.countS + 1; } },
    /** A new part: so long nothing burns. */
    grace(s) { calm = Math.max(calm, s); },
  };
}

/** How it ended: the cake got there, or not. `gates`: so many were driven through. */
export function settle({ won, gates }) {
  if (!won) return { won, title: 'Boom!', lines: ['Frosting everywhere!', gates ? 'Faster next time!' : 'Yellow gates save you!'] };
  return { won, title: 'It was cake!', stars: gates >= GAME.three ? 3 : gates >= GAME.two ? 2 : 1, cash: Math.min(GAME.most, GAME.cash + GAME.gate * gates), lines: [gates === 1 ? '1 gate' : gates + ' gates', 'The party is saved!'] };
}
/** "1:07", in whole seconds, the last one counted to its end. */
export const clock = (s) => { const n = Math.ceil(Math.max(0, s) - 1e-6); return Math.floor(n / 60) + ':' + String(n % 60).padStart(2, '0'); };
