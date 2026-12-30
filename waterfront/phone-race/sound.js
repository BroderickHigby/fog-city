// The sound of the small phone game: the car's recorded engine, recorded crashes, and a radio with one song after another. Making it and waking the phone's
// sound hold an iPad for almost half a second, so the app does both behind the loading picture. A browser gives no sound before
// the first tap: there it wakes with that tap. One hears nothing before the first race, and nothing while the app is away.
// `quiet`: all of it runs and nothing is heard, until `fresh()`. `stored`: the songs are on the device, so the radio is opened
// early too. `from`: the second of the songs where the radio begins; without it a song by chance. `note(name, more)` hears about a song
// that stood still.
import { RECORDED, engineFor, stepPowertrain } from '../car-sound.mjs';
import { SampleEngine } from '../../src/audio/sample-engine.ts';
import { CITY_ASSET_ROOT } from '../asset-root.mjs';
import { createImpactVoices } from '../contact-effects/voices.js';
import { CRASH_CLIPS } from '../contact-effects/crash-sounds.mjs';
import { KERB_CLIPS } from '../contact-effects/kerb-sounds.mjs';
import { createRocketSound } from '../race/rockets/sound.mjs';
import { watchPlayer } from './radio-watch.mjs';
import { firstSong } from './songs.mjs';
import { radio, songs } from 'virtual:radio'; // (all songs in one file: songs.mjs; build.mjs makes it. Recorded songs only, each with a Creative Commons license: credits.mjs)

const LEVEL = .5, MUSIC = .7, ENGINE = .7, ROAD = .5, HITS = 1, KEY = 'fogcity.phone.sound', FIRST = 'fogcity.phone.song'; // (ROAD: how much of the road one hears under the engine, as in car-sound.mjs)
// Together they measure about -18 LUFS, near what other games on a phone have, and the engine is 3 LU over the songs (it was 8).

/** Where a song begins that was not the first one the last time. */
function another() {
  let last = null; try { last = localStorage.getItem(FIRST); } catch { /* storage is optional */ }
  const n = firstSong(songs.length, last === null ? null : Number(last));
  try { localStorage.setItem(FIRST, String(n)); } catch { /* storage is optional */ }
  return songs[n].from;
}
/** The number of the song that plays at that second. */
const songAt = (second) => Math.max(0, songs.filter(({ from }) => second >= from).length - 1);

export function createSound({ model = 'riptide-spider', base = CITY_ASSET_ROOT, quiet = false, stored = false, from = another(), note = () => {} } = {}) {
  let ctx = null, bus = null, motor = null, music = null, voices = null, rockets = null, player = null, car = null, song = songAt(from), engine = null, away = false, begun = false, woke = 0, broken = 0, look = null, stood = 0;
  let on = true, place = from, lost = -1;
  try { on = localStorage.getItem(KEY) !== '0'; } catch { /* storage is optional */ }
  const level = () => (on && !quiet ? LEVEL : 0), play = () => player.play().catch(() => {});
  /** On an iPhone and iPad a game with songs stops the music of other apps. A silent one must not. */
  const share = () => { if (navigator.audioSession) navigator.audioSession.type = quiet ? 'ambient' : 'auto'; };
  /**
   * The radio goes round and round. Not with the player's own `loop`: a large file with it can stop the whole page for good in
   * WebKit on Linux as it was until the end of 2025 (https://bugs.webkit.org/show_bug.cgi?id=302541), the engine of our test drives.
   * A quiet one is not `muted`: in the iPhone simulator WebKit finds no sound in a muted player, takes the song for over and
   * starts it again, 350 times a second. `level()` makes it quiet.
   */
  function addRadio() {
    player = new Audio(); player.preload = stored ? 'auto' : 'none';
    player.addEventListener('ended', () => { if (on && !away) play(); }); // (a player at its end begins at the start)
    ctx.createMediaElementSource(player).connect(music); music.connect(bus); music.gain.value = MUSIC * songs[song].loud;
    player.addEventListener('timeupdate', () => {
      if (!player.error) place = player.currentTime; // (a player whose file broke off may say 0)
      const now = songAt(player.currentTime);
      if (now !== song) { song = now; music.gain.value = MUSIC * songs[now].loud; }
    });
    player.addEventListener('error', () => { // (a visitor's connection broke: on from the same place, a few times)
      const at = place === lost ? 0 : place; lost = place; // (twice at the same place: from the start, not every server can give a part of a file)
      if (player.src && broken++ < 5) setTimeout(() => { player.src = radio; player.currentTime = at; if (begun && on && !away) play(); }, 4000);
    });
    if (from > 0) player.addEventListener('loadedmetadata', () => { player.currentTime = from; }, { once: true });
    const heard = [], began = performance.now();
    for (const name of ['waiting', 'stalled', 'suspend', 'playing', 'pause', 'seeking', 'ended', 'emptied']) player.addEventListener(name, () => { heard.push(`${name} ${((performance.now() - began) / 1000).toFixed(1)}`); if (heard.length > 6) heard.shift(); });
    if (stored) player.src = radio;
    look = watchPlayer(player, () => {
      const { buffered, currentTime, readyState, networkState } = player; let ahead = 0;
      for (let i = 0; i < buffered.length; i++) if (buffered.start(i) <= currentTime + .1 && buffered.end(i) > currentTime) ahead = buffered.end(i) - currentTime;
      note('radio', { at: +currentTime.toFixed(1), ahead: Math.round(ahead), ready: readyState, net: networkState, sound: ctx.state, heard: heard.join(', ') });
      stood++; player.pause(); play();
    });
  }
  async function prepareCar() {
    const { set, tuning } = RECORDED[engineFor(model, null)], { sets } = await (await fetch(base + 'audio/engine/manifest.json')).json();
    const made = new SampleEngine(ctx, motor, sets[set], base, tuning);
    await made.ready;
    car = made;
  }
  /** The hits (contact-effects/voices.js). Until a clip is here a made sound stands in for it. */
  function addHits() {
    const out = ctx.createGain(), clips = new Map(); out.gain.value = HITS; out.connect(bus);
    voices = createImpactVoices(ctx, out, { samples: clips }); rockets = createRocketSound({ ctx, bus: out });
    for (const id of [...CRASH_CLIPS, ...KERB_CLIPS]) fetch(`${base}audio/${id}.mp3`).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(Error(`${r.status} ${id}`)))).then((data) => ctx.decodeAudioData(data)).then((clip) => clips.set(id, clip)).catch(() => { /* the made sound */ });
  }
  /** Wake the phone's sound. The page stands still until it answers. (Before the first tap a browser puts this off, at no cost.) */
  function wake() {
    if (!ctx || away) return;
    const from = performance.now();
    ctx.resume?.().catch(() => {});
    woke = Math.max(woke, performance.now() - from);
  }
  /** Make all of it, silent and waiting. */
  function prepare() {
    const Context = globalThis.AudioContext ?? globalThis.webkitAudioContext;
    if (ctx || !Context) return;
    try {
      share();
      ctx = new Context();
      bus = ctx.createGain(); bus.gain.value = level();
      const limit = ctx.createDynamicsCompressor(); music = ctx.createGain(); motor = ctx.createGain();
      bus.connect(limit); limit.connect(ctx.destination);
      motor.gain.value = ENGINE; motor.connect(bus);
      addRadio(); addHits();
      prepareCar().catch(() => { /* the songs play without the engine */ });
    } catch { ctx = null; /* the game plays on without sound */ }
  }
  return {
    prepare, wake,
    /** With a tap: what is ready begins. */
    start() {
      prepare(); wake();
      if (!ctx || away || begun) return;
      begun = true;
      if (!player.src) player.src = radio;
      if (on) play();
    },
    /** After a silent test drive: as before the first race, and from now on one hears it. */
    fresh() { quiet = begun = false; if (!ctx) return; share(); player.pause(); car?.set(null); bus.gain.setTargetAtTime(level(), ctx.currentTime, .05); },
    get on() { return on; },
    set on(value) {
      on = value;
      try { localStorage.setItem(KEY, on ? '1' : '0'); } catch { /* storage is optional */ }
      if (bus) bus.gain.setTargetAtTime(level(), ctx.currentTime, .05);
      if (begun) { if (on && !away) play(); else player.pause(); }
    },
    /** One tick of the engine: it follows the car. */
    step(c, input, race, dt) {
      engine = stepPowertrain(engine, model, c.speed, input.brake > .05 ? 0 : Math.max(0, input.throttle), dt,
        { wetness: 0, soft: 0, load: 1, boost: race.boost.firing ? 1 : 0, drift: race.drifting ? 1 : 0 }, race.boost.firing);
    },
    /** The hits of one tick: what crash.step gives (crash.mjs). */
    hits({ events, scrape }) {
      if (!voices || !on || away || ctx.state !== 'running') return;
      for (const event of events) voices.hit(event, ctx.currentTime);
      voices.scrape(scrape, ctx.currentTime);
    },
    /** A rocket: 'launch', or 'boom' where it hits. `level`: 0 to 1, how near it is. */
    rocket(what, level) { if (rockets && on && !away) rockets[what](level); }, // (it says nothing while the sound engine is paused)
    /** Another race: what a rocket of the last one still had to say is over. */
    clear() { rockets?.stop(); },
    /** Once a drawn frame. (A paused sound engine keeps all it is told and does none of it: src/audio/glide.ts.) */
    frame(racing) {
      look?.(performance.now(), begun && on && !away && !player.paused && player.readyState >= 2); // (2: it has a sound to play)
      if (!car || ctx.state !== 'running') return;
      const params = racing && on && !away ? engine?.params : null;
      car.set(params ? { ...params, squealGain: 0, windGain: 0, roarGain: params.roarGain * ROAD } : null);
    },
    /** The app goes away or comes back. */
    away(value) {
      away = value;
      if (!ctx) return;
      if (away) { player.pause(); car?.set(null); ctx.suspend?.().catch(() => {}); }
      else { wake(); if (begun && on) play(); }
    },
    /** The page ends: nothing plays any more, and the songs and engine sounds leave the memory. */
    close() {
      away = true;
      if (!ctx) return;
      player.pause(); player.removeAttribute('src'); player.load(); car = voices = rockets = null; ctx.close?.().catch(() => {});
    },
    get state() { return begun ? ctx.state : 'off'; },
    info: () => ({ on, state: ctx?.state ?? 'off', woke: Math.round(woke), song, stood, playing: Boolean(player && !player.paused), at: player?.currentTime ?? 0, engine: car ? { gain: +car.out.gain.value.toFixed(3) } : null, hits: voices?.info() ?? null }),
  };
}
