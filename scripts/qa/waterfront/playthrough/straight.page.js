// The foot and the hand of the scenarios car-numbers, car-turns, pad-bindings and food-carts: a player who holds a pedal of the controller
// down on a straight road and keeps the car on its line. Every simulation step is noted.
// pt.straight.go({ x, z, heading }): the line, a point of it and its compass bearing. The car takes the pedals of
// pt.straight.hold({ gas, brake, boost, steer, buttons }), 0 to 1 each (steer: a wanted turn on top, -1 to 1; buttons: any
// others by their number, { 5: 1 }; onHit: the pedals from the step on in which the car knocks a loose thing of the street over;
// at: { speed, then }: the pedals `then` from the step on in which the car has that speed, m/s;
// keep: this speed, m/s, with as much gas as it needs; free: nobody keeps the car on its line, the stick stands at `steer`;
// lanes: places right of the line, metres, that the car may drive on too: it goes to another one before it meets a street car).
// A list of such inputs is a plan: one after the other, each for its `steps` simulation steps or until the car is `to` metres along the
// line, the last one until the next hold.
// pt.straight.take(): the notes since the last call, [[step, speed, along, across, height, slide, turned, gas, brake, knocked,
// yaw, wheel, stick, drifting, boost, flame], ...]:
// metres a second, metres along the line and right of it (of the lane that the car is on, with `lanes`), metres, metres a second sideways, radians off the line, the pedals that
// the game takes for this step (a time from the press of a pedal starts at the first note that has it), how many loose
// things of the street were knocked so far, how fast the car turns (radians a second), how far its front wheels are turned
// (radians), the stick, 1 while a race's drift is on, 1 while the boost button is down, and 1 while the flame of a boost is drawn.
// pt.straight.stopAt(steps): the game stands still from this simulation step after go() on, until pt.hold(false). A clock of 1/60 s a
// frame (pt.setWarp) stops at the very step, the bots' clock of a tenth of a second at the first frame after it.
// Runs in the page before the game, with `pt` in reach (session.mjs addonScript).
/* global pt */
{
  const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a)), clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  let line = null, held = {}, plan = [], notes = [], first = -1, last = -1, knocked = 0;
  // (the lane now and the one that the car goes to, metres right of the line: it changes at LANE_V metres a second)
  let lane = 0, wanted = 0;
  const LANE_V = 6, SEES = 500, CLOSE = 350, BESIDE = 40;
  /** Metres to the next street car in each of `lanes`; one beside the car counts as 0. */
  function room(lanes, c) {
    const free = lanes.map(() => SEES);
    for (const v of window.__waterfront.vehiclesNear(c.x, c.z, SEES).traffic) {
      const dx = v.x - c.x, dz = v.z - c.z, ahead = dx * Math.sin(line.heading) - dz * Math.cos(line.heading), at = (v.x - line.x) * Math.cos(line.heading) + (v.z - line.z) * Math.sin(line.heading);
      if (ahead > -BESIDE / 2) lanes.forEach((q, k) => { if (Math.abs(at - q) < 2.4) free[k] = Math.min(free[k], ahead < BESIDE ? 0 : ahead); });
    }
    return free;
  }

  pt.straight = {
    go: (at) => { line = at; notes = []; first = last = -1; lane = wanted = 0; knocked = window.__waterfront.info().knocks?.knocked ?? 0; return true; },
    hold: (input) => { plan = Array.isArray(input) ? input.map((part) => ({ ...part })) : []; held = plan[0] ?? input; return true; },
    end: () => { line = null; held = {}; plan = []; return true; },
    take: () => notes.splice(0),
    async stopAt(steps) {
      while (first < 0 || last - first < steps) await pt.frames(1);
      pt.hold(true);
      return last - first;
    },
  };
  pt.inputHook = (input) => {
    if (!line) return input;
    const i = window.__waterfront.info(), c = i.car, dx = c.x - line.x, dz = c.z - line.z;
    if (held.lanes && i.simTick !== last) {
      const free = i.simTick % 15 === 0 ? room(held.lanes, c) : null, now = free?.[held.lanes.indexOf(wanted)] ?? SEES, most = free ? Math.max(...free) : 0;
      if (now < CLOSE && most > now * 1.3) wanted = held.lanes[free.indexOf(most)];
      const step = LANE_V / 60 * (last < 0 ? 1 : i.simTick - last);
      lane += clamp(wanted - lane, -step, step);
    }
    const along = dx * Math.sin(line.heading) - dz * Math.cos(line.heading), across = dx * Math.cos(line.heading) + dz * Math.sin(line.heading) - lane;
    const turned = wrap(c.heading - line.heading), hits = i.knocks?.knocked ?? 0;
    // (the first step of a try is the one after the car was put there: `last` is -1)
    if (plan.length > 1 && i.simTick !== last && (plan[0].to === undefined ? (plan[0].steps -= last < 0 ? 0 : i.simTick - last) <= 0 : along >= plan[0].to)) { plan.shift(); held = plan[0]; }
    if (hits > knocked && held.onHit) held = held.onHit;
    if (held.at && c.speed >= held.at.speed) held = held.at.then;
    const gas = held.keep ? clamp((held.keep - c.speed) * 2.5, 0, 1) : held.gas ?? 0;
    // (a light hand: at 150 mph a small push of the stick is a whole lane)
    const steer = clamp((held.steer ?? 0) - (held.free ? 0 : clamp(across * .03 + turned * 1.6, -.5, .5)), -1, 1), s = Math.abs(steer) < .004 ? 0 : steer;
    if (i.simTick !== last) {
      last = i.simTick;
      if (first < 0) first = last;
      notes.push([i.simTick, c.speed, along, across, c.y, c.lateral ?? 0, turned, gas, held.brake ?? 0, hits, c.yawRate ?? 0, c.steer ?? 0, s, Number(i.race?.m3?.drift?.phase === 'drift'),
        Number(Boolean(held.boost)), Number(Boolean(i.race?.m3?.fx?.flame))].map((v) => +v.toFixed(4)));
    }
    // (no controller on a touch device: the thumbs take the driver's input, touch.page.js)
    if (pt.padHidden) return { own: true, throttle: gas, brake: held.brake ?? 0, steer: s, boost: Boolean(held.boost) };
    return { pad: {
      axes: [s === 0 ? 0 : Math.sign(s) * (.1 + .9 * Math.abs(s)), 0, 0, 0],
      // (RT gas, LT brake, A boost: what the help screen of the game says)
      buttons: { 0: held.boost ? 1 : 0, 6: held.brake ?? 0, 7: gas, ...(held.buttons ?? {}) },
    } };
  };
}
