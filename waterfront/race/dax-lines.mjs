// Race Dax M5, "Dax talks": the lines the race story adds to the ones the race reducer already says
// (state.mjs LINES: the challenge, the countdown, the leads, the win and the loss). The text is the
// race plan's taunt script (section 3), numbered as there. Each trigger has a priority (3 result and
// chase outcomes, 2 events, 1 colour) and a cooldown in seconds. Pure data.

export const DAX_LINES = Object.freeze({
  // He passes the player (the player is overtaken).
  heOvertakes: { priority: 2, cooldown: 12, lines: ['This view of you in my mirror? Ten out of ten.', 'Keep the change, cabbie. And the distance.', 'You\'re in my slipstream. That\'s as close as you get to my network.', 'This is my moat. It\'s called being in front.', 'Is that you back there? I thought it was a mailbox.'] },
  // The player passes him (he is overtaken).
  youOvertake: { priority: 2, cooldown: 12, lines: ['Okay, that pass was rude. I respect it. I hate it.', 'That cab has no business being that fast. Who\'s your investor?', 'You\'re ahead? Check your telemetry. Then check mine.', 'Enjoy it. I\'m A/B testing losing.', 'Slow down! You\'ll scare the investors. I mean me.'] },
  // The player's car hits a wall, a post or a car hard.
  youCrash: { priority: 2, cooldown: 10, lines: ['That wall had the right of way.', 'Curb rash on a taxi. It\'s a look.', 'Fail fast, they said. Not into a wall.', 'Bold line. The lamp post disagreed.', 'Was that on purpose? Pretend it was on purpose.', 'The city thanks you for testing that pole.'] },
  // His own car hits something (a wall, a post) hard.
  heCrashes: { priority: 2, cooldown: 12, lines: ['I meant to do that. It\'s called a pivot.', 'That corner moved. Somebody moved that corner.', 'I\'m fine! The asset is fine! Mostly!', 'That was a stress test. We passed. Mostly.'] },
  // His seeded mistake (late braking, a lift).
  heSlips: { priority: 1, cooldown: 20, lines: ['Brakes are a mindset. Mine was elsewhere.', 'Brief setback. I\'ll blog about it.'] },
  // A good drift by the player (level 2 or 3).
  youDrift: { priority: 1, cooldown: 15, lines: ['Okay, that slide was clean. Who taught a cab to do that?', 'Sideways in a taxi. My whole worldview just understeered.', 'Smoke off a taxi. Now I\'ve seen everything.', 'Fine. That was pretty. I\'m still better looking.'] },
  // The player fires boost.
  youBoost: { priority: 1, cooldown: 15, lines: ['Where did a cab get boost? Is that street legal? Is anything?', 'Oh, we\'re burning runway now.', 'Whoa. Somebody closed a round.', 'Go on, spend it all. Classic first-time founder.'] },
  // He fires boost.
  heBoosts: { priority: 1, cooldown: 15, lines: ['Boost on. This is what a ten-x looks like.', 'Hold my oat milk.', 'Deploying capital.', 'Scaling. Scaling. Scaling!'] },
  // The last 400 m with the cars close.
  close: { priority: 2, cooldown: 999, lines: ['This is too close. I did not model this scenario.', 'Don\'t you dare. I already spent this money.', 'Photo finish! I photograph better. That should count.'] },
  // The player hits a person (a gentle push): never a joke.
  people: { priority: 3, cooldown: 20, lines: ['Hey. Careful with the people. Not funny.', 'Watch the crosswalk. I mean it. People first.'] },
  // The chase (M6).
  chaseStartHunt: { priority: 3, cooldown: 0, lines: ['Fine, the grand is yours. Two hundred says you can\'t catch me.', 'Winner\'s bonus is in the Presidio. Come and get it.'] },
  chaseStartRun: { priority: 3, cooldown: 0, lines: ['You owe me a grand. Run if you like. I know where the Presidio ends.', 'Leaving without paying? Make it to Fort Point and we\'ll call it even.'] },
  chaseCloseHunt: { priority: 2, cooldown: 8, lines: ['Back off! This car is a lease!', 'No touching. The deposit on this thing is unreal.', 'Personal space! I have a brand to protect.'] },
  chaseCloseRun: { priority: 2, cooldown: 8, lines: ['Right behind you, cabbie. Like a recurring invoice.', 'I can read your meter from here.', 'Pull over. Let\'s talk payment terms.'] },
  chaseGapHunt: { priority: 1, cooldown: 15, lines: ['Losing you! This is the best part of my week.', 'Is that a taxi in my mirror or a rounding error?'] },
  chaseGapRun: { priority: 1, cooldown: 15, lines: ['Where did you learn to drive like that? Never mind. Stop.', 'Fine, run. Interest compounds.'] },
  chaseHalfway: { priority: 1, cooldown: 0, lines: ['Halfway. I can smell the exit.', 'Crissy Field! Lovely. Can\'t stop. Being chased.'] },
  chasePresidio: { priority: 1, cooldown: 0, lines: ['Welcome to the Presidio. I come here to think. Not today.'] },
  chaseMarine: { priority: 1, cooldown: 0, lines: ['The bridge is right there. Take a photo. From back there.'] },
  caughtHunt: { priority: 3, cooldown: 0, lines: ['You caught me. Two hundred more. That was my lunch budget.', 'Okay, okay. Hands off the paint. I\'m pulling over.'] },
  escapedHunt: { priority: 3, cooldown: 0, lines: ['You keep the grand. The two hundred stays with me. It\'s vesting.', 'And I\'m gone. Like my last startup.'] },
  caughtRun: { priority: 3, cooldown: 0, lines: ['Caught you. The thousand stands. I accept tips.', 'Gotcha. A grand, as agreed. Nice try, though.'] },
  escapedRun: { priority: 3, cooldown: 0, lines: ['Fine. We\'re even. Tell no one a taxi lost me.', 'You got away. The grand is forgotten. I\'m not crying, it\'s the fog.'] },
  letGoHunt: { priority: 3, cooldown: 0, lines: ['Letting me go? Wise. I bite. Financially.'] },
  letGoRun: { priority: 3, cooldown: 0, lines: ['Pulling over? Smart. The thousand stands.'] },
});

/** Every line (for the manifest and the specs): [{ id, trigger, text }]; the id is trigger + index. */
export function allLines() {
  const out = [];
  for (const [trigger, def] of Object.entries(DAX_LINES)) def.lines.forEach((text, i) => out.push({ id: trigger + '-' + i, trigger, text }));
  return out;
}
