// The NOS's own sound as the web game makes it: waterfront/nos-sound.mjs createNosSound (main.js makes
// it on the game's audio bus, `createNosSound({ ctx: audioContext, bus, audible: () => !muted, onBang:
// (size) => radio.dip(.55 * size) })`), made on the fly in Web Audio: a fresh burst's valve, crack,
// punch and pressure (the bang), a queued burst's smaller surge, the jet that burns while the burst
// does, the purge and the exhaust's three pops as it ends, and a press on an empty meter's dry click.
// That module runs here untouched, once a frame on what race/index.js nos() would tell it. What it
// plays on is a stand-in: an audio context that makes no sound and keeps when each source starts and
// stops. The app plays the same sounds, rendered by the game's own code in a browser
// (tools/capture-nos-sound.mjs), on its own audio engine (visionos/FogCityDriveKit NosVoice, NosMixer).
//
// The glue is main.js's, once a drawn frame (visionos/tests/drift-guard.spec-node.mjs holds it to theirs):
//   const silent = mode === 'flight' || walking.player || riding?.tram || racePaused || trainer.onBike();
//   nosSound?.frame(silent ? null : race.nos());
import { createNosSound } from '../../waterfront/nos-sound.mjs';

/** What nosVoice() packs, in this order: the counts of bangs, surges, clicks and purges made, the jets started, whether one burns, and when the last started (s after its frame). */
export const NOS_VOICE = Object.freeze(['bangs', 'surges', 'clicks', 'purges', 'jets', 'burning', 'jetDelay']);

/**
 * The game's NOS sound on a stand-in audio context. `onBang(size)`: main.js's, the radio's dip
 * (`radio.dip(.55 * size)`). Returns frame(dt, state) (main.js's call, the clock on `dt`) and what
 * it has made so far.
 */
export function createNosVoice({ onBang = () => {} } = {}) {
  let now = 0;
  const param = (initial) => ({
    value: initial,
    setValueAtTime() {}, setTargetAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {}, cancelScheduledValues() {},
  });
  // (connect hands back what it fed, as Web Audio's does: `src.connect(f).connect(g)`)
  const node = (extra = {}) => ({ ...extra, connect(to) { return to; }, disconnect() {} });
  // (a source: when it was started and when it is to stop; the jet's run until stopJet stops them)
  let started = [];
  const source = (extra) => {
    const s = node({ ...extra, startAt: null, stopAt: null, onended: null,
      start(at = now) { s.startAt = at; started.push(s); },
      stop(at = now) { s.stopAt = Math.min(s.stopAt ?? Infinity, at); } });
    return s;
  };
  const context = {
    // (the noise buffers are made once at this rate: the stand-in keeps none of their samples' use)
    sampleRate: 3000,
    get currentTime() { return now; },
    state: 'running',
    createBuffer: (channels, length, sampleRate) => {
      const data = new Float32Array(length);
      return { length, sampleRate, numberOfChannels: channels, duration: length / sampleRate, getChannelData: () => data };
    },
    createGain: () => node({ gain: param(1) }),
    createWaveShaper: () => node({ curve: null }),
    createDelay: () => node({ delayTime: param(0) }),
    createBiquadFilter: () => node({ type: 'lowpass', frequency: param(350), Q: param(1) }),
    createStereoPanner: () => node({ pan: param(0) }),
    createOscillator: () => source({ type: 'sine', frequency: param(440) }),
    createBufferSource: () => source({ buffer: null, loop: false }),
  };
  const sound = createNosSound({ ctx: context, bus: node({ gain: param(1) }), audible: () => true, onBang: (size) => onBang(size) });
  let jets = 0, burning = false, jetDelay = 0;
  return {
    sound,
    /** main.js's frame: the clock on `dt`, then `nosSound.frame(state)` (null: silent). */
    frame(dt, state) {
      now += Math.max(0, dt);
      started = [];
      sound.frame(state);
      const was = burning;
      burning = sound.info().burning;
      if (burning && !was) {
        // (the jet's sources run on until stopJet: the ones started this frame with no stop asked)
        const jet = started.filter((s) => s.stopAt === null);
        jets++;
        jetDelay = jet.length ? Math.max(0, Math.min(...jet.map((s) => s.startAt)) - now) : 0;
      }
    },
    /** The clock (s): the stand-in context's currentTime. */
    get clock() { return now; },
    /** What it has made so far, as NOS_VOICE names it: counts that only go up, the jet burning, and the last jet's delay after its frame. */
    voice() {
      const info = sound.info();
      return { bangs: info.bangs, surges: info.surges, clicks: info.clicks, purges: info.purges, jets, burning, jetDelay };
    },
  };
}
