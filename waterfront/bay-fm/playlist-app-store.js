// Bay FM's songs in the Mac, iPhone and iPad apps from the App Store, in the order they play. Every one has a
// Creative Commons license that lets a sold or free app play it; assets/radio/credits-app-store.html names them
// all. The website plays the songs of playlist.js: build.mjs --app-store puts this file in its place
// (app-store/edition.mjs). A song added here needs its credit on that page (app-store/edition.spec-node.mjs).
import loveIsTheFunk from '../assets/radio/love-is-the-funk.mp3?url';
import nightLife from '../assets/radio/night-life.mp3?url';
import thisBeat from '../assets/radio/this-beat.mp3?url';
import synthWave from '../assets/radio/80s-synth-wave.mp3?url';
import foolishGame from '../assets/radio/foolish-game.mp3?url';
import machinesWithFeelings from '../assets/radio/machines-with-feelings.mp3?url';
import funkorama from '../assets/radio/funkorama.mp3?url';
import weUsedToDance from '../assets/radio/we-used-to-dance.mp3?url';
import firesUptown from '../assets/radio/fires-uptown.mp3?url';
import origami from '../assets/radio/origami.mp3?url';
import mutantClub from '../assets/radio/mutant-club.mp3?url';
import fiftyOver from '../assets/radio/50-over-the-speed-limit.mp3?url';
import dayDreams from '../assets/radio/day-dreams.mp3?url';
import lostInTheJungle from '../assets/radio/lost-in-the-jungle.mp3?url';
import superComputer from '../assets/radio/dear-mr-super-computer.mp3?url';

export const broadcasts = [
  ['Love is the Funk · reiswerk feat. Duco', loveIsTheFunk],
  ['Night Life · Holizna', nightLife],
  ['This Beat · Alex feat. Donnie Ozone', thisBeat],
  ['80’s Synth Wave · Alex McCulloch', synthWave],
  ['Foolish Game · Attic Ella feat. snowflake', foolishGame],
  ['Machines With Feelings · Holizna', machinesWithFeelings],
  ['Funkorama · Kevin MacLeod', funkorama],
  ['We Used to Dance · Holizna', weUsedToDance],
  ['Fires Uptown · Holizna', firesUptown],
  ['Origami · Scott Buckley', origami],
  ['Mutant Club · Holizna', mutantClub],
  ['50 Over the Speed Limit · Holizna', fiftyOver],
  ['Day Dreams · Holizna', dayDreams],
  ['Lost in the Jungle · Holizna', lostInTheJungle],
  ['Dear Mr Super Computer · Holizna', superComputer],
];
