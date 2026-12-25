// What the voices say while the player drives: the story of the chapter that comes next, a little of everything after it, and a word about
// what has just happened. Pure data; voices.mjs says when. A recording belongs to the exact words: change a line, record it again.
//
// Rules: twenty words at most, four to eight seconds. Nobody is hurt, no real company, the joke is on the startup. A line never tells the
// player what they must do now (the screen does), and it must be true wherever the player is and whether they won or lost.

/** Who speaks, and how (for the recordings). */
export const VOICES = Object.freeze({
  dax: 'Dax, on the car phone: a loud young startup founder. Fast, smug, wounded pride just below. Never a villain, always selling.',
  engineer: 'Nell, his engineer, on the car phone: a dry, tired, funny woman of about thirty. She speaks low and fast, as if Dax were next door.',
  bayfm: 'The Bay FM host: a bubbly, warm woman with city news. She is on the cab driver’s side and loves this story.',
  'rider-1': 'A rider in the back: an older woman who has lived here all her life. Warm, sharp, unimpressed.',
  'rider-2': 'A rider in the back: a young man who works at a startup. Eager, a little lost.',
  'rider-3': 'A rider in the back: a tourist, thrilled by everything.',
});

const E = 'engineer', D = 'dax', B = 'bayfm';

/** Told in this order while that chapter is the next one. */
export const CHAPTER_LINES = Object.freeze({
  getaway: [
    [B, 'Good news, San Francisco! There is one human cab driver left. Wave if you see the cab!'],
    [D, 'Cabbie! Dax here. By Friday every car in this city drives itself. Enjoy your little steering wheel.'],
    [E, 'Hi. You don’t know me. I’m Nell. I build Dax’s robots, and I think I made a mistake.'],
    [B, 'Dax says his robot cars never get lost. This morning, forty of them parked in one driveway.'],
    [D, 'People ask me, Dax, are the robots safe? And I say, look at this logo!'],
    [E, 'I told him the robots can’t see cable cars. He said, fine, then remove the cable cars.'],
    [B, 'Dax raised another billion last night. For what? He says that is a very old-fashioned question.'],
    [E, 'I’m going to quit today. I have a bag, his roadmap, and really bad shoes for running.'],
    [D, 'Have you seen my engineer? Short hair, big bag, looks like she’s leaving? No reason!'],
    [B, 'Black cars are circling downtown. Somebody very rich has lost something. Oh, I love this job!'],
    [E, 'They changed the locks while I was inside. Who does that? I need a driver. A real one.'],
    [E, 'It’s Nell again. When you see somebody run at your cab with a bag, please open the door.'],
  ],
  robotaxi: [
    [D, 'You drove my engineer away! That was a private resignation!'],
    [E, 'Nell here, safe and sound. Thank you! So, about those robotaxis. I never finished the stop button.'],
    [B, 'Dax’s very first robotaxi is out today! It has no driver, no wheel, and so far, no plan.'],
    [D, 'My robotaxi is live! Zero complaints! The complaint form is still loading.'],
    [E, 'It learns from the cars around it. In San Francisco. So now it honks, and it double-parks.'],
    [B, 'A robotaxi just went around the same block sixty times. Riders are calling it very relaxing.'],
    [D, 'It isn’t lost. It’s exploring. Exploring is a premium feature!'],
    [E, 'I looked at the numbers. It thinks red lights are a suggestion, and that you are a pigeon.'],
    [B, 'If a robotaxi asks for five stars before you get in, listeners, just walk.'],
    [D, 'Whatever you hear about my robotaxi, it was only a beta. Everything is a beta. I am a beta!'],
    [E, 'There’s one way to stop it. Bump it until it reboots. That is really what the manual says.'],
    [B, 'Breaking news! The robotaxi has stopped taking orders. It says it wants to find itself.'],
  ],
  bomb: [
    [D, 'You broke my robotaxi! Do you know what that cost? Neither do I! Nobody will tell me!'],
    [E, 'He’s very quiet in the office today. Dax is never quiet. Be careful.'],
    [B, 'Dax says he forgives our cab driver, and that he is sending a present. How sweet! I think.'],
    [D, 'No hard feelings, cabbie! I’m sending you a gift. Do not shake it.'],
    [E, 'He ordered a clock, a box and a very large ribbon. I don’t like any of that.'],
    [B, 'A listener asks, is it rude to refuse a present that ticks? Our lines are open!'],
    [D, 'Did you get my gift yet? You’ll know. It’s the one that makes a sound.'],
    [E, 'I found the drawing. It has a speed sensor. Why would a present need a speed sensor?'],
    [B, 'Two bakers tell me that Dax was in their shop, whispering. This story has everything!'],
    [D, 'My gift only wants one thing, cabbie. Speed. You like speed, right?'],
    [E, 'Good news and bad news. It can’t hurt anybody. But it could make a terrible mess of your seats.'],
    [E, 'If a stranger hands you a ribboned box, don’t slow down. I mean it. Do not slow down.'],
  ],
  heist: [
    [D, 'That cake cost four thousand dollars! It had real gold on it! And you wasted it on eating!'],
    [E, 'Gold on a cake. So where does he get all that gold? I started digging.'],
    [B, 'Lights on Alcatraz last night! The park rangers say it wasn’t them. Ghosts? Or worse, investors?'],
    [E, 'Found it! He moved all his money into gold, and he moved the gold to Alcatraz.'],
    [D, 'What gold? There’s no gold. And if there was, it would be on a very safe island!'],
    [B, 'Why would anybody lock gold in a prison? Listeners, it’s the only place with rent he can afford.'],
    [E, 'That gold pays for the next robots. Thousands of them. No gold, no robots.'],
    [D, 'I hired the best guards in the world. They’re robots. They work for free, and it shows.'],
    [B, 'The bay is calm and the fog is thick. Perfect for a picnic. Or for something sneaky!'],
    [E, 'I know a man with a fast boat. He owes me for fixing his fridge. It’s a long story.'],
    [D, 'Nobody has ever escaped from Alcatraz with my money! Because nobody has tried! Please don’t try!'],
    [E, 'The boat is ready. Get in, grab the gold, get out. Easy. I say that about everything.'],
  ],
  'robot-night': [
    [D, 'My gold! That was my runway! Do you know what I am without a runway? A guy with a vest!'],
    [B, 'Somebody has left a very large pile of gold at the food bank. Whoever you are, we love you!'],
    [E, 'Nell here. He’s broke, so now he’s dangerous. He has gone down to the basement.'],
    [D, 'Fine. No more cars. I have something bigger. I have a button.'],
    [E, 'Remember that free app everybody got last week? The one that asked to update your whole life? That’s his.'],
    [B, 'Is it me, or is everybody walking in step today? Good posture, though!'],
    [D, 'What does the button do? It makes everybody agree with me! It’s the perfect product!'],
    [E, 'When he pushes it, people turn into robots. Only for one night! But it’s a really long night.'],
    [B, 'My producer just said good evening, valued human. Kevin? Kevin, are you feeling all right?'],
    [D, 'I haven’t pushed it yet. I just look at it. It’s so round.'],
    [E, 'Water, noise, anything that shorts them out will wake them up again. Stay close to your cab.'],
    [B, 'If the street lights turn red tonight, stay with me, listeners. I’m not going anywhere!'],
  ],
  'last-race': [
    [B, 'Welcome back, humans! Everybody is back to normal. Kevin has no idea why he is holding a toaster.'],
    [E, 'I pulled the plug on the button. Then I threw the plug in the bay. Then I got ice cream.'],
    [D, 'So. The robots are gone. The gold is gone. My mother called. She’s on your side.'],
    [B, 'What will Dax do now? He still has one thing left, and it’s pink, and it’s very fast.'],
    [D, 'I never needed robots. I can drive! I had lessons! Two of them!'],
    [E, 'He’s sitting in his car, all alone, going vroom. I almost feel sorry for him. Almost.'],
    [D, 'One race, cabbie. Just you and me, over the hills. You win, you get my car.'],
    [B, 'The whole city wants to see it! People are bringing chairs. Leave the hills some room, please.'],
    [E, 'One tip. He brakes too late, always. In corners, and in life.'],
    [D, 'I’ve been practicing. Against a robot. It let me win. I found out later.'],
    [B, 'Human against founder! Cab against robot man! I don’t take sides on air. Go, cab, go!'],
    [E, 'Whatever happens, you were the best ride I ever had. Now go and take his car.'],
  ],
});

/** Told between those, and after the ending: true at any time in the story. */
export const FREE_LINES = Object.freeze([
  [B, 'Traffic report! There’s traffic. Back to the music in a second, but first, have you tried the hills?'],
  [E, 'Do you know what I miss about the office? Nothing. I made a list, and it’s empty.'],
  [B, 'The fog is running late today, listeners. Same, fog. Same. It’ll be here when it’s ready.'],
  [D, 'Quick question. How do you open a door that has no app? Asking for a friend.'],
  [B, 'A sea lion at the pier has taken a man’s parking spot. The city says the sea lion was first.'],
  [E, 'Did you know that cable cars have no engine? They hold on to a rope. So did my last startup.'],
  [D, 'I’m writing a book about humility. It’s going to be the best one ever.'],
  [B, 'A listener found a sidewalk with no scooter on it. She took a picture. We don’t believe her.'],
  [B, 'Lost and found! One very small dog, one very large hat. Together. It’s adorable.'],
  [E, 'I tried to order a coffee. They asked me for my vision. I said, tired.'],
  [D, 'Do you ever just look at the bridge and think, I could have done that cheaper?'],
  [B, 'The parrots of Telegraph Hill have learned a new word. I can’t say it on the radio.'],
  [E, 'Somebody offered me a job today. They make an app that reminds you to use other apps.'],
  [B, 'Sun in the Mission, fog in the Sunset, wind in your sandwich. That’s your weather!'],
  [D, 'I don’t have a phone problem. I have eleven phones. That’s a phone solution.'],
  [B, 'Somebody is flying a kite shaped like a taxi at the Marina. You have fans!'],
  [E, 'If you hear a rattle, it’s fine. If the rattle stops, call me.'],
  [B, 'Our question today: what’s the steepest street you ever parked on, and is the car still there?'],
  [D, 'I just had an idea. It’s like a bus, but lonely, and you pay more.'],
  [E, 'I walked to the ocean today. On purpose. With my own legs. Great technology.'],
  [B, 'A startup in SoMa has invented the chair. They say it changes how we think about standing.'],
  [B, 'A sourdough starter in North Beach turns one hundred today. Happy birthday, you bubbly old thing!'],
  [D, 'My lawyer says I should stop calling you. So this is not a call. It’s content.'],
  [E, 'You know what your cab has that no robot has? You. All right, that’s enough feelings for today.'],
]);

/** Only with a rider in the car, taken in turn by the kind of rider. */
export const RIDER_LINES = Object.freeze([
  ['rider-1', 'I took a cab on this street in nineteen seventy-four. The driver sang. Do you sing?'],
  ['rider-2', 'Wait, you’re driving? Yourself? With your hands? That’s so retro. I love it!'],
  ['rider-3', 'Is that the bridge? The actual bridge? I’m crying. I’m fine! I’m crying.'],
  ['rider-1', 'That Dax boy? I knew his grandmother. She would take that button away from him.'],
  ['rider-2', 'I worked for Dax for a week. My job title was Vibes. There were nine of us.'],
  ['rider-3', 'My guidebook says that these hills are gentle. My guidebook is a liar!'],
  ['rider-1', 'I tried one of those robotaxis. It thanked me for my data. I wanted to thank it for the ride.'],
  ['rider-2', 'My company makes nothing yet. But we make it really fast.'],
  ['rider-3', 'Everybody at home said, don’t rent a car there. Now I see why. Whee!'],
]);

/** One of these soon after it happened. */
export const EVENT_LINES = Object.freeze({
  'race-won': [
    [B, 'The cab wins! The human wins! I just spilled coffee on the whole control desk!'],
    [D, 'You won? The timing system is a beta. I want to speak to the finish line.'],
    [E, 'I watched that on nine screens. Eight of them were his. He’s not happy.'],
  ],
  'race-lost': [
    [D, 'Ha! Did you see that? I’m having it printed. On a jacket. For everybody.'],
    [B, 'So close! Our cab driver goes home without the prize, but with much better hair.'],
    [E, 'You lost one race. He lost forty cars in a driveway. Go again.'],
  ],
  jump: [
    [B, 'We have reports of a flying cab. I repeat, flying. I need to sit down. Oh, I am sitting down!'],
    [E, 'Four wheels are supposed to touch the ground. I’m an engineer. I looked it up.'],
    [D, 'How did you do that? My cars can’t do that! Put that in the next update!'],
  ],
  crash: [
    [E, 'I heard that over the phone. Was that the bumper, or was that your pride?'],
    [B, 'That big bang? Don’t worry. Only our favorite cab, saying hello to some street furniture.'],
    [D, 'And that, ladies and gentlemen, is why I wanted robots.'],
  ],
  water: [
    [B, 'Somebody call the harbor! There’s a cab in the bay, and the seals are giving directions.'],
    [E, 'It’s not a boat. I checked the manual twice. Definitely not a boat.'],
  ],
  fast: [
    [E, 'I can see your speed from here. I would like to see less of it.'],
    [B, 'Something very fast just passed our window. And we’re on the fourth floor. Go, cab!'],
  ],
  fare: [
    [B, 'Another happy rider! They say our cab driver even said hello. No app can do that.'],
    [D, 'People pay you? With money? To talk to you? I don’t understand this business at all.'],
  ],
});

const plain = (text) => text.replace(/’/g, "'").toLowerCase().replace(/[^a-z' ]/g, '').split(' ').filter(Boolean).slice(0, 4).join('-').replace(/'/g, '');
const entries = (group, lines, when) => lines.map(([speaker, text], i) => Object.freeze({ id: `${group}-${String(i + 1).padStart(2, '0')}-${plain(text)}`, speaker, chapter: group, when, order: i, text }));

/** Every line: [{ id, speaker, chapter, when, order, text }]. `when`: 'story' in order, 'free' any time, 'rider', or an event. */
export const STORY_VOICE_LINES = Object.freeze([
  ...Object.entries(CHAPTER_LINES).flatMap(([id, lines]) => entries(id, lines, 'story')),
  ...entries('free', FREE_LINES, 'free'),
  ...entries('rider', RIDER_LINES, 'rider'),
  ...Object.entries(EVENT_LINES).flatMap(([id, lines]) => entries(id, lines, id)),
]);
