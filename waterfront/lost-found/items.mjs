// What riders leave in the cab (waterfront/lost-found): thirty things, each with its short name, a glyph, the line
// when it is found on the back seat, the owner's thank-you when it is given back, and the line it says on the shelf
// once it is kept. Satire of tech gadgets and startup life. Never a weapon, drugs, medicine, money or ID papers, and
// nothing that makes anyone a victim. Pure data: no DOM, no clock, no storage.
//
// The glyphs are plain text symbols (no color emoji): they stand in the HUD line, the notes' round badge, the map and
// the shelf. '\uFE0E' asks for the text form where a platform would draw a color emoji.

export const ITEMS = Object.freeze([
  {
    id: 'vibe-ring', name: 'Smart ring', glyph: '◍',
    found: 'A smart ring that tracks your vibes. It says yours are "pre-revenue".',
    thanks: 'My ring! My vibes flatlined the second I lost it.',
    shelf: 'Vibes today: pre-revenue. Try a nap.',
  },
  {
    id: 'badge', name: 'Conference badge', glyph: '▣',
    found: 'A badge from a conference about badges. It has three ribbons and a code for more badges.',
    thanks: 'My badge! Nobody believed I was on a panel.',
    shelf: 'SPEAKER · Panel: The Future of Panels.',
  },
  {
    id: 'napkin-deck', name: 'Napkin pitch deck', glyph: '✎',
    found: 'A pitch deck on a napkin. Slide 3 is a coffee ring labeled "market size".',
    thanks: 'My deck! That coffee ring is a forty-billion-dollar market.',
    shelf: 'Slide 1: napkins, but with AI.',
  },
  {
    id: 'pendant', name: 'Listening pendant', glyph: '◉',
    found: 'An always-listening pendant. It has already written a summary of your ride.',
    thanks: 'My pendant! It goes to my meetings so I don\'t have to.',
    shelf: 'Summary of this shelf: dusty, quiet, two stars.',
  },
  {
    id: 'hoodie', name: 'Slogan hoodie', glyph: '◠',
    found: 'A hoodie that says "Ship It" on the front and "Then Fix It" on the back.',
    thanks: 'My hoodie! That\'s our whole engineering culture.',
    shelf: 'Ship it. (Then fix it.)',
  },
  {
    id: 'vest', name: 'Fleece vest', glyph: '▽',
    found: 'A fleece vest with a venture fund\'s logo on it. Wear it and strangers pitch you.',
    thanks: 'My vest! Without it I\'m just a person in a shirt.',
    shelf: 'Warmth: medium. Status: extreme.',
  },
  {
    id: 'bottle', name: 'Smart bottle', glyph: '▯',
    found: 'A water bottle that glows when you forget to drink. It is glowing.',
    thanks: 'My bottle! It\'s the only one who checks on me.',
    shelf: 'Reminder: drink water. Reminder: drink water.',
  },
  {
    id: 'desk-remote', name: 'Desk remote', glyph: '▤',
    found: 'The remote for a standing desk. Somewhere a desk is stuck halfway up.',
    thanks: 'My remote! My desk has been on "crouch" all day.',
    shelf: 'Height: unknown. Posture: aspirational.',
  },
  {
    id: 'keyboard', name: 'Clicky keyboard', glyph: '⌨\uFE0E',
    found: 'A mechanical keyboard in a tote bag. Every key is labeled "ship".',
    thanks: 'My keyboard! I type louder than I think.',
    shelf: 'Clack clack clack. (It does that on its own.)',
  },
  {
    id: 'headphones', name: 'Big headphones', glyph: '♫',
    found: 'Noise-canceling headphones that also cancel meetings. Four so far today.',
    thanks: 'My headphones! I had a whole afternoon to cancel.',
    shelf: 'Canceled so far: 312 meetings and one picnic.',
  },
  {
    id: 'vr-headset', name: 'VR headset', glyph: '◫',
    found: 'A VR headset still running a demo of a nicer cab. Yours, but with a hot tub.',
    thanks: 'My headset! I was halfway through a virtual offsite.',
    shelf: 'Now showing: an office, but infinite.',
  },
  {
    id: 'leash', name: 'Robot-dog leash', glyph: '∿',
    found: 'A leash for a robot dog. The dog walked itself home and filed a report.',
    thanks: 'My leash! The dog\'s fine. It sent me a status update.',
    shelf: 'Good dog. Firmware 2.1.',
  },
  {
    id: 'mug', name: 'Smart mug', glyph: '☕\uFE0E',
    found: 'A smart mug that keeps coffee at exactly "meeting temperature".',
    thanks: 'My mug! It has an app, and the app has a mug.',
    shelf: 'Temperature: lukewarm, as planned.',
  },
  {
    id: 'glasses', name: 'Camera glasses', glyph: '⚭',
    found: 'Camera glasses. They took 400 photos of the back of your head.',
    thanks: 'My glasses! I can\'t see my notifications without them.',
    shelf: 'Saw: a shelf. Posted: a shelf.',
  },
  {
    id: 'journal', name: 'Gratitude journal', glyph: '❡',
    found: 'A gratitude journal. Every page says "grateful for runway".',
    thanks: 'My journal! I was just about to be grateful.',
    shelf: 'Day 41: grateful for this shelf.',
  },
  {
    id: 'laptop', name: 'Sticker laptop', glyph: '▭',
    found: 'A laptop covered in stickers of startups that folded. It is a small museum.',
    thanks: 'My laptop! Three of those stickers were mine.',
    shelf: 'Stickers: 41. Startups still open: 2.',
  },
  {
    id: 'sourdough', name: 'Sourdough starter', glyph: '◌',
    found: 'A jar of sourdough starter with its own name tag and a calendar invite. It is bubbling.',
    thanks: 'My starter! It\'s older than my company, and doing better.',
    shelf: 'Still rising. Unlike some valuations.',
  },
  {
    id: 'plant', name: 'Desk plant', glyph: '✿',
    found: 'A desk plant with a soil sensor and a status page. Status: thirsty.',
    thanks: 'Fern! Your uptime is better than our app\'s.',
    shelf: 'Uptime: 99.9%. Leaves: three.',
  },
  {
    id: 'podcast-mic', name: 'Podcast mic', glyph: '⚲',
    found: 'A podcast microphone. The podcast is about starting a podcast.',
    thanks: 'My mic! Episode 212 won\'t record itself. It might, actually.',
    shelf: 'Episode 1: why we started. Episode 2: why we stopped.',
  },
  {
    id: 'swag-tote', name: 'Swag tote', glyph: '⊔',
    found: 'A tote bag of conference swag: a smaller tote bag, and in it a smaller one.',
    thanks: 'My tote! There are four more totes in there.',
    shelf: 'Contains: totes. All the way down.',
  },
  {
    id: 'drone', name: 'Pocket drone', glyph: '✣',
    found: 'A pocket drone that follows its owner. Its owner got out. It followed you.',
    thanks: 'My drone! It followed you? Traitor.',
    shelf: 'Following: the shelf.',
  },
  {
    id: 'umbrella', name: 'App umbrella', glyph: '☂',
    found: 'An umbrella with an app, a subscription and a 4.2-star rating.',
    thanks: 'My umbrella! The fog\'s coming in and my free trial ends Friday.',
    shelf: 'Chance of rain: 0%. Subscription: active.',
  },
  {
    id: 'board-game', name: 'Board game', glyph: '⚄',
    found: 'A board game about raising a seed round. Everyone loses except the board.',
    thanks: 'My game! The board was about to win again.',
    shelf: 'Rules: 40 pages. Fun: in beta.',
  },
  {
    id: 'nap-pillow', name: 'Nap pillow', glyph: '☾',
    found: 'A nap pillow with a calendar. It has booked you a nap at three.',
    thanks: 'My pillow! I had a three o\'clock with it.',
    shelf: 'Next nap: now. Please hold.',
  },
  {
    id: 'sticky-notes', name: 'Sticky notes', glyph: '❒',
    found: 'A stack of sticky notes from a team retro. One says "more retros".',
    thanks: 'My notes! Next week\'s retro is about losing them.',
    shelf: 'Action item: find the action items.',
  },
  {
    id: 'unicorn-horn', name: 'Unicorn headband', glyph: '♞',
    found: 'A unicorn-horn headband from a billion-dollar party. It is a little bent.',
    thanks: 'My horn! We\'re a unicorn. Well, we were on Tuesday.',
    shelf: 'Valuation: one horn.',
  },
  {
    id: 'finder-tag', name: 'Finder tag', glyph: '◈',
    found: 'A tag that helps you find lost things. It is lost.',
    thanks: 'My finder! It found me. Technically.',
    shelf: 'Location: here. Confidence: low.',
  },
  {
    id: 'rubber-duck', name: 'Rubber duck', glyph: '◐',
    found: 'A rubber duck for talking through bugs, in a tiny hoodie with a company logo.',
    thanks: 'My duck! It\'s the best engineer on the team.',
    shelf: 'Has heard every bug. Tells no one.',
  },
  {
    id: 'trophy', name: 'Hackathon trophy', glyph: '♕',
    found: 'A hackathon trophy for "Most Likely to Pivot".',
    thanks: 'My trophy! We\'ve pivoted twice since lunch.',
    shelf: 'Most Likely to Pivot. It faces the wall now.',
  },
  {
    id: 'seeds', name: 'Seed packet', glyph: '∴',
    found: 'A packet of tomato seeds labeled "pre-seed round".',
    thanks: 'My seeds! I\'m growing a company. And tomatoes.',
    shelf: 'Planted: 0. Valuation: priceless.',
  },
].map((item) => Object.freeze(item)));

export const ITEM_IDS = Object.freeze(ITEMS.map((i) => i.id));
const BY_ID = new Map(ITEMS.map((i) => [i.id, i]));
/** The item with this id, or null. */
export const itemOf = (id) => BY_ID.get(id) ?? null;

/** Where the owner went on to, after the ride ("Owner's at a pitch practice on Fillmore St"). */
export const PLACES = Object.freeze([
  'a pitch practice', 'a demo night', 'a breathwork class', 'a podcast taping', 'a coworking space', 'a networking brunch',
  'a two-hour coffee chat', 'an all-hands', 'a founders\' dinner', 'a hackathon', 'a climbing gym', 'a board meeting',
  'a product launch', 'a cold-plunge meetup', 'an AI art opening', 'a standup that sat down',
]);
