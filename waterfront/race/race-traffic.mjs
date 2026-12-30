// Race Dax M4 (rest), race plan 2.6: street traffic back on the course in a race. Until now every
// traffic car within 30 m of the route left the street for the race (a closed course). Now:
//  - the street's cars stay, thinned by half (a fixed half, by the car's id, so a replay is the same);
//  - none in the one-lane pinch before Beach St (north course metres 1,950 to 2,300): one slow car
//    there must not decide a $1,000 race;
//  - none on a course's own keep-clear blocks (`keepClear` in courses.mjs, route metres): the wharf course's
//    Hyde St block, where the street's cars queue by the cable car turn and a stopped car's respawn lands
//    behind the same queue (playthrough races F3, 2026-12-15);
//  - none on the grid and the first 150 m after the line, so the start is clean;
//  - traffic gives way to every racing car as it does to the player (traffic.mjs update `others`),
//    and the rivals go round it (rival-driver.mjs: the path checks the street's cars).
//  - a rival sees the street's cars far enough ahead to go round them at race speed: the street's own
//    obstacles reach only 12 m round a point, under 0.3 s at 43 m/s (race-story chase probe: Dax ran into the
//    back of a traffic car on Mason St); trafficAhead() gives the cars from 13 m out to `see` m.
// Pure: no three.js, no DOM.
import { vehicleCircles, vehicleBody } from '../street-vehicles.mjs';
import { ACTIVE_RANGE } from '../traffic.mjs';

export const RACE_TRAFFIC = Object.freeze({
  /** A traffic car this near the course's centre line (m) counts as on it. */
  near: 30,
  /** Kept clear: the start (from `gridBack` m before the line to `clearAfter` m after it) and the pinch (north course). */
  gridBack: 60, clearAfter: 150, pinch: Object.freeze([1950, 2300]),
  /** One car in `thin` stays. */
  thin: 2,
  /** A rival sees the street's cars out to this far (m); nearer than `inside` the street's own obstacles have them. */
  see: 95, inside: 13,
});

const hash = (s) => { let h = 2166136261; for (const ch of String(s)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return h >>> 0; };

/**
 * Does this traffic car leave the street for the race? `v`: the traffic car ({ id }); `near`: the
 * course route's nearest point to it ({ s, dist }); course: { start, finish, north, clear, keep }
 * (`keep`: the course's keep-clear blocks, [from, to] route metres).
 */
export function leavesForRace(v, near, course) {
  const R = RACE_TRAFFIC;
  if (near.dist > R.near || near.s > course.finish + 60) return false;
  // (the opening race, a new player's first: a closed street, every car on it leaves, first-race polish 2026-12-03)
  if (course.clear) return true;
  if (near.s >= course.start - R.gridBack && near.s <= course.start + R.clearAfter) return true;
  if (course.north && near.s >= R.pinch[0] && near.s <= R.pinch[1]) return true;
  if (course.keep?.some(([from, to]) => near.s >= from && near.s <= to)) return true;
  return hash(v.id) % R.thin !== 0;
}

/** Can a point be as near as RACE_TRAFFIC.near to `path` ({ xs, zs })? By the box round it: `false` is sure. Without a path it can. */
function besideBox(path) {
  if (!path?.xs?.length) return () => true;
  const near = RACE_TRAFFIC.near;
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let i = 0; i < path.xs.length; i++) {
    x0 = Math.min(x0, path.xs[i]); x1 = Math.max(x1, path.xs[i]);
    z0 = Math.min(z0, path.zs[i]); z1 = Math.max(z1, path.zs[i]);
  }
  return (x, z) => x >= x0 - near && x <= x1 + near && z >= z0 - near && z <= z1 + near;
}

/**
 * Take the street's cars off the course round `car`: each goes 100 km off the map, and `hidden` (Map: car, its state) keeps
 * where it was. Before the race (`all`) at once: the player is on the way to the grid, and a closed course (`opening`)
 * is closed to every car that would come later (traffic.mjs close). In the race only cars the player can not see go
 * (owner, 2026-12-24: "the cars just disappear"): they join the course further off than they are drawn, and leave it there.
 */
export function clearCourse(traffic, hidden, car, course, { route = course.route, finish = course.finish, all = false } = {}) {
  const clear = Boolean(course.opening), rule = { start: course.start, finish, north: course.north, clear, keep: course.keepClear };
  for (const v of traffic?.vehicles ?? []) {
    if (v.taken || hidden.has(v)) continue;
    const c = v.state;
    if (Math.hypot(c.x - car.x, c.z - car.z) > (all ? 320 : ACTIVE_RANGE) || (!all && traffic.seenAt?.(c))) continue;
    if (!leavesForRace(v, route.nearest(c.x, c.z), rule)) continue;
    hidden.set(v, c);
    v.state = { ...c, x: c.x + 1e5, z: c.z + 1e5, speed: 0, lateral: 0, yawRate: 0 };
    v.active = false;
  }
  if (!all) return;
  if (clear) {
    // (asked of every road point of the city, in the moment of the press: nearly all of them are outside the box round the course)
    const canBeNear = besideBox(route.path);
    traffic?.close?.((x, z) => canBeNear(x, z) && leavesForRace({}, route.nearest(x, z), rule));
  } else traffic?.open?.();
}

/**
 * Traffic gives way to the race's cars: wraps traffic.update so it passes `racers()` (car states:
 * { x, z }) as the cars it yields to besides the player (traffic.mjs update's `others`).
 */
export function yieldToRacers(traffic, racers) {
  if (!traffic?.update || traffic.update.racers) return;
  const update = traffic.update;
  // (any later argument of traffic.update goes through untouched)
  const wrapped = (contacts, player, tick, people, _others, ...rest) => update(contacts, player, tick, people, racers(), ...rest);
  wrapped.racers = true;
  traffic.update = wrapped;
}

/**
 * The street's cars a rival at `point` sees beyond the street's own 12 m reach: contact circles (each
 * carrying its body) of every moving traffic car between RACE_TRAFFIC.inside and RACE_TRAFFIC.see m away.
 */
export function trafficAhead(vehicles, point) {
  const R = RACE_TRAFFIC, out = [];
  for (const v of vehicles ?? []) {
    if (v.taken || !v.state) continue;
    const d = Math.hypot(v.state.x - point.x, v.state.z - point.z);
    if (d < R.inside || d > R.see) continue;
    const body = vehicleBody(v);
    for (const c of vehicleCircles(v)) out.push({ ...c, body, far: true });
  }
  return out;
}

/**
 * The opening race's street, kept clear of kerb-parked cars (street-life keepOut zones): circles along
 * the course from `back` m before the line to `after` m past the finish, each reaching `margin` m past the
 * street's kerb, `step` m apart. A new player's first race meets no parked car in a junction or a lane.
 * `margin` is a parked car's half length (2.4 m) and a little more: a car on a side street's kerb stands nose
 * to the course, and with a 1.5 m margin and 6 m steps the browser test found four of them at 450 m with a
 * bumper in the lane. With 3 m and 4 m steps no kerb car whose body could reach the road is left
 * (sticky/first-race.spec-node.mjs checks the real city's plan).
 */
export const COURSE_KEEP_OUT = Object.freeze({ back: 70, after: 120, step: 4, margin: 3, min: 7 });

/** Is a point in the roadway of the course, from the grid to the run-out? (public-art: a sculpture on it is away for the race) */
export function onCourse(course, x, z) {
  const n = course.route.nearest(x, z);
  return n.s > course.start - 60 && n.s < course.finish + (course.runOut ?? 180) && n.dist < (course.route.street?.(n.s)?.width ?? 10) / 2 + 1;
}

export function courseKeepOut(course, K = COURSE_KEEP_OUT) {
  const zones = [], route = course.route, to = Math.min(route.length ?? course.finish + K.after, course.finish + K.after);
  for (let s = Math.max(0, course.start - K.back); s <= to; s += K.step) {
    const p = route.at(s, 0), w = route.street?.(s)?.width ?? 2 * K.min;
    zones.push({ x: p.x, z: p.z, r: Math.max(K.min, w / 2 + K.margin) });
  }
  return zones;
}
/** The same on the stretches a course keeps free of standing cars (courses.mjs `clear`: metres past the line, [from, to]). */
export const clearKeepOut = (course, { step = 8, margin = 1 } = {}) => (course.clear ?? []).flatMap(([from, to]) => {
  const zones = [];
  for (let s = course.start + from; s <= course.start + to; s += step) {
    const p = course.route.at(s, 0);
    zones.push({ x: p.x, z: p.z, r: course.route.street(s).width / 2 + margin });
  }
  return zones;
});
/**
 * The parked cars a race takes off its street. The opening race and a big field: every one on the course. (24 cars came
 * off a grid as wide as the street and met two rows of parked cars 40 m on: they stood there in a heap, and behind each
 * wreck again. Simulated from 3 to 20 s after green on the ten courses with parked cars, the field's cars stood 16 to 45
 * car-seconds between the rows, 0 to 20 without them.) A field of eight or fewer: those round its grid and on the
 * stretches the course names.
 */
export const raceKeepOut = (course, slots, big = false) => (course.opening || big ? courseKeepOut(course) : [...gridKeepOut(course, slots), ...clearKeepOut(course)]);
/** The same round a grid (field.mjs gridSlots): its rows, and the metres in front of them where the field pulls away. */
export function gridKeepOut(course, slots, { ahead = 40, step = 8, margin = 2.5 } = {}) {
  const at = slots.map((p) => p.s), zones = [];
  for (let s = Math.max(0, Math.min(...at) - step); s <= Math.max(...at) + ahead; s += step) {
    const p = course.route.at(s, 0);
    zones.push({ x: p.x, z: p.z, r: course.route.street(s).width / 2 + margin });
  }
  return zones;
}
