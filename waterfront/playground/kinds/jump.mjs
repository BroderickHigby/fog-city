// Stunt jump: a crest on a real hill (found and test-jumped with the game's car on the real terrain, see
// placement.spec-node.mjs) or a Crissy Field ramp truck (waterfront/stunts). Score: the distance and the
// air time, times the landing. Pure: no DOM, no three.js, no clock.
import { MPH, forward, frame, local, makeRun, medalFor, wrap } from './shared.mjs';
import { countdownText, feetText } from '../../units.mjs';

const RULES = Object.freeze({ seconds: 30, lane: 14, before: 15, after: 90 });
const JUMP_REACH = 1.35;

/** The landing of a jump from the car at touchdown: { landingSpeed (m/s down), roll, pitch, yawOff (rad between heading and travel) }. */
export function landing({ landingSpeed = 0, roll = 0, pitch = 0, yawOff = 0 } = {}) {
  const tilt = Math.max(Math.abs(roll), Math.abs(pitch));
  if (tilt > 0.9) return { factor: 0.3, label: 'Rolled it' };
  if (landingSpeed < 3.2 && tilt < 0.35 && Math.abs(yawOff) < 0.3) return { factor: 1, label: 'Clean landing' };
  if (landingSpeed < 6.5 && tilt < 0.6) return { factor: 0.75, label: 'Hard landing' };
  return { factor: 0.5, label: 'Rough landing' };
}

/** Jump points: 10 a metre of distance plus 40 a second of air, times the landing. */
export const jumpPoints = (dist, air, factor = 1) => Math.round((Math.max(0, dist) * 10 + Math.max(0, air) * 40) * factor);

export function jumpScore({ dist, air, land }, par) {
  const l = landing(land);
  const score = jumpPoints(dist, air, l.factor);
  // (the medals: par is the test distance from the marker's run-up; its air is about dist / 20 m/s)
  // (JUMP_REACH: the quick car of 2026-12-24 takes the same run-up about a sixth faster, so it flies a third further)
  const ref = jumpPoints(par * JUMP_REACH, par * JUMP_REACH / 23);
  return { score, medal: medalFor(score, [ref * 0.4, ref * 0.7, ref * 0.95]), detail: `${feetText(dist)}, ${air.toFixed(2)} s air · ${l.label}` };
}

export const jump = Object.freeze({
  id: 'jump', label: 'Stunt jump', colour: '#ff8a3d', glyph: 'J',
  rules: RULES,
  placed: true,
  icon(g) { // a ramp and the arc off it
    g.beginPath(); g.moveTo(-0.62, 0.5); g.lineTo(0.3, 0.5); g.lineTo(0.3, -0.05); g.closePath(); g.fill();
    g.beginPath(); g.moveTo(-0.1, -0.3); g.quadraticCurveTo(0.3, -0.75, 0.62, -0.3); g.stroke();
    g.beginPath(); g.moveTo(0.66, -0.62); g.lineTo(0.64, -0.24); g.lineTo(0.3, -0.38); g.closePath(); g.fill();
  },
  /** `crest` and `heading` (compass bearing of travel), `runUp` m before the crest (the start marker); a truck jump reads `env.trucks`. */
  resolve(c, { trucks = null } = {}) {
    let crest, heading, runUp = c.runUp;
    if (c.truck) {
      const t = trucks?.find((k) => k.id === c.truck);
      if (!t) return null;
      // (the lip of the deck: 9.1 m along from the truck's toe; the run-up starts 28 m before the toe)
      crest = { x: t.x + 9.1 * t.fx, z: t.z + 9.1 * t.fz };
      heading = t.heading; runUp = 37;
    } else { crest = local(c.crest); heading = c.heading; }
    const { fx, fz } = forward(heading);
    return { ...c, crest, heading, runUp, start: { x: crest.x - fx * runUp, z: crest.z - fz * runUp, heading } };
  },
  goal: (c) => `Gold: ${feetText(c.par * JUMP_REACH)}, clean`,
  createRun(ch) {
    return makeRun({ phase: 'approach', lastGround: null, takeoff: null, maxAir: 0 }, (s, st, events, hud) => {
      const car = s.car;
      const R = RULES, left = R.seconds - s.t;
      const f = frame(ch.crest, ch.heading, car), lo = (ch.takeoff ?? 0) - 25;
      const inWindow = f.along >= lo && f.along <= 45 && Math.abs(f.across) <= R.lane;
      const airborne = !car.grounded || car.airTicks > 0;
      if (st.phase === 'approach') {
        if (airborne && inWindow && st.lastGround) {
          st.phase = 'air'; st.takeoff = { ...st.lastGround }; st.maxAir = car.airTicks || 1;
          events.push({ type: 'takeoff', speed: car.speed });
        } else if (!airborne) st.lastGround = { x: car.x, z: car.z, speed: car.speed };
        if (st.phase === 'approach' && f.along > 45 && Math.abs(f.across) <= 40) return { status: 'failed', reason: 'No air. Hit the crest faster.', hud: st.hud, events };
      } else if (st.phase === 'air') {
        st.maxAir = Math.max(st.maxAir, car.airTicks);
        if (!airborne) {
          const air = (st.maxAir + 1) / 60, dist = Math.hypot(car.x - st.takeoff.x, car.z - st.takeoff.z);
          if (air < 8 / 60) { st.phase = 'approach'; st.lastGround = { x: car.x, z: car.z, speed: car.speed }; } // (a hop on a bump)
          else {
            const travel = Math.atan2(car.x - st.takeoff.x, -(car.z - st.takeoff.z));
            const r = jumpScore({ dist, air, land: { landingSpeed: car.landingSpeed, roll: car.roll, pitch: car.pitch, yawOff: wrap(car.heading - travel) } }, ch.par);
            return { status: 'done', result: { ...r, dist, air, speed: st.takeoff.speed }, hud: st.hud, events };
          }
        }
      }
      if (left <= 0) return { status: 'failed', reason: 'Out of time.', hud: st.hud, events };
      hud({ clock: left, progress: Math.max(0, Math.min(1, (f.along + ch.runUp) / ch.runUp)),
        lines: [st.phase === 'air' ? 'In the air!' : `${Math.round(car.speed * MPH)} mph · crest in ${countdownText(-f.along)}`],
        target: st.phase === 'approach' ? { x: ch.crest.x, z: ch.crest.z, label: 'Crest' } : null });
    });
  },
  notify: (e) => (e.type === 'takeoff' ? { toast: `Airborne at ${Math.round(e.speed * MPH)} mph!`, seconds: 1.2 } : null),
});
