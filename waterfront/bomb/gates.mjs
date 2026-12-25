// The yellow gates of Bomb on board: arches of light over the road ahead. Through one, the car is pushed and the fuse is whole again
// (mission.js). Pure: where they stand and who drives through; how they look is view.js.
//
// There are always one or two on the street straight on from the player, further off than he can see a thing appear. One that he turns
// away from goes, and the next rises on the street that he is on now: no way to follow, and none to lose.
export const GATES = Object.freeze({
  /** The first so far ahead, then one every so many metres, so many at once. */
  firstM: 150, everyM: 215, most: 2,
  /** So far beside its middle the car is still through it (m); it pushes the car (m/s, each second) for so long (s), up to this speed (mph). */
  half: 3.1, push: 24, pushS: 0.8, toMph: 88,
  /** None stands so far before a corner that turns more than this (m, rad): its push would throw the car into the houses there. */
  cornerM: 120, sharp: 0.5,
  /** Straight at it from so far before it (m), as wide as the gate is, there is no wall. */
  from: Object.freeze([100, 75, 50]),
  /** It rises in so long, and is gone in so long (s). */
  riseS: 0.7, goneS: 0.45,
  /** Looked for this often (s); off the road ahead for so long it goes (s); so far behind the car it goes at once (m). */
  lookS: 0.25, offS: 1, behindM: 14,
});
/** What it needs of the street (street-events/places.mjs spot): room to see it, and no corner near its feet. (At a crossing the line of a wide
 *  street goes over to its middle and back again: a gate there would stand on the median.) */
const NEEDS = Object.freeze({ width: 7, clear: [28, 24], room: 26, tall: 4.6, wide: 5, long: 3 });

const way = (a, b) => Math.atan2(b.x - a.x, a.z - b.z), angle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
/** How much the street turns at `s` (rad), between the `m` metres before it and the `m` after. (Over that much way the swing of a wide
 *  street's line to the middle of a crossing and back is no corner.) */
export function bend(route, s, m = 60) {
  if (s < m || s + 10 + m > route.length) return 0;
  return angle(way(route.at(s + 10), route.at(s + 10 + m)) - way(route.at(s - m), route.at(s)));
}
/** A sharp corner comes within the push of a gate at `s`. */
export function cornerAfter(route, s) {
  for (let on = 0; on <= GATES.cornerM; on += 15) if (Math.abs(bend(route, s + on)) > GATES.sharp) return true;
  return false;
}

/** Whoever sees a gate steers straight at it. Where the street bends to and fro, the corner of a house can stand in that line (South Van Ness
 *  Ave at Howard St). `blocked(x, z, r)`: is there a wall within `r` m? */
export function wallBefore(route, s, blocked) {
  const lane = (at) => route.at(at, route.lane(at)), g = lane(s);
  for (const back of GATES.from) {
    if (back > s) continue;
    const a = lane(s - back);
    for (let m = 3; m < back; m += 3) if (blocked(a.x + ((g.x - a.x) * m) / back, a.z + ((g.z - a.z) * m) / back, GATES.half)) return true;
  }
  return false;
}

/** `places`: the road ahead (street-events/places.mjs); `ground(x, z)`: how high the street is; `blocked(x, z, r)`: a wall there. */
export function createGates({ places, ground, blocked = () => false }) {
  const list = [];
  let look = 0, last = null, made = 0, passed = 0;
  const stands = (g) => g.gone === null;

  function search(car) {
    const on = places.ahead(), here = list.filter(stands);
    let far = 0;
    for (const g of here) {
      const at = on?.route.nearest(g.x, g.z), ahead = at && at.dist < 9 ? at.s - on.s0 : null;
      g.off = ahead === null || ahead < -4 ? g.off + GATES.lookS : 0;
      if (g.off >= GATES.offS) { leave(g); continue; }
      far = Math.max(far, ahead ?? 0);
    }
    if (!on || list.filter(stands).length >= GATES.most) return;
    // (the faster he is, the further off: he has five seconds to see it)
    const p = places.spot(NEEDS, far ? far + GATES.everyM : Math.max(GATES.firstM, car.speed * 5), (q) => list.every((g) => Math.hypot(g.x - q.x, g.z - q.z) > 60) && !cornerAfter(on.route, q.s) && !wallBefore(on.route, q.s, blocked), false);
    if (p) list.push({ n: ++made, x: p.x + Math.cos(p.heading) * across(p), y: ground(p.x, p.z), z: p.z + Math.sin(p.heading) * across(p), heading: p.heading, up: 0, off: 0, gone: null, hit: false });
  }
  /** (a spot is on the street's line; its lane is where a thing fits between what stands along the curbs) */
  const across = (p) => p.lane ?? 0;
  function leave(g, hit = false) { g.gone = 0; g.hit = hit; }

  return {
    list,
    passed: () => passed,
    /** The next one: { x, z }, or null while there is none. */
    next: () => list.find(stands) ?? null,
    /** Each tick. The gate that the car has just driven through, or null. */
    step(dt, car) {
      let through = null;
      for (let i = list.length - 1; i >= 0; i--) {
        const g = list[i];
        g.up = Math.min(1, g.up + dt / GATES.riseS);
        if (!stands(g)) { if ((g.gone += dt / GATES.goneS) >= 1) list.splice(i, 1); continue; }
        const s = Math.sin(g.heading), c = Math.cos(g.heading), dx = car.x - g.x, dz = car.z - g.z, along = dx * s - dz * c;
        if (last) {
          const was = (last.x - g.x) * s - (last.z - g.z) * c;
          // (from either side; put elsewhere in between, he has not been through it)
          if (was * along <= 0 && Math.abs(along - was) < 12 && Math.abs(dx * c + dz * s) <= GATES.half) { passed++; leave(g, true); through = g; continue; }
        }
        if (along > GATES.behindM && Math.hypot(dx, dz) < 200) leave(g);
      }
      last = { x: car.x, z: car.z };
      if ((look -= dt) <= 0) { look = GATES.lookS; search(car); }
      return through;
    },
    /** All of them go (it is over). */
    clear() { for (const g of list) if (stands(g)) leave(g); },
  };
}
