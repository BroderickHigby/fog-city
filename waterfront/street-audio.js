import { AmbienceSynth } from '../src/audio/ambience-synth.ts';
import {
  ambienceLevels,
  AmbientEventClock,
  districtAt,
  TRAFFIC_M,
  CROWD_M,
} from '../src/audio/ambience.ts';
import { CITY_ASSET_ROOT } from './asset-root.mjs';
import { createImpactTracker } from './contact-effects/impacts.mjs';
import { createImpactVoices } from './contact-effects/voices.js';
import {createStreetReactions} from './contact-effects/street-reactions.mjs';
import {createFootsteps} from './promenade/footsteps.mjs';

const weatherConditions = {
  dusk: { fog: 0.15, rain: 0, hour: 18, sheltered: false },
  fog: { fog: 0.85, rain: 0, hour: 10, sheltered: false },
  clear: { fog: 0, rain: 0, hour: 14, sheltered: false },
  morning: { fog: .08, rain: 0, hour: 8, sheltered: false },
  'blue-hour': { fog: .10, rain: 0, hour: 20, sheltered: false },
  night: { fog: .08, rain: 0, hour: 23, sheltered: false },
};

export function createStreetAudio(ctx, bus, audible = () => true, budget = undefined) {
  const ambience = new AmbienceSynth(ctx, bus),
    clock = new AmbientEventClock();
  const sounds = new Map();
  const footsteps=createFootsteps();
  const reactions = createStreetReactions(globalThis.speechSynthesis, globalThis.SpeechSynthesisUtterance, budget);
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
  function horn(held) {
    if (!held && sounding) {
      const { voice, level } = sounding,
        t = ctx.currentTime;
      sounding = null;
      level.gain.cancelScheduledValues(t);
      level.gain.setTargetAtTime(level.gain.value, t, 0.004);
      level.gain.linearRampToValueAtTime(0, t + 0.035);
      voice.stop(t + 0.045);
    } else if (held && !sounding && ctx.state === 'running' && sounds.has('horn')) {
      const voice = ctx.createBufferSource(),
        level = ctx.createGain(),
        t = ctx.currentTime;
      voice.buffer = sounds.get('horn');
      voice.loop = true;
      level.gain.setValueAtTime(0, t);
      level.gain.linearRampToValueAtTime(0.34, t + 0.015);
      voice.connect(level);
      level.connect(bus);
      voice.onended = () => {
        voice.disconnect();
        level.disconnect();
      };
      sounding = { voice, level };
      voice.start();
    }
  }
  /**
   * Another car's horn (waterfront/race: Dax's two-tone air horn): the horn sample at two
   * pitches together for `seconds`, one step higher when `high`. It never cuts the player's horn.
   */
  function otherHorn(seconds, high = false, gain = 0.24) {
    if (!audible() || ctx.state !== 'running' || !sounds.has('horn')) return false;
    const t = ctx.currentTime, level = ctx.createGain();
    level.gain.setValueAtTime(0, t);
    level.gain.linearRampToValueAtTime(gain, t + 0.02);
    level.gain.setValueAtTime(gain, t + Math.max(0.03, seconds - 0.04));
    level.gain.linearRampToValueAtTime(0, t + seconds);
    level.connect(bus);
    const voices = (high ? [1.26, 1.59] : [1.12, 1.41]).map((rate) => {
      const voice = ctx.createBufferSource();
      voice.buffer = sounds.get('horn');
      voice.loop = true;
      voice.playbackRate.value = rate;
      voice.connect(level);
      voice.start(t);
      voice.stop(t + seconds + 0.02);
      return voice;
    });
    voices[0].onended = () => { for (const voice of voices) voice.disconnect(); level.disconnect(); };
    return true;
  }
  let nextBackground = 0,
    lastDistrict = null,
    prevX = Infinity,
    prevZ = Infinity,
    inCar = false;
  // Collisions, scrapes, kerb strikes and landings, from the physics each tick.
  const impacts = createImpactTracker(),
    voices = createImpactVoices(ctx, bus);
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
    if (seconds < nextBackground) return;
    nextBackground = seconds + 0.28;
    if (Math.hypot(car.x - prevX, car.z - prevZ) > 30) {
      lastDistrict = districtAt(car.x, car.z);
      prevX = car.x;
      prevZ = car.z;
    }
    const vehiclesNear = vehicles
      .filter((v) => v.active)
      .map((v) => Math.hypot(v.state.x - car.x, v.state.z - car.z))
      .filter((d) => d < TRAFFIC_M);
    const peopleNear = people.concat(guests).filter(p=>p&&p.visible!==false)
      .map((p) => Math.hypot(p.x - car.x, p.z - car.z))
      .filter((d) => d < CROWD_M);
    const condition = weatherConditions[weather],
      levels = ambienceLevels({
        vehiclesNear,
        peopleNear,
        district: lastDistrict,
        weather: condition,
        inCar: cameraMode === 'bonnet',
      });
    ambience.set(levels);
    for (const event of clock.update(levels, condition.fog, seconds))
      ambience[event.kind](event.gain * 0.48, event.pan);
  }
  return {
    contact,
    waterBurst() { if(audible()) voices.hit({kind:'splash',level:.76,speed:12},ctx.currentTime,{inCar}); },
    silenceSpeech: reactions.silence,
    environment,
    footsteps:footsteps.info,
    impacts: () => ({ ...impacts.info(), voices: voices.info() }),
    horn,
    otherHorn,
    passenger(event='shut') {
      if(event==='unlatch') play('door-close', .075, 2.45, 3600, .4);
      else play('door-close', 0.26, 0.96, 1800, 0.4);
    },
  };
}
