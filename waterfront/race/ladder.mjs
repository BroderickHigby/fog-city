// The race ladder (Broderick, 2026-12-15: "make the races progressively harder and you only get 500 for
// second and then you lose money in fourth place or more"). Pure: no three.js, no DOM.
//
// Every course but the north course (Race Dax: his own $1,000 wager, the Presidio chase after it) and
// the opening race (a guided first run that pays $1,000 for finishing) has a level, 1 to LEVELS, in
// courses.mjs. A higher level is a harder race: the field drives it at a higher pace (the course's
// `pace`, set by the balance table so the race test driver's mean place rises with the level,
// ladder.spec-node.mjs). What a ladder race pays goes by the player's place alone, in place of the
// Dax wager and the purse:
//  - 1st: PRIZE.first, and PRIZE.firstStep more for each level above 1 (a harder race pays more);
//  - 2nd: $500; 3rd: $200;
//  - 4th or worse: the player pays, more the further back (PRIZE.back over the field of eight, spread over a
//    bigger one: in 24 cars the last fifth pays what 7th and 8th of eight do), as leaving the race does.

export const PRIZE = Object.freeze({
  first: 100000, // cents, level 1
  firstStep: 25000, // cents more for each level above 1
  second: 50000,
  third: 20000,
  // (4th, 5th, 6th, 7th and 8th: what the player pays, cents)
  back: Object.freeze([-25000, -50000, -75000, -100000, -100000]),
});
/** Leaving a ladder race after Go costs what last place does (forfeit.mjs books it). */
export const FORFEIT_CENTS = 100000;

/** What a ladder race of `level` pays the player for finishing at `position` (1 is first) of `cars`, cents: negative is owed. */
export function prizeFor(position, level, cars = 8) {
  if (!(level >= 1) || !(position >= 1)) return 0;
  if (position === 1) return PRIZE.first + PRIZE.firstStep * (Math.round(level) - 1);
  if (position === 2) return PRIZE.second;
  if (position === 3) return PRIZE.third;
  return PRIZE.back[Math.min(Math.floor((position - 4) * PRIZE.back.length / Math.max(PRIZE.back.length, cars - 3)), PRIZE.back.length - 1)];
}

/** "$1,250" for 125000 cents (whole dollars; the sign is the caller's). */
export const dollars = (cents) => '$' + Math.round(Math.abs(cents) / 100).toLocaleString('en-US');

/** The ladder line for a course's level: "Level 3 · 1st $1,500 · 2nd $500 · 3rd $200 · 4th or worse you pay". */
export function prizeLine(level) {
  return 'Level ' + level + ' · 1st ' + dollars(prizeFor(1, level)) + ' · 2nd ' + dollars(PRIZE.second) + ' · 3rd ' + dollars(PRIZE.third) + ' · 4th or worse you pay';
}

/** What the line says the player got: "You win $500." or "You pay $250." (nothing at 0). */
export function prizeResult(cents) {
  return cents > 0 ? 'You win ' + dollars(cents) + '.' : cents < 0 ? 'You pay ' + dollars(cents) + '.' : '';
}

/** The level a race on `course` is run for: 0 off the ladder, or when it is run for Dax's stake (the daily shift). */
export const raceLevel = (course, daxStake = false) => (daxStake ? 0 : course?.level ?? 0);

/** The ladder: courses with a level, easiest first. */
export function ladderOf(courses) {
  return courses.filter((c) => c.level >= 1).slice().sort((a, b) => a.level - b.level);
}
