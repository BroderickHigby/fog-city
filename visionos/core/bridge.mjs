// The surface DriveCore.swift calls through JavaScriptCore: plain numbers in, number arrays and JSON
// text out, so a tick costs one call and no object conversion. It only routes to drive-core.mjs.
import { createDriveCore, FRAME_FIELDS } from './drive-core.mjs';

/** tick() modes. */
export const MODES = Object.freeze({ pad: 0, digital: 1, assist: 2, raw: 3 });
/** Bits of a digital tick's first argument. */
export const KEYS = Object.freeze({ gas: 1, reverse: 2, left: 4, right: 8, handbrake: 16, kickdown: 32 });

const pack = (frame) => FRAME_FIELDS.map((k) => (Number.isFinite(frame[k]) ? frame[k] : 0));

export function createBridge(sliceText, options = {}) {
  const core = createDriveCore(sliceText, options);
  return {
    core,
    info: () => JSON.stringify(core.info()),
    /**
     * One 60 Hz tick. pad: (stickX, rt, lt, rb, rs); digital: (key bits); assist: (cruise m/s, gas,
     * brake, lane m); raw: (throttle, steer, handbrake, kickdown). Returns the frame in FRAME_FIELDS order.
     */
    tick(mode, a = 0, b = 0, c = 0, d = 0, e = 0) {
      if (mode === MODES.pad) return pack(core.stepPad({ stickX: a, rt: b, lt: c, rb: d, rs: e > 0.5 }));
      if (mode === MODES.digital) {
        const k = a | 0;
        return pack(core.stepDigital({
          gas: Boolean(k & KEYS.gas), reverse: Boolean(k & KEYS.reverse), left: Boolean(k & KEYS.left),
          right: Boolean(k & KEYS.right), handbrake: Boolean(k & KEYS.handbrake), kickdown: Boolean(k & KEYS.kickdown),
        }));
      }
      if (mode === MODES.assist) return pack(core.stepAssist({ cruise: a, gas: b, brake: c, lane: d }));
      return pack(core.step({ throttle: a, steer: b, handbrake: c, kickdown: d > 0.5 }));
    },
    /** The cab between the last two ticks (alpha 0..1) through the game's body filter, POSE_FIELDS order. */
    pose: (alpha, dt) => core.renderPacked(alpha, dt),
    frame: () => pack(core.frame()),
    /** Events since the last call, as JSON text: [{ type: 'hit' | 'land' | 'topple' | 'recover', ... }]. */
    events: () => JSON.stringify(core.takeEvents()),
    reset: () => { core.reset(); return pack(core.frame()); },
    recover: () => { core.recover(true); return pack(core.frame()); },
  };
}
