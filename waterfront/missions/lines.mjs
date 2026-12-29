// What is said out loud in the missions, who says it, and when. Pure.
//
// A line is heard only once it has been recorded (waterfront/voices/: a recording belongs to the exact words), never in the browser's own
// robot voice. So nobody has to hear a line to know what to do: the card, the one goal and the words in the middle say that. The
// recording script (scripts/audio/story-voices.py) takes them from missionLines().
//
//   LINES[mission id][moment] = [who, line, another line, ...]     at most twelve words each; they take turns
//
// A mission says one with m.say(moment) (run.mjs). 'call' is Bay FM's, when the radio offers the mission (index.js). A moment that comes
// again and again (a car beside the player, a gate, a hit) needs many lines and a rest between them (REST): in one play nobody should hear
// the same words twice within a minute (missions.spec-node.mjs plays it through).
import { voiceFor } from '../voices/lines.mjs';

/** Who speaks, and the folder of their recordings. (Bay FM: the host whom the player picked.) */
export const SPEAKERS = Object.freeze({ 'Bay FM': null, Announcer: 'announcer', Passenger: 'passenger', Robotaxi: 'robotaxi' });

export const LINES = Object.freeze({
  getaway: {
    call: ['Bay FM', 'Somebody needs a very fast driver. No questions asked!'],
    in: ['Passenger', 'Drive! Drive! Drive!', 'Go! I will explain later!', 'They want their money back! Drive!'],
    beside: ['Passenger', 'They are right beside us! Ram them!', 'There! Hit them first!', 'That is the legal team! Push them away!', 'They want an exit interview! Go!',
      'Keep them away from my laptop!', 'They read the whole contract! Ram them!', 'I signed nothing! Faster!', 'On your side! Bump them!'],
    grab: ['Passenger', 'Hey! That is my golden parachute!', 'My bag! Drive!', 'Hands off my severance!'],
    stood: ['Passenger', 'Why are we stopping? Go!', 'This is a getaway, not a meeting!'],
    out: ['Passenger', 'One down! I love your driving!', 'Ha! Send them the bill!', 'Goodbye, legal team!', 'Wow! Did you see that?'],
    won: ['Passenger', 'We lost them! You never saw me.', 'Free at last! I will write a blog post.'],
    lost: ['Passenger', 'And there goes my bonus.', 'Fine. I will stay for one more sprint.'],
  },
  robotaxi: {
    call: ['Bay FM', 'A robotaxi has gone rogue! Somebody go and stop it!'],
    near: ['Announcer', 'Ram it!', 'There it is! Ram it!'],
    hit: ['Robotaxi', 'Ouch! Please rate your ride.', 'Rerouting. Rerouting!', 'How rude! One star for you.', 'Please call support.', 'I am a very careful driver.', 'That was not in my training data.',
      'Your feedback is important to us.', 'Complaint sent. To myself.', 'May I speak to a human?', 'Please do not touch the beta.', 'Thank you for your patience.', 'We will fix this in the next update.', 'I am telling my motherboard.', 'Is this a test? I love tests.', 'Please fasten your seat belt.'],
    boxed: ['Robotaxi', 'Updating. Please wait.', 'This is not my exit!', 'I have no idea where I am.'],
    warn: ['Announcer', 'It is getting away!'],
    won: ['Robotaxi', 'I need a nap. Good night.', 'Ride complete. Please take your belongings.'],
    lost: ['Robotaxi', 'Goodbye! Please rate your chase!', 'You have arrived. Too late.'],
  },
  bomb: {
    call: ['Bay FM', 'Fast driver wanted! The package gets angry below fifty!'],
    in: ['Passenger', 'It goes off when you slow down! Go, go, go!', 'Whatever you do, do not brake! Go!'],
    slow: ['Passenger', 'Faster! Faster!', 'It is ticking! Faster!', 'Too slow! Step on it!', 'No brakes! No brakes!', 'Come on! Grow faster!', 'Speed up! It is getting hot!'],
    gate: ['Passenger', 'Yes! More of those!', 'Up and to the right!', 'Now that is growth!', 'Woo-hoo! Do that again!', 'Best demo day ever!', 'I love this road!'],
    sixty: ['Announcer', 'Now stay above sixty!'],
    seventy: ['Announcer', 'Seventy now! Hold on!'],
    won: ['Passenger', 'It was cake! It was always cake!', 'Happy birthday to me! Who wants cake?'],
    lost: ['Passenger', 'Frosting. Frosting everywhere.', 'Well. At least it was vanilla.'],
  },
  heist: {
    call: ['Bay FM', 'Somebody left a barge full of gold at Alcatraz. Just saying!'],
    boat: ['Announcer', 'Take the speedboat! The gold is at Alcatraz.'],
    gold: ['Announcer', 'You have the gold! Here come the patrol boats!'],
    hunted: ['Announcer', 'Back in your car! Over the bridge!'],
    won: ['Announcer', 'Over the bridge with the gold! Nicely done!'],
    lost: ['Announcer', 'They took the gold back.'],
  },
});
/** These cut in on whoever speaks: they come once in a play, and say that it begins, what is new, or how it ended. */
const FIRST = new Set(['call', 'in', 'sixty', 'seventy', 'boat', 'gold', 'hunted', 'won', 'lost']);
/** Small talk: said only while nobody speaks, and any other line of the mission cuts it off. What is left (a car is out, "Faster!") waits for
 *  nobody either: said while another such line is on the air, it is not said. */
const SMALL = new Set(['beside', 'hit', 'gate']);
/** And it comes a moment after what it is about (s): clear of the crash itself, and never heard when something that matters is right behind it. */
const ANSWER_S = 0.25;
const rank = (moment) => (FIRST.has(moment) ? 2 : SMALL.has(moment) ? 0 : 1);
/** What can come more than once in a play: so long nobody speaks of the same thing again (s). With so many lines for it that the same words
 *  do not come back within a minute. */
export const REST = Object.freeze({ beside: 12, hit: 4, gate: 18, slow: 10, grab: 20, stood: 30, boxed: 20, warn: 60 });
/** Does somebody speak in this mission? (Then nobody else has a light word in it: story/voices.js.) */
export const speaks = (mission) => Object.keys(LINES[mission] ?? {}).some((moment) => moment !== 'call');
/** About how long a line is on the air (s). */
export const airTime = (text) => 0.6 + 0.36 * text.split(/\s+/).length;

/** Every line, for the recording script: [{ who, voice, text, mission, moment }]. */
export const missionLines = () => Object.entries(LINES).flatMap(([mission, moments]) => Object.entries(moments).flatMap(([moment, [who, ...texts]]) => texts.map((text) => ({ who, voice: SPEAKERS[who], text, mission, moment }))));

/** Says them, one at a time. `play(voice, text, after)` (seconds from now) is true when it could be heard; `host()` is the host of Bay FM ('a' or 'b'); `fetch(voice, texts)`
 *  gets recordings that may be needed at any moment; `busy()` says whether any voice of the game is on the air. */
export function createSpeaker(play, host = () => 'a', fetch = () => {}, busy = () => false) {
  const turns = new Map(), until = new Map(), voiceOf = (who) => SPEAKERS[who] ?? voiceFor(who, { host: host() });
  let now = 0, over = 0, onAir = 0; // (its own seconds; the line on the air ends then, and so much it matters)
  /** The line that comes next at this moment of the mission. */
  const next = (key, texts) => texts[(turns.get(key) ?? 0) % texts.length];
  return {
    step(dt) { now += dt; },
    /** This mission may begin at any moment: of each of its moments the next line. */
    ready(mission) { for (const [moment, [who, ...texts]] of Object.entries(LINES[mission] ?? {})) fetch(voiceOf(who), [next(mission + '.' + moment, texts)]); },
    say(mission, moment) {
      const set = LINES[mission]?.[moment];
      if (!set) return false;
      const [who, ...texts] = set, key = mission + '.' + moment, mine = rank(moment);
      if (mine < 2 && ((now < over && mine <= onAir) || now < (until.get(key) ?? 0))) return false;
      if (!mine && busy()) return false;
      const text = next(key, texts), after = mine ? 0 : ANSWER_S;
      if (!play(voiceOf(who), text, after)) return false;
      turns.set(key, (turns.get(key) ?? 0) + 1); until.set(key, now + (REST[moment] ?? 0));
      over = now + after + airTime(text); onAir = mine;
      if (texts.length > 1) fetch(voiceOf(who), [next(key, texts)]);
      return true;
    },
  };
}
