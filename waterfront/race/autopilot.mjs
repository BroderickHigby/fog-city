// Race Dax, milestone M3: a test driver for the race (window.__waterfront.raceTest and the feel
// harness). It is not Dax (Dax rides his rail until M4). Pure: the route object (route.mjs) and
// the car state are its only inputs.
// It steers the velocity (not the nose, so it can hold a drift) at a point ahead on its lane,
// plans its speed from the bends ahead (a share of the car's lateral limit, braking at 7.5 m/s^2,
// or at the car's own brake limit when the caller passes it as brakePlan: the feel lap does),
// holds the drift button through the tight corners, and fires a boost burst on a long straight
// when the meter holds a pip.

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export const AUTOPILOT = Object.freeze({
  grip: .78, // share of the lateral limit the speed plan corners at (grip)
  driftGrip: .9, // share in a drift (the drift path turns at 1.0 x, steer in 1.3 x)
  // A bend within `lipAfter` m of a crest's lip or a landing (courses.mjs airSpans) is met with the car still settling:
  // this much of the grip counts there (the hilltop turn of the Lombard Street race: at full grip most cars ran 10 to 70 m wide onto the far side).
  lipAfter: 36,
  lipGrip: .62,
  brake: 7.5, // m/s^2 the speed plan brakes at (the default: Dax's rail driver and the duel keep it)
  plan: 140, planMost: 320, // m ahead the speed plan reads the bends
  lookMin: 7, lookMax: 26, lookPerMps: .5,
  driftTurn: .85, // rad of turn in the next 45 m that make a corner worth a drift (about 50 degrees)
  driftSpeed: 14.5,
  window: 24, // m: the bend's curvature is measured over this (the line cuts a polyline corner)
  straight: .18, // rad of turn at most over the next `straightLength` m for a boost
  straightLength: 160,
  boostSpeed: 18,
});

/** The turn of the route between s+a and s+b (rad, signed). */
const turnBetween = (route, a, b) => wrap(route.at(b).heading - route.at(a).heading);

/** Out of a bend the gas comes in with the turn: `cut` of it is held back while the nose is `to` rad or more off the street's line, none under `from`. */
const EXIT = Object.freeze({ cut: .8, from: .2, to: .8 });
/**
 * One tick. ctx: { lateral (the car's lateral limit, m/s^2), cruise (top speed wanted), lane
 * (offset, or null for the route's lane), drift (use it), boost (use it), pips (boost pips
 * ready), firing (a burst fires), drifting (the drift holds), driftSpeed (m/s: a drift starts above it;
 * Dax's driver passes his own), lookMin (m: the nearest look-ahead; Dax's driver shortens it to go
 * round a car at a crawl), lookMax (m: the farthest; a rival of a big field looks further), brakePlan (m/s^2 the speed plan brakes at: a late braker plans harder), grip
 * (the share of the lateral limit the plan corners at), turn (how much harder than a race tune the car turns: he moves the
 * wheel that much less) }. Returns
 * { throttle, steer, brake, drift, boost, actions: 0 }.
 */
export function raceAutopilot(route, car, near, ctx = {}) {
  const { lateral = 16, cruise = 60, lane = null, drift: useDrift = true, boost: useBoost = true, pips = 0, firing = false, drifting = false, driftSpeed = AUTOPILOT.driftSpeed, lookMin = AUTOPILOT.lookMin, lookMax = AUTOPILOT.lookMax, brakePlan = AUTOPILOT.brake, grip = AUTOPILOT.grip, turn = 1 } = ctx;
  const s = near.s;
  const fx = Math.sin(car.heading), fz = -Math.cos(car.heading), rx = -fz, rz = fx;
  const vx = fx * car.speed + rx * (car.lateral ?? 0), vz = fz * car.speed + rz * (car.lateral ?? 0);
  const v = Math.max(0, Math.hypot(vx, vz));
  const chi = Math.atan2(vx, -vz);
  // The corner ahead: is it tight enough to drift?
  const turnAhead = turnBetween(route, s + 2, s + 45);
  const cornerSide = Math.sign(turnAhead);
  const wantDrift = useDrift && v > driftSpeed && Math.abs(turnAhead) > AUTOPILOT.driftTurn
    && Math.abs(turnBetween(route, s - 4, s + 14)) > .22;
  const keepDrift = useDrift && drifting && Math.abs(turnBetween(route, s, s + 16)) > .14 && v > 12;
  const holdDrift = wantDrift || keepDrift;
  // Speed: the slowest bend ahead, reached at the planned braking.
  const share = holdDrift ? AUTOPILOT.driftGrip : grip;
  let limit = cruise;
  // (at least `plan` m ahead; over 45 m/s his braking needs more, and a jump on the way takes its flight from it)
  const far = Math.min(AUTOPILOT.planMost, Math.max(AUTOPILOT.plan, v * v / (2 * brakePlan) + (route.air?.(s, s + AUTOPILOT.plan) ?? 0)));
  for (let d = 4; d <= far; d += 4) {
    const k = Math.abs(turnBetween(route, s + d - AUTOPILOT.window / 2, s + d + AUTOPILOT.window / 2)) / AUTOPILOT.window; // curvature, 1/m
    if (k < 1e-4) continue;
    const light = (route.air?.(s + d - AUTOPILOT.lipAfter, s + d + AUTOPILOT.window / 2) ?? 0) > 0;
    const corner = Math.sqrt(share * (light ? AUTOPILOT.lipGrip : 1) * lateral / k);
    // (no braking where the wheels are off the road: a jump's flight, a crest's lip, courses.mjs airSpans)
    const room = Math.max(0, d - 6 - (route.air?.(s, s + d) ?? 0));
    limit = Math.min(limit, Math.sqrt(corner * corner + 2 * brakePlan * room));
  }
  // Steering: the velocity toward a point ahead on the lane.
  const look = clamp(lookMin + AUTOPILOT.lookPerMps * v, lookMin, lookMax);
  const target = route.at(s + look, lane ?? route.lane(s + look));
  const bearing = Math.atan2(target.x - car.x, -(target.z - car.z));
  const error = wrap(bearing - chi);
  let steer = clamp(error * (1.6 + .09 * v) - (drifting ? 0 : (car.yawRate ?? 0) * .22) / turn, -1, 1);
  // (the drift starts on a steer over 0.5 toward the corner)
  if (wantDrift && !drifting) steer = cornerSide * Math.max(.7, Math.abs(steer));
  const over = v - limit;
  const nose = clamp((Math.abs(wrap(car.heading - route.at(s).heading)) - EXIT.from) / (EXIT.to - EXIT.from), 0, 1);
  const throttle = over > 0 ? 0 : clamp(-over * .8, 0, 1) * (1 - EXIT.cut * nose);
  // (a drift ends on a brake held 0.3 s: drifting, the driver lifts and brakes lightly)
  const brake = over > 0 ? clamp(over * .35, 0, drifting || holdDrift ? .45 : 1) : 0;
  // Boost: a long straight ahead, a pip ready, no burst firing.
  const straight = Math.abs(turnBetween(route, s, s + AUTOPILOT.straightLength)) < AUTOPILOT.straight
    && Math.abs(turnBetween(route, s, s + AUTOPILOT.straightLength / 2)) < AUTOPILOT.straight;
  const boost = useBoost && pips >= 1 && !firing && straight && v > AUTOPILOT.boostSpeed && over < 0;
  return { throttle: brake > 0 ? 0 : throttle, steer, brake, drift: holdDrift, boost, actions: 0 };
}
