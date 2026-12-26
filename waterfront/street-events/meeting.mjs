// How the player meets an event that stands at a place in the road: went by it, saw it and turned off, or never saw it
// (the director's words: director.mjs over()). Pure.
//
//   const meeting = createMeeting({ sees, reach });   sees(): is it in the player's sight now (asked four times a second)?
//   meeting.step(dt, at, car)  every tick, `at` { x, z } the event now  ->  null, or once 'passed' | 'left' | 'lost'
//   meeting.met, meeting.seen (s in sight), meeting.distance (m), meeting.ahead (m in front of the car, below 0 behind it)

export const MEETING = Object.freeze({
  reach: 18, // so near, the player has met it (m)
  by: 25, // and so much further on they have gone by it (m)
  off: 40, // turned off: this much further away than they have been (m)
  sawS: 2, // it was in sight for at least this long: they saw it
  cone: 0.64, // in front: within 50 degrees of the way the car points
});

export function createMeeting({ sees = () => true, reach = MEETING.reach } = {}) {
  let least = Infinity, wait = 0, now = false, done = false;
  const m = { met: false, seen: 0, distance: Infinity, ahead: 0,
    step(dt, at, car) {
      const dx = at.x - car.x, dz = at.z - car.z, d = Math.hypot(dx, dz);
      m.distance = d;
      m.ahead = dx * Math.sin(car.heading) - dz * Math.cos(car.heading);
      least = Math.min(least, d);
      if ((wait -= dt) <= 0) { wait = 0.25; now = m.ahead > MEETING.cone * d && Boolean(sees()); }
      if (now) m.seen += dt;
      if (d < reach) m.met = true;
      if (done) return null;
      if (m.met ? d > least + MEETING.by && d > reach : d > least + MEETING.off) { done = true; return m.met ? 'passed' : m.seen >= MEETING.sawS ? 'left' : 'lost'; }
      return null;
    } };
  return m;
}
