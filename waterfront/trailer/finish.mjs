// The taxi wins (owner, 2026-12-02: "I want one more scene where the taxi beats the other cars"): the last stretch of
// the north course to its real line at Marina Green, the taxi three abreast with two rivals (Dax is out: he wrecked in
// S28), the NOS, a car length and more at the line, then a celebratory drift onto Baker St with the rivals coasting in
// behind. Pure: no DOM, no three.js, no clock. index.js runs it (?trailer=taxi-wins, preset kind 'finish').
//
// Lanes: the course's own route jogs 2 to 4 m at each crossing on Marina Blvd (its two carriageways' centre lines meet at
// the nodes), so the shot runs on its own smooth line (preset `centre`, rounded): along metres on that line, offsets in m
// to the right of travel. The race still counts the line by its route metre (race/course.mjs finishMetre).
//
// The taxi: the real car step under the race tune (main.js, the trailer's virtual gamepad): from the grid, full race
// pace on its lane, the NOS pressed at `nos.at` m before the line (one fresh press: a blue flash and the flame), then
// past the line the drift driver (drift-line.mjs) brakes it to the drift's entry speed and slides it left onto Baker St.
// The rivals: drawn cars on a script (race test fieldPin): before the NOS they run beside the taxi at their own offsets
// (in metres along, by the taxi's distance to the line), so the three come at the line abreast whatever the taxi's
// exact pace; from the NOS on each holds its own speed (a little more each second) and the taxi's NOS pulls it clear;
// past the line they brake and coast in. Same start, same ticks: the same take (the sim is deterministic).

import { pathAhead, frameOf } from './presets.mjs';
import { driftInput } from './drift-line.mjs';

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const smooth = (t) => { const k = clamp(t, 0, 1); return k * k * (3 - 2 * k); };
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/** A point on a line `along` m from its start, `offset` m to the right: { x, z, heading } (heading smoothed over ±4 m). */
export function lineAt(path, along, offset = 0) {
  const a = pathAhead(path, path[0][0], path[0][1], along - 4), b = pathAhead(path, path[0][0], path[0][1], along + 4);
  const c = pathAhead(path, path[0][0], path[0][1], along);
  const heading = Math.atan2(b.x - a.x, -(b.z - a.z)), f = frameOf(heading);
  return { x: c.x + f.rx * offset, z: c.z + f.rz * offset, heading };
}

/** A value from knots [[d, v], ...] (d falling: metres to the line), smoothstep between knots; the ends hold. */
export function knotValue(knots, d) {
  if (d >= knots[0][0]) return knots[0][1];
  for (let i = 0; i < knots.length - 1; i++) {
    const [d0, v0] = knots[i], [d1, v1] = knots[i + 1];
    if (d <= d0 && d >= d1) return v0 + (v1 - v0) * smooth((d0 - d) / Math.max(1e-6, d0 - d1));
  }
  return knots[knots.length - 1][1];
}

/**
 * The taxi's input for one sim tick. car: the car state; t: shot time (s); plan: the preset's { lane (the taxi's
 * line), finishAlong, go (s of shot time: Go), cruise (m/s before the NOS), top (m/s after it), nos: { at (m before the
 * line), hold (s the button is held) }, drift: { keys, after: { stop (m past the drift's end where it is stopped) } } };
 * st: { released: Set, nosT: null } (kept between ticks). Returns the race input { throttle, steer, brake, drift, boost, d, along }.
 */
export function finishInput(car, t, plan, st) {
  const here = pathAhead(plan.lane, car.x, car.z, 0), d = plan.finishAlong - here.along;
  if (t < plan.go) return { throttle: 0, steer: 0, brake: 0, drift: false, boost: false, d, along: here.along };
  if (d <= plan.nos.at && st.nosT === null) st.nosT = t;
  const nos = st.nosT !== null && t - st.nosT < plan.nos.hold;
  const keys = plan.drift.keys, last = keys[keys.length - 1];
  // (the slide let go: brake to a stop on Baker St)
  const released = st.released.has(last.from);
  const want = released ? 0 : d > plan.nos.at ? plan.cruise : plan.top;
  const r = driftInput(car, { path: plan.lane, want, keys, state: st, look: plan.look });
  if (released) return { ...r, throttle: 0, brake: Math.min(r.brake, plan.drift.stopBrake ?? .55), boost: false, d };
  // (full throttle from the NOS to the line: the push is the point of the shot)
  if (d <= plan.nos.at && d > 0 && !r.drift) return { ...r, throttle: 1, brake: 0, boost: nos, d };
  return { ...r, boost: false, d };
}

/**
 * The rivals' script. preset: { centre (the shot's smooth line), finishAlong, nos: { at }, rivals: [{ key, lane,
 * knots ([[d, metres ahead of the taxi]]), push (m/s^2 after the NOS), brake (m/s^2 past the line), coast (m/s), sway,
 * hold (m: the least gap behind the taxi until `holdUntil` m along) }] }.
 * Returns { step(tick, taxi: { along, v, t }) once a sim tick, pose(key) → { x, z, heading, speed, along, brake } }.
 */
export function createRivals(preset) {
  const R = preset.rivals, F = preset.finishAlong;
  const st = new Map(R.map((r) => [r.key, { along: null, v: 0, free: false, brake: 0, t: 0 }]));
  let lastTick = null;
  function step(tick, taxi, dt = 1 / 60) {
    if (tick === lastTick) return;
    const first = lastTick === null;
    lastTick = tick;
    const d = F - taxi.along;
    for (const r of R) {
      const s = st.get(r.key);
      s.t = taxi.t;
      // (before the NOS: beside the taxi at the script's offset; it never pins a car back once it runs free)
      if (!s.free && (d > preset.nos.at || taxi.t < (preset.go ?? 0))) {
        const a = taxi.along + knotValue(r.knots, d);
        s.v = first || s.along === null ? 0 : (a - s.along) / dt;
        s.along = a;
        s.brake = 0;
        continue;
      }
      if (!s.free) { s.free = true; s.v = Math.max(s.v, taxi.v * .995); }
      // (free: its own push to its line, then a brake to a coast)
      if (s.along < F) { s.v += (r.push ?? .4) * dt; s.brake = 0; }
      else {
        // (past the line: a brake to the coast speed, then from `stopAt` - 20 m past the line an easy stop at about `stopAt`)
        const stopping = r.stopAt !== undefined && s.along > F + r.stopAt - 20;
        const target = stopping ? 0 : r.coast ?? 10, rate = stopping ? 3.5 : r.brake ?? 8;
        s.brake = s.v > target + .2 ? (stopping ? .6 : 1) : 0;
        s.v = Math.max(target, s.v - rate * dt);
      }
      s.along += s.v * dt;
      // (retakes-v1, trailer editor: "the orange car is on the taxi's bumper at the finish": the taxi brakes hard for its
      // slide right at the line, the rivals crossed 0.3 s later at full speed and closed to 5 m. `hold`: a rival stays this
      // many metres behind the taxi from the taxi's crossing until its slide starts (`holdUntil`, metres along): it brakes with it)
      if (r.hold !== undefined && taxi.along >= F && taxi.along < (preset.holdUntil ?? Infinity) && s.along > taxi.along - r.hold) {
        s.along = taxi.along - r.hold; s.v = Math.min(s.v, taxi.v); s.brake = 1;
      }
    }
  }
  function pose(key) {
    const r = R.find((q) => q.key === key), s = st.get(key);
    if (!r || s.along === null) return null;
    // (a small lane sway, at most `sway` m, slow: a driver's hands on a straight)
    const sway = (r.sway ?? .12) * Math.sin(s.along / 37 + (r.phase ?? 0));
    const p = lineAt(preset.centre, s.along, r.lane + sway), q = lineAt(preset.centre, s.along + 3, r.lane + (r.sway ?? .12) * Math.sin((s.along + 3) / 37 + (r.phase ?? 0)));
    const heading = Math.atan2(q.x - p.x, -(q.z - p.z));
    return { x: p.x, z: p.z, heading, speed: s.v, along: s.along, brake: s.brake };
  }
  return { step, pose, info: () => Object.fromEntries([...st].map(([k, s]) => [k, { along: s.along === null ? null : +s.along.toFixed(2), v: +s.v.toFixed(2), free: s.free }])) };
}

/** The pack's middle (the rivals' mean along, on the taxi's lane): the NOS camera rides with it, so the taxi pulls away in the frame. */
export function packAt(preset, rivals, laneOffset = 0) {
  const a = preset.rivals.map((r) => rivals.pose(r.key)).filter(Boolean);
  if (!a.length) return null;
  const along = a.reduce((s, p) => s + p.along, 0) / a.length;
  return { ...lineAt(preset.centre, along, laneOffset), along };
}

/** The taxi's line: the shot's centre line at its lane, then round the corner onto Baker St southbound. */
export function taxiLine(centre, { lane = 0, cornerAlong, turn, radius = 16 }) {
  const pts = [];
  for (let a = 0; a < cornerAlong; a += 25) { const p = lineAt(centre, a, lane); pts.push([+p.x.toFixed(2), +p.z.toFixed(2)]); }
  const c = lineAt(centre, cornerAlong, lane);
  pts.push([+c.x.toFixed(2), +c.z.toFixed(2)], ...turn);
  return { pts, radius };
}

/** Wrap a heading difference to [-pi, pi]. */
export const turnBetween = (a, b) => wrap(b - a);
