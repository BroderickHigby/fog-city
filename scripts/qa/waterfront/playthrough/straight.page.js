// The foot and the hand of the scenarios car-numbers and pad-bindings: a player who holds a pedal of the controller down on a
// straight road and keeps the car on its line. Every simulation step is noted.
// pt.straight.go({ x, z, heading }): the line, a point of it and its compass bearing. The car takes the pedals of
// pt.straight.hold({ gas, brake, boost, steer, buttons }), 0 to 1 each (steer: a wanted turn on top, -1 to 1; buttons: any
// others by their number, { 5: 1 }).
// pt.straight.take(): the notes since the last call, [[step, speed, along, across, height, slide, turned, gas, brake], ...]: metres
// a second, metres along the line and right of it, metres, metres a second sideways, radians off the line, and the pedals that
// the game takes for this step (a time from the press of a pedal starts at the first note that has it).
// Runs in the page before the game, with `pt` in reach (session.mjs addonScript).
/* global pt */
{
  const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a)), clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  let line = null, held = {}, notes = [], last = -1;

  pt.straight = {
    go: (at) => { line = at; notes = []; last = -1; return true; },
    hold: (input) => { held = input; return true; },
    end: () => { line = null; held = {}; return true; },
    take: () => notes.splice(0),
  };
  pt.inputHook = (input) => {
    if (!line) return input;
    const i = window.__waterfront.info(), c = i.car, dx = c.x - line.x, dz = c.z - line.z;
    const along = dx * Math.sin(line.heading) - dz * Math.cos(line.heading), across = dx * Math.cos(line.heading) + dz * Math.sin(line.heading);
    const turned = wrap(c.heading - line.heading);
    if (i.simTick !== last) { last = i.simTick; notes.push([i.simTick, c.speed, along, across, c.y, c.lateral ?? 0, turned, held.gas ?? 0, held.brake ?? 0].map((v) => +v.toFixed(4))); }
    // (a light hand: at 150 mph a small push of the stick is a whole lane)
    const steer = clamp((held.steer ?? 0) - clamp(across * .03 + turned * 1.6, -.5, .5), -1, 1), s = Math.abs(steer) < .004 ? 0 : steer;
    // (no controller on a touch device: the thumbs take the driver's input, touch.page.js)
    if (pt.padHidden) return { own: true, throttle: held.gas ?? 0, brake: held.brake ?? 0, steer: s, boost: Boolean(held.boost) };
    return { pad: {
      axes: [s === 0 ? 0 : Math.sign(s) * (.1 + .9 * Math.abs(s)), 0, 0, 0],
      // (RT gas, LT brake, R3 boost: what the help screen of the game says)
      buttons: { 6: held.brake ?? 0, 7: held.gas ?? 0, 11: held.boost ? 1 : 0, ...(held.buttons ?? {}) },
    } };
  };
}
