// Somebody runs up to your car and jumps in, while a mission's start card is up (getaway/, bomb/). They stand beside the car on the first
// place that is free, run to the passenger's door and get in through it. And the one look of the camera that goes with it. Pure.
//
//   const guest = createHopIn(env, { rolling, from })   their body is fetched from now on. `rolling`: they have been on the seat all along
//   guest.appear(car)       the car stands: there they are
//   guest.step(dt, car)     each tick, until they sit
//   guest.film(car, view)   the camera, on the first side of the car with a free view: { ahead, side, up } from the middle of the car, `to`
//                           { ahead, up } what it looks at (m)
//   guest.now()             "GO!": whoever is still in the street is in with one jump, and the player has the camera back
//   guest.end()             they get out of the mission: seat, street and camera are free
//
// `env.cast` and `env.shot` are the game's (index.js): people in the street, one on the seat, the camera of a scene.

/** Where they come from when the mission does not say: ahead of the car and to its right (m right, m back). To the door at a run (m/s),
 *  and in through it in so long (s). */
const FROM = Object.freeze([[4.2, -2.6], [4.8, -0.8], [5, 1.4], [3.2, 4.2]]), DOOR = Object.freeze([1.4, 0.75]), RUN_V = 6, IN_S = 1.5;

/** A point beside the car: `right` and `back` of its middle (m). */
export function beside(c, right, back, to = {}) { const s = Math.sin(c.heading), co = Math.cos(c.heading); to.x = c.x + co * right - s * back; to.z = c.z + s * right + co * back; return to; }

export function createHopIn(env, { rolling = false, from = FROM } = {}) {
  const who = 980000 + Math.floor(env.rand() * 1000), seat = { id: who, in: rolling ? 1 : 0 }, door = {};
  let runner = null, shot = false, wait = 0;
  env.cast.rider(seat);
  const gone = () => { if (runner) env.cast.people([]); runner = null; };
  return {
    /** 0 to 1: from the door to the seat. */
    get in() { return seat.in; },
    /** Where they stand while they are in the street: { x, y, z, heading }, or null. */
    get runner() { return runner; },
    get filming() { return shot; },
    /** `stay`: they stand there for so long before they run (s). */
    appear(c, { stay = 0 } = {}) {
      wait = stay;
      for (const [right, back] of from) {
        const p = beside(c, right, back);
        if (env.blocked(p.x, p.z, 0.4) || env.hides(p.x, p.z, c.x, c.z)) continue;
        runner = { id: who, x: p.x, z: p.z, y: env.ground(p.x, p.z), heading: Math.atan2(c.x - p.x, p.z - c.z), v: stay ? 0 : RUN_V, base: undefined, visible: true };
        env.cast.people([runner]);
        return;
      }
      seat.in = 0.001; // (no room to run up: they are at the door)
    },
    step(dt, c) {
      if (seat.in > 0) seat.in = Math.min(1, seat.in + dt / IN_S);
      if (!runner || (wait -= dt) > 0) return;
      Object.assign(door, env.cast.door?.() ?? beside(c, DOOR[0], DOOR[1], door));
      const dx = door.x - runner.x, dz = door.z - runner.z, d = Math.hypot(dx, dz);
      if (d < 0.25) {
        // (their body for the seat is still on its way: they wait at the door)
        if (env.cast.ready?.() === false) { runner.v = 0; runner.heading = c.heading - Math.PI / 2; return; }
        gone(); seat.in = 0.001; return;
      }
      runner.v = RUN_V; runner.heading = Math.atan2(dx, -dz);
      runner.x += (dx / d) * Math.min(d, RUN_V * dt); runner.z += (dz / d) * Math.min(d, RUN_V * dt); runner.y = env.ground(runner.x, runner.z);
    },
    film(c, { ahead, side, up, to }) {
      const s = Math.sin(c.heading), co = Math.cos(c.heading);
      for (const right of [side, -side]) {
        const x = c.x + s * ahead + co * right, z = c.z - co * ahead + s * right;
        if (env.blocked(x, z, 0.5) || env.hides(x, z, c.x, c.z)) continue;
        env.shot({ x, y: Math.max(c.y, env.ground(x, z)) + up, z, to: { x: c.x + s * to.ahead, y: c.y + to.up, z: c.z - co * to.ahead } });
        shot = true;
        return;
      }
    },
    now() { if (runner) { gone(); seat.in = 1; } if (shot) env.shot(null); shot = false; },
    end() { if (shot) env.shot(null); shot = false; env.cast.people([]); env.cast.rider(null); },
  };
}
