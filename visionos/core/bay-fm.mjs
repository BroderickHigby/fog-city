// Bay FM's host in the visionOS drive, as the web game runs it: waterfront/radio.js createCabRadio
// makes the city guide (bay-fm/city-guide.mjs) over the game's guide-lines.json, and the radio host
// (radio-host.mjs) that asks the game's one voice budget (voice-budget.mjs, made by
// menu-starts/grid.js openRadio on the audio clock) before every line. Those three modules run here
// untouched. What they play on is a stand-in: an audio context that makes no sound and remembers
// each thing the host asks of it (the music's level, a line started or stopped, the voice's fade),
// for the app to play on its own audio engine. The radio tone (radio-tone.mjs) is not in this
// graph: a context without filters gets its plain path, and the app's recordings of the lines are
// already put through the game's tone (tools/capture-bay-fm-host.mjs).
//
// The glue below is radio.js's and main.js's, line for line where it can be
// (visionos/tests/drift-guard.spec-node.mjs holds it to theirs):
//   radio.js:   const guide = createCityGuide({ places: guideScript.places, general: guideScript.general, generalCursor });
//               createRadioHost(context, bus, gain, () => player, guide, () => hostOn && voicesOn() && !blocked && !isMuted() && !document.hidden && !budget?.onFoot,
//                 { clipUrl, ..., host: savedBayFmHost(), budget, musicOn: () => enabled && !blocked, onLine: line => { ...setItem('bayFmGuideCursor', ...) } })
//   grid.js:    createVoiceBudget({ clock: () => audioContext.currentTime })
//   main.js:    if (mode !== 'intro' && !race.launching() && !lineOnAir && (audioContext?.currentTime ?? 0) - lineEndedAt > 8) radio?.update({x:car.x, z:car.z, driving:mode !== 'flight' && !walking.player && !missionOn, weather});
//               (one voice at a time: a line from Dax's story voices or a rocket's call takes the air and the host
//               waits 8 s after it; the headset speaks neither, and has no missions, so neither holds him here)
//   (voicesOn: voices/switch.mjs, the game's one switch for every spoken line, issue 700; on the headset
//   only the host speaks, so it is his alone. radio.js: `onVoicesChange((on) => { if (!on) host.cancel(true); });`)
//   and what cuts a line short: radio.js toggleHost `if (!hostOn) host.cancel(true);`, toggle (the
//   music off) `host.cancel()`, setHost, the page hidden `host.cancel()`; main.js, the sound muted,
//   `radio?.cancelBreak()`. visionos/tests/bay-fm.spec-node.mjs runs radio.js itself beside this.
import { createRadioHost } from '../../waterfront/radio-host.mjs';
import { createCityGuide } from '../../waterfront/bay-fm/city-guide.mjs';
import { createVoiceBudget } from '../../waterfront/voice-budget.mjs';
import { joinInProgress } from '../../waterfront/bay-fm/live.mjs';
import guideScript from '../../waterfront/bay-fm/guide-lines.json' with { type: 'json' };
import { createSongGap } from '../../waterfront/bay-fm/song-gap.mjs';
import { MUSIC_LEVEL } from '../../waterfront/mix.mjs';
import { VOICES_KEY } from '../../waterfront/voices/switch.mjs';

/** radio.js: the music's own gain (`gain.gain.value = MUSIC_LEVEL`, mix.mjs) and the key the general lines' place in their rotation is kept under. */
/** (voicesKey: the game's voices switch, voices/switch.mjs VOICES_KEY, 'on' or 'off', which the app keeps too) */
export const BAY_FM = Object.freeze({ musicLevel: MUSIC_LEVEL, cursorKey: 'bayFmGuideCursor', hostKey: 'bayFmHost', voicesKey: VOICES_KEY });
/** The hosts the game's script names, first the default (radio.js BAY_FM_HOSTS, savedBayFmHost). */
export const BAY_FM_HOST_IDS = Object.freeze(Object.keys(guideScript.hosts));
/** The general lines (station idents and the like) the guide fills long stretches with, as the script has them. */
export const BAY_FM_GENERAL = Object.freeze(guideScript.general.map((line) => line.id));
/** What a clip is called in the stand-in (clipUrl's answer): the host and the line. */
const CLIP = 'bayfm:';

/**
 * An audio context that makes no sound and remembers each thing asked of it: the gains' levels, each
 * named in the order made (`gains`, the last name for any after: the music's first, as radio.js makes
 * it before the host makes the voice's; today's radio.js makes its step back under a line and its
 * song's trim between them, so its test names those too), each
 * buffer source started, stopped or played out, on a clock that runs only while the context does.
 * `seconds` ({ [host]: { [line id]: seconds } }): the recordings there are and their decoded lengths;
 * a recording's URL names its host's folder and the line (`<anything>/<host>/<line id>[.mp3]`).
 * Also used by visionos/tests/bay-fm.spec-node.mjs to run the game's own radio.js on.
 */
export function createStandInAudio(seconds = {}, { gains: names = ['music', 'voice'] } = {}) {
  let now = 0, running = true, gains = 0, sources = 0;
  const calls = [], playing = new Set();
  // (an AudioParam: its value set now, a target approached from a time with a time constant, a
  // value set at a time, and what was scheduled from a time on taken back)
  const param = (node, initial, { quiet = false } = {}) => {
    let value = initial;
    if (!quiet) calls.push({ node, call: 'value', value, at: now });
    return {
      get value() { return value; },
      set value(v) { value = v; calls.push({ node, call: 'value', value: v, at: now }); },
      setTargetAtTime(v, at, tau) { calls.push({ node, call: 'target', value: v, at, tau }); },
      setValueAtTime(v, at) { calls.push({ node, call: 'set', value: v, at }); },
      cancelScheduledValues(at) { calls.push({ node, call: 'cancel', at }); },
    };
  };
  // (connect hands back what it fed, as Web Audio's does: `gain.connect(step).connect(trim).connect(bus)`)
  const plain = () => ({ connect(to) { return to; }, disconnect() {} });
  const context = {
    get currentTime() { return now; },
    get state() { return running ? 'running' : 'suspended'; },
    createGain: () => ({ gain: param(names[Math.min(gains++, names.length - 1)], 1), ...plain() }),
    createMediaElementSource: plain,
    createBufferSource() {
      const source = {
        id: ++sources, buffer: null, onended: null, startAt: null, stopAt: null, ended: false, ...plain(),
        start(at = now) {
          source.startAt = at;
          playing.add(source);
          calls.push({ node: 'source', call: 'start', source: source.id, at, clip: source.buffer?.clip ?? null, seconds: source.buffer?.duration ?? 0 });
        },
        stop(at = now) {
          if (source.startAt === null || source.ended) return;
          source.stopAt = Math.min(source.stopAt ?? Infinity, at);
          calls.push({ node: 'source', call: 'stop', source: source.id, at });
        },
      };
      return source;
    },
    decodeAudioData: async (url) => {
      const [, host, id] = String(url).match(/([^/:]+)\/([^/]+?)(?:\.mp3)?$/) ?? [];
      const length = seconds[host]?.[id];
      if (!Number.isFinite(length)) throw Error('no such Bay FM line');
      return { clip: { host, id }, duration: length };
    },
  };
  // (the fetch radio-host.mjs's load() makes: its answer is decoded by decodeAudioData above)
  const fetchClip = async (url) => ({ ok: true, arrayBuffer: async () => url });
  return {
    context,
    /** Move the clock on `dt` seconds if the context runs (`run`), as an audio thread would; suspended, it holds. */
    advance(dt, run) {
      running = Boolean(run);
      if (running && dt > 0) now += dt;
    },
    /** The sources that have played out (or were stopped) by now: their `onended`, as the audio thread would call it. */
    endSources() {
      for (const source of [...playing]) {
        const end = source.stopAt ?? source.startAt + (source.buffer?.duration ?? 0);
        if (end > now) continue;
        playing.delete(source);
        source.ended = true;
        calls.push({ node: 'source', call: 'ended', source: source.id, at: end });
        source.onended?.();
      }
    },
    /** Run `fn` with the stand-in's fetch as the global one (radio-host.mjs's load() calls fetch as it starts). */
    fetching(fn) {
      const real = globalThis.fetch;
      globalThis.fetch = fetchClip;
      try { return fn(); } finally {
        if (real === undefined) delete globalThis.fetch; else globalThis.fetch = real;
      }
    },
    /** A gain's level made outside the gains named in order (`quiet`: its first value is not noted, only what is asked of it after). */
    param: (node, initial, options) => param(node, initial, options),
    /** Note an ask of the music's player (where to join the song, the next song) among the graph's. */
    record: (call) => { calls.push({ ...call, at: now }); },
    /** What was asked of the audio since the last read: { node: 'music' | 'voice' | 'source', call, ... }, in order. */
    take: () => calls.splice(0),
  };
}

/**
 * Bay FM's host. `seconds` ({ [host]: { [line id]: seconds } }): the recordings the app has and
 * each one's length as the game's audio decodes it (tools/capture-bay-fm-host.mjs); a line with
 * none runs as a caption for its spoken length, as the game's does. `store` ({ getItem, setItem }):
 * the device's record, read once as radio.js reads it. `weather`: the game's weather id the drive
 * is shown in (a general line with `when` plays only in its weather).
 */
export function createBayFm({ seconds = {}, store, host: firstHost = BAY_FM_HOST_IDS[0], weather } = {}) {
  const audio = createStandInAudio(seconds);
  const { context } = audio;
  // (radio.js: `const player = new Audio()`, its music; the app's player as last told)
  const player = { paused: true, ended: false, currentTime: 0, readyState: 0, duration: NaN };
  const clipUrl = (hostId, id) => (Number.isFinite(seconds[hostId]?.[id]) ? `${CLIP}${hostId}/${id}` : null);

  // -- radio.js and grid.js, as they make the guide, the budget and the host
  let hostOn = true, voices = true, enabled = false, blocked = false, muted = false, hidden = false;
  // (radio.js toggle: when the music went off on the page's clock, performance.now(), which runs on
  // through the app's pause as the game's does; and whether a song was ever put on, player.src)
  let wall = 0, offAt = null, everOn = false;
  // (radio.js: `createSongGap(() => performance.now() / 1000)`, which tells the car's sound whether music
  // plays or is on its way; and the pause, grid.js `radio.hold(true)`, as `held`)
  const songGap = createSongGap(() => wall / 1000);
  let held = false;
  const isMuted = () => muted;
  const budget = createVoiceBudget({ clock: () => context.currentTime });
  const gain = context.createGain();
  gain.gain.value = BAY_FM.musicLevel;
  let generalCursor = 0;
  try { generalCursor = Number(store?.getItem(BAY_FM.cursorKey)) || 0; } catch { /* Storage is optional. */ }
  const guide = createCityGuide({ places: guideScript.places, general: guideScript.general, generalCursor });
  // (radio.js `step`, the music's step back: `gain.connect(step).connect(trim).connect(bus)`. Its duck under
  // a line, main.js `radio.duck(line)` for a street voice or Dax, never comes here (no such line speaks on
  // the headset), so `stepped` stays false; its dip for the NOS's bang does: 'step' calls, from 1)
  const step = { gain: audio.param('step', 1, { quiet: true }) }, stepped = false;
  let line = null, lines = 0;
  const host = createRadioHost(context, {}, gain, () => player, guide,
    () => hostOn && voices && !blocked && !isMuted() && !hidden && !budget?.onFoot,
    { clipUrl, host: BAY_FM_HOST_IDS.includes(firstHost) ? firstHost : BAY_FM_HOST_IDS[0], budget, musicOn: () => enabled && !blocked, onLine: (next) => {
      // Continue the general rotation across page reloads and short rides.
      try { store?.setItem(BAY_FM.cursorKey, String(guide.status().generalCursor)); } catch { /* optional */ }
      line = next;
      if (next) lines++;
    } });

  return {
    /**
     * One display frame. `dt`: seconds since the last (the radio's clock runs only while `running`:
     * the app's pause holds the audio as a suspended context does, and a held host starts nothing).
     * `car`: { x, z } the cab; `launching`: the race's start (race/index.js launching), when main.js
     * does not update the radio. `on`: { voice, music, muted, hidden, voices }: the host's voice and Bay FM's
     * music as chosen (bayFmVoice, bayFmOn), the sound muted, the app away, and the game's voices
     * switch (voices/switch.mjs voicesOn, kept under VOICES_KEY: on unless turned off). `music`: the player's
     * { playing, at, length } (seconds). `host`: the chosen host's id (bayFmHost). Returns what the
     * host asked of the audio since the last frame.
     */
    frame({ dt = 0, running = true, car, launching = false, on = {}, music = {}, host: hostId } = {}) {
      audio.advance(dt, running);
      if (dt > 0) wall += dt * 1000;
      held = !running;
      // (radio.js setHost: the host's own setHost cuts the line on air)
      if (hostId && BAY_FM_HOST_IDS.includes(hostId)) host.setHost(hostId);
      // (radio.js toggleHost: `if (!hostOn) host.cancel(true);`; toggle, music off: `host.cancel()`;
      // grid.js, the sound muted: `radio?.cancelBreak()`; the page hidden: `host.cancel()`)
      const voice = on.voice !== false, playMusic = Boolean(on.music), speaking = on.voices !== false;
      if (hostOn && !voice) host.cancel(true);
      // (radio.js: `onVoicesChange((on) => { if (!on) host.cancel(true); });`, all the voices turned off)
      if (voices && !speaking) host.cancel(true);
      voices = speaking;
      if (enabled && !playMusic) { host.cancel(); offAt = wall; }
      // (radio.js toggle, the music back on: Bay FM played on while it was off, bay-fm/live.mjs; the
      // player's place is where it stopped, as the app last told it)
      if (!enabled && playMusic) {
        if (offAt !== null && everOn) {
          const join = joinInProgress(player.currentTime, player.duration, (wall - offAt) / 1000, null);
          offAt = null;
          // (radio.js next(): the host's line cut, then the next song)
          // (radio.js next() also gives the coming song the whole gap again: `songGap.restart()`)
          if (join.next) { host.cancel(); songGap.restart(); audio.record({ node: 'music', call: 'next' }); } else audio.record({ node: 'music', call: 'join', value: join.at });
        }
        offAt = null;
        everOn = true;
      }
      if (!muted && on.muted) host.cancel();
      if (!hidden && on.hidden) host.cancel();
      hostOn = voice;
      enabled = playMusic;
      muted = Boolean(on.muted);
      hidden = Boolean(on.hidden);
      // (the player as the app last told it while the music was on: paused where it stopped while off)
      player.paused = !enabled || !music.playing;
      player.ended = false;
      if (enabled) {
        player.currentTime = Number(music.at) || 0;
        player.readyState = music.playing ? 4 : 0;
        player.duration = Number.isFinite(music.length) && music.length > 0 ? music.length : NaN;
      }
      audio.endSources();
      if (car && !launching) audio.fetching(() => host.update({ x: car.x, z: car.z, driving: true, weather }));
      return audio.take();
    },
    /** What the host asked of the audio since the last read, in order. */
    take: () => audio.take(),
    /** Stop the line on air (radio-host.mjs cancel): `fade` lowers a recording over about half a second. */
    cancel(fade = false) { host.cancel(fade); return audio.take(); },
    /**
     * radio.js dip, the music giving way for a moment (the NOS's bang: main.js `onBang: (size) =>
     * radio.dip(.55 * size)`), asked of its step on the radio's clock; noted among the frame's calls.
     */
    dip(depth = .5, seconds = .22) {
      if (stepped) return;
      const at = context.currentTime;
      step.gain.cancelScheduledValues(at);
      step.gain.setTargetAtTime(1 - depth, at, .015);
      step.gain.setTargetAtTime(1, at + seconds, .22);
    },
    /** radio.js onAir (the host's own): a line plays, or its caption still shows. main.js steps the car's sound back under it. */
    onAir: () => host.onAir(),
    /**
     * radio.js audible(), which car-sound.mjs asks each frame to lower the car under the radio:
     * `songGap.heard({ on: enabled && !held, playing: playing && !player.paused, blocked }) || host.audible()`
     * (the music plays, or a song is on its way for up to 12 s, or the host's voice is on).
     */
    audible: () => songGap.heard({ on: enabled && !held, playing: !player.paused, blocked }) || host.audible(),
    /** The line on air ({ id, kind, place, text, seconds, voiced, source, host }) or null, and the host's status (radio-host.mjs status). */
    get line() { return line; },
    status: () => ({ ...host.status(), clock: context.currentTime, lines, budget: budget.info() }),
    /** The caption the game shows for the line on air (grid.js openRadio: the place first, then what the host says), or null. */
    caption() {
      if (!line) return null;
      return { title: line.place ? 'BAY FM · ' + line.place.toUpperCase() : 'BAY FM', text: line.text };
    },
  };
}
