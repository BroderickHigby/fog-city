// What is said out loud in the missions, who says it, and when. Pure.
//
// A line is heard only once it has been recorded (waterfront/voices/: a recording belongs to the exact words), never in the browser's own
// robot voice. So nobody has to hear a line to know what to do: the card, the one goal and the words in the middle say that. The
// recording script takes them from missionLines().
//
//   LINES[mission id][moment] = [who, line, another line, ...]     at most twelve words each; they take turns
//
// A mission says one with m.say(moment) (run.mjs). 'call' is Bay FM's, when the radio offers the mission (index.js).
import { voiceFor } from '../voices/lines.mjs';

/** Who speaks, and the folder of their recordings. (Bay FM: the host whom the player picked.) */
export const SPEAKERS = Object.freeze({ 'Bay FM': null, Announcer: 'announcer', Passenger: 'passenger', Robotaxi: 'robotaxi' });

export const LINES = Object.freeze({
  getaway: {
    call: ['Bay FM', 'Somebody needs a very fast driver. No questions asked!'],
    in: ['Passenger', 'Drive! Drive! Drive!', 'Go! I will explain later!', 'They want their money back! Drive!'],
    beside: ['Passenger', 'They are right beside us! Ram them!', 'There! Hit them first!'],
    grab: ['Passenger', 'Hey! That is my golden parachute!', 'My bag! Drive!'],
    stood: ['Passenger', 'Why are we stopping? Go!'],
    out: ['Passenger', 'One down! I love your driving!', 'Ha! Send them the bill!'],
    won: ['Passenger', 'We lost them! You never saw me.'],
    lost: ['Passenger', 'And there goes my bonus.'],
  },
  robotaxi: {
    call: ['Bay FM', 'A robotaxi has gone rogue! Somebody go and stop it!'],
    near: ['Announcer', 'Ram it!'],
    hit: ['Robotaxi', 'Ouch! Please rate your ride.', 'Rerouting. Rerouting!', 'How rude! One star for you.', 'Please call support.'],
    boxed: ['Robotaxi', 'Updating. Please wait.', 'This is not my exit!'],
    warn: ['Announcer', 'It is getting away!'],
    won: ['Robotaxi', 'I need a nap. Good night.'],
    lost: ['Robotaxi', 'Goodbye! Please rate your chase!'],
  },
  bomb: {
    call: ['Bay FM', 'Fast driver wanted! The package gets angry below fifty!'],
    in: ['Passenger', 'It goes off when you slow down! Go, go, go!'],
    slow: ['Passenger', 'Faster! Faster!', 'It is ticking! Faster!'],
    gate: ['Passenger', 'Yes! More of those!'],
    sixty: ['Announcer', 'Now stay above sixty!'],
    seventy: ['Announcer', 'Seventy now! Hold on!'],
    won: ['Passenger', 'It was cake! It was always cake!'],
    lost: ['Passenger', 'Frosting. Frosting everywhere.'],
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
/** These cut in on whoever speaks. All others wait for nobody: said while somebody speaks, they are not said. */
const FIRST = new Set(['call', 'in', 'won', 'lost']);
/** About how long a line is on the air (s). */
export const airTime = (text) => 0.6 + 0.36 * text.split(/\s+/).length;

/** Every line, for the recording script: [{ who, voice, text, mission, moment }]. */
export const missionLines = () => Object.entries(LINES).flatMap(([mission, moments]) => Object.entries(moments).flatMap(([moment, [who, ...texts]]) => texts.map((text) => ({ who, voice: SPEAKERS[who], text, mission, moment }))));

/** Says them, one at a time. `play(voice, text)` is true when it could be heard; `host()` is the host of Bay FM ('a' or 'b'). */
export function createSpeaker(play, host = () => 'a') {
  const turns = new Map();
  let left = 0;
  return {
    step(dt) { left = Math.max(0, left - dt); },
    say(mission, moment) {
      const set = LINES[mission]?.[moment];
      if (!set || (left > 0 && !FIRST.has(moment))) return false;
      const [who, ...texts] = set, key = mission + '.' + moment, turn = turns.get(key) ?? 0, text = texts[turn % texts.length];
      if (!play(SPEAKERS[who] ?? voiceFor(who, { host: host() }), text)) return false;
      turns.set(key, turn + 1); left = airTime(text);
      return true;
    },
  };
}
