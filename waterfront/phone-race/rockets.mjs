// The rocket launcher on the player's car. One tap fires, and nobody has to aim: the rocket takes the nearest car ahead, follows the
// bends of the street and never leaves the road. It counts in the street's own coordinates: `s`, metres along the course, and `d`,
// metres to the right of its middle. race.mjs throws the car that is hit; rocket-view.js draws all of it. A rocket moves cars only:
// nobody is hurt, the car stands up again and drives on. Pure: no three.js, no DOM, no clock.
//
//   const rockets = createRockets();
//   rockets.step({ you, cars, room, end }, fire, DT)   // once a tick → [{ type: 'launch' | 'blast' | 'fizz', s, d, key }]

export const ROCKET = Object.freeze({
  first: 6,        // s after Go until the first one is loaded ...
  reload: 14,      // ... and after a shot until the next one
  quicker: 46,     // m/s that it flies over the speed of the car that fires it, after `rush` s ...
  closing: 30,     // ... and at least so much over the speed of the car it is after
  rush: .35,
  life: 3.6,       // s, then it goes out in the air
  reach: 115,      // m: who is farther ahead is no target
  close: 2, aside: 2.2, // and nobody is who is less than `close` m ahead, and `aside` m more for each metre to the side: he drives beside the car
  turn: 13, eager: 5, swing: 70, // it goes to the side with up to `turn` m/s, `eager` a second of what is missing, and changes that by `swing` m/s²
  hit: Object.freeze({ along: 2.6, across: 1.35 }), // half the length and half the width of a car, m
  beside: 4.2,     // m: and who it passes so near is thrown by the blast as well
  edge: .5,        // m that it keeps from the rails
});

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export function createRockets(R = ROCKET) {
  let load, list, aim, shots = 0;
  const reset = () => { load = 0; list = []; aim = null; };
  /** How long the launcher loads now, s. */
  let wait = R.first;
  reset();
  /** The nearest car ahead of the place (`s`, `d`) that can be hit. */
  function ahead(cars, s, d, close, aside) {
    let best = null;
    for (const it of cars) if (it.fit && it.s - s > close + aside * Math.abs(it.d - d) && it.s - s < R.reach && (!best || it.s < best.s)) best = it;
    return best;
  }
  return {
    /** The rockets in the air: [{ id, s, d, t, side, key, was }]. `key`: whom it is after; `side`: m/s to the right; `was`: [s, d] one tick before. */
    get list() { return list; },
    /** 0 to 1: how far the next one is loaded. */
    get load() { return load; },
    get loaded() { return load >= 1; },
    /** The key of the car that a shot would go for now, or null. */
    get aim() { return aim; },
    /** A new race. */
    reset() { reset(); wait = R.first; },
    /** The next one is loaded at once (a test, and the test drive). */
    ready() { load = 1; },
    /**
     * One tick. `you`: the car that fires, { s, d, speed }; `cars`: the others, [{ key, s, d, speed, fit }]; `room(s)`: how far beside
     * the middle a rocket may be there; `end`: the last metre of the course. `fire`: the button went down.
     */
    step({ you, cars, room, end }, fire, dt) {
      const events = [];
      load = Math.min(1, load + dt / wait);
      aim = ahead(cars, you.s, you.d, R.close, R.aside)?.key ?? null;
      if (fire && load >= 1) {
        const s = you.s + 1, d = clamp(you.d, -room(you.s), room(you.s)); list = [...list, { id: shots++, s, d, was: [s, d], t: 0, side: 0, from: you.speed, key: aim, past: cars.filter((c) => c.s - you.s < R.close + R.aside * Math.abs(c.d - you.d)).map((c) => c.key) }]; // (past: who is beside the launcher is not hit as it goes past him)
        load = 0; wait = R.reload; events.push({ type: 'launch', s: you.s, d: you.d, key: aim });
      }
      const still = [];
      for (const it of list) {
        // (whom it was after may have been hit already, or it went past him: it takes the next one, never who drove beside the player at the shot)
        const old = cars.find((c) => c.key === it.key && c.fit && c.s > it.s - R.hit.along), to = old ?? ahead(cars.filter((c) => !it.past.includes(c.key)), it.s, it.d, 0, 0), t = it.t + dt;
        const v = Math.max(it.from + R.quicker * Math.min(1, t / R.rush), to ? to.speed + R.closing * Math.min(1, t / R.rush) : 0), s = it.s + v * dt;
        const want = to ? clamp((to.d - it.d) * R.eager, -R.turn, R.turn) : 0, side = it.side + clamp(want - it.side, -R.swing * dt, R.swing * dt), wide = Math.max(0, room(s) - R.edge), d = clamp(it.d + side * dt, -wide, wide);
        const now = { ...it, s, d, was: [it.s, it.d], t, side: d === it.d + side * dt ? side : 0, key: to?.key ?? null };
        // (a car in its way counts as well, not only the one it is after; beside: the moment in which it goes past his middle)
        const met = cars.find((c) => c.fit && Math.abs(c.s - s) < R.hit.along && Math.abs(c.d - d) < R.hit.across) ?? cars.find((c) => c.fit && !it.past.includes(c.key) && c.s <= s && c.s > s - (v - c.speed) * dt - .5 && Math.abs(c.d - d) < R.beside);
        if (met) events.push({ type: 'blast', s, d, key: met.key, side: Math.sign(met.d - d) || 1, near: Math.abs(met.d - d) });
        else if (t >= R.life || s >= end) events.push({ type: 'fizz', s, d, key: null });
        else still.push(now);
      }
      list = still;
      return events;
    },
  };
}
