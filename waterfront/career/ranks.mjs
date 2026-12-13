// The cabbie ranks: thirty steps from the first day at the wheel to a legend of the fog. Pure: no DOM.
//
// A rank is reached at its `xp` (the total a driver has earned, waterfront/career/xp.mjs). The first comes
// with the first fare or the opening race; the things that can be done only once (every Playground medal,
// postcard, relic, block and district: about 203,000 XP, see ranks.spec-node.mjs) end at about rank 25;
// the last five are for the long haul of fares, races, gigs and flow.
// A new rank pays cash once (rewardCents): $100 for the early ones, $500 for the last.
// The titles and their lines are invented, in the voice of a San Francisco cab driver. No real brands, no
// real people. A title also sits on the HUD chip, so it stays under 20 letters.

const rank = (xp, title, line) => Object.freeze({ xp, title, line });

export const RANKS = Object.freeze([
  rank(0, 'Day-One Rookie', 'The meter works. So do you, apparently.'),
  rank(60, 'Meter Runner', 'The meter is running, and so are you.'),
  rank(250, 'Curb Hugger', 'You stop near the curb now. Near is a big word.'),
  rank(600, 'Hill Starter', 'You no longer roll back into the car behind.'),
  rank(1_100, 'Double Parker', 'Only for a minute. It is always only for a minute.'),
  rank(1_800, 'Fog Squinter', 'You can tell a stop sign from a seagull at forty feet.'),
  rank(2_700, 'Shortcut Hoarder', 'You know three alleys and you are not sharing.'),
  rank(3_800, 'Horn Poet', 'One tap says thanks. Two taps say race me.'),
  rank(5_200, 'Graveyard Shifter', 'At 3 a.m. the city belongs to you and the raccoons.'),
  rank(7_000, 'Rush Hour Regular', 'Traffic is a crowd that has not met you yet.'),
  rank(9_200, 'Cable Car Dodger', 'They have the right of way. And the tonnage.'),
  rank(12_000, 'Tip Jar Optimist', 'Smooth stops, quick trips, exact change in your dreams.'),
  rank(15_500, 'Seven Hills Hand', 'There are far more than seven. You have opinions on each.'),
  rank(19_500, 'Backseat Therapist', 'Riders tell you everything. You nod and take Gough.'),
  rank(24_500, 'Robotaxi Whisperer', 'You know what they will do next. They will stop.'),
  rank(30_500, 'Human Shortcut', 'Faster than the app says. The app is not from here.'),
  rank(37_500, 'Dispatch Darling', 'Dispatch saves the good fares for you now.'),
  rank(46_000, 'Gridlock Magician', 'Nobody saw how you got through. Neither did you.'),
  rank(56_000, 'Fleet Ace', 'The other cabs have started copying your lines.'),
  rank(68_000, 'Medallion Holder', 'It cost everything but the cab. It hangs on the mirror.'),
  rank(83_000, 'Fog Pilot', 'Instruments only. The instruments are your gut.'),
  rank(101_000, 'Crosstown Comet', 'Ocean Beach to the Ferry Building before the song ends.'),
  rank(123_000, 'Baron of the Hills', 'Every crest in town knows your undercarriage.'),
  rank(149_000, 'Night Mayor', 'Elected by nobody. Obeyed after midnight.'),
  rank(180_000, 'Dashboard Saint', 'Patron of late fares and impossible parking.'),
  rank(215_000, 'Keeper of Shortcuts', 'The map asks you for directions.'),
  rank(255_000, 'Algorithm\'s Nemesis', 'Somewhere a startup studies your routes and weeps.'),
  rank(300_000, 'Last Human Cabbie', 'The robots wave as you pass. Probably not sarcasm.'),
  rank(350_000, 'Sage of the Sunset', 'You have driven west until there was only ocean.'),
  rank(400_000, 'Legend of the Fog', 'They say the fog rolls in when your shift starts.'),
]);

export const MAX_RANK = RANKS.length;

const whole = (xp) => (Number.isFinite(xp) && xp > 0 ? Math.floor(xp) : 0);

/** The rank (1 to MAX_RANK) a total of `xp` has reached. */
export function rankOf(xp) {
  const have = whole(xp);
  let n = 1;
  while (n < MAX_RANK && have >= RANKS[n].xp) n++;
  return n;
}

/** The title of rank `n` (1 to MAX_RANK; anything else gives the nearest). */
export const titleOf = (n) => RANKS[Math.max(1, Math.min(MAX_RANK, Math.round(n) || 1)) - 1].title;

/**
 * Where a driver stands: { xp, rank, title, line, floor (the XP this rank began at), progress (0 to 1 on the way
 * to the next rank; 1 at the top), next: { rank, title, xp, need, cents } or null at the top }.
 */
export function standing(xp) {
  const have = whole(xp), n = rankOf(have), now = RANKS[n - 1], up = RANKS[n] ?? null;
  return {
    xp: have, rank: n, title: now.title, line: now.line, floor: now.xp,
    progress: up ? Math.max(0, Math.min(1, (have - now.xp) / (up.xp - now.xp))) : 1,
    next: up ? { rank: n + 1, title: up.title, xp: up.xp, need: up.xp - have, cents: rewardCents(n + 1) } : null,
  };
}

/** The cash a driver gets on reaching rank `n`, in cents: nothing for rank 1, $100 rising to $500. */
export function rewardCents(n) {
  if (!(n >= 2) || n > MAX_RANK) return 0;
  return (n <= 5 ? 100 : n <= 10 ? 150 : n <= 15 ? 200 : n <= 20 ? 300 : n <= 25 ? 400 : 500) * 100;
}

/** The cash for every rank after `from` up to `to` (one booking when several ranks come at once). */
export function rewardBetween(from, to) {
  let cents = 0;
  for (let n = Math.max(1, from) + 1; n <= Math.min(MAX_RANK, to); n++) cents += rewardCents(n);
  return cents;
}
