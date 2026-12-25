// Drift zone: drift points for 30 s, counted only inside the ring (its ring on the road: drift.view.js).
// Pure: no DOM, no three.js, no clock.
import { DEG, local, makeRun, medalFor } from './shared.mjs';

const RULES = Object.freeze({ seconds: 30, minSlipDeg: 10, minSpeed: 7 });

export const slipDeg = (car) => Math.abs(Math.atan2(car.lateral ?? 0, Math.max(0.5, Math.abs(car.speed)))) * DEG;

/** Drift points for one sample: slip over the threshold, times the speed, inside the zone only. */
export function driftRate(slipDeg, speed, minSlip = RULES.minSlipDeg, minSpeed = RULES.minSpeed) {
  if (speed < minSpeed || slipDeg < minSlip) return 0;
  return Math.min(1.5, (slipDeg - minSlip) / 20) * Math.min(speed, 25) * 10;
}
export function driftScore(points) {
  const score = Math.round(points);
  return { score, medal: medalFor(score, [400, 900, 1500]), detail: score + ' drift points' };
}

export const drift = Object.freeze({
  id: 'drift', label: 'Drift zone', colour: '#ff5fb4', glyph: 'Z',
  rules: RULES,
  icon(g) { // two tyre marks round a bend
    for (const r of [0.34, 0.66]) { g.beginPath(); g.arc(-0.42, 0.46, r + 0.26, -Math.PI / 2, 0); g.stroke(); }
  },
  /** `at`: the middle of the ring; `radius` m. */
  resolve(c) { const center = local(c.at); return { ...c, center, start: { ...center } }; },
  goal: () => `${RULES.seconds} s in the ring`,
  task: () => 'Slide inside the ring!',
  createRun(ch) {
    return makeRun({ points: 0, inside: 0 }, (s, st, events, hud) => {
      const car = s.car;
      const R = RULES, left = R.seconds - s.t;
      const inside = Math.hypot(car.x - ch.center.x, car.z - ch.center.z) <= ch.radius;
      const slip = slipDeg(car);
      const rate = inside && car.grounded ? driftRate(slip, Math.abs(car.speed), R.minSlipDeg, ch.minSpeed ?? R.minSpeed) : 0;
      st.points += rate * s.dt;
      if (rate > 0) st.inside += s.dt;
      if (left <= 0) return { status: 'done', result: driftScore(st.points), hud: st.hud, events };
      hud({ clock: left, progress: s.t / R.seconds, target: inside ? null : { x: ch.center.x, z: ch.center.z, label: 'Back in the ring' },
        lines: [`${Math.round(st.points)} pts${rate > 0 ? ` · ${Math.round(slip)}° slide` : ''}`, inside ? 'Slide it!' : 'Outside the ring: no points'] });
    });
  },
});
