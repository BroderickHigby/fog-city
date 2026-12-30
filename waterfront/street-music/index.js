// The live music of the street acts (owner, 2026-12-24: "different types of music as you run by. So it's not just all
// Bay FM"): each band's own loop plays where it stands, louder as the player comes near, and Bay FM steps back for it.
// bands.mjs says how loud; this file loads and plays. A tune is downloaded when its band is first 220 m away, never at
// the start, and never on phones (they have no street acts).
import { createLiveMix, createStartle, bandsOf, STYLES } from './bands.mjs';
import { STREET_MUSIC_LEVEL, LINE_DUCK } from '../mix.mjs';
import lengths from './lengths.json';
import brass from '../assets/street-music/brass.mp3?url';
import buckets from '../assets/street-music/buckets.mp3?url';
import fiddle from '../assets/street-music/fiddle.mp3?url';
import folk from '../assets/street-music/folk.mp3?url';
import funk from '../assets/street-music/funk.mp3?url';
import jazz from '../assets/street-music/jazz.mp3?url';
import steel from '../assets/street-music/steel.mp3?url';

const FILES = { brass, buckets, fiddle, folk, funk, jazz, steel };
const FETCH_M = 220, KEEP = 4;

/** `bus`: the game's bus (the mute key and the limiter are behind it). `giveWay(k)`: Bay FM's share of its level, 0 to 1. */
export function createStreetMusic({ ctx, bus, giveWay = () => {} }) {
  let startled = 0; // (for the test hook: how often a car ran at an act)
  const mix = createLiveMix(), startle = createStartle(), out = ctx.createGain(), tunes = new Map(), playing = new Map();
  out.gain.value = STREET_MUSIC_LEVEL;
  out.connect(bus);
  let groups = null, count = 0, bands = [], acts = [], last = null, ducked = false, gave = 1, clock = 0;

  function load(tune) {
    let entry = tunes.get(tune);
    if (entry) { entry.used = clock; return entry.buffer; }
    entry = { buffer: null, used: clock };
    tunes.set(tune, entry);
    fetch(FILES[tune], { priority: 'low' }).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(Error(r.status))))
      .then((data) => ctx.decodeAudioData(data)).then((buffer) => { entry.buffer = buffer; })
      .catch((error) => console.warn('Street music ' + tune, error.message));
    // (a decoded tune is 4 MB: the ones not heard for the longest go)
    if (tunes.size > KEEP) {
      const busy = new Set([...playing.values()].map((v) => v.tune));
      const old = [...tunes].filter(([name, e]) => e.buffer && !busy.has(name)).sort((a, b) => a[1].used - b[1].used)[0];
      if (old) tunes.delete(old[0]);
    }
    return null;
  }
  function start(v, buffer) {
    const source = ctx.createBufferSource(), air = ctx.createBiquadFilter(), gain = ctx.createGain(), pan = ctx.createStereoPanner();
    source.buffer = buffer;
    source.loop = true;
    source.loopStart = lengths.pad;
    source.loopEnd = lengths.pad + lengths.seconds[v.tune];
    air.type = 'lowpass';
    gain.gain.value = 0;
    source.connect(air).connect(gain).connect(pan).connect(out);
    // (each band is somewhere in its song when the player comes, and further on when they come back)
    source.start(0, lengths.pad + ((clock + v.id * 3.7) % lengths.seconds[v.tune]));
    source.onended = () => { source.disconnect(); air.disconnect(); gain.disconnect(); pan.disconnect(); };
    const voice = { source, air, gain, pan, tune: v.tune, until: 0 };
    playing.set(v.id, voice);
    return voice;
  }
  function stop(id) {
    const voice = playing.get(id);
    if (!voice) return;
    playing.delete(id);
    voice.gain.gain.cancelScheduledValues(ctx.currentTime);
    voice.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.05);
    voice.source.stop(ctx.currentTime + 0.3);
  }
  /** The band loses the beat: the tune runs down like a stopped record, a breath of silence, and it comes in again. */
  function stumble(id) {
    const voice = playing.get(id), at = ctx.currentTime;
    if (!voice) return;
    voice.until = at + 1.9;
    const rate = voice.source.playbackRate, level = voice.gain.gain;
    rate.cancelScheduledValues(at); level.cancelScheduledValues(at);
    rate.setValueAtTime(1, at); rate.linearRampToValueAtTime(0.45, at + 0.5); rate.setValueAtTime(1, at + 1.3);
    level.setTargetAtTime(0, at + 0.38, 0.05);
  }

  return {
    /**
     * Once a frame. `listener`: { x, z, fx, fz } (the camera), `mover`: { x, z, heading, speed } (the car, or null on foot),
     * `life`: park life (its groups), `on`: false while the game is paused, in its menu or behind the loading photo, `line`: somebody speaks.
     */
    frame({ listener, mover = null, life, on = true, line = false, dt }) {
      clock += dt;
      if (life && (groups !== life.groups || count !== life.groups.length)) { groups = life.groups; count = groups.length; bands = bandsOf(groups); acts = groups.filter((g) => g.act && (g.activity in STYLES || g.activity === 'balloon-seller')); }
      const awake = on && ctx.state === 'running';
      const at = { x: mover?.x ?? listener.x, z: mover?.z ?? listener.z };
      const heard = last = mix.step({ ...at, fx: listener.fx, fz: listener.fz, bands: awake ? bands : [], dt });
      if (awake) for (const b of bands) if (!tunes.has(b.tune) && Math.abs(b.x - at.x) < FETCH_M && Math.abs(b.z - at.z) < FETCH_M) load(b.tune);
      for (const v of heard.voices) {
        const voice = playing.get(v.id) ?? (load(v.tune) ? start(v, tunes.get(v.tune).buffer) : null);
        if (!voice) continue;
        tunes.get(v.tune).used = clock;
        voice.pan.pan.setTargetAtTime(v.pan, ctx.currentTime, 0.05);
        voice.air.frequency.setTargetAtTime(1800 + 12000 * v.level, ctx.currentTime, 0.08);
        if (ctx.currentTime > voice.until) voice.gain.gain.setTargetAtTime(v.level, ctx.currentTime, 0.05);
      }
      for (const id of playing.keys()) if (!heard.voices.some((v) => v.id === id)) stop(id);
      // who the car runs at: a band loses its beat, a balloon seller lets go (street-music/acts.mjs reads g.jolt)
      const way = Math.sign(mover?.speed ?? 0);
      if (awake && way) for (const g of startle.step({ ...at, fx: way * Math.sin(mover.heading), fz: -way * Math.cos(mover.heading), speed: Math.abs(mover.speed) }, acts, dt)) { g.jolt = g.t; startled++; stumble(g.id); }
      if (ducked !== line) { ducked = line; out.gain.setTargetAtTime(STREET_MUSIC_LEVEL * (line ? LINE_DUCK : 1), ctx.currentTime, line ? 0.04 : 0.25); }
      // (a band whose tune is not in yet takes nothing from the radio)
      const share = heard.voices.length && !playing.size ? 1 : heard.radio;
      if (Math.abs(share - gave) > 0.01 || (share !== gave && (share > 0.995 || share === 1))) giveWay(gave = share > 0.995 ? 1 : share);
    },
    info: () => ({ bands: bands.length, loaded: [...tunes].filter(([, e]) => e.buffer).map(([name]) => name), playing: [...playing].map(([id, v]) => ({ id, tune: v.tune })),
      voices: (last?.voices ?? []).map((v) => ({ id: v.id, tune: v.tune, level: +v.level.toFixed(2), d: Math.round(v.d) })), radio: +gave.toFixed(2), startled }),
  };
}
