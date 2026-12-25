// What the mixer's guests say (waterfront/mixer): the pitch a guest corners the player with, the bark when they spot
// the player, the line when they give up, the line when they leave happy, and the run's last line. Each is a few words:
// this is a game of hiding, and a line is read in passing or not at all. The satire is aimed at venture and networking culture only; nobody
// is a real person (one common first name each, and a role), and no fund, firm or product is named.
// Pure: no DOM.

/** A guest's first name (common, no surname). */
export const NAMES = Object.freeze([
  'Brett', 'Chad', 'Tyler', 'Kyle', 'Grant', 'Trent', 'Logan', 'Blake', 'Derek', 'Hunter', 'Spencer', 'Garrett',
  'Kelsey', 'Brooke', 'Paige', 'Lindsay', 'Morgan', 'Whitney', 'Courtney', 'Taylor', 'Jordan', 'Avery', 'Reese', 'Sloane',
]);

/** What each guest does for a living (shown with the name: "Brett, a seed partner"). */
export const ROLES = Object.freeze([
  'a seed partner', 'a pre-seed scout', 'a solo GP', 'an angel', 'a platform lead', 'a principal', 'an LP',
  'a growth partner', 'a venture fellow', 'a fund-of-funds person', 'a micro-VC', 'a "former founder"',
]);

/** The pitch a guest corners the player with: five words at most. */
export const PITCHES = Object.freeze([
  'Have you tokenized it?', "Love it. Let's circle back.", "What's your moat?", "Here's my calendar link.", 'But is it agentic?', 'Our thesis is vibes.',
  'Can I pick your brain?', 'You look like you\u2019re raising!', 'Founder-friendly! Sign here.', 'Now do it 10x.', 'Got a warm intro?', 'I founded once. One weekend.',
  'No, the other deck.', "Let's take this offline.", 'Is your car venture-scale?', 'Quick sync? Sixty minutes.', 'Have you tried pivoting?', 'We follow. But early.',
  'This vest? Fund three.', 'Be my lead investor?',
]);

/** When a guest spots the player ("!"). */
export const SPOTS = Object.freeze(['Got a sec?', 'Oh! You! Hi!', 'Quick question!', 'I know you!', 'Hey, founder!', 'Two minutes!']);
/** When a guest has a look ("?"). */
export const LOOKS = Object.freeze(['Is that\u2026?', 'A founder?', 'Hmm?']);
/** When a guest gives up the chase. */
export const LOSES = Object.freeze(['Just a recruiter.', 'Huh. Gone.', "I'll email them."]);
/** When a guest has had their say and goes back to the party. */
export const LEAVES = Object.freeze(['Great chat!', 'Very aligned.', 'Circling back!', "I'll ping you. Twice."]);
/** The one on the phone call, pacing. */
export const PHONE = Object.freeze(['Oversubscribed. Basically.', 'The round is lukewarm.', 'A moral term sheet.']);

/** The run's last line, by how it ended. */
export const ENDS = Object.freeze({
  unseen: ['Nobody saw a thing', 'Like fog'],
  clean: ['Brain fully intact', 'Too fast for small talk'],
  escaped: ['Brain slightly picked', 'A little synergy on you'],
  caught: ['Stuck in a quick sync'],
  late: ['You took it here'],
  left: ['Nobody noticed'],
});

/** One of `list`, picked by a number in [0, 1). */
export const pick = (list, u) => list[Math.min(list.length - 1, Math.floor(Math.max(0, u) * list.length))];
