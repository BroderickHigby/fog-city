// The words of the angel stakes (waterfront/angel): the startups' one-line pitches and the headlines their stories
// are told in. Pure data. The names are not here: a startup's name is a head and a tail from content/name-parts.json
// (deals.mjs). Satire of the startup scene, aimed up at founders, investors and hype: no real company, product, fund
// or person, and nothing about money troubles, illness, drug use or crime. US spelling. A title is the startup's name
// and at most 24 more characters; {name} is the startup, {name's} its possessive, {district} its part of town.

/** One line each, under 70 characters. */
export const PITCHES = Object.freeze([
  'Like a coffee subscription, but the coffee is a large language model.',
  'An AI that writes your standup update, then goes to the standup.',
  'Agents that book meetings with other agents. No people needed.',
  'A smart fridge that only opens for the founders.',
  'A sidewalk robot that delivers one almond at a time.',
  'Sourdough starters, raised by a neural network.',
  'An inbox that turns every email into a shorter email.',
  'Kombucha, brewed by a swarm of agents.',
  'A pitch deck generator for pitch deck generators.',
  'An AI that apologizes for you, in your own voice.',
  'Self-driving office chairs, for offices with long hallways.',
  'A robot that folds laundry slowly, but with confidence.',
  'A water bottle that reminds you to raise a round.',
  'A meditation app that bills by the breath.',
  'A to-do list with a board of directors.',
  'Vertical farming in a closet, on a hill, in the fog.',
  'A drone that brings you a single fry.',
  'A calendar that turns your free time into meetings.',
  'Fog as a service. Premium fog, delivered every morning.',
  'An AI cofounder, for founders who already have two.',
  'Bespoke ice cubes, shipped overnight.',
  'Umbrellas on demand, delivered right after the rain.',
  'A chatbot that reads the terms and conditions, then agrees.',
  'A spreadsheet with feelings.',
  'Noise-canceling walls for open-plan offices.',
  'A wearable that tells you when you are tired of wearables.',
  'A doorbell that networks with your guests.',
  'A dating app for houseplants.',
  'Parking spots, but on a blockchain.',
  'A browser add-on that puts AI in front of every word.',
  'An app that rates the vibe of every crosswalk.',
  'A robot barista that asks about your weekend.',
  'Artisanal toast, sliced by lasers.',
  'A marketplace for empty meeting rooms, for other startups.',
  'Subscription socks, with an AI stylist for each foot.',
  'A model trained only on fortune cookies.',
  'A keyboard that autocompletes your feelings.',
  'Carbon-neutral servers in a Victorian attic.',
  'A chatbot for your chatbot, so both of them feel heard.',
  'Smart shoes that know where you meant to go.',
  'An AI that names other startups.',
  'An agent that waits on hold for you, then hangs up.',
  'Air quality alerts for your air quality alerts.',
  'A mailbox that forwards your mail to the cloud.',
  'A robot that holds your place in the brunch line.',
  'A collar that posts your dog\'s walks for it.',
  'Hoodies by subscription, for founders who left theirs at home.',
  'Cloud storage for your actual clouds.',
  'Weather forecasts for one block at a time.',
  'An app that turns your commute into a pitch.',
  'A tiny robot that waters one plant, very well.',
  'A doorbell that says no to recruiters.',
  'An AI sommelier for tap water.',
  'Quantum-safe sticky notes.',
  'A lamp that dims when the meeting runs long.',
  'A platform for platforms.',
  'Group chats, summed up into a smaller group chat.',
  'A sleep tracker that tracks how much you talk about sleep.',
  'Robot dog walkers, for robot dogs.',
  'A smart pen that only writes in bullet points.',
]);

/**
 * The headlines, by beat. hype, worry, flat and buzz tell a story on the way; the five endings close it.
 * `t` is the title (the startup's name and a verb), `l` the line under it.
 */
export const HEADLINES = Object.freeze({
  hype: Object.freeze([
    { t: '{name} pivots to AI', l: 'The valuation went up. The revenue did not.' },
    { t: '{name} raises a bridge', l: 'A bridge round, to the next bridge round.' },
    { t: '{name} is one to watch', l: 'Says a newsletter that {name} owns.' },
    { t: '{name} hires a vibes chief', l: 'Morale is up. So is the burn.' },
    { t: "{name's} demo works", l: 'The investors were stunned. So was the team.' },
    { t: '{name} has a waitlist', l: 'Ten thousand people want an app that is not built yet.' },
    { t: '{name} goes agentic', l: 'One new word in the deck. Three term sheets by lunch.' },
    { t: '{name} goes viral', l: 'A thread about waking up at 4 a.m. Signups tripled.' },
    { t: '{name} signs a pilot', l: 'With one team at a big company. The team is two people.' },
    { t: '{name} wins an award', l: 'Best Use of a Beanbag, three years running.' },
    { t: '{name} is marked up', l: 'A new round at twice the price. Nothing else changed.' },
    { t: '{name} opens an office', l: 'A second one, in a parklet on Valencia Street.' },
    { t: '{name} gets a mascot', l: 'A robot that hands out stickers on Market Street.' },
    { t: '{name} hits a milestone', l: 'One million downloads, most of them by its own tests.' },
    { t: '{name} is oversubscribed', l: 'Everyone wanted in. Nobody read the deck.' },
  ]),
  worry: Object.freeze([
    { t: '{name} adds a kombucha tap', l: 'The burn rate now has a flavor.' },
    { t: "{name's} cofounder leaves", l: 'To start a podcast about leaving.' },
    { t: '{name} pivots again', l: 'Same app, new font. Third time this year.' },
    { t: "{name's} runway shrinks", l: 'Nine months left. Six, with the snacks.' },
    { t: '{name} loses its customer', l: 'It was the founder\'s other startup.' },
    { t: '{name} goes offline', l: 'The servers ran on a laptop. The laptop went to Tahoe.' },
    { t: '{name} misses a deadline', l: 'The roadmap now just says soon-ish.' },
    { t: "{name's} growth stalls", l: 'The growth team was one very keen dog.' },
    { t: '{name} is still pre-revenue', l: 'For the third year in a row.' },
    { t: '{name} takes a down round', l: 'New investors paid less. The deck got longer.' },
    { t: '{name} renames itself', l: 'The new name has no vowels. Nobody can say it.' },
    { t: '{name} buys a boat', l: 'For team building. The team gets seasick.' },
  ]),
  flat: Object.freeze([
    { t: '{name} rebrands', l: 'The logo is now a slightly different circle.' },
    { t: '{name} moves offices', l: 'A bigger office, with fewer people in it.' },
    { t: '{name} has a quiet week', l: 'The roadmap says vibes. Nobody asked.' },
    { t: '{name} writes a manifesto', l: 'Eleven pages. The product is not in it.' },
    { t: '{name} holds an offsite', l: 'In Sausalito. They came back with a mission statement.' },
    { t: '{name} hosts a hackathon', l: 'The winning team built a better hackathon.' },
    { t: '{name} starts a podcast', l: 'Episode one: why we started a podcast.' },
  ]),
  // (told in place of a flat beat when the player's rides talked it up since the last headline)
  buzz: Object.freeze([
    { t: 'Riders talk up {name}', l: 'Word of mouth from your back seat. Buzz is up.' },
    { t: '{name} is a cab favorite', l: 'Riders in {district} will not stop talking about it.' },
    { t: 'Riders rave about {name}', l: 'Your riders keep bringing it up. Buzz is up.' },
  ]),
  fold: Object.freeze([
    { t: '{name} folds', l: 'The ping-pong table found a new home.' },
    { t: '{name} shuts down', l: 'The domain is for sale. So is the beanbag.' },
    { t: '{name} runs out of runway', l: 'The founders thank the journey.' },
    { t: '{name} winds down', l: 'Lessons learned: eleven. Revenue: none.' },
    { t: '{name} is no more', l: 'Its last post said: we are just getting started.' },
  ]),
  parts: Object.freeze([
    { t: '{name} is acqui-hired', l: 'The office plants were the real asset.' },
    { t: '{name} is sold for parts', l: 'Three laptops, a logo and a very good chair.' },
    { t: '{name} joins a bigger startup', l: 'The team stays. The product does not.' },
  ]),
  flatExit: Object.freeze([
    { t: '{name} sells at cost', l: 'Everyone gets their money back, and a hoodie.' },
    { t: '{name} merges with a rival', l: 'The new name is both names, with a hyphen.' },
    { t: '{name} buys itself back', l: 'The founders bought out the investors. Even money.' },
  ]),
  x2: Object.freeze([
    { t: '{name} is acquired', l: 'By a company twice its size. Your stake doubles.' },
    { t: '{name} sells to an old giant', l: 'They wanted the hoodies. You doubled your money.' },
    { t: '{name} exits quietly', l: 'Twice the money, and a press release.' },
  ]),
  x3: Object.freeze([
    { t: '{name} is bought out', l: 'A rival with more snacks paid three times the round.' },
    { t: '{name} lands a big buyer', l: 'The deal closed over oat milk lattes. Three times over.' },
    { t: '{name} is bought and shelved', l: 'The buyer only wanted the waitlist. Three times over.' },
  ]),
  x10: Object.freeze([
    { t: '{name} goes public', l: 'A robot rang the bell. Your stake is up tenfold.' },
    { t: '{name} is a unicorn', l: 'Bought for a fortune by a company that just found AI.' },
    { t: '{name} exits big', l: 'The founders bought a cable car. For the office.' },
  ]),
});

/** Fill a headline's slots. */
export const fill = (text, name, district = 'town') => text.replaceAll('{name\'s}', possessive(name)).replaceAll('{name}', name).replaceAll('{district}', district);
/** "Kelp Labs'" and "Fog AI's": a name that ends in s takes the apostrophe alone. */
export const possessive = (name) => (/s$/i.test(name) ? name + '\'' : name + '\'s');
