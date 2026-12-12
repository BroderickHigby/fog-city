import localFiles from './local-radio.js';
import foolishGame from "./assets/radio/foolish-game.mp3?url";
import thisBeat from './assets/radio/this-beat.mp3?url';
import loveIsTheFunk from './assets/radio/love-is-the-funk.mp3?url';
import { createRadioHost } from './radio-host.mjs';
import { robotVoiceOn, builtInSpeaker } from './voices/robot.mjs';
import { createCityGuide } from './bay-fm/city-guide.mjs';
import { joinInProgress } from './bay-fm/live.mjs';
import guideScript from './bay-fm/guide-lines.json';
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

const local = name => localFiles['./assets/radio/fog-city-music/' + name];
const broadcasts = [
  ["Feel The Boom · ATNY", local('feel-the-boom.mp3')],
  ["This Beat · Alex feat. Donnie Ozone", thisBeat],
  ["Dancing All Night · ATNY", local('dancing-all-night.mp3')],
  ["Night Life", nightLife],
  ["Me vs Suno · BEXMAXX", local('me-vs-suno.mp3')],
  ["We Used to Dance", weUsedToDance],
  ["Foolish Game · Attic Ella feat. snowflake", foolishGame],
  ["Love is the Funk · reiswerk feat. Duco", loveIsTheFunk],
  ["Day Dreams", dayDreams],
  ["Come On Now · ATNY", local('come-on-now.mp3')],
  ["80's Synth Wave", eightiesSynthWave],
  ["Ficus · Claho", local('ficus.mp3')],
  ["Mutant Club", mutantClub],
  ["SHOW ME · ATNY", local('show-me.mp3')],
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

// Recorded lines, one folder per host: assets/radio/guide/<host>/<line id>.mp3. The folder may be
// empty (scripts/audio/generate-bayfm-guide.mjs fills it): a line with no file runs as a caption
// only. The browser's own voice (below) reads it only with ?robotVoice=1 (owner, 2026-11-30: the
// built-in voice is "too robotic").
const guideClips = import.meta.glob('./assets/radio/guide/*/*.mp3', { eager: true, query: '?url', import: 'default' });
const clipUrl = (host, id) => guideClips[`./assets/radio/guide/${host}/${id}.mp3`] ?? null;
export const BAY_FM_HOSTS = Object.freeze(Object.entries(guideScript.hosts).map(([id, host]) => ({ id, label: host.label })));
const hostIds = BAY_FM_HOSTS.map(host => host.id);
export function savedBayFmHost() {
  try {
    const saved = globalThis.localStorage.getItem('bayFmHost');
    if (hostIds.includes(saved)) return saved;
  } catch { /* Storage is optional. */ }
  return hostIds[0];
}

// Test-only stand-in voices (?robotVoice=1) for a line with no recording: a woman for host A (Australian first, like the
// recorded host), a man for host B. Only voices that run on the device are used, so no line text
// leaves the machine. Novelty voices are not in the lists.
const builtInNames = {
  a: [/karen/i, /samantha/i, /\bava\b/i, /allison/i, /susan/i, /\bzoe\b/i, /serena/i, /moira/i, /tessa/i, /\baria\b/i, /jenny/i, /zira/i, /female/i],
  b: [/\bevan\b/i, /\btom\b/i, /\balex\b/i, /aaron/i, /nathan/i, /daniel/i, /oliver/i, /\bguy\b/i, /davis/i, /david/i, /\bmark\b/i, /\bmale/i],
};
export function builtInVoice(hostId, voices) {
  const english = voices.filter(voice => voice.localService && /^en[-_]/i.test(voice.lang));
  for (const name of builtInNames[hostId] ?? []) {
    const voice = english.find(candidate => name.test(candidate.name));
    if (voice) return { voice, pitch: 1 };
  }
  // No voice of that kind on this device: the default voice, pitched apart for each host.
  const voice = english.find(candidate => candidate.default) ?? english[0];
  return voice ? { voice, pitch: hostId === 'b' ? .7 : 1.1 } : null;
}
function speakBuiltIn(hostId, text, { onEnd }) {
  const synth = globalThis.speechSynthesis;
  if (!synth || typeof globalThis.SpeechSynthesisUtterance !== 'function') return null;
  const pick = builtInVoice(hostId, synth.getVoices());
  if (!pick) return null;
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.voice = pick.voice;
  utterance.lang = pick.voice.lang;
  utterance.pitch = pick.pitch;
  utterance.rate = hostId === 'b' ? .96 : 1;
  utterance.volume = .62;
  let started = false, over = false;
  const end = ok => {
    if (over) return;
    over = true;
    clearTimeout(timer);
    onEnd(ok);
  };
  // A voice that does not start in four seconds is treated as missing.
  const timer = setTimeout(() => { if (!started) { synth.cancel(); end(false); } }, 4000);
  utterance.onstart = () => { started = true; };
  utterance.onend = () => end(started);
  utterance.onerror = () => end(false);
  // A street reaction that is still talking gives way to the radio.
  if (synth.speaking || synth.pending) synth.cancel();
  synth.speak(utterance);
  return { voiceName: pick.voice.name, cancel() {
    if (over) return;
    over = true;
    clearTimeout(timer);
    synth.cancel();
  } };
}

const remembered = (key, fallback) => {
  try { const v = globalThis.localStorage.getItem(key); return v === null ? fallback : v === '1'; } catch { return fallback; }
};
const remember = (key, value) => {
  try { globalThis.localStorage.setItem(key, value ? '1' : '0'); } catch { /* Storage is optional. */ }
};

// The music continues underneath the city guide: one fact about the place the cab drives through.
// The opening race starts Bay FM on the player's first gesture unless they opted out. Off, the station plays on: turning it back on
// joins the song in progress (bay-fm/live.mjs). The host's city facts are on
// while the player drives, with or without the music, and never on foot (owner, 2026-11-28).
// Both choices are remembered: bayFmOn (music) and bayFmVoice (host voice). bayFmHost names the
// chosen host. `budget` (voice-budget.mjs) spaces every spoken line in the game.
export function createCabRadio(context, bus, onChange, onLine = () => {}, isMuted = () => false, budget = undefined, musicByDefault = false) {
  const player = new Audio();
  const gain = context.createGain();
  gain.gain.value = .55;
  context.createMediaElementSource(player).connect(gain);
  gain.connect(bus);
  player.preload = 'none';
  let index = 0, enabled = remembered('bayFmOn', musicByDefault), hostOn = remembered('bayFmVoice', true), blocked = false;
  try {
    const saved=Number(globalThis.localStorage.getItem('bayFmNextSong'));
    if(Number.isInteger(saved) && saved>=0 && saved<broadcasts.length)index=saved;
  } catch { /* Storage is optional. */ }
  // The built-in voice only for testing (?robotVoice=1); Chrome loads its voice list on the first request.
  const robot = robotVoiceOn();
  if (robot) try { globalThis.speechSynthesis?.getVoices(); } catch { /* The built-in voice is optional. */ }
  let generalCursor = 0;
  try { generalCursor = Number(globalThis.localStorage.getItem('bayFmGuideCursor')) || 0; } catch { /* Storage is optional. */ }
  const guide = createCityGuide({ places: guideScript.places, general: guideScript.general, generalCursor });
  const host = createRadioHost(context, bus, gain, player, guide,
    () => hostOn && !blocked && !isMuted() && !document.hidden && !budget?.onFoot,
    { clipUrl, speak: builtInSpeaker(speakBuiltIn), host: savedBayFmHost(), budget, musicOn: () => enabled && !blocked, onLine: line => {
      // Continue the general rotation across page reloads and short rides.
      try { globalThis.localStorage.setItem('bayFmGuideCursor', String(guide.status().generalCursor)); } catch { /* optional */ }
      onLine(line);
    } });
  function setHost(id) {
    if (!hostIds.includes(id)) return;
    try { globalThis.localStorage.setItem('bayFmHost', id); } catch { /* Storage is optional. */ }
    host.setHost(id);
    report();
  }
  const status = () => ({ enabled, hostOn, blocked, title:broadcasts[index][0], trackCount:broadcasts.length, playing:!player.paused, elapsed:player.currentTime, ...host.status() });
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
  // When the music went off (performance.now()), so turning it back on joins the song where it would be now.
  let offAt = null;
  function toggle() {
    if (!blocked) enabled = !enabled;
    blocked = false;
    remember('bayFmOn', enabled);
    if (enabled) {
      if (offAt !== null && player.src) {
        const join = joinInProgress(player.currentTime, player.duration, (performance.now() - offAt) / 1000);
        offAt = null;
        if (join.next) { report(); next(); return; }
        try { player.currentTime = join.at; } catch { /* A stream that cannot seek picks up where it was. */ }
      }
      offAt = null;
      play();
    } else { host.cancel(); player.pause(); offAt = performance.now(); }
    report();
  }
  function toggleHost() {
    hostOn = !hostOn;
    remember('bayFmVoice', hostOn);
    if (!hostOn) host.cancel(true);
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
  return { next, toggle, toggleHost, status, setHost, update: host.update, cancelBreak: host.cancel };
}
