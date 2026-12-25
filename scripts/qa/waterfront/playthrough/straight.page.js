// The foot and the hand of the scenarios car-numbers, car-turns, pad-bindings and food-carts: a player who holds a pedal of the controller
// down on a straight road and keeps the car on its line. Every simulation step is noted.
// pt.straight.go({ x, z, heading }): the line, a point of it and its compass bearing. The car takes the pedals of
// pt.straight.hold({ gas, brake, boost, steer, buttons }), 0 to 1 each (steer: a wanted turn on top, -1 to 1; buttons: any
// others by their number, { 5: 1 }; onHit: the pedals from the step on in which the car knocks a loose thing of the street over;
// keep: gas only while the car is slower than this speed, m/s; free: nobody keeps the car on its line, the stick stands at `steer`).
// pt.straight.take(): the notes since the last call, [[step, speed, along, across, height, slide, turned, gas, brake, knocked,
// yaw, wheel, stick, drifting], ...]:
// metres a second, metres along the line and right of it, metres, metres a second sideways, radians off the line, the pedals that
// the game takes for this step (a time from the press of a pedal starts at the first note that has it), how many loose
// things of the street were knocked so far, how fast the car turns (radians a second), how far its front wheels are turned
// (radians), the stick, and 1 while a race's drift is on.
// Runs in the page before the game, with `pt` in reach (session.mjs addonScript).
/* global pt */
{
  const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a)), clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  let line = null, held = {}, notes = [], last = -1, knocked = 0;

  pt.straight = {
    go: (at) => { line = at; notes = []; last = -1; knocked = window.__waterfront.info().knocks?.knocked ?? 0; return true; },
    hold: (input) => { held = input; return true; },
    end: () => { line = null; held = {}; return true; },
    take: () => notes.splice(0),
  };
  pt.inputHook = (input) => {
    if (!line) return input;
    const i = window.__waterfront.info(), c = i.car, dx = c.x - line.x, dz = c.z - line.z;
    const along = dx * Math.sin(line.heading) - dz * Math.cos(line.heading), across = dx * Math.cos(line.heading) + dz * Math.sin(line.heading);
    const turned = wrap(c.heading - line.heading), hits = i.knocks?.knocked ?? 0;
    if (hits > knocked && held.onHit) held = held.onHit;
    const gas = held.keep ? Number(c.speed < held.keep) : held.gas ?? 0;
    // (a light hand: at 150 mph a small push of the stick is a whole lane)
    const steer = clamp((held.steer ?? 0) - (held.free ? 0 : clamp(across * .03 + turned * 1.6, -.5, .5)), -1, 1), s = Math.abs(steer) < .004 ? 0 : steer;
    if (i.simTick !== last) {
      last = i.simTick;
      notes.push([i.simTick, c.speed, along, across, c.y, c.lateral ?? 0, turned, gas, held.brake ?? 0, hits, c.yawRate ?? 0, c.steer ?? 0, s, Number(i.race?.m3?.drift?.phase === 'drift')].map((v) => +v.toFixed(4)));
    }
    // (no controller on a touch device: the thumbs take the driver's input, touch.page.js)
    if (pt.padHidden) return { own: true, throttle: gas, brake: held.brake ?? 0, steer: s, boost: Boolean(held.boost) };
    return { pad: {
      axes: [s === 0 ? 0 : Math.sign(s) * (.1 + .9 * Math.abs(s)), 0, 0, 0],
      // (RT gas, LT brake, R3 boost: what the help screen of the game says)
      buttons: { 6: held.brake ?? 0, 7: gas, 11: held.boost ? 1 : 0, ...(held.buttons ?? {}) },
    } };
  };
}
