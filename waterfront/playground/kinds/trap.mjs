// Speed trap: the speed through the gate. Pure: no DOM, no three.js, no clock.
import { MPH, forward, frame, local, makeRun, medalFor } from './shared.mjs';

const RULES = Object.freeze({ seconds: 40, gate: 12 }), GOLD = 110, GOAL = `Gold: ${GOLD} mph`;

export function trapScore(speed) {
  const mph = speed * MPH, score = Math.round(mph * 10);
  // Show only whole mph actually reached. Rounding up can claim an unearned medal speed.
  return { score, medal: medalFor(mph, [70, 92, GOLD]), detail: Math.floor(mph) + ' mph through the gate' };
}

export const trap = Object.freeze({
  id: 'trap', label: 'Speed trap', colour: '#f7c774', glyph: 'S',
  rules: RULES,
  placed: true,
  icon(g) { // a speed dial
    g.beginPath(); g.arc(0, 0.2, 0.56, Math.PI, 0); g.stroke();
    g.beginPath(); g.moveTo(0, 0.2); g.lineTo(0.3, -0.2); g.stroke();
    g.beginPath(); g.arc(0, 0.2, 0.1, 0, Math.PI * 2); g.fill();
  },
  /** `gate`: the camera; `heading` of travel; `runUp` m before the gate (the start marker). */
  resolve(c) {
    const gate = local(c.gate), { fx, fz } = forward(c.heading);
    return { ...c, gate, start: { x: gate.x - fx * c.runUp, z: gate.z - fz * c.runUp, heading: c.heading } };
  },
  goal: () => GOAL,
  task: () => 'Full speed past the camera!',
  createRun(ch) {
    return makeRun({ prevAlong: null }, (s, st, events, hud) => {
      const car = s.car;
      const R = RULES, left = R.seconds - s.t, f = frame(ch.gate, ch.heading, car);
      if (st.prevAlong !== null && st.prevAlong < 0 && f.along >= 0 && Math.abs(f.across) <= R.gate)
        return { status: 'done', result: { ...trapScore(Math.abs(car.speed)), speed: car.speed }, hud: st.hud, events };
      st.prevAlong = f.along;
      if (left <= 0) return { status: 'failed', reason: 'Out of time.', hud: st.hud, events };
      hud({ clock: left, progress: Math.max(0, Math.min(1, 1 + f.along / ch.runUp)), target: { x: ch.gate.x, z: ch.gate.z, label: 'Camera' },
        lines: [GOAL] });
    });
  },
});
