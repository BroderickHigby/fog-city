// The road ahead of the player, and where on it a street event can stand (waterfront/street-events). Pure: the city comes
// in as functions (the directed streets of traffic.mjs, the ground, what hides one point from another).
//
//   const places = createPlaces({ streets, wayAt, ground, hides, markers, standing, rails, cars });
//   places.look(car)               once a frame, before anything below: the player's place (the road is worked out when asked for)
//   places.ahead()                 the street straight on from the player, as a route: { route, s0 (their place on it), joints } or null
//   places.spot(needs, lead, free) a spot on it from `lead` metres on, or null: what the director asks for (director.mjs place)
//   places.sideStreet(from, to)    a side street that the player cannot see into: for whatever comes out of it
//   places.sees(a, b, tall)        does an eye 2.6 m over a see the top of a thing `tall` metres high at b?
//
// A spot is a place in the road: { x, z, heading, s, route, s0, width (curb to curb, m), slope (uphill +), street, oneway, lane }.
// `lane` is where the thing's middle fits between what stands there now (m right of the street's line): the player's own lane, or
// moved over toward the middle of the street, away from the parked cars. route.lane(s) of the spot's route says the same there.
import { makeRoute } from '../route.mjs';
import { RULES } from './director.mjs';

export const PLACES = Object.freeze({
  straight: 0.52, // the street goes "straight on" up to this turn (rad, 30 degrees)
  same: 1.2, // and where nothing does, round a bend of its own up to this (rad: South Van Ness Ave turns 45 degrees at Howard St)
  bend: 25, // it is looked at so far before and after a crossing too, where a wide street does not bend (m)
  ahead: 620, // how far on the road is worked out (m)
  step: 7, // a look every so many metres (between two corners of a short block there may be only 20 m of room)
  onStreet: 14, // further than this from a street's line, the player is on none (m)
  tall: 9, // events carry something about 30 ft tall: a balloon, a flag, a column of coins
  eye: 2.6, // the chase camera, over the road
  up: 45, // how far up a side street something waits (m)
  wide: 2.4, long: 5, // what a thing takes of the road when it does not say (m)
  over: 2.1, shift: 0.35, // it may stand so far over from the lane's middle, looked for in steps of this (m): the car still meets it
  air: 0.15, person: 2.5, // room to what stands beside it, and to a person (m)
  behind: 9, // behind a car of the traffic that goes the player's way: so far (m, from its middle)
});
const angle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const bearingOf = ([ax, az], [bx, bz]) => Math.atan2(bx - ax, -(bz - az));
/** The bearing of a line some way before its end (`back`) or past its beginning: beyond the bend in which the two sides of a wide street
 *  come together at a crossing. (Geary Blvd bends 30 to 45 degrees there and back again at each corner.) */
function bearingOff(points, back) {
  const n = points.length;
  let l = 0, i = 1;
  for (; i < n - 1; i++) { const a = back ? points[n - i] : points[i - 1], b = back ? points[n - i - 1] : points[i]; if ((l += Math.hypot(b[0] - a[0], b[1] - a[1])) >= PLACES.bend) break; }
  return back ? bearingOf(points[n - i - 1], points[n - i]) : bearingOf(points[i - 1], points[i]);
}
const lengthOf = (points) => { let l = 0; for (let i = 1; i < points.length; i++) l += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]); return l; };
const partOf = ({ edge, points }) => ({ id: edge.id, name: edge.name, width: edge.widthM, lanes: edge.lanes, oneway: edge.oneway, points });
/** The last `metres` of a line. */
function tail(points, metres) {
  const out = [points.at(-1)];
  let left = metres;
  for (let i = points.length - 1; i > 0; i--) {
    const [bx, bz] = points[i], [ax, az] = points[i - 1], l = Math.hypot(bx - ax, bz - az);
    if (l >= left) { const k = left / l; out.unshift([bx + (ax - bx) * k, bz + (az - bz) * k]); return out; }
    left -= l; out.unshift(points[i - 1]);
  }
  return out;
}

/** The same road with its lane moved over to `lane` where the thing stands, and back to its own within 30 m before and after. */
const laneOver = (route, from, to, lane) => ({ ...route, lane(s) { const own = route.lane(s); return own + (lane - own) * Math.max(0, 1 - Math.max(0, from - s, s - to) / 30); } });

/**
 * `standing(point)`: what stands in the street within 11 m of a point now, parked cars above all, as circles { x, z, r, person };
 * `rails(x, z)`: does a cable car run there? `cars()`: the traffic's cars.
 */
export function createPlaces({ streets, wayAt, ground, hides, markers = () => [], standing = () => [], rails = () => false, cars = () => [] }) {
  const { exits, into } = streets;
  let car = null, road; // (undefined: not looked up yet in this frame)

  /** How many streets meet at a node. */
  function meeting(node) {
    const ids = new Set();
    for (const e of exits.get(node) ?? []) ids.add(e.edge.id);
    for (const e of into.get(node) ?? []) ids.add(e.edge.id);
    return ids.size;
  }
  function straightOn(way, used) {
    const bearing = bearingOf(way.points.at(-2), way.points.at(-1)), before = bearingOff(way.points, true);
    let next = null, least = PLACES.same + 0.1;
    for (const exit of exits.get(way.to) ?? []) {
      if (used.has(exit.edge.id)) continue;
      const turn = Math.min(Math.abs(angle(bearingOf(exit.points[0], exit.points[1]) - bearing)), Math.abs(angle(bearingOff(exit.points, false) - before))) + (exit.edge.name === way.edge.name ? 0 : 0.1);
      if (turn < least && (turn < PLACES.straight || (way.edge.name && exit.edge.name === way.edge.name))) { least = turn; next = exit; }
    }
    return next;
  }
  function ahead() {
    if (road !== undefined) return road;
    let way = car && wayAt(car.x, car.z, car.heading, PLACES.onStreet);
    if (!way) return (road = null);
    const ways = [], used = new Set(), joints = [];
    let s = 0, s0 = null;
    while (way && ways.length < 24) {
      ways.push(way); used.add(way.edge.id);
      s += lengthOf(way.points);
      if (s0 === null) s0 = makeRoute({ edges: [partOf(way)], districts: [] }).nearest(car.x, car.z).s;
      joints.push({ s, node: way.to, ways: meeting(way.to), at: ways.length });
      if (s - s0 > PLACES.ahead) break;
      way = straightOn(way, used);
    }
    const route = makeRoute({ edges: ways.map(partOf), districts: [] });
    return (road = { route, s0, joints, ways, used });
  }

  function sees(a, b, tall = PLACES.tall) {
    const d = Math.hypot(b.x - a.x, b.z - a.z), from = ground(a.x, a.z) + PLACES.eye, to = ground(b.x, b.z) + tall;
    for (let s = 8; s < d - 4; s += 8) {
      const k = s / d;
      if (ground(a.x + (b.x - a.x) * k, a.z + (b.z - a.z) * k) > from + (to - from) * k) return false;
    }
    return !hides(a.x, a.z, b.x, b.z);
  }
  const slopeAt = (route, s) => { const a = route.at(s - 10), b = route.at(s + 10); return (ground(b.x, b.z) - ground(a.x, a.z)) / 20; };

  /**
   * How far on (route metres) the first car of the traffic is that goes the player's way in the lane where a thing `wide` m wide would
   * stand. The traffic stops short of what goes on in the road (traffic.mjs scene), so a car between the player and the thing would stand
   * there, and the player behind it. In 4 of 9 meetings it did.
   */
  function firstCar(route, s0, wide) {
    let first = Infinity;
    for (const v of cars()) {
      if (v.gone || v.taken || v.lent || Math.abs(v.state.x - car.x) > 480 || Math.abs(v.state.z - car.z) > 480) continue;
      const on = route.nearest(v.state.x, v.state.z);
      if (on.dist > 9 || on.s < s0 + 1 || on.s >= first || Math.cos(v.state.heading - route.at(on.s).heading) < 0.3) continue;
      if (Math.abs(on.d - route.lane(on.s)) < wide / 2 + 1.2) first = on.s;
    }
    return first;
  }

  /** Where a thing `wide` m wide, from s to s + long, fits between what stands there: its middle, m right of the line, or null. */
  function fits(route, s, wide, long) {
    const p = route.at(s), sin = Math.sin(p.heading), cos = Math.cos(p.heading), there = [];
    for (let a = Math.min(8, long / 2); ; a += 16) {
      for (const o of standing(route.at(s + a))) {
        const dx = o.x - p.x, dz = o.z - p.z, r = o.r + (o.person ? PLACES.person : PLACES.air), along = dx * sin - dz * cos;
        if (along > -r - 1 && along < long + r) there.push({ across: dx * cos + dz * sin, reach: r + wide / 2 });
      }
      if (a + 8 >= long) break;
    }
    const lane = route.lane(s), way = lane > 0 ? -1 : 1;
    for (let d = 0; d <= PLACES.over; d += PLACES.shift) if (!there.some((o) => Math.abs(o.across - lane - way * d) < o.reach)) return lane + way * d;
    return null;
  }

  /**
   * needs: { width (at least, m curb to curb), slopeLeast, slopeMost (steepness), down (true: only downhill), clear [before, after]
   * (no street corner so near, m), room (m of the same street after it), tall (m), wide, long (the road it takes, m; wide 0: it finds
   * its own place across the street, and `lane` is the player's own) }
   */
  function spot(needs, lead, free = () => true, traffic = true) {
    const on = ahead();
    if (!on) return null;
    const { route, s0, joints } = on, { width = 0, slopeLeast = 0, slopeMost = 1, down = false, clear = null, room = 0, tall = PLACES.tall, wide = PLACES.wide, long = PLACES.long } = needs ?? {};
    const near = markers(), first = traffic ? firstCar(route, s0, wide) - PLACES.behind - long : Infinity;
    for (let s = s0 + lead; s <= s0 + lead + RULES.windowM; s += PLACES.step) {
      if (s + room > route.length - 6 || s > first) return null;
      const street = route.street(s);
      if (street.width < width) continue;
      const slope = slopeAt(route, s);
      if (Math.abs(slope) < slopeLeast || Math.abs(slope) > slopeMost || (down && slope > -slopeLeast)) continue;
      if (clear && joints.some((j) => j.ways > 2 && j.s > s - clear[0] && j.s < s + clear[1])) continue;
      const p = route.at(s), q = { x: p.x, z: p.z, s };
      if (!free(q) || near.some((m) => Math.hypot(m.x - q.x, m.z - q.z) < RULES.keepOffM)) continue;
      // (nearer than this it would appear before the player's eyes; and it is in sight in time)
      if (Math.hypot(q.x - car.x, q.z - car.z) < RULES.popM && sees(car, q, tall)) continue;
      if (!sees(route.at(Math.max(s0, s - RULES.seeS * Math.max(8, car.speed))), q, tall)) continue;
      if (rails(q.x, q.z)) continue; // (a cable car would run through it)
      const lane = wide ? fits(route, s, wide, long) : route.lane(s);
      if (lane === null) continue;
      return { ...q, heading: p.heading, s, route: lane === route.lane(s) ? route : laneOver(route, s, s + long, lane), s0, width: street.width, slope, street: street.name, oneway: Boolean(street.oneway), lane };
    }
    return null;
  }

  /**
   * A way out of a side street that the player cannot see into, `from` to `to` metres ahead, onto the player's own street and on
   * along it: { route (begins in the side street), s (its corner on that route), corner (that corner on the player's street, m ahead) }.
   */
  function sideStreet(from = 70, to = 230) {
    const on = ahead();
    if (!on) return null;
    for (const j of on.joints) {
      const off = j.s - on.s0;
      if (j.ways < 3 || off < from || off > to || j.at >= on.ways.length) continue;
      for (const way of into.get(j.node) ?? []) {
        if (on.used.has(way.edge.id) || lengthOf(way.points) < PLACES.up + 10) continue;
        const points = tail(way.points, PLACES.up), start = { x: points[0][0], z: points[0][1] };
        if (sees(car, start, 3)) continue;
        const route = makeRoute({ edges: [{ ...partOf(way), points }, ...on.ways.slice(j.at).map(partOf)], districts: [] });
        if (route.length < 260) continue;
        return { route, s: PLACES.up, corner: off };
      }
    }
    return null;
  }

  return {
    look(now) { car = now; road = undefined; },
    ahead, spot, sideStreet, sees, slopeAt,
  };
}
