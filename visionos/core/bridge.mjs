// The surface DriveCore.swift calls through JavaScriptCore: plain numbers in, number arrays and JSON
// text out, so a tick costs one call and no object conversion. It only routes to drive-core.mjs.
import { createDriveCore, FRAME_FIELDS } from './drive-core.mjs';
import { startChime } from '../../waterfront/race/start-chime.mjs';
import cues from '../../waterfront/race/start-cues.json' with { type: 'json' };

/** tick() modes. `driver`: the game's race test driver at the wheel (the unattended drive). */
export const MODES = Object.freeze({ pad: 0, digital: 1, assist: 2, raw: 3, driver: 4 });
/** Bits of a digital tick's first argument. In a race `reverse` is the brake, `handbrake` the drift button and `kickdown` the boost button. */
export const KEYS = Object.freeze({ gas: 1, reverse: 2, left: 4, right: 8, handbrake: 16, kickdown: 32 });

const pack = (frame) => FRAME_FIELDS.map((k) => (Number.isFinite(frame[k]) ? frame[k] : 0));

export function createBridge(sliceText, options = {}) {
  const core = createDriveCore(sliceText, options);
  return {
    core,
    info: () => JSON.stringify(core.info()),
    /**
     * One 60 Hz tick. pad: (stickX, rt, lt, rb, rs, lb); digital: (key bits); assist: (cruise m/s, gas,
     * brake, lane m, boost); raw: (throttle, steer, handbrake, kickdown, brake); driver: (boost: 0 to
     * keep the NOS). Returns the frame in FRAME_FIELDS order.
     */
    tick(mode, a = 0, b = 0, c = 0, d = 0, e = 0, f = 0) {
      if (mode === MODES.pad) return pack(core.stepPad({ stickX: a, rt: b, lt: c, rb: d, rs: e > 0.5, lb: f > 0.5 }));
      if (mode === MODES.digital) {
        const k = a | 0;
        return pack(core.stepDigital({
          gas: Boolean(k & KEYS.gas), reverse: Boolean(k & KEYS.reverse), left: Boolean(k & KEYS.left),
          right: Boolean(k & KEYS.right), handbrake: Boolean(k & KEYS.handbrake), kickdown: Boolean(k & KEYS.kickdown),
        }));
      }
      if (mode === MODES.assist) return pack(core.stepAssist({ cruise: a, gas: b, brake: c, lane: d, boost: e > 0.5 }));
      if (mode === MODES.driver) return pack(core.stepRaceDriver({ boost: a !== 0 }));
      return pack(core.step({ throttle: a, steer: b, handbrake: c, kickdown: d > 0.5, brake: e }));
    },
    /** The cab between the last two ticks (alpha 0..1) through the game's body filter, POSE_FIELDS order. */
    pose: (alpha, dt) => core.renderPacked(alpha, dt),
    frame: () => pack(core.frame()),
    /** Events since the last call, as JSON text: [{ type: 'hit' | 'land' | 'topple' | 'recover', ... }]. */
    events: () => JSON.stringify(core.takeEvents()),
    /** Back to the start as a free drive. */
    reset: () => { core.reset(); return pack(core.frame()); },
    /**
     * The opening race from its grid: `rivals` of the game's field (0..7), `seed` its grid draw.
     * Returns the race as JSON text (race-session.mjs info: the rivals in the order of rivals(), the cells).
     */
    startRace: (rivals, seed) => { core.startRace({ rivals, seed }); return JSON.stringify(core.raceInfo()); },
    /** The rivals between their last two ticks (alpha 0..1): POSE_FIELDS for each, one after another. */
    rivals: (alpha) => core.rivalsPacked(alpha),
    /** The race HUD's lines as JSON text ({ place, gap, clock, rows }), or "null" in a free drive. */
    raceText: () => JSON.stringify(core.raceText()),
    /**
     * The game's start chime (race/start-chime.mjs) as samples at `rate` Hz: the count's nth note
     * (n 1..3, as a count event's n) or Go (n 0).
     */
    chime: (n, rate) => Array.from(startChime(n > 0 ? cues.countdown[Math.min(n, cues.countdown.length) - 1].cue : cues.go.cue, rate)),
    recover: () => { core.recover(true); return pack(core.frame()); },
  };
}
