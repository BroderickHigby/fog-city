// The sound of the small phone game: the car's recorded engine and one song after another. Making it and waking the phone's
// sound hold an iPad for almost half a second, so the app does both behind the loading picture. A browser gives no sound before
// the first tap: there it wakes with that tap. One hears nothing before the first race, and nothing while the app is away.
// `quiet`: all of it runs and nothing is heard. `stored`: the songs are on the device, so the first one is opened early too.
import { RECORDED, engineFor, stepPowertrain } from '../car-sound.mjs';
import { SampleEngine } from '../../src/audio/sample-engine.ts';
import { CITY_ASSET_ROOT } from '../asset-root.mjs';
import foolishGame from '../assets/radio/foolish-game.mp3?url';
import thisBeat from '../assets/radio/this-beat.mp3?url';
import funkorama from '../assets/radio/funkorama.mp3?url';
import origami from '../assets/radio/origami.mp3?url';

// Recorded songs only, each with a Creative Commons license (assets/radio/credits-app-store.html names them).
export const SONGS = Object.freeze([foolishGame, funkorama, thisBeat, origami]);
const LEVEL = .5, MUSIC = .5, ROAD = .5, KEY = 'fogcity.phone.sound'; // (ROAD: how much of the road one hears under the engine, as in car-sound.mjs)

export function createSound({ model = 'riptide-spider', base = CITY_ASSET_ROOT, quiet = false, stored = false } = {}) {
  let ctx = null, bus = null, car = null, song = 0, engine = null, away = false, begun = false, woke = 0;
  let players = [], turn = 0, waits = -1; // (two players: one plays, the other holds the song after it, number `waits`)
  let on = true;
  try { on = localStorage.getItem(KEY) !== '0'; } catch { /* storage is optional */ }
  const level = () => (on && !quiet ? LEVEL : 0), after = () => (song + 1) % SONGS.length;
  const play = () => players[turn].play().catch((e) => {
    // (a browser that lets only the player play that got the tap: that one goes on alone)
    if (e.name === 'NotAllowedError' && turn > 0) { turn = 0; players[0].src = SONGS[song]; players[0].play().catch(() => {}); }
  });
  /** The next song: it waits in the other player, so nothing stands still when it begins. */
  function next() {
    song = after();
    if (waits === song) { turn = 1 - turn; waits = -1; } else players[turn].src = SONGS[song];
    play();
  }
  function addPlayer(music) {
    const it = new Audio(); it.preload = stored ? 'auto' : 'none'; it.muted = quiet;
    ctx.createMediaElementSource(it).connect(music); players.push(it);
    it.addEventListener('ended', () => { if (it === players[turn]) next(); });
    it.addEventListener('error', () => { if (it !== players[turn]) waits = -1; else if (it.src && it.currentTime > 0) next(); });
  }
  async function prepareCar() {
    const { set, tuning } = RECORDED[engineFor(model, null)], { sets } = await (await fetch(base + 'audio/engine/manifest.json')).json();
    const made = new SampleEngine(ctx, bus, sets[set], base, tuning);
    await made.ready;
    car = made;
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
      ctx = new Context();
      bus = ctx.createGain(); bus.gain.value = level();
      const limit = ctx.createDynamicsCompressor(), music = ctx.createGain();
      bus.connect(limit); limit.connect(ctx.destination);
      music.gain.value = MUSIC; music.connect(bus);
      addPlayer(music); addPlayer(music);
      if (stored) players[0].src = SONGS[song];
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
      if (!players[0].src) players[0].src = SONGS[song];
      if (on) play();
      if (!stored) { players[1].play().catch(() => {}); players[1].pause(); } // (empty: with the tap a browser lets it play later)
    },
    /** A quiet moment, as the result screen: opening a song holds an iPad for .07 s, so the next one is opened now. */
    ready() {
      if (!begun || !on || away || waits >= 0) return;
      waits = after();
      const it = players[1 - turn]; it.preload = 'auto'; it.src = SONGS[waits];
    },
    get on() { return on; },
    set on(value) {
      on = value;
      try { localStorage.setItem(KEY, on ? '1' : '0'); } catch { /* storage is optional */ }
      if (bus) bus.gain.setTargetAtTime(level(), ctx.currentTime, .05);
      if (begun) { if (on && !away) play(); else players[turn].pause(); }
    },
    /** One tick of the engine: it follows the car. */
    step(c, input, race, dt) {
      engine = stepPowertrain(engine, model, c.speed, input.brake > .05 ? 0 : Math.max(0, input.throttle), dt,
        { wetness: 0, soft: 0, load: 1, boost: race.boost.firing ? 1 : 0, drift: race.drifting ? 1 : 0 }, race.boost.firing);
    },
    /** Once a drawn frame. (A paused sound engine keeps all it is told and does none of it: src/audio/glide.ts.) */
    frame(racing) {
      if (!car || ctx.state !== 'running') return;
      const params = racing && on && !away ? engine?.params : null;
      car.set(params ? { ...params, squealGain: 0, windGain: 0, roarGain: params.roarGain * ROAD } : null);
    },
    /** The app goes away or comes back. */
    away(value) {
      away = value;
      if (!ctx) return;
      if (away) { players[turn].pause(); car?.set(null); ctx.suspend?.().catch(() => {}); }
      else { wake(); if (begun && on) play(); }
    },
    get state() { return begun ? ctx.state : 'off'; },
    info: () => ({ on, state: ctx?.state ?? 'off', woke: Math.round(woke), song, waits, playing: Boolean(players[turn] && !players[turn].paused), at: players[turn]?.currentTime ?? 0, engine: car ? { gain: +car.out.gain.value.toFixed(3) } : null }),
  };
}
