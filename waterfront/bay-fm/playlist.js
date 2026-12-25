// Bay FM's songs on the website, in the order they play. The apps from the App Store play the songs of
// playlist-app-store.js in their place (build.mjs --app-store).
import tonight from '../assets/radio/suno/all-i-want-is-tonight.mp3?url';
import dreamKiller from '../assets/radio/suno/dream-killer.mp3?url';
import dancingAllNight from '../assets/radio/suno/dancing-all-night.mp3?url';
import realFriends from '../assets/radio/suno/real-friends.mp3?url';
import feelTheBoom from '../assets/radio/suno/feel-the-boom.mp3?url';
import loveIsTheFunk from '../assets/radio/love-is-the-funk.mp3?url';
import justNotTheSame from '../assets/radio/suno/just-not-the-same.mp3?url';
import meVsSuno from '../assets/radio/suno/me-vs-suno.mp3?url';
import lostInTheMusic from '../assets/radio/suno/lost-in-the-music.mp3?url';
import ficus from '../assets/radio/suno/ficus.mp3?url';
import comeOnNow from '../assets/radio/suno/come-on-now.mp3?url';
import foolishGame from '../assets/radio/foolish-game.mp3?url';
import showMe from '../assets/radio/suno/show-me.mp3?url';
import bornALongTimeAgo from '../assets/radio/suno/born-a-long-time-ago.mp3?url';
import thinkinOfU from '../assets/radio/suno/thinkin-of-u.mp3?url';
import neverBeTheSame from '../assets/radio/suno/never-be-the-same.mp3?url';

import everyLight from '../assets/radio/suno/every-light-turned-green.mp3?url';
import geary from '../assets/radio/suno/take-the-long-way-down-geary.mp3?url';
import lastSun from '../assets/radio/suno/last-patch-of-sun.mp3?url';
import thereYouAre from '../assets/radio/suno/there-you-are.mp3?url';

// Keep the release playlist explicit. Only the current song is assigned to the player.
// (the third value, where there is one, brings the song to the loudness of the others, -17.2 LUFS)
export const broadcasts = [
  ['All I Want Is Tonight · Broderick Higby', tonight, .76],
  ['Every Light Turned Green · Bay FM', everyLight],
  ['Dream Killer · ATNY', dreamKiller],
  ['Dancing All Night · ATNY', dancingAllNight],
  ['Real Friends · ATNY', realFriends],
  ['Take the Long Way Down Geary · Bay FM', geary],
  ['Feel The Boom · ATNY', feelTheBoom],
  ['Love is the Funk · reiswerk feat. Duco', loveIsTheFunk, 1.15],
  ['Just Not The Same · ATNY', justNotTheSame],
  ['Me vs Suno · BEXMAXX', meVsSuno],
  ['Last Patch of Sun · Bay FM', lastSun],
  ['Lost in the Music · ATNY', lostInTheMusic],
  ['Ficus · Claho', ficus],
  ['Come On Now · ATNY', comeOnNow],
  ['Foolish Game · Attic Ella feat. snowflake', foolishGame, .88],
  ['SHOW ME · ATNY', showMe],
  ['There You Are · Bay FM', thereYouAre],
  ['Born a Long Time Ago · AI Daily Song', bornALongTimeAgo],
  ['Thinkin of U · ATNY', thinkinOfU],
  ['Never Be the Same · ATNY', neverBeTheSame],
];
