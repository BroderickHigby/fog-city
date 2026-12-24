import { startChime } from './race/start-chime.mjs';
import { CITY_ASSET_ROOT } from './asset-root.mjs';
import { createImpactTracker } from './contact-effects/impacts.mjs';
import { createImpactVoices } from './contact-effects/voices.js';
import { KERB_CLIPS } from './contact-effects/kerb-sounds.mjs';
import { CRASH_CLIPS } from './contact-effects/crash-sounds.mjs';
import {createStreetReactions} from './contact-effects/street-reactions.mjs';
import {createFootsteps} from './promenade/footsteps.mjs';
import { createGameVoices } from './voices/clips.js';
import { robotVoiceOn } from './voices/robot.mjs';

export function createStreetAudio(ctx, bus, audible = () => true, budget = undefined) {
  // No background bed (owner, 2026-12-04: "we don't need to have the ocean sound in the background
  // the whole time", and "a weird other sound"): the synthesised wind, traffic rumble, crowd murmur,
  // gulls and foghorn of src/audio/ambience-synth.ts no longer play. The street is heard through
  // its events: footsteps, doors, horns, voices, impacts.
  const sounds = new Map();
  const footsteps=createFootsteps();
  // The recorded voices (waterfront/voices): street shouts and Dax's race lines share one player,
  // so a race line takes the voice from a shout. No built-in speech unless ?robotVoice=1.
  const robot = robotVoiceOn();
  const gameVoices = createGameVoices(ctx, bus);
  const reactions = createStreetReactions(globalThis.speechSynthesis, globalThis.SpeechSynthesisUtterance, budget, { voices: gameVoices, robot });
  for (const id of ['door-close', 'horn','step-1','step-2','step-3','step-4']) {
    fetch(CITY_ASSET_ROOT + 'audio/' + id + '.mp3')
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(Error(r.status))))
      .then((data) => ctx.decodeAudioData(data))
      .then((buffer) => sounds.set(id, buffer))
      .catch((error) => console.warn('Waterfront sound ' + id, error.message));
  }
  function play(id, gain, rate, cutoff = 0, pan = 0) {
    const buffer = sounds.get(id);
    if (!buffer || ctx.state !== 'running') return;
    const source = ctx.createBufferSource(),
      trim = ctx.createGain(),
      stereo = ctx.createStereoPanner();
    source.buffer = buffer;
    source.playbackRate.value = rate;
    trim.gain.value = gain;
    stereo.pan.value = pan;
    let filter;
    if (cutoff) {
      filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = cutoff;
      source.connect(filter);
      filter.connect(trim);
    } else source.connect(trim);
    trim.connect(stereo);
    stereo.connect(bus);
    source.onended = () => {
      source.disconnect();
      filter?.disconnect();
      trim.disconnect();
      stereo.disconnect();
    };
    source.start();
  }
  let sounding = null;
  // The player's horn from the garage (waterfront/progress): a buffer of its own, or the stock sample.
  // A tune (`loop: false`) plays once per press; a sustained horn loops while H is held.
  let custom = null;
  function setHorn(sound) {
    custom = sound?.samples?.length && sound.rate ? { loop: Boolean(sound.loop), buffer: null, sound } : null;
  }
  const hornBuffer = () => {
    if (!custom) return sounds.get('horn');
    if (!custom.buffer) {
      custom.buffer = ctx.createBuffer(1, custom.sound.samples.length, custom.sound.rate);
      custom.buffer.getChannelData(0).set(custom.sound.samples);
    }
    return custom.buffer;
  };
  function horn(held) {
    if (!held && sounding && sounding.once) { sounding = null; return; }
    if (!held && sounding) {
      const { voice, level } = sounding,
        t = ctx.currentTime;
      sounding = null;
      level.gain.cancelScheduledValues(t);
      level.gain.setTargetAtTime(level.gain.value, t, 0.004);
      level.gain.linearRampToValueAtTime(0, t + 0.035);
      voice.stop(t + 0.045);
    } else if (held && !sounding && ctx.state === 'running' && (custom || sounds.has('horn'))) {
      const voice = ctx.createBufferSource(),
        level = ctx.createGain(),
        t = ctx.currentTime;
      voice.buffer = hornBuffer();
      voice.loop = !custom || custom.loop;
      level.gain.setValueAtTime(0, t);
      level.gain.linearRampToValueAtTime(0.34, t + 0.015);
      voice.connect(level);
      level.connect(bus);
      voice.onended = () => {
        voice.disconnect();
        level.disconnect();
      };
      sounding = { voice, level, once: !voice.loop };
      voice.start();
    }
  }
  // Each note follows a simulation event. Pausing can't trigger the next light early.
  function raceChime(cue) {
    if (!audible() || document.hidden || ctx.state === 'closed') return;
    const samples = startChime(cue, ctx.sampleRate);
    const voice = ctx.createBufferSource();
    voice.buffer = ctx.createBuffer(1, samples.length, ctx.sampleRate);
    voice.buffer.copyToChannel(samples, 0);
    voice.connect(bus);
    voice.onended = () => voice.disconnect();
    voice.start();
  }
  let inCar = false;
  // Collisions, scrapes, kerb strikes and landings, from the physics each tick.
  // The recorded kerb and crash clips (contact-effects/kerb-sounds.mjs, crash-sounds.mjs): loaded once; until then the synthesised sounds play.
  const kerbSamples = new Map();
  for (const id of [...KERB_CLIPS, ...CRASH_CLIPS])
    fetch(CITY_ASSET_ROOT + 'audio/' + id + '.mp3', { priority: 'low' })
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(Error(r.status))))
      .then((data) => ctx.decodeAudioData(data))
      .then((buffer) => kerbSamples.set(id, buffer))
      .catch((error) => console.warn('Waterfront sound ' + id, error.message));
  const impacts = createImpactTracker(),
    voices = createImpactVoices(ctx, bus, { samples: kerbSamples });
  /**
   * One fixed tick. The first four arguments are the cab and chassis before and
   * after the tick. `contacts` (advanceCab's list), `obstacles` (the circles
   * given to advanceCab) and `viewer` (the camera) are optional: without them
   * the struck mass comes from the velocity change and the sound is placed
   * from the cabin.
   */
  function contact(before, car, prevSusp, susp, contacts = null, obstacles = null, viewer = null) {
    const { events, scrape } = impacts.update({ before, car, prevSusp, susp, contacts, obstacles, viewer, inCar });
    if (ctx.state !== 'running') return events;
    for (const event of events) voices.hit(event, ctx.currentTime, { inCar });
    voices.scrape(scrape, ctx.currentTime, { inCar });
    return events;
  }
  function environment(car, vehicles, people, weather, cameraMode, seconds, dt, viewer, guests) {
    inCar = cameraMode === 'bonnet';
    footsteps.update(car,viewer,people,guests,seconds,dt,cameraMode==='bonnet',play);
    reactions.update(car, people, seconds, inCar, audible() && ctx.state === 'running');
  }
  return {
    // (the loops' own cues, waterfront/loop-sounds, play on this context and bus: the mute key silences them too)
    context: ctx, output: bus,
    contact,
    waterBurst() { if(audible()) voices.hit({kind:'splash',level:.76,speed:12},ctx.currentTime,{inCar}); },
    silenceSpeech: reactions.silence,
    /** Says a recorded line (race/story.js): true when it has a recording, false for caption only. */
    voiceLine: (voice, text, options) => audible() && ctx.state === 'running' && gameVoices.play(voice, text, options),
    /** A recorded line (Dax, the race's radio, a street shout) is on air or on its way. */
    speaking: gameVoices.speaking,
    robotVoice: robot,
    voices: () => ({ ...gameVoices.info(), street: reactions.info(), robot }),
    // (is the game's sound on: race/story.js speaks Dax's lines only then)
    audible: () => audible(),
    environment,
    footsteps:footsteps.info,
    impacts: () => ({ ...impacts.info(), voices: voices.info() }),
    horn,
    setHorn,
    raceChime,
    passenger(event='shut') {
      if(event==='unlatch') play('door-close', .075, 2.45, 3600, .4);
      else play('door-close', 0.26, 0.96, 1800, 0.4);
    },
  };
}
