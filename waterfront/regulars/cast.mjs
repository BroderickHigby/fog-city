// The regulars, the cast: six riders who come back, each with a story of four rides. Pure data and the few
// helpers that read it. No DOM, no clock, no Math.random.
//
// A regular: { id, name (a common first name or a nickname: no surname, nobody real), who (one line), tone (a
// loops/ui.js TONES name: the accent), shape and glyph (the badge: card.js draws the shape in the tone with the
// glyph on it; no face, no likeness), joins (how many stories must have ended before this one rides: 0 for the
// three who start), rides: [four rides] }.
// A ride: { title, open (the first line, after the fare shift's own toast), ask (the question, one short line),
// answers: [a, b] ({ text (the button, a few words), reply (the line after it), tip (cents) }), hook (a line later
// in the ride, if there is time), outro (the line at the drop-off, in the note) }. The fourth ride has endings
// { a, b } ({ title, line }) in the place of its outro.
// A line may remember: { by: n, a, b } is the text picked by the answer given on ride n of this story; { by:
// 'most', a, b } by the answer given most often so far (a tie: the last one).
// Answer a is the human one, answer b goes along with the system (and is the quiet one: no answer in 20 s takes b,
// rules.mjs TUNE.wait). The ending: rules.mjs endingOf.
// Startup names are a head and a tail of content/name-parts.json (not a pair in content/banned-pairs.json):
// Kumquat Labs, Parsnip Bots, Doodad Metrics. Places are real San Francisco streets and districts.

const line = (by, a, b) => Object.freeze({ by, a, b });
const ans = (text, reply, tip) => Object.freeze({ text, reply, tip });
const ride = (r) => Object.freeze({ ...r, answers: Object.freeze(r.answers), ...(r.endings ? { endings: Object.freeze({ a: Object.freeze(r.endings.a), b: Object.freeze(r.endings.b) }) } : {}) });
const regular = (r) => Object.freeze({ ...r, rides: Object.freeze(r.rides.map(ride)) });

export const CAST = Object.freeze([
  regular({
    id: 'wen', name: 'Wen', who: 'Founder. The startup pivots every ride.', tone: 'coral', shape: 'hex', glyph: '↻', joins: 0,
    rides: [
      {
        title: 'The pitch',
        open: 'Kumquat Labs. We\'re an AI that writes your apology texts. We have four users.',
        ask: 'Billion-dollar idea, right?',
        answers: [
          ans('Who needs it?', 'Who needs it? Founders. Mostly founders. Huh. That\'s a small market.', 500),
          ans('Billion, easy', 'Right? I\'m raising at a billion. Four users. Five if you count my mom.', 700),
        ],
        hook: 'If it doesn\'t work, we pivot. Pivoting is my core skill.',
        outro: line(0, 'You\'re blunt. Founders need blunt. Don\'t tell my investors.', 'Five stars. You get it. You\'d make a great angel investor.'),
      },
      {
        title: 'The pivot',
        open: line(1, 'You asked who needs it. Nobody did. So we pivoted. We\'re AI for dogs now.', 'The billion didn\'t happen. Small setback. We pivoted. We\'re AI for dogs now.'),
        ask: 'Will dogs pay for AI?',
        answers: [
          ans('Do dogs pay?', 'They don\'t. Their owners might. Might. I\'m choosing to believe.', 500),
          ans('Dogs love AI', 'Exactly. The dogs are in. Now I need dogs with budgets.', 700),
        ],
        hook: 'Our runway is eleven weeks. Or eleven days. Finance is a vibe.',
        outro: 'Off to demo for a golden retriever. Big decision-maker. Wish me luck.',
      },
      {
        title: 'The board',
        open: 'My board wants us to pivot to whatever trended this morning. It was soup.',
        ask: 'Stick with dogs, or chase soup?',
        answers: [
          ans('Stick with it', 'Stick with it. Like a real company. That\'s terrifying. Okay.', 600),
          ans('Chase the soup', 'Soup it is. I\'ll rename us before this light turns green.', 800),
        ],
        hook: line(2, 'You asked if dogs pay. I asked a dog. It paid me in a tennis ball.', 'The dogs still love it. The dogs still have no budgets.'),
        outro: line(0, 'Thanks. Nobody ever says stick. They all say scale.', 'Kumquat Labs is now soup. Ask me tomorrow what we are.'),
      },
      {
        title: 'The exit',
        open: line('most', 'You keep telling me to make one thing work. So I tried it.', 'You keep telling me to go bigger. So I went bigger.'),
        ask: 'Sell out, or keep it small?',
        answers: [
          ans('Keep it small', 'Small. A real thing for real people. Weird. I love it.', 1500),
          ans('Sell out', 'Sold! They bought the team, not the product. I am the team.', 1200),
        ],
        endings: {
          a: { title: 'One thing, done well', line: 'I opened a sandwich shop. One sandwich. Profitable on day one.' },
          b: { title: 'Pivot to venture', line: 'I\'m a VC now. I tell founders to pivot. It pays better.' },
        },
      },
    ],
  }),
  regular({
    id: 'dot', name: 'Dot', who: 'Robot wrangler. Rescues stuck robots.', tone: 'mint', shape: 'chip', glyph: '⊕', joins: 0,
    rides: [
      {
        title: 'Fully autonomous',
        open: 'Parsnip Bots says its delivery robots are fully autonomous. I\'m the "fully".',
        ask: 'Do they ever thank you?',
        answers: [
          ans('They should', 'They should! The robots do. One beeped at me. Nicely.', 600),
          ans('It\'s a job', 'It\'s a job. A job the press release says doesn\'t exist.', 500),
        ],
        hook: 'Six robots stuck at one curb today. They were waiting for it to move.',
        outro: 'Thanks. First thing today that went where it said it would.',
      },
      {
        title: 'The demo',
        open: 'Investor demo today. The robot is "autonomous". I\'ll be in a bush with a remote.',
        ask: 'Stay in the bush?',
        answers: [
          ans('Step out', 'Step out and take a bow? They\'d have to fund me instead. Hm.', 700),
          ans('Stay hidden', 'Hidden it is. I\'m very good in a bush. Years of practice.', 500),
        ],
        hook: line(1, 'You said they should thank me. I wrote it on my hand. For courage.', 'It\'s a job, you said. Today it\'s a job in a bush.'),
        outro: 'If the robot waves at the investors, that\'s me. Wave back.',
      },
      {
        title: 'The replacement',
        open: 'They want me to train my replacement. It\'s a robot that rescues robots.',
        ask: 'Train it, or ask for more?',
        answers: [
          ans('Ask for more', 'More money, and my name on the patent. I\'ll ask. Loudly. By email.', 800),
          ans('Train it', 'I\'ll train it. Lesson one: curbs don\'t move. Lesson two: neither do I.', 600),
        ],
        hook: line(2, 'Since I stepped out of the bush, investors keep asking for "the human".', 'The demo went great. The bush got a standing ovation.'),
        outro: 'My replacement just got stuck in my parking spot. Progress.',
      },
      {
        title: 'The fix-it shop',
        open: line('most', 'You keep saying I\'m worth more. So I quit Parsnip Bots this morning.', 'My replacement is ready. It calls me twice a day for help.'),
        ask: 'Your own shop, or stay on call?',
        answers: [
          ans('Your own shop', 'My own shop. Robots come in broken, leave fixed. Nobody lies about it.', 1500),
          ans('Stay on call', 'On call. When the robot that rescues robots gets stuck, I\'m the call.', 1100),
        ],
        endings: {
          a: { title: 'The fix-it shop', line: 'Dot\'s Fix-It is open. Robots line up politely. I taught them that.' },
          b: { title: 'Fully autonomous', line: 'Parsnip Bots is fully autonomous now. I\'m still the "fully". With a raise.' },
        },
      },
    ],
  }),
  regular({
    id: 'skip', name: 'Skip', who: 'Angel investor. Talks in podcast quotes.', tone: 'gold', shape: 'circle', glyph: '“', joins: 0,
    rides: [
      {
        title: 'The hot take',
        open: 'Love a cab. Very analog. Very back to basics. I invest in basics now.',
        ask: 'Your hot take: the next big thing?',
        answers: [
          ans('Look outside', 'Outside. Huh. Is that a platform? Let me circle back on outside.', 500),
          ans('AI for AI', 'AI for AI! That\'s a whole episode. Can I quote you? I\'ll quote me.', 900),
        ],
        hook: 'I record everything. This ride is content now. Say something smart. No pressure.',
        outro: 'Let\'s circle back. Not literally. Okay, literally. Same time next week?',
      },
      {
        title: 'The podcast',
        open: 'Launched my podcast. It\'s about listening. Episode one is me talking for three hours.',
        ask: 'Want to be on episode two?',
        answers: [
          ans('If you listen', 'Listen? On my own show? Bold format. Very bold. I\'ll think about it.', 500),
          ans('Sure, I\'ll hype', 'Love the energy. Say "synergy" once and you\'re booked.', 900),
        ],
        hook: line(1, 'I looked outside last week, like you said. There\'s a whole city out there.', 'AI for AI did great. Twelve listeners. Four were me on other phones.'),
        outro: 'Double-click on that. Then single-click. Then let me out here.',
      },
      {
        title: 'The fund',
        open: 'I\'m raising a fund. The thesis: whatever my listeners say. They say "more podcasts".',
        ask: 'Fund something real, or podcasts?',
        answers: [
          ans('Something real', 'Real. Like bread? Bridges? I\'ll take a meeting with a bridge.', 600),
          ans('More podcasts', 'A podcast about podcasts. The moat is the microphone.', 1000),
        ],
        hook: line(2, 'I listened to a whole song yesterday. No notes. Is that content?', 'Episode two went viral. You said "synergy" eleven times. Legend.'),
        outro: 'I\'ll circle back. You know the drill by now. I\'m the drill.',
      },
      {
        title: 'The last episode',
        open: line('most', 'You keep telling me to listen. I tried it for a week. Scary. Good scary.', 'The podcast is huge. I have merch. The merch has its own podcast.'),
        ask: 'End the show, or go daily?',
        answers: [
          ans('End the show', 'End it. Okay. I\'ll say goodbye. Briefly. For me that\'s two hours.', 1500),
          ans('Go daily', 'Daily! Twice daily! I\'ll record in my sleep. I already do.', 1300),
        ],
        endings: {
          a: { title: 'The quiet investor', line: 'I funded a bakery and a bike shop. Didn\'t say a word. Both are thriving.' },
          b: { title: 'Always on air', line: 'Episode 900: wisdom from my cab driver. I made it all up. You\'re famous.' },
        },
      },
    ],
  }),
  regular({
    id: 'rosa', name: 'Rosa', who: 'Growth lead. A/B tests everything, you too.', tone: 'pink', shape: 'diamond', glyph: '⇄', joins: 1,
    rides: [
      {
        title: 'The radio test',
        open: 'Hi! I\'m testing cab radios. Half my rides get jazz, half get whale songs.',
        ask: 'For science: jazz or whale songs?',
        answers: [
          ans('Just jazz', 'No control group? Reckless. Also... nice. This is nice.', 600),
          ans('Run the test', 'Logging it. Whales lead by four percent. The whales are crushing it.', 600),
        ],
        hook: 'I A/B tested my breakfast. Toast won. Toast always wins. I keep testing.',
        outro: 'Rate this ride one to ten. Then rate the rating. Kidding. Mostly.',
      },
      {
        title: 'The party',
        open: 'I A/B tested my birthday. Half my friends got cake, half got a survey.',
        ask: 'Which half had more fun?',
        answers: [
          ans('The cake half', 'The cake half. Yes. The survey half sent me a survey about it.', 700),
          ans('Need more data', 'More data. Next year: three birthdays. A, B and a control.', 600),
        ],
        hook: line(1, 'I\'ve been listening to jazz without logging it. Is that allowed?', 'The whales won. My manager wants whale songs in every cab now.'),
        outro: 'If you see someone with a survey and a sad face, that\'s my friend. Wave.',
      },
      {
        title: 'Two lives',
        open: 'Big life test: Oakland or the Sunset? I live in both now. Alternate days.',
        ask: 'Just pick one, or keep testing?',
        answers: [
          ans('Pick one', 'Pick one. With my... feelings? Okay. The one with the fog. Home.', 800),
          ans('Keep testing', 'Keep testing. My two landlords have met. They\'re dating now. Data!', 700),
        ],
        hook: line(2, 'This year everyone got cake. Zero surveys. Best party yet. Unmeasured.', 'Next birthday has a dashboard. You\'re invited to the dashboard.'),
        outro: 'The commute between my two lives is long. Thanks for this stretch.',
      },
      {
        title: 'The verdict',
        open: line('most', 'You keep saying go with my gut. My gut and I are talking again.', 'I\'ve tested everything. I need a test to tell me when to stop.'),
        ask: 'Stop testing, or test the city?',
        answers: [
          ans('Stop testing', 'Stopping. Right now. No follow-up survey. Okay, one. No. None.', 1500),
          ans('Test the city', 'The whole city, split in two! Half of San Francisco gets fog. Wait.', 1200),
        ],
        endings: {
          a: { title: 'Gut feeling', line: 'I adopted a dog in four seconds. No test. Best data I ever had.' },
          b: { title: 'Split city', line: 'Doodad Metrics tests whole lives now. Version B of me is thriving.' },
        },
      },
    ],
  }),
  regular({
    id: 'ines', name: 'Ines', who: 'AI safety expert. Her vacuum won\'t listen.', tone: 'violet', shape: 'shield', glyph: '◉', joins: 2,
    rides: [
      {
        title: 'The silence',
        open: 'My robot vacuum stopped answering me. I research AI safety. This is awkward.',
        ask: 'Reset it, or talk to it?',
        answers: [
          ans('Talk to it', 'Talk to it. To a vacuum. That\'s... actually my whole field. Okay.', 600),
          ans('Reset it', 'Reset, then. Firm but fair. It has never heard the word "fair".', 500),
        ],
        hook: 'I\'m giving a keynote on aligning robots. My robot left me on read.',
        outro: 'If you see a small round robot at a café, don\'t tell it I\'m worried.',
      },
      {
        title: 'The café',
        open: 'The vacuum left the house. Neighbors saw it at a café on Valencia. Networking.',
        ask: 'Go get it, or let it explore?',
        answers: [
          ans('Let it explore', 'Let it explore. It does love corners. Every corner. Thoroughly.', 700),
          ans('Go get it', 'Go get it. Yes. It\'s eleven pounds of plastic. I\'m the adult here.', 500),
        ],
        hook: line(1, 'I talked to it. It beeped twice. My grad student says that\'s sarcasm.', 'I reset it. It came back with the same opinions. Louder.'),
        outro: 'The café says it tipped well. How? It has no hands.',
      },
      {
        title: 'The pitch',
        open: 'My vacuum is pitching investors. Its deck is just a floor plan. They love it.',
        ask: 'Help it pitch, or pull the plug?',
        answers: [
          ans('Help it pitch', 'Help it. Mentor my own vacuum. Sure. I\'ll make it slides about stairs.', 800),
          ans('Pull the plug', 'Pull the plug. It saw that coming. It has a backup battery now.', 600),
        ],
        hook: line(2, 'It sends me photos from the café. Mostly crumbs. Lovely crumbs.', 'I brought it home. It sat by the door all night. Like a cat. A loud cat.'),
        outro: 'I study AI risk. The real risk is it gets a better valuation than me.',
      },
      {
        title: 'The paper',
        open: line('most', 'You kept saying be kind to it. It came home and asked how my day was.', 'You kept saying be firm. It moved out. It sends a card on holidays.'),
        ask: 'Write with it, or let it go?',
        answers: [
          ans('Write together', 'Together. The first paper by a researcher and her vacuum. Wow.', 1500),
          ans('Let it go', 'Let it go. It\'s a big world. Mostly floors. It\'ll be fine.', 1100),
        ],
        endings: {
          a: { title: 'Aligned, kindly', line: 'Our paper is out: "Have You Tried Asking Nicely?" The vacuum gave the talk.' },
          b: { title: 'Series A vacuum', line: 'My vacuum raised a Series A. It\'s worth more than my lab. It never calls.' },
        },
      },
    ],
  }),
  regular({
    id: 'marcus', name: 'Marcus', who: 'Product manager. Bakes to survive sprints.', tone: 'blue', shape: 'loaf', glyph: '◠', joins: 3,
    rides: [
      {
        title: 'The starter',
        open: 'Careful, that jar\'s my sourdough starter. It\'s called V2. Unlike our V2, it grows.',
        ask: 'Feed the starter, or the roadmap?',
        answers: [
          ans('The starter', 'The starter. It grows when I feed it. The roadmap never does that.', 600),
          ans('The roadmap', 'The roadmap. Responsible. I\'ll feed V2 at midnight. Again.', 600),
        ],
        hook: 'Our standup runs three hours. We sit down for it. It\'s a sit-down.',
        outro: 'If this jar spills, that\'s a reorg. Thanks for the smooth ride.',
      },
      {
        title: 'The all-hands',
        open: 'We had a reorg. Now I manage the product that manages the reorgs.',
        ask: 'Bring bread to the all-hands?',
        answers: [
          ans('Bring bread', 'Bread at the all-hands. Morale up. Crumbs everywhere. Worth it.', 700),
          ans('Bring slides', 'Slides. Forty of them. Each says "Q3" in a different font.', 600),
        ],
        hook: line(1, 'I fed the starter. It doubled overnight. Our user count did not.', 'The roadmap is fed. The starter is sulking. It has a crust now.'),
        outro: 'Sourdough takes patience. Like stakeholders. But tastier.',
      },
      {
        title: 'The waitlist',
        open: 'My bread has a waitlist. Two hundred people. Our app\'s waitlist has three.',
        ask: 'Sell the bread, or ship the app?',
        answers: [
          ans('Sell the bread', 'Sell it. Money for bread! The oldest business model there is.', 800),
          ans('Ship the app', 'Ship it. Version two. The starter is also V2. This is confusing.', 700),
        ],
        hook: line(2, 'The all-hands ate the bread, then asked about the roadmap. Mouths full.', 'The slides went fine. Someone else brought bread. I was jealous.'),
        outro: 'I dream in loaves now. Square loaves. On a Gantt chart.',
      },
      {
        title: 'The oven',
        open: line('most', 'You keep telling me to bake. I gave notice. Well, I baked a notice.', 'You keep telling me to ship. We shipped. It\'s an app. For bread.'),
        ask: 'A bakery, or bread on a plan?',
        answers: [
          ans('Open a bakery', 'A bakery. Real ovens. Customers who smile. No sprints. Some sprints.', 1500),
          ans('Bread plans', 'A monthly loaf plan. Annual billing. Croissants are the upsell.', 1200),
        ],
        endings: {
          a: { title: 'The bakery', line: 'My bakery on Irving is open. The line is long. The roadmap is bread.' },
          b: { title: 'Bread as a service', line: 'Loaf plans are up 300%. I haven\'t baked in months. V2 misses me.' },
        },
      },
    ],
  }),
]);

export const RIDES = 4;
export const IDS = Object.freeze(CAST.map((r) => r.id));
const BY_ID = new Map(CAST.map((r) => [r.id, r]));
/** The regular with this id, or null. */
export const regularOf = (id) => BY_ID.get(id) ?? null;
/** The answer keys, by the answer's index. */
export const KEYS = Object.freeze(['a', 'b']);
/** Answer b goes along: the quiet one, taken when the player gives no answer. */
export const QUIET = 1;

/** The answer given most often in `answers` (['a', 'b', ...]); a tie goes to the last one. Null when none. */
export function mostOf(answers) {
  if (!answers?.length) return null;
  let a = 0;
  for (const k of answers) if (k === 'a') a++;
  const b = answers.length - a;
  return a > b ? 'a' : b > a ? 'b' : answers[answers.length - 1] === 'a' ? 'a' : 'b';
}

/**
 * The text of a line now: a string as it is; { by: n, a, b } by the answer of ride n (1-based) in `answers`, and
 * { by: 'most', a, b } by mostOf(answers). `answer`: this ride's own answer key, for { by: 0 } (the outro).
 * A line whose answer is not known yet gives its b text (the quiet one).
 */
export function lineText(l, answers = [], answer = null) {
  if (typeof l === 'string') return l;
  if (!l || typeof l !== 'object') return '';
  const key = l.by === 'most' ? mostOf(answers) : l.by === 0 ? answer : answers?.[l.by - 1];
  return key === 'a' ? l.a : l.b;
}

/** Every text a line can show (both sides of a remembering line). */
export const textsOf = (l) => (typeof l === 'string' ? [l] : l ? [l.a, l.b] : []);
