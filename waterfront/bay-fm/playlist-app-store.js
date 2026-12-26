// Bay FM's songs in the Mac, iPhone and iPad apps from the App Store, in the order they play. Every one has a
// Creative Commons license that lets a sold or free app play it; assets/radio/credits-app-store.html names them
// all. The website plays the songs of playlist.js: build.mjs --app-store puts this file in its place
// (app-store/edition.mjs). A song added here needs its credit on that page (app-store/edition.spec-node.mjs).
// Recorded songs only, no retro synth or 8-bit sound (owner, 2026-12-24). Every start of the game plays the first
// song, so it opens with a sung one.
import foolishGame from '../assets/radio/foolish-game.mp3?url';
import thisBeat from '../assets/radio/this-beat.mp3?url';
import funkorama from '../assets/radio/funkorama.mp3?url';
import origami from '../assets/radio/origami.mp3?url';

export const broadcasts = [
  ['Foolish Game · Attic Ella feat. snowflake', foolishGame],
  ['This Beat · Alex feat. Donnie Ozone', thisBeat],
  ['Funkorama · Kevin MacLeod', funkorama],
  ['Origami · Scott Buckley', origami],
];
