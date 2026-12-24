// What the mixer's guests say (waterfront/mixer): the pitch a guest corners the player with, the bark when they spot
// the player, the line when they give up, the line when they leave happy, and the run's last line. Short: the card
// shows two lines on a desktop, one on a phone. The satire is aimed at venture and networking culture only; nobody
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

/** The pitch a guest corners the player with (the brief's four first). */
export const PITCHES = Object.freeze([
  'Quick question: have you thought about tokenizing that?',
  "Love the energy. Let's circle back.",
  "What's your moat?",
  "Here's my calendar link.",
  'Have you tried making it agentic?',
  "We're thesis-driven. The thesis is vibes.",
  "I'd love to pick your brain. Just the front part.",
  'Are you raising? You look like you\u2019re raising.',
  "We're founder-friendly. Here's a 40-page term sheet.",
  'What would this look like at ten times the burn?',
  'Can I get a warm intro to your cofounder?',
  "I was a founder once. For a weekend.",
  'Send me the deck. No, the other deck.',
  "Let's take this offline. Here's my online.",
  'Is this a venture-scale cab?',
  'Quick sync? Thirty minutes, tops. Sixty.',
  "Have you considered pivoting to whatever's hot?",
  "We don't lead. We follow, but early.",
  "I only invest in what I've already invested in.",
  'This vest? Fund three. Very limited.',
]);

/** When a guest spots the player ("!"). */
export const SPOTS = Object.freeze(['Hey! Got a sec?', 'Oh! You! Hi!', 'Quick question!', 'Wait, I know you!', 'Hey, founder!', 'Got two minutes?']);
/** When a guest has a look ("?"). */
export const LOOKS = Object.freeze(['Is that\u2026?', 'Don\u2019t I know you?', 'Is that a founder?', 'Hmm?']);
/** When a guest gives up the chase. */
export const LOSES = Object.freeze(['Must\u2019ve been a recruiter.', 'Thought it was someone from my cohort.', "I'll find them on my feed.", 'Huh. Lost them.']);
/** When a guest has had their say and goes back to the party. */
export const LEAVES = Object.freeze(["Great chat. Very aligned.", "I'll send a calendar invite.", 'Love it. Circling back.', 'Ping me. Or I\u2019ll ping you. Twice.']);
/** The one on the phone call, pacing. */
export const PHONE = Object.freeze(["We're oversubscribed. Basically.", 'No, the round is hot. Lukewarm.', 'Tell them we have a term sheet. Morally.']);

/** The run's last line, by how it ended. */
export const ENDS = Object.freeze({
  unseen: ['Not one brain picked.', 'Not one calendar link. A legend.', 'Nobody saw a thing.'],
  clean: ['Nobody got a word in.', 'Never cornered. Very hard to get time with.', 'Your brain is intact.'],
  escaped: ['Your brain is slightly picked.', 'Only a little synergy on you.', 'Mostly unpicked.'],
  caught: ["You're in a quick sync now."],
  late: ['You took it behind the coffee cart.', 'You took it between two vests.'],
  left: ['Nobody noticed. That\u2019s networking.'],
});

/** One of `list`, picked by a number in [0, 1). */
export const pick = (list, u) => list[Math.min(list.length - 1, Math.floor(Math.max(0, u) * list.length))];
