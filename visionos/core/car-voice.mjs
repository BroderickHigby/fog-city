// The cab's own sound as the web game plays it: waterfront/car-sound.mjs createCarSound (main.js
// makes it on the game's audio bus, `createCarSound(audioContext, bus, { radioAudible: radio.audible })`),
// which gives the taxi drive-sound.mjs's SoftElectricDrive, the sound bank's motor and asphalt loops
// at the levels and rates it sets each frame (and mutes its synth hum and tyre bed once the bank is
// there), the NOS's 'pressure' loop and a wet road's 'spray', the whole of it through the car's own
// bus, which steps back under the radio's music and under a voice on air. Those modules run here
// untouched. What they play on is a stand-in: an audio context that makes no sound and keeps what
// the graph last asked of each param it reads (a target and its time constant), for the app to play
// the same loops on its own audio engine (visionos/FogCityDriveKit CarVoice, CarLoopMixer).
//
// The glue is main.js's, once a drawn frame (visionos/tests/drift-guard.spec-node.mjs holds it to theirs):
//   carSound?.duck(line || radio.onAir());
//   const silent = mode === 'flight' || walking.player || riding?.tram || racePaused || trainer.onBike();
//   carSound?.frame(silent ? null : engine, tireSound, car.grounded, wheelSpray);
import { createCarSound } from '../../waterfront/car-sound.mjs';
import { soundBank } from '../../waterfront/sound-bank.mjs';
import bank from '../../waterfront/sound-bank.json' with { type: 'json' };

/** The loops the game's car sound plays from the bank, in the order carVoice() packs them. */
export const CAR_LOOPS = Object.freeze(['motor', 'asphalt', 'pressure', 'spray']);
/** Numbers a loop takes in the packed voice: level target, its time constant (s), rate target, its time constant, take. */
export const CAR_LOOP_STRIDE = 5;
/** Numbers after the loops: the drive's output gain target and time constant, the car bus's target and time constant. */
export const CAR_CHAIN = 4;

/**
 * The game's car sound on a stand-in audio context. `radioAudible`: radio.js audible() (music
 * playing or on its way, or the host's voice). Returns frame(dt, state, { tire, grounded, spray,
 * duck }) (main.js's two calls, the clock on `dt`), and what the graph asks of the loops now.
 */
export function createCarVoice({ radioAudible = () => false } = {}) {
  let now = 0;
  // (an AudioParam: the last target asked and its time constant; a value set outright is a target reached at once)
  const param = (initial) => {
    const p = {
      target: initial, tau: 0,
      get value() { return p.target; },
      set value(v) { p.target = v; p.tau = 0; },
      setTargetAtTime(v, at, tau) { p.target = v; p.tau = tau; },
      setValueAtTime(v) { p.target = v; p.tau = 0; },
      linearRampToValueAtTime(v) { p.target = v; p.tau = 0; },
      exponentialRampToValueAtTime(v) { p.target = v; p.tau = 0; },
      cancelScheduledValues() {},
    };
    return p;
  };
  // (a node: where it connects, and what connects to it; a buffer source's gain is a loop's level)
  const node = (extra = {}) => {
    const n = { to: null, from: [], ...extra,
      connect(to) { n.to = to; to.from?.push(n); if (n.playbackRate) to.loopLevel = true; return to; },
      disconnect() { n.to = null; } };
    return n;
  };
  // (the bank's loops each play on a buffer source into a gain of their own: the latest for each clip)
  const latest = new Map();
  const takes = Object.fromEntries(CAR_LOOPS.map((id) => [id, 0]));
  const context = {
    sampleRate: 48000,
    get currentTime() { return now; },
    state: 'running',
    createGain: () => node({ gain: param(1) }),
    createBiquadFilter: () => node({ type: 'lowpass', frequency: param(350), Q: param(1) }),
    createOscillator: () => node({ type: 'sine', frequency: param(440), start() {}, stop() {} }),
    createBuffer: (channels, length, sampleRate) => {
      const data = new Float32Array(length);
      return { length, sampleRate, duration: length / sampleRate, numberOfChannels: channels, getChannelData: () => data, copyToChannel() {} };
    },
    createBufferSource() {
      const src = node({
        buffer: null, loop: false, playbackRate: param(1), onended: null, startAt: null, stopAt: null,
        start(at = now) {
          src.startAt = at;
          const id = src.buffer?.clip;
          if (!(id in takes)) return;
          // (the last source of this clip, faded and stopped by now, leaves the graph)
          const last = latest.get(id)?.to;
          if (last?.to) last.to.from = last.to.from.filter((n) => n !== last);
          takes[id]++;
          latest.set(id, src);
        },
        stop(at = now) { src.stopAt = Math.min(src.stopAt ?? Infinity, at); },
      });
      return src;
    },
  };
  // The bank as the app has it, every clip there (the game's rollingEffect plays a loop, and the
  // drive mutes its synth, once its clip has decoded). soundBank() starts the bank's download as it is
  // first asked: here that fetch never answers, so the clips stay these.
  const real = globalThis.fetch;
  globalThis.fetch = () => new Promise(() => {});
  let clips;
  try { clips = soundBank(context).clips; } finally { if (real === undefined) delete globalThis.fetch; else globalThis.fetch = real; }
  for (const [id, [, size]] of Object.entries(bank.clips)) clips.set(id, { clip: id, length: size, sampleRate: 48000, duration: size / 48000, numberOfChannels: 1 });
  const output = node({ gain: param(1) });
  const sound = createCarSound(context, output, { wanted: null, radioAudible: () => Boolean(radioAudible()) });
  // The car's bus: the one gain car-sound.mjs connects to the output it is given. The taxi's drive
  // (SoftElectricDrive, made at the first frame with a state): its output gain, the one gain on the
  // bus that is not a loop's level (the NOS's pressure and the spray play straight into the bus).
  const bus = output.from[0];
  const drive = () => bus.from.find((n) => n.gain && !n.loopLevel) ?? null;
  return {
    sound,
    /** main.js's frame: the clock on `dt`, then `carSound.duck(duck)` and `carSound.frame(state, tire, grounded, spray)`. */
    frame(dt, state, { tire = 0, grounded = true, spray = 0, duck = false } = {}) {
      now += Math.max(0, dt);
      sound.duck(duck);
      sound.frame(state, tire, grounded, spray);
    },
    /** The clock (s): the stand-in context's currentTime. */
    get clock() { return now; },
    /**
     * Each loop of CAR_LOOPS now: { level, levelTau, rate, rateTau, take } (the gain and playback rate
     * targets the game last set and their time constants; `take` counts the sources started, so a new
     * one means the loop starts again from its first frame at level 0). A loop that is not playing
     * has level 0.
     */
    loops() {
      return CAR_LOOPS.map((id) => {
        const src = latest.get(id);
        if (!src || (src.stopAt !== null && src.stopAt <= now)) return { level: 0, levelTau: 0, rate: 1, rateTau: 0, take: takes[id] };
        const level = src.to?.gain;
        return { level: level?.target ?? 0, levelTau: level?.tau ?? 0, rate: src.playbackRate.target, rateTau: src.playbackRate.tau, take: takes[id] };
      });
    },
    /**
     * What the loops play through: { drive, driveTau } the taxi's drive's output gain target and its
     * time constant (motor and asphalt; 0 before the first frame with a state), { bus, busTau } the
     * car's bus (all four: the radio's music and a voice on air step it back).
     */
    chain() {
      const out = drive()?.gain;
      return { drive: out?.target ?? 0, driveTau: out?.tau ?? 0, bus: bus.gain.target, busTau: bus.gain.tau };
    },
    /** The drive's synth (its hum's tones and tyre bed): their gains' targets, 0 once the bank's loops play them. */
    synth() {
      const d = drive();
      const gains = d ? d.from.filter((n) => n.gain && !n.loopLevel) : [];
      return gains.map((g) => g.gain.target);
    },
  };
}
