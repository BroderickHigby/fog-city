// The car in the air (owner, 2026-12-24: "the car jumping physics need to be redone. It looks like I'm going through
// some of the asphalt"). The sim flies the car's middle (src/sim/car.ts) and held its nose at the angle of the takeoff:
// it came down on a falling street with its tail up to a meter in the road. Here the body turns in flight: the nose
// follows the arc, then lines up with the road where the car will land, a touch low in front for the player and high for a rival, so all four wheels meet the
// street. The player's own jumps fall a little faster,
// and come down a little crooked, one corner first, for the driver to catch (owner, the same day: "it shouldn't land perfectly straight"). Pure: no three.js, no DOM, no clock.
export const FLIGHT = Object.freeze({
  axle: 1.33, track: .82,
  look: 3, step: .05, // s: how far ahead the landing is looked for, and how finely
  line: .55, // s before the landing that the nose starts to line up with the road
  arc: .6, // the share of the flight path's own angle the nose follows until then
  flare: .035, // rad: the nose lands this much high (in the player's jumps this much low: the car is heavy in front)
  quick: 7, // 1/s: how fast the body turns to it (faster when the ground is near)
  most: 2.6, slam: 5, // rad/s: by itself, and pushed round by a wheel on the road
  // The player's jumps (not a hop over a bump: only a flight that will last `from` s) fall like something heavy: `heavy` more than
  // the real pull. (Issue 582. Before, a kick at the
  // lip pushed the car up and it fell a fifth slower than in life.)
  from: .35, heavy: .06,
  // How crooked the player lands (rad): bank and nose turned aside, the least and the most by chance, more on a long flight (full at
  // `full` s); a car that leaves the lip in a turn goes on turning, `carry` of it, up to `carryMost`.
  bank: [.05, .1], aside: [.035, .08], dip: .03, full: .9, carry: .45, carryMost: .14, slide: .1, calm: 30,
  // A wheel this deep pushes the body round (less than that its arch takes), m.
  give: .1,
  // How hard a landing presses the springs, m/s: past this they would push the floor into the road.
  press: 2.2,
  // A car that came down from a jump under `stay` s ago leaves the road at `again` m/s up at most: it thumps down and drives
  // on. (A landing against a rise threw it up again as off a ramp: 60 ft high on Fillmore St at Geary, 2026-12-25.)
  stay: .7, again: .6,
});
const G = 9.81;
const clamp = (v, m) => Math.max(-m, Math.min(m, v));

/** How this jump comes down: { bank, dip, and the slide it leaves with and lands in: from, slide }, rad. The same lip at the same speed gives the same landing. */
export function crooked(car, t) {
  const chance = (n) => { const v = Math.sin(car.x * 12.9898 + car.z * 78.233 + car.speed * 3.7 + n * 37.719) * 43758.5453; return v - Math.floor(v); };
  const long = Math.min(1, t / FLIGHT.full), pick = ([a, b], n) => a + (b - a) * chance(n);
  const turning = clamp((car.yawRate ?? 0) * t * FLIGHT.carry, FLIGHT.carryMost);
  // (a car in a turn lands on its outside wheels, still turning the same way; a straight one by chance)
  const side = Math.abs(turning) > .02 ? Math.sign(turning) : chance(1) < .5 ? -1 : 1;
  // (less at high speed; and never more than a small slide in all: a car that leaves the lip in a slide straightens in the air)
  const slide = Math.atan2(car.lateral, Math.max(1, Math.abs(car.speed))), more = (turning + side * pick(FLIGHT.aside, 3) * long) * Math.min(1, FLIGHT.calm / Math.max(1, Math.abs(car.speed)));
  return { bank: -side * pick(FLIGHT.bank, 2) * long, from: slide, slide: clamp(slide - more, FLIGHT.slide), dip: (chance(4) * 2 - 1) * FLIGHT.dip * long };
}

/** The road under a car's four wheels: its height at the middle, pitch (nose up) and roll (right side down, as car.roll). */
export function roadUnder(ground, x, z, heading) {
  const s = Math.sin(heading), c = Math.cos(heading), f = FLIGHT.axle, r = FLIGHT.track;
  const a = ground(x + s * f, z - c * f), b = ground(x - s * f, z + c * f), d = ground(x + c * r, z + s * r), e = ground(x - c * r, z - s * r);
  return { h: (a + b + d + e) / 4, pitch: Math.atan((a - b) / (2 * f)), roll: -Math.atan((d - e) / (2 * r)) };
}

/** The coming landing: { t (s), x, z }, or null when none is in sight. */
export function landing(car, ground, from = FLIGHT.step, g = G) {
  const s = Math.sin(car.heading), c = Math.cos(car.heading), vx = s * car.speed + c * car.lateral, vz = -c * car.speed + s * car.lateral;
  for (let t = from; t <= FLIGHT.look; t += FLIGHT.step) {
    const x = car.x + vx * t, z = car.z + vz * t;
    if (car.y + car.vy * t - g * t * t / 2 <= ground(x, z)) return { t, x, z };
  }
  return null;
}

/** The deepest any wheel stands in the road with the body at this pitch and roll, m (under 0: all clear). */
function sunk(car, ground, pitch, roll) {
  const s = Math.sin(car.heading), c = Math.cos(car.heading);
  let deep = -Infinity;
  for (const f of [-1, 1]) for (const r of [-1, 1]) {
    const along = f * FLIGHT.axle * Math.cos(pitch), across = r * FLIGHT.track * Math.cos(roll);
    deep = Math.max(deep, ground(car.x + s * along + c * across, car.z - c * along + s * across) - (car.y + f * FLIGHT.axle * Math.sin(pitch) - r * FLIGHT.track * Math.sin(roll)));
  }
  return deep;
}

/**
 * One tick of flight. `air`: the last tick's ({ big, pitchRate, rollRate }) or null at the takeoff; `before`: the car a
 * tick ago; `player`: the player's own car; `landed`: s since it came down from a jump. Returns { car (turned, and for the player lifted), air }.
 */
export function fly(car, before, air, ground, dt, player, landed = Infinity) {
  if (!air && player && landed < FLIGHT.stay && car.vy > FLIGHT.again) car = { ...car, vy: FLIGHT.again };
  // (at the lip the road is still an inch or two under the car: that is not its landing)
  const lands = landing(car, ground, air && air.t > .1 ? FLIGHT.step : .15, player ? G * (1 + FLIGHT.heavy) : G);
  let vy = car.vy;
  if (!air) {
    const big = player && lands !== null && lands.t >= FLIGHT.from && landed >= FLIGHT.stay;
    air = { big, t: 0, pitchRate: 0, rollRate: 0, lasts: lands?.t ?? 1, crook: big ? crooked(car, lands.t) : null };
  } else if (air.big) vy -= FLIGHT.heavy * G * dt;
  const t = lands?.t ?? FLIGHT.look, near = Math.max(0, Math.min(1, 1 - (t - .12) / FLIGHT.line));
  const road = lands ? roadUnder(ground, lands.x, lands.z, car.heading) : null;
  const path = Math.atan2(vy, Math.max(8, Math.abs(car.speed))) * Math.sign(car.speed || 1) * FLIGHT.arc;
  const wantPitch = (road ? path + (road.pitch + (air.big ? -FLIGHT.flare : FLIGHT.flare) - path) * near : path) + (air.crook?.dip ?? 0) * near, wantRoll = (road ? road.roll * near : 0) + (air.crook?.bank ?? 0);
  const quick = Math.max(FLIGHT.quick, 3 / Math.max(.1, t));
  // (a critically damped turn toward it: no snap at the takeoff, none at the touch)
  const toward = (now, rate, want) => clamp(rate + (quick * quick * (want - now) - 2 * quick * rate) * dt, FLIGHT.most);
  const pitchRate = toward(car.pitch, air.pitchRate, wantPitch), rollRate = toward(car.roll, air.rollRate, wantRoll);
  let pitch = car.pitch + pitchRate * dt, roll = car.roll + rollRate * dt;
  // A wheel that meets the road first turns the body onto it, as fast as a hard landing would, and holds it up until then.
  // (At the lip the rear wheels are still on the road: that only holds it up.)
  let deep = sunk(car, ground, pitch, roll);
  if (deep > FLIGHT.give && air.t > .15) {
    const here = roadUnder(ground, car.x, car.z, car.heading), slam = (d) => clamp(d, FLIGHT.slam * dt);
    pitch += slam(here.pitch - pitch); roll += slam(here.roll - roll);
    deep = sunk(car, ground, pitch, roll);
  }
  // The nose turns aside while the car flies on the same way: it lands in a small slide. (The sim's own turn in the air
  // goes on as fast as at the lip: after three hills in a row the car came down backward.)
  const next = { ...car, vy, pitch, roll };
  if (air.crook) {
    const share = Math.min(1, (air.t + dt) / air.lasts), ease = share * share * (3 - 2 * share), sign = car.speed < 0 ? -1 : 1;
    const slide = Math.atan2(car.lateral * sign, Math.abs(car.speed)), want = air.crook.from + (air.crook.slide - air.crook.from) * ease, by = (slide - want) * sign, v = Math.hypot(car.speed, car.lateral);
    next.heading = Math.atan2(Math.sin(car.heading + by), Math.cos(car.heading + by));
    next.speed = sign * v * Math.cos(want); next.lateral = sign * v * Math.sin(want); next.yawRate = 0;
  }
  return { car: next, air: { ...air, t: air.t + dt, left: t, pitchRate, rollRate, deep: Math.max(0, deep) } };
}
