import { createSongGap } from './bay-fm/song-gap.mjs';
import { createRadioHost } from './radio-host.mjs';
import { robotVoiceOn, builtInSpeaker } from './voices/robot.mjs';
import { voicesOn, onVoicesChange } from './voices/switch.mjs';
import { createCityGuide } from './bay-fm/city-guide.mjs';
import { nativeMusic, startFirstTrack } from './bay-fm/first-track.mjs';
import { songFromMemory } from './bay-fm/memory-song.mjs';
import { joinInProgress } from './bay-fm/live.mjs';
import { firstSong } from './bay-fm/first-song.mjs';
import { MUSIC_LEVEL, LINE_DUCK } from './mix.mjs';
import { watchPlayer } from './phone-race/radio-watch.mjs';
import { loadSignals } from './load-time/signals.mjs';
import guideScript from './bay-fm/guide-lines.json';

import tonight from './assets/radio/suno/all-i-want-is-tonight.mp3?url';
import dreamKiller from './assets/radio/suno/dream-killer.mp3?url';
import dancingAllNight from './assets/radio/suno/dancing-all-night.mp3?url';
import realFriends from './assets/radio/suno/real-friends.mp3?url';
import feelTheBoom from './assets/radio/suno/feel-the-boom.mp3?url';
import loveIsTheFunk from './assets/radio/love-is-the-funk.mp3?url';
import justNotTheSame from './assets/radio/suno/just-not-the-same.mp3?url';
import meVsSuno from './assets/radio/suno/me-vs-suno.mp3?url';
import lostInTheMusic from './assets/radio/suno/lost-in-the-music.mp3?url';
import ficus from './assets/radio/suno/ficus.mp3?url';
import comeOnNow from './assets/radio/suno/come-on-now.mp3?url';
import foolishGame from './assets/radio/foolish-game.mp3?url';
import showMe from './assets/radio/suno/show-me.mp3?url';
import bornALongTimeAgo from './assets/radio/suno/born-a-long-time-ago.mp3?url';
import thinkinOfU from './assets/radio/suno/thinkin-of-u.mp3?url';
import neverBeTheSame from './assets/radio/suno/never-be-the-same.mp3?url';

import everyLight from './assets/radio/suno/every-light-turned-green.mp3?url';
import geary from './assets/radio/suno/take-the-long-way-down-geary.mp3?url';
import lastSun from './assets/radio/suno/last-patch-of-sun.mp3?url';
import thereYouAre from './assets/radio/suno/there-you-are.mp3?url';

// Keep the release playlist explicit. Only the current song is assigned to the player.
// (the third value, where there is one, brings the song to the loudness of the others, -17.2 LUFS)
const broadcasts = [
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
export function createCabRadio(context, bus, onChange, onLine = () => {}, isMuted = () => false, budget = undefined,
  { musicByDefault = false, startMuted = false } = {}) {
  const native = new Audio();
  let player = native; // (on a website in Safari the first song has a player of its own, bay-fm/memory-song.mjs)
  const gain = context.createGain();
  gain.gain.value = MUSIC_LEVEL;
  context.createMediaElementSource(native).connect(gain);
  // (a line from Dax or the street: the music steps back, on a gain of its own; `trim` brings the song on air to the others' level)
  const step = context.createGain(), trim = context.createGain(), street = context.createGain();
  let stepped = false;
  function duck(on) {
    if (stepped === Boolean(on)) return;
    stepped = Boolean(on);
    step.gain.cancelScheduledValues(context.currentTime);
    step.gain.setTargetAtTime(on ? LINE_DUCK : 1, context.currentTime, on ? .04 : .25);
  }
  /** The music gives way for a moment (NOS): `depth` 0..1. */
  function dip(depth = .5, seconds = .22) {
    if (stepped) return;
    const at = context.currentTime;
    step.gain.cancelScheduledValues(at);
    step.gain.setTargetAtTime(1 - depth, at, .015);
    step.gain.setTargetAtTime(1, at + seconds, .22);
  }
  /** Live music in the street (street-music/): Bay FM keeps `share` (0..1) of its level, on a gain of its own. */
  const giveWay = share => street.gain.setTargetAtTime(share, context.currentTime, .05);
  native.preload = 'none';
  // (In the apps the song's file is on the device already. ?memorySong=0: Safari's own player loads all of it at the press.)
  const memorySong = /^http/.test(location.protocol) && new URLSearchParams(location.search).get('memorySong') !== '0';
  // A muted link overrides the saved station for this launch only.
  let enabled = !startMuted && remembered('bayFmOn', musicByDefault);
  let index = firstSong(broadcasts.map(([title]) => title)), hostOn = remembered('bayFmVoice', true), blocked = false;
  gain.connect(step).connect(street).connect(trim).connect(bus);
  trim.gain.value = broadcasts[index][2] ?? 1;
  // Every new game starts with another song (owner, 2026-12-24). Next and ended still advance the live session.
  // The built-in voice only for testing (?robotVoice=1); Chrome loads its voice list on the first request.
  const robot = robotVoiceOn();
  if (robot) try { globalThis.speechSynthesis?.getVoices(); } catch { /* The built-in voice is optional. */ }
  let generalCursor = 0;
  try { generalCursor = Number(globalThis.localStorage.getItem('bayFmGuideCursor')) || 0; } catch { /* Storage is optional. */ }
  const guide = createCityGuide({ places: guideScript.places, general: guideScript.general, generalCursor });
  const host = createRadioHost(context, bus, gain, () => player, guide,
    () => hostOn && voicesOn() && !blocked && !isMuted() && !document.hidden && !budget?.onFoot,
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
  let cancelStream = null, playing = false;
  const songGap = createSongGap(() => performance.now() / 1000);
  const status = () => ({ enabled, hostOn, blocked, stepped, title:broadcasts[index][0], trackCount:broadcasts.length, playing:playing && !player.paused, elapsed:player.currentTime, ...host.status() });
  const report = () => onChange(status());
  // Cancelling a queued start must silence the preview without changing the
  // saved station preference or restarting the song when the car takes over.
  let held = false;
  function hold(value) {
    if (held === value) return;
    held = value;
    if (held) player.pause();
    else play();
  }
  function play() {
    if (held || !enabled || document.hidden) return;
    if (!player.src) {
      const url = broadcasts[index][1];
      if (musicByDefault && !isMuted()) {
        const shown = () => document.body.classList.contains('city-shown'); // (the loading picture is gone)
        const byAddress = position => {
          cancelStream = null;
          playing = false;
          player = native;
          player.src = url;
          if (position > 0) {
            try { player.currentTime = position; } catch { /* Non-seekable stream. */ }
          }
          report();
          play();
        };
        if (memorySong && !shown() && nativeMusic(navigator)) {
          native.load(); // (in the press: Safari then lets it play the next song without another one)
          const idle = () => loadSignals.marks().some(([name]) => name === 'city'); // (main.js: the first picture's files are in)
          player = songFromMemory({ context, to: gain, url, idle });
          listen();
          player.addEventListener('error', () => byAddress(player.currentTime));
        } else cancelStream = startFirstTrack(player, url, byAddress, !shown());
      }
      if (!cancelStream && !player.src) player.src = url;
    }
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
    cancelStream?.();
    cancelStream = null;
    if (player !== native) player.close();
    player = native;
    playing = false;
    index = (index + 1) % broadcasts.length;
    songGap.restart();
    trim.gain.value = broadcasts[index][2] ?? 1;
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
        const join = joinInProgress(player.currentTime, player.duration, (performance.now() - offAt) / 1000,
          cancelStream ? player.buffered : null);
        offAt = null;
        if (join.next) { report(); next(); return; }
        try { player.currentTime = join.at; } catch { /* A stream that cannot seek picks up where it was. */ }
      }
      offAt = null;
      play();
    } else { host.cancel(); player.pause(); offAt = performance.now(); }
    report();
  }
  onVoicesChange((on) => { if (!on) host.cancel(true); }); // (all the voices off: the host's break on air ends)
  function toggleHost() {
    hostOn = !hostOn;
    remember('bayFmVoice', hostOn);
    if (!hostOn) host.cancel(true);
    report();
  }
  function listen() {
    for (const event of ['waiting','pause']) player.addEventListener(event, () => {
      playing = false;
      report();
    });
    player.addEventListener('playing',()=>{
      playing = true;
      blocked = false;
      report();
    });
    player.addEventListener('ended', next);
  }
  listen();
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { host.cancel(); player.pause(); } else play();
  });
  // A song that stands still without an error is woken (phone-race/radio-watch.mjs says when that happens).
  const look = watchPlayer(native, () => { native.pause(); play(); });
  setInterval(() => look(performance.now(), enabled && !held && !blocked && !document.hidden && !native.paused && native.readyState >= 2), 1000);
  report();
  play();
  // Use playback, not the saved station switch. A blocked song leaves the car alone, and so does one that
  // stalls; the short silence before a song and between two songs still counts as music.
  const audible = () => songGap.heard({ on: enabled && !held, playing: playing && !player.paused, blocked }) || host.audible();
  return { duck, dip, giveWay, onAir: host.onAir, hold, next, toggle, toggleHost, status, setHost, update: host.update, cancelBreak: host.cancel, audible };
}
