import localFiles from './local-radio.js';
import foolishGame from "./assets/radio/foolish-game.mp3?url";
import thisBeat from './assets/radio/this-beat.mp3?url';
import loveIsTheFunk from './assets/radio/love-is-the-funk.mp3?url';
import { createRadioHost } from './radio-host.mjs';
import { HOST_CLIPS } from './assets/radio/host/clips.js';
import nightLife from './assets/radio/night-life.mp3?url';
import dayDreams from './assets/radio/day-dreams.mp3?url';
import eightiesSynthWave from './assets/radio/80s-synth-wave.mp3?url';
import weUsedToDance from './assets/radio/we-used-to-dance.mp3?url';
import funkorama from './assets/radio/funkorama.mp3?url';
import machinesWithFeelings from './assets/radio/machines-with-feelings.mp3?url';
import firesUptown from './assets/radio/fires-uptown.mp3?url';
import lostInTheJungle from './assets/radio/lost-in-the-jungle.mp3?url';
import mutantClub from './assets/radio/mutant-club.mp3?url';
import origami from './assets/radio/origami.mp3?url';
import fiftyOver from './assets/radio/50-over-the-speed-limit.mp3?url';
import dearMrSuperComputer from './assets/radio/dear-mr-super-computer.mp3?url';

import afterglow from './assets/radio/marina-afterglow.mp3?url';
import strut from './assets/radio/scott-street-strut.mp3?url';
import frequency from './assets/radio/fort-point-frequency.mp3?url';

const local = name => localFiles['./assets/radio/fog-city-music/' + name];
const broadcasts = [
  ["Feel The Boom · ATNY", local('feel-the-boom.mp3')],
  ["This Beat · Alex feat. Donnie Ozone", thisBeat],
  ["Marina Afterglow", afterglow],
  ["Dancing All Night · ATNY", local('dancing-all-night.mp3')],
  ["Night Life", nightLife],
  ["Me vs Suno · BEXMAXX", local('me-vs-suno.mp3')],
  ["We Used to Dance", weUsedToDance],
  ["Foolish Game · Attic Ella feat. snowflake", foolishGame],
  ["Scott Street Strut", strut],
  ["Love is the Funk · reiswerk feat. Duco", loveIsTheFunk],
  ["Day Dreams", dayDreams],
  ["Come On Now · ATNY", local('come-on-now.mp3')],
  ["80's Synth Wave", eightiesSynthWave],
  ["Ficus · Claho", local('ficus.mp3')],
  ["Mutant Club", mutantClub],
  ["SHOW ME · ATNY", local('show-me.mp3')],
  ["Fort Point Frequency", frequency],
  ["Real Friends · ATNY", local('real-friends.mp3')],
  ["Fires Uptown", firesUptown],
  ["Lost in the Music · ATNY", local('lost-in-the-music.mp3')],
  ["Machines With Feelings", machinesWithFeelings],
  ["Thinkin of U · ATNY", local('thinkin-of-u.mp3')],
  ["Funkorama", funkorama],
  ["Dream Killer · ATNY", local('dream-killer.mp3')],
  ["50 Over The Speed Limit", fiftyOver],
  ["Just Not The Same · ATNY", local('just-not-the-same.mp3')],
  ["Lost In The Jungle", lostInTheJungle],
  ["Born a Long Time Ago · AI Daily Song", local('born-a-long-time-ago.mp3')],
  ["Origami", origami],
  ["Never Be the Same · ATNY", local('never-be-the-same.mp3')],
  ["Dear Mr Super Computer", dearMrSuperComputer],
].filter(([, url]) => url);

// The music continues underneath independent DJ and location-triggered voice breaks.
export function createCabRadio(context, bus, onChange, landmarks = [], isMuted = () => false) {
  const player = new Audio();
  const gain = context.createGain();
  gain.gain.value = .55;
  context.createMediaElementSource(player).connect(gain);
  gain.connect(bus);
  player.preload = 'none';
  let index = 0, enabled = true, blocked = false;
  try {
    const saved=Number(globalThis.localStorage.getItem('bayFmNextSong'));
    if(Number.isInteger(saved) && saved>=0 && saved<broadcasts.length)index=saved;
  } catch { /* Storage is optional. */ }
  const host = createRadioHost(context, bus, gain, player, HOST_CLIPS, landmarks,
    () => enabled && !blocked && !isMuted() && !document.hidden);
  const status = () => ({ enabled, blocked, title:broadcasts[index][0], trackCount:broadcasts.length, playing:!player.paused, elapsed:player.currentTime, ...host.status() });
  const report = () => onChange(status());
  function play() {
    if (!enabled || document.hidden) return;
    if (!player.src) player.src = broadcasts[index][1];
    const src = player.src;
    player.play().then(() => { blocked = false; report(); }).catch(error => {
      if (error.name !== 'AbortError' && src === player.src && enabled) {
        blocked = true;
        report();
      }
    });
  }
  function next() {
    host.cancel();
    index = (index + 1) % broadcasts.length;
    player.src = broadcasts[index][1];
    blocked = false;
    report();
    play();
  }
  function toggle() {
    if (!blocked) enabled = !enabled;
    blocked = false;
    if (enabled) play(); else { host.cancel(); player.pause(); }
    report();
  }
  player.addEventListener('playing',()=>{
    try { globalThis.localStorage.setItem('bayFmNextSong',String((index+1)%broadcasts.length)); } catch { /* Storage is optional. */ }
  });
  player.addEventListener('ended', next);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { host.cancel(); player.pause(); } else play();
  });
  report();
  play();
  return { next, toggle, status, update: host.update, cancelBreak: host.cancel };
}
