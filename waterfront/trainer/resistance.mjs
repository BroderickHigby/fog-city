// How hard a smart trainer's pedals push back, and the controller's D-pad that changes it.
//
// - Virtual gears (the default): the street's grade under the wheels, smoothed over the road ridden (hill-feel.mjs),
//   times the Hills share, kept within STREET, plus the gear: each D-pad step up adds 1 % of grade, each step down takes 1 % off (±5).
// - ERG: the trainer holds a set power whatever the cadence; D-pad up and down change it by 10 W.
// The D-pad belongs to a menu, the list of races or a drawn gun first (main.js passes `blocked`).
import { GRADE } from './ride.mjs';
import { createHillFeel } from './hill-feel.mjs';

export const SHIFTS = 5, SHIFT_GRADE = 0.01;
export const ERG = Object.freeze({ min: 50, max: 600, step: 10, every: 5000 });
export const PAD_UP = 12, PAD_DOWN = 13;

const clampGrade = (g) => Math.max(GRADE.min, Math.min(GRADE.max, g));
// What a trainer is ever asked for from the street alone: a light rider at 50 W must still turn the pedals on the
// steepest block (Dec 28: Arguello into the Presidio was "extremely disproportionate"), and a descent still pushes back
// a little. The D-pad's gears go on top, within SENT.
export const STREET = Object.freeze({ min: -0.04, max: 0.08 });
// The rider's own pedal feel (Menu → Trainer and the start screen; kept per browser, so each computer has its rider's):
// spin is light for a fast cadence (hills a third as steep, at most 3 %, flat roads a touch downhill); hills is training
// (the whole grade up to 12 %, flat roads a touch uphill). Mixed is the street as STREET keeps it.
export const STYLES = Object.freeze({
  spin: Object.freeze({ label: 'Spin: easy, fast cadence', share: 2 / 3, min: -0.03, max: 0.03, offset: -0.01 }),
  mixed: Object.freeze({ label: 'Mixed', share: 1, min: STREET.min, max: STREET.max, offset: 0 }),
  climb: Object.freeze({ label: 'Hill training: real climbs', share: 2, min: STREET.min, max: 0.12, offset: 0.01 }),
});
export const SENT = Object.freeze({ min: -0.08, max: 0.15 });

/** The saved resistance settings, made safe. */
export function keptResistance(kept = {}) {
  return {
    resist: kept.resist === 'erg' ? 'erg' : 'gears',
    style: STYLES[kept.style] ? kept.style : 'mixed',
    shift: Number.isInteger(kept.shift) ? Math.max(-SHIFTS, Math.min(SHIFTS, kept.shift)) : 0,
    ergWatts: Number.isFinite(kept.ergWatts) ? Math.max(ERG.min, Math.min(ERG.max, Math.round(kept.ergWatts))) : 150,
  };
}

export const resistLabel = (s) => (s.resist === 'erg' ? `ERG ${s.ergWatts} W` : `GEAR ${s.shift > 0 ? '+' : ''}${s.shift}`);

/**
 * `settings` is the trainer's settings object (resist, shift, ergWatts, hills, massKg; changed in place).
 * `link` sends to the trainer (setGrade, setTargetPower, setWeight). `changed(label)`: after a step, to show and save.
 */
export function createResistance({ settings, link, bikeKg = 0, now = () => performance.now(), changed = () => {}, onErg = () => {} }) {
  const hill = createHillFeel();
  let ergSentAt = -Infinity, ergSent = null, wasErg = false, force = false, felt = 0;
  const padWas = { up: false, down: false };

  /** The grade the trainer is asked for now (gears), from the felt street grade. */
  const target = () => {
    const st = STYLES[settings.style] ?? STYLES.mixed;
    const street = Math.max(st.min, Math.min(st.max, felt * settings.hills * st.share + st.offset));
    return Math.max(SENT.min, Math.min(SENT.max, street + settings.shift * SHIFT_GRADE));
  };

  return {
    /** Each frame, with the drawn car (x, z, heading, pitch). `send`: a real trainer is connected. Gives the felt grade × hills. */
    frame(car, send) {
      felt = hill.step(car);
      if (!send) return clampGrade(felt * settings.hills);
      if (settings.resist === 'erg') {
        const t = now();
        // (resent now and then: a trainer that slept or reconnected holds it again)
        if (ergSent !== settings.ergWatts || t - ergSentAt > ERG.every) { link.setTargetPower(settings.ergWatts); ergSent = settings.ergWatts; ergSentAt = t; }
        wasErg = true;
      } else {
        // (back from ERG: a Wahoo trainer is put in simulation again, and the grade goes at once)
        if (wasErg) { wasErg = false; ergSent = null; force = true; link.setWeight(settings.massKg + bikeKg); }
        if (link.setGrade(target(), { force })) force = false;
      }
      return clampGrade(felt * settings.hills);
    },
    /** One step harder (+1) or easier (−1). */
    shift(step) {
      if (settings.resist === 'erg') {
        settings.ergWatts = Math.max(ERG.min, Math.min(ERG.max, settings.ergWatts + step * ERG.step));
        onErg(settings.ergWatts);
      } else {
        settings.shift = Math.max(-SHIFTS, Math.min(SHIFTS, settings.shift + step));
        force = true;
      }
      changed(resistLabel(settings));
    },
    setResist(mode) {
      settings.resist = mode === 'erg' ? 'erg' : 'gears';
      if (settings.resist === 'erg') onErg(settings.ergWatts);
      force = true;
      changed(resistLabel(settings));
    },
    setStyle(style) {
      settings.style = STYLES[style] ? style : 'mixed';
      force = true;
      changed(STYLES[settings.style].label);
    },
    /** The Hills share changed: the new grade goes at once. */
    resend() { force = true; },
    /** The controller each tick: a D-pad press (not a hold) is one step. `on`: a trainer rides and nothing else has the D-pad. */
    pad(pad, on) {
      const up = Boolean(pad?.buttons?.[PAD_UP]?.pressed), down = Boolean(pad?.buttons?.[PAD_DOWN]?.pressed);
      if (on && up && !padWas.up) this.shift(1);
      if (on && down && !padWas.down) this.shift(-1);
      padWas.up = up; padWas.down = down;
    },
    label: () => resistLabel(settings),
    get felt() { return felt; },
    target,
  };
}
