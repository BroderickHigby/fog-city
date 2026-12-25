// What the flying saucer over Twin Peaks does. Pure: no three.js, no clock, no Math.random.
//
//   drift   it hangs over the hilltop and turns slowly
//   hunt    somebody drives there: the beam comes on, and its spot of light runs after the car. It is as quick as a car
//           in town and bad at corners: floor it, or turn away under it, and it gives up
//   lift    the spot held the car for a moment: up it goes, turning slowly, as high as a house
//   throw   and it is flung on along the way it looks: the biggest jump in the city, and it pays by its height
//   leave   after some rounds it shoots up into the sky, and comes back later
// The beam takes the player's car only. Somebody on foot is lit up for a moment and nothing more.

export const UFO = Object.freeze({ x: -4747, z: 4772, leash: 420,
  /** Over the ground, drifting and hunting (m); how fast it moves, and how fast it can change its way. */
  high: 34, low: 24, drift: 9, fast: 23, gain: 13,
  sees: 300, loses: 460,
  /** The spot of light (m), how long it must hold the car, and how long a hunt lasts. */
  spot: 6.5, hold: 0.45, hunt: 13, calm: 4.6,
  lift: 2.3, climb: 6.2, fling: 21, rounds: 3, rest: 45, away: 2.6 });
export const PAY = Object.freeze({ escape: 40, ride: 25, most: 200 });
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export function createUfo({ seed = 3 } = {}) {
  let r = seed >>> 0 || 1;
  const rand = () => { r = (Math.imul(r, 1664525) + 1013904223) >>> 0; return r / 4294967296; };
  const s = { mode: 'drift', t: 0, x: UFO.x + 40, z: UFO.z, vx: 0, vz: 0, high: UFO.high, beam: 0, held: 0, round: 0, rest: 0, earned: 0, rides: 0, escapes: 0, gone: 0, a: rand() * 6.28 };
  const events = [], say = (type, more) => events.push({ type, ...more });
  const enter = (mode) => { s.mode = mode; s.t = 0; s.held = 0; };
  const pay = (d) => { const got = Math.max(0, Math.min(d, PAY.most - s.earned)); s.earned += got; return got; };

  function fly(dt, x, z, most, gain) {
    const dx = x - s.x, dz = z - s.z, d = Math.hypot(dx, dz) || 1, v = Math.min(most, d * 1.6);
    let ax = (dx / d) * v - s.vx, az = (dz / d) * v - s.vz;
    const n = Math.hypot(ax, az), k = n > gain * dt ? (gain * dt) / n : 1;
    s.vx += ax * k; s.vz += az * k; s.x += s.vx * dt; s.z += s.vz * dt;
  }
  const height = (dt, h, rate = 1.2) => { s.high += (h - s.high) * (1 - Math.exp(-dt * rate)); };
  const beam = (dt, on) => { s.beam = clamp(s.beam + (on ? dt * 2.5 : -dt * 3), 0, 1); };
  function leave(why) { say('leave', { why, dollars: s.earned, rides: s.rides, escapes: s.escapes }); enter('leave'); }
  function nextRound() { s.round++; if (s.round >= UFO.rounds) leave('fun'); else enter('calm'); }

  /** One step; p as in trex-brain.mjs. Events: hunt, caught, kick, flung { dollars }, escaped { dollars }, leave, back. */
  function step(dt, p) {
    events.length = 0;
    s.t += dt; s.rest = Math.max(0, s.rest - dt); s.a += dt * 0.12;
    const d = p ? Math.hypot(p.x - s.x, p.z - s.z) : Infinity, home = p ? Math.hypot(p.x - UFO.x, p.z - UFO.z) : Infinity;
    const lost = !p?.free || !p.car || home > UFO.leash || d > UFO.loses;
    if (s.mode === 'drift') {
      beam(dt, false); height(dt, UFO.high);
      fly(dt, UFO.x + Math.sin(s.a) * 60, UFO.z + Math.cos(s.a) * 60, UFO.drift, 4);
      if (!lost && d < UFO.sees && s.rest <= 0) { enter('hunt'); s.round = s.earned = s.rides = s.escapes = 0; say('hunt', { first: true }); }
    } else if (s.mode === 'hunt') {
      if (lost) { if (p?.free && p.car && s.t > 3) { s.escapes++; say('escaped', { dollars: pay(PAY.escape) }); } leave('away'); return events; }
      beam(dt, true); height(dt, UFO.low);
      // (it flies to where the car will be in half a second, but it cannot turn as sharply as a car)
      const v = p.speed * 0.5;
      fly(dt, p.x + Math.sin(p.heading) * v, p.z - Math.cos(p.heading) * v, UFO.fast, UFO.gain);
      s.held = d < UFO.spot && s.beam > 0.9 && !p.up ? s.held + dt : Math.max(0, s.held - dt * 2);
      if (s.held >= UFO.hold) { enter('lift'); s.rides++; say('caught'); } else if (s.t > UFO.hunt) { s.escapes++; say('escaped', { dollars: pay(PAY.escape) }); nextRound(); }
    } else if (s.mode === 'lift') {
      beam(dt, true);
      if (lost) { leave('away'); return events; }
      s.vx *= Math.exp(-dt * 3); s.vz *= Math.exp(-dt * 3); s.x += s.vx * dt; s.z += s.vz * dt;
      if (s.t < UFO.lift) say('kick', { x: clamp((s.x - p.x) * 0.5, -3, 3), z: clamp((s.z - p.z) * 0.5, -3, 3), up: UFO.climb * Math.min(1, s.t * 2 + 0.3), roll: 0, hold: 0.9 });
      else {
        say('kick', { x: Math.sin(p.heading) * UFO.fling, z: -Math.cos(p.heading) * UFO.fling, up: 7.5, roll: 0, hold: 0 });
        say('flung', { dollars: pay(PAY.ride) }); nextRound();
      }
    } else if (s.mode === 'calm') {
      beam(dt, false); height(dt, UFO.high);
      if (lost) { leave('away'); return events; }
      // (well ahead of the car, where its driver sees it wait)
      fly(dt, p.x + Math.sin(p.heading) * 105, p.z - Math.cos(p.heading) * 105, UFO.fast * 2.1, UFO.gain * 3.2);
      if (s.t > UFO.calm) { enter('hunt'); say('hunt', { first: false }); }
    } else if (s.mode === 'leave') {
      beam(dt, false);
      s.gone = clamp(s.t / UFO.away, 0, 1); s.high = UFO.high + 900 * s.gone ** 3; s.x += s.vx * dt; s.z += s.vz * dt;
      if (s.t >= UFO.away) { enter('away'); s.rest = UFO.rest; s.earned = 0; }
    } else if (s.rest <= 0) { enter('drift'); s.gone = 0; s.x = UFO.x + 40; s.z = UFO.z; s.vx = s.vz = 0; s.high = 300; say('back'); }
    return events;
  }
  return { state: s, step };
}
