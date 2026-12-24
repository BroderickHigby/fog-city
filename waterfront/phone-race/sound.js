// The sound of the small phone game: the car's recorded engine and one song after another. It starts with the first tap
// (a phone gives no sound before that) and stops while the app is away. `quiet`: all of it runs and nothing is heard.
import { createCarSound, stepPowertrain } from '../car-sound.mjs';
import foolishGame from '../assets/radio/foolish-game.mp3?url';
import thisBeat from '../assets/radio/this-beat.mp3?url';
import funkorama from '../assets/radio/funkorama.mp3?url';
import origami from '../assets/radio/origami.mp3?url';

// Recorded songs only, each with a Creative Commons license (assets/radio/credits-app-store.html names them).
export const SONGS = Object.freeze([foolishGame, funkorama, thisBeat, origami]);
const LEVEL = .5, MUSIC = .5, KEY = 'fogcity.phone.sound';

export function createSound({ model = 'riptide-spider', base, quiet = false } = {}) {
  let ctx = null, bus = null, car = null, player = null, song = 0, engine = null, away = false;
  let on = true;
  try { on = localStorage.getItem(KEY) !== '0'; } catch { /* storage is optional */ }
  const level = () => (on && !quiet ? LEVEL : 0);
  function next(step = 1) {
    if (quiet) return;
    song = (song + step + SONGS.length) % SONGS.length;
    player.src = SONGS[song];
    player.play().catch(() => {});
  }
  function start() {
    if (ctx) { if (!away) ctx.resume?.().catch(() => {}); return; }
    const Context = globalThis.AudioContext ?? globalThis.webkitAudioContext;
    if (!Context) return;
    try {
      ctx = new Context(); bus = ctx.createGain(); bus.gain.value = level();
      const limit = ctx.createDynamicsCompressor();
      bus.connect(limit); limit.connect(ctx.destination);
      car = createCarSound(ctx, bus, base ? { base } : {}); car.preload(model);
      const music = ctx.createGain(); music.gain.value = MUSIC; music.connect(bus);
      player = new Audio(); player.preload = 'none';
      ctx.createMediaElementSource(player).connect(music);
      player.addEventListener('ended', () => next());
      player.addEventListener('error', () => { if (player.src && player.currentTime > 0) next(); });
      ctx.resume?.().catch(() => {});
      next(0);
    } catch { ctx = null; /* the game plays on without sound */ }
  }
  return {
    start,
    get on() { return on; },
    set on(value) {
      on = value;
      try { localStorage.setItem(KEY, on ? '1' : '0'); } catch { /* storage is optional */ }
      if (bus) bus.gain.setTargetAtTime(level(), ctx.currentTime, .05);
      if (player && !quiet) { if (on && !away) player.play().catch(() => {}); else player.pause(); }
    },
    /** One tick of the engine: it follows the car. */
    step(c, input, race, dt) {
      engine = stepPowertrain(engine, model, c.speed, input.brake > .05 ? 0 : Math.max(0, input.throttle), dt,
        { wetness: 0, soft: 0, load: 1, boost: race.boost.firing ? 1 : 0, drift: race.drifting ? 1 : 0 }, race.boost.firing);
    },
    /** Once a drawn frame. (A paused sound engine keeps all it is told and does none of it: src/audio/glide.ts.) */
    frame(racing) { if (ctx?.state === 'running') car.frame(racing && on && !away ? engine : null, 0); },
    /** The app goes away or comes back. */
    away(value) {
      away = value;
      if (!ctx) return;
      if (away) { player.pause(); car.frame(null); ctx.suspend?.().catch(() => {}); }
      else { ctx.resume?.().catch(() => {}); if (on && !quiet) player.play().catch(() => {}); }
    },
    get state() { return ctx?.state ?? 'off'; },
    info: () => ({ on, state: ctx?.state ?? 'off', song, playing: Boolean(player && !player.paused), at: player?.currentTime ?? 0, engine: car?.info() ?? null }),
  };
}
