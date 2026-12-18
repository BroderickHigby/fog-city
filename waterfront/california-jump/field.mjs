// The field over the crest (trailer request R3, owner 2026-12-01: "6 cars over the crest in the scene after the
// jump"): after the taxi, Dax first, then the six other rivals of the race (race/field.mjs), up California St and
// over the Powell St crest on cue, two of them sideways, splitting round the climbing cable car. Pure: no three.js.
//
// Scripted, so every take is the same: each car runs along the route at its own speed on its own line (an offset
// from the centre line that changes along the street), follows the ground, leaves it where the ground falls away
// faster than gravity would take it down (the crest), flies under gravity and lands, the body dipping on its
// springs. A sideways car swings its tail out over the crest and catches it after the landing.
//
//   const plan = fieldPlan({ route, ground, lip, release }) -> [{ key, entry, poses: [{ t, x, y, z, heading, pitch, roll, air, dip }] }]
//   fieldPose(plan[i], t) -> the pose at shot time t (between samples)
import { FIELD as RIVALS } from '../race/field.mjs';

const G = 9.81, DT = 1 / 120;

/**
 * The cars, in order over the crest. delay: s after the taxi reaches the lip; v: m/s; line: [[u, offset], ...]
 * (u: m past the lip, offset: m right of travel; the cable car's track is at +1.75, the north kerb at +5.5, the
 * south at -5.5; parked cars line both kerbs past the crossing, so past it the field keeps to -0.6 .. -2.6, the
 * cable car's south side: the pack splits round it by threading its side, close and wide); slip: the slide's peak angle (rad, + tail out to the right), from slipFrom to slipTo m past the lip.
 */
export const FIELD = Object.freeze([
  { id: 'dax', delay: 1.25, v: 31, line: [[-80, -2.4], [-10, -1.0], [20, -0.6], [140, -0.7]] },
  { id: 'priya', delay: 1.7, v: 30, line: [[-80, -3.6], [0, -3.0], [22, -2.5], [140, -2.4]] },
  { id: 'juno', delay: 2.1, v: 29, line: [[-80, -0.8], [-10, -1.2], [22, -1.5], [140, -1.6]], slip: 0.62, slipFrom: -8, slipTo: 40 },
  { id: 'moss', delay: 2.5, v: 30, line: [[-80, 0.6], [0, -0.2], [22, -0.6], [140, -0.6]] },
  { id: 'tobias', delay: 2.9, v: 28, line: [[-80, -4.0], [0, -3.2], [22, -2.5], [140, -2.5]] },
  { id: 'lark', delay: 3.3, v: 29, line: [[-80, -2.0], [-10, -1.8], [22, -1.5], [140, -1.4]], slip: -0.55, slipFrom: -6, slipTo: 42 },
  { id: 'wes', delay: 3.75, v: 27, line: [[-80, -1.4], [0, -1.0], [22, -0.8], [140, -0.9]] },
].map((f) => Object.freeze(f)));

function lineAt(line, u) {
  if (u <= line[0][0]) return line[0][1];
  for (let i = 1; i < line.length; i++) if (u <= line[i][0]) {
    const [a, oa] = line[i - 1], [b, ob] = line[i], q = (u - a) / (b - a), s = q * q * (3 - 2 * q);
    return oa + (ob - oa) * s;
  }
  return line.at(-1)[1];
}
function slipAt(f, u) {
  if (!f.slip) return 0;
  const a = f.slipFrom, b = f.slipTo, rise = 10;
  if (u <= a || u >= b) return 0;
  const k = Math.min(1, (u - a) / rise, (b - u) / 14);
  return f.slip * Math.max(0, k);
}

/**
 * The field's runs. route: the westbound California route; ground(x, z); lip: route metre of the lip; release:
 * shot time the taxi reaches the lip; until: shot time to plan to; before: m short of the lip each car starts.
 */
export function fieldPlan({ route, ground, lip, release, until = 30, before = 150, field = FIELD }) {
  return field.map((f) => {
    const entry = RIVALS.find((r) => r.id === f.id);
    const tLip = release + f.delay, t0 = tLip - before / f.v;
    const poses = [];
    let y = null, vy = 0, air = false, dip = 0, dipV = 0, prevG = null, pitchAir = 0;
    for (let t = t0; t <= until; t += DT) {
      const u = (t - tLip) * f.v, s = lip + u, off = lineAt(f.line, u);
      const p = route.at(s, off), g = ground(p.x, p.z);
      const fx = Math.sin(p.heading), fz = -Math.cos(p.heading);
      const slope = (ground(p.x + fx * 1.3, p.z + fz * 1.3) - ground(p.x - fx * 1.3, p.z - fz * 1.3)) / 2.6;
      if (y === null) { y = g; prevG = g; }
      if (!air) {
        const gv = (g - prevG) / DT; // the ground's rate under the car
        // (the ground falls away faster than gravity takes the car down: it leaves the road)
        if (gv < vy - G * DT - 0.05 && u > -20) { air = true; pitchAir = Math.atan(slope); }
        else { vy = gv; y = g; }
      }
      if (air) {
        vy -= G * DT; y += vy * DT;
        pitchAir *= Math.exp(-DT * 0.8);
        if (y <= g) { air = false; dipV = Math.min(dipV, vy - (g - prevG) / DT) * 0.06; y = g; vy = (g - prevG) / DT; }
      }
      // the springs: a dip on landing that settles (offset of the body, m)
      dipV += (-dip * 180 - dipV * 16) * DT; dip += dipV * DT;
      prevG = g;
      const sl = slipAt(f, u);
      poses.push({ t, u, x: p.x, y, z: p.z, heading: p.heading + sl, pitch: air ? pitchAir : Math.atan(slope), roll: -sl * 0.06, air, dip: Math.max(-0.12, Math.min(0.06, dip)), slip: sl, v: f.v });
    }
    return { key: f.id, entry, field: f, tLip, poses };
  });
}

/** A car's pose at shot time t (linear between samples), or null before its start. */
export function fieldPose(run, t) {
  const P = run.poses;
  if (!P.length || t < P[0].t) return null;
  const f = Math.min(P.length - 1.001, (t - P[0].t) / DT), i = Math.floor(f), q = f - i;
  const a = P[i], b = P[i + 1];
  const mix = (k) => a[k] + (b[k] - a[k]) * q;
  return { ...a, t, x: mix('x'), y: mix('y'), z: mix('z'), heading: a.heading + Math.atan2(Math.sin(b.heading - a.heading), Math.cos(b.heading - a.heading)) * q, pitch: mix('pitch'), roll: mix('roll'), dip: mix('dip'), u: mix('u') };
}

/** Flight records of a run: [{ from, to, t, peak }] (u metres past the lip, seconds, m over the road). */
export function flightsOf(run, ground) {
  const out = [];
  let cur = null;
  for (const p of run.poses) {
    if (p.air && !cur) cur = { from: p.u, t0: p.t, peak: 0 };
    if (p.air) cur.peak = Math.max(cur.peak, p.y - ground(p.x, p.z));
    if (!p.air && cur) { out.push({ from: +cur.from.toFixed(1), to: +p.u.toFixed(1), t: +(p.t - cur.t0).toFixed(2), peak: +cur.peak.toFixed(2) }); cur = null; }
  }
  return out;
}
