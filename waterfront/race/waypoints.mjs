import { distanceText } from '../units.mjs';
// Race Dax: the course's waypoints (owner, 2026-11-29, item 12: "waypoints, like arrows in the sky
// or arrows at the turn"). Pure: no three.js, no DOM. Everything is placed from the course itself
// (the north route, course.mjs metres), so it follows the course.
//  - Turns: every bend of the course over WAYPOINTS.turn (26 degrees over 40 m, 20 over 60 m). A turn gets a row
//    of chevron boards at its outside, facing the approaching car and pointing the way; a board that
//    would stand in a building moves in toward the road; one a building hides from the approach rises
//    until it shows (an arrow in the sky).
//  - Gates: an arrow banner over the course every 150 to 250 m between turns (the next one is
//    brighter, passed ones go).
//  - The HUD: the next turn ("Left · 120 m") from at least WAYPOINTS.warnSeconds before it, and an
//    arrow back to the course when the car is off it.

export const WAYPOINTS = Object.freeze({
  /** A turn: the course turns at least this much (rad) over `window` metres; turns closer than `merge` are one. */
  turn: 0.45, window: 40, merge: 45, sharp: 1.05, net: 0.35,
  /** Chevron boards: a sharp turn's row, metres along the street it turns into from straight ahead; a bend's,
   * metres along the course from the apex; and how far past the kerb (m). */
  sharpRow: Object.freeze([-6, -0.5, 5, 10.5]), bendAt: Object.freeze([-16, -5.5, 5, 15.5]), out: 1.6,
  /** A board: width, height and its centre above the ground (m); a hidden one rises this far at most (m).
   * (5 m wide: about 37 px at 150 m on a 1,120 px wide view. Owner, 2026-11-30: "the arrows can be a
   * little higher to indicate that they're not going to block the road": the lower edge stands 2.8 m
   * up, well over a car's roof (1.5 m) and a van's (2.3 m). Owner, 2026-12-03: floating, no posts under it.) */
  board: Object.freeze({ w: 5, h: 3.2, y: 4.4, rise: 7 }),
  /** Seen from the approach lane at this eye height, from this far before the apex (m) at most. */
  eye: 1.3, sight: 150,
  /** Gates: this far apart (m), none within `clear` of a turn's apex, at this height (m). */
  gateEvery: 200, gateMin: 150, gateClear: 45, gate: Object.freeze({ w: 8, h: 2, y: 7.4 }), // (lower edge 6.4 m up)
  /** The turn warning shows this many seconds of travel before the apex, and from at least `warnMin` m. */
  warnSeconds: 4, warnMin: 150,
  // Aim for 13 m/s (29 mph) with 20 m left to steer. Reserve reaction time
  // and plan on 8 m/s², about half the race taxi's peak braking on dry asphalt.
  braking: Object.freeze({ entry: 13, turnIn: 20, reaction: .4, decel: 8 }),
  /** Off the course: the arrow shows past this distance from the route (m), and points at the course this far ahead (m). */
  offDist: 12, backAhead: 20,
  /** A board the camera comes nearer than near[1] m shrinks away, gone at near[0] m (it never fills the view). */
  near: Object.freeze([5, 11]),
});

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/** The turns of the course from `from` to `to`: [{ s (the apex), angle (rad, + right), side (+1 right, -1 left), sharp }]. */
export function courseCorners(route, from, to, W = WAYPOINTS) {
  const step = 2, h = W.window / 2, turnAt = (s) => wrap(route.at(s + h).heading - route.at(s - h).heading);
  const peaks = [];
  for (let s = from + h; s <= to - h; s += step) {
    const t = Math.abs(turnAt(s));
    if (t < W.turn) continue;
    // (a local peak of the turn over the window)
    if (t >= Math.abs(turnAt(s - step)) && t >= Math.abs(turnAt(s + step))) peaks.push({ s, t });
  }
  const out = [];
  for (const p of peaks) {
    const last = out.at(-1);
    if (last && p.s - last.s < W.merge) { if (p.t > last.t) Object.assign(last, { s: p.s, t: p.t }); last.to = p.s; continue; }
    out.push({ ...p, from: p.s, to: p.s });
  }
  // The turn's own angle: its largest turn over 60 m about the group (a jog that turns back within
  // 30 m, as the DataSF median jogs on Marina Blvd, is not a turn).
  const netAt = (s) => wrap(route.at(s + 30).heading - route.at(s - 30).heading);
  return out.map((g) => {
    let angle = netAt(g.s);
    for (let s = g.from - 10; s <= g.to + 10; s += step) if (Math.abs(netAt(s)) > Math.abs(angle)) angle = netAt(s);
    // A square junction has the same peak for the whole 40 m window. Its first
    // sample would put the arrows in the approach lane and dismiss the warning
    // before the cross street. Locate the halfway heading of the turn instead.
    const sharp = Math.abs(angle) >= W.sharp;
    let s = g.s;
    if (sharp) {
      let lo = s - h, hi = s + h;
      const entry = route.at(lo).heading, delta = turnAt(s);
      while (hi - lo > .25) {
        const mid = (lo + hi) / 2;
        if (wrap(route.at(mid).heading - entry) / delta < .5) lo = mid;
        else hi = mid;
      }
      s = (lo + hi) / 2;
    }
    return { s, angle, side: angle >= 0 ? 1 : -1, sharp };
  }).filter((c) => Math.abs(c.angle) >= W.net);
}

/**
 * The chevron boards of one turn: [{ x, z, y (centre above the ground), heading (the way the board's
 * face looks: back along the approach), side (+1: the arrow points right as the driver sees it), s, offset }].
 * ctx: { inside(x, z, r) (true inside a building or a wall), seen(ax, az, ay, bx, bz, by) (true when
 * nothing hides b from a), ground(x, z), prev (the metre the approach starts at: the turn before, or the start) }.
 */
export function cornerBoards(route, corner, ctx, W = WAYPOINTS) {
  const { inside = () => false, seen = () => true, ground = () => 0, prev = -Infinity } = ctx;
  const at = W.bendAt, out = [];
  const approach = route.at(corner.s - 30).heading;
  // (the approach lane points it is seen from: up to `sight` m before the apex, after the turn before)
  const from = Math.max(corner.s - W.sight, prev + 20, 0);
  const eyes = [corner.s - 40, (corner.s - 40 + from) / 2, from].filter((s, i, a) => s >= from - 1 && a.indexOf(s) === i).map((s) => {
    const p = route.at(s, route.lane(s));
    return { x: p.x, z: p.z, y: ground(p.x, p.z) + W.eye };
  });
  if (corner.sharp) {
    // A sharp turn: the row stands straight ahead of the approach, across the street it turns into, along
    // that street's far kerb (the arcade place: centred in the view all the way in).
    const pin = route.at(corner.s), exit = route.at(corner.s + 30).heading, half = route.street(corner.s + 15).width / 2;
    const dx = Math.sin(approach), dz = -Math.cos(approach), ox = Math.sin(exit), oz = -Math.cos(exit);
    // (straight ahead meets the far kerb at half / sin of the turn's angle; a 60 degree turn needs more reach)
    const across = Math.max(0.5, Math.abs(Math.sin(wrap(exit - approach))));
    for (const k of W.sharpRow) {
      let reach = (half + W.out) / across, p = null;
      const at2 = (r) => ({ x: pin.x + dx * r + ox * k, z: pin.z + dz * r + oz * k });
      const ex = Math.cos(approach) * W.board.w / 2, ez = Math.sin(approach) * W.board.w / 2;
      const blocked = (q) => inside(q.x, q.z, 0.6) || inside(q.x + ex, q.z + ez, 0.4) || inside(q.x - ex, q.z - ez, 0.4);
      p = at2(reach);
      // never in a building: back toward the junction, down to the far kerb
      while (blocked(p) && reach * across > half - 0.6) { reach -= 0.5; p = at2(reach); }
      if (blocked(p)) continue;
      const g = ground(p.x, p.z);
      let y = W.board.y;
      while (y < W.board.y + W.board.rise && !eyes.every((e) => seen(e.x, e.z, e.y, p.x, p.z, g + y))) y += 0.5;
      // (offset: across the street it turns into, on its far side: the outside of the turn)
      out.push({ x: p.x, z: p.z, y, ground: g, heading: wrap(approach + Math.PI), side: corner.side, s: corner.s, offset: -corner.side * reach * across, ahead: reach });
    }
    return out;
  }
  for (const a of at) {
    const s = corner.s + a, half = route.street(s).width / 2;
    // (the outside of the turn: away from the side it turns to)
    let off = -corner.side * (half + W.out);
    let p = route.at(s, off);
    // (the board's face looks back along the approach; its two ends lie across that, half its width out)
    const face = corner.sharp ? approach : p.heading, ex = Math.cos(face) * W.board.w / 2, ez = Math.sin(face) * W.board.w / 2;
    const blocked = (q) => inside(q.x, q.z, 0.6) || inside(q.x + ex, q.z + ez, 0.4) || inside(q.x - ex, q.z - ez, 0.4);
    // never in a building: in toward the road, down to its edge
    while (blocked(p) && Math.abs(off) > half - 0.6) { off += corner.side * 0.5; p = route.at(s, off); }
    if (blocked(p)) continue;
    const g = ground(p.x, p.z);
    // seen from the approach: a board a building hides rises until every eye sees it (an arrow in the sky)
    let y = W.board.y;
    while (y < W.board.y + W.board.rise && !eyes.every((e) => seen(e.x, e.z, e.y, p.x, p.z, g + y))) y += 0.5;
    out.push({ x: p.x, z: p.z, y, ground: g, heading: wrap((corner.sharp ? approach : p.heading) + Math.PI), side: corner.side, s, offset: off });
  }
  return out;
}

/** The gates over the course: every gateEvery m between from and to, none near a turn's apex: [{ s, x, z, heading }]. */
export function courseGates(route, from, to, corners, W = WAYPOINTS) {
  const out = [];
  let s = from + W.gateMin;
  while (s < to - 40) {
    const near = corners.find((c) => Math.abs(c.s - s) < W.gateClear);
    if (near) { s = near.s + W.gateClear; continue; }
    const p = route.at(s);
    out.push({ s, x: p.x, z: p.z, heading: p.heading });
    s += W.gateEvery;
  }
  return out;
}

/** The next turn ahead of route metre `s`: { corner, dist } or null. */
export function nextCorner(corners, s) {
  const c = corners.find((k) => k.s > s - 5);
  return c ? { corner: c, dist: Math.max(0, c.s - s) } : null;
}

/** The turn warning for a car at metre s doing `speed` m/s. Advisory only. */
export function turnWarning(corners, s, speed, W = WAYPOINTS, previous = null) {
  const n = nextCorner(corners, s);
  if (!n || n.dist > Math.max(W.warnMin, Math.abs(speed) * W.warnSeconds)) return null;
  const { corner, dist } = n;
  const word = corner.side > 0 ? 'Right' : 'Left';
  const { entry, turnIn, reaction, decel } = W.braking;
  // Braking immediately shortens the predicted stopping distance. Keep the cue
  // steady through that deceleration, until the car reaches entry speed.
  const continuing = previous?.brake && previous.corner === corner && dist <= previous.dist;
  const brakeAt = turnIn + reaction * speed + (speed * speed - entry * entry) / (2 * decel);
  const brake = corner.sharp && dist > 0 && (continuing ? speed > entry : speed > entry + 2 && dist <= brakeAt);
  const far = distanceText(Math.max(3, dist));
  const direction = corner.sharp && Math.abs(corner.angle) > 2 ? 'Hard ' + word.toLowerCase() : word;
  return { text: direction + ' · ' + far, distance: far, brake, corner, side: corner.side, angle: corner.angle, dist };
}

/**
 * The way back to the course for a car off it: { bearing (rad, the car's own frame: 0 ahead, + right),
 * dist } or null while the car is on the course. `best`: the race's counted metre.
 */
export function backToCourse(route, car, best, W = WAYPOINTS) {
  const near = route.nearest(car.x, car.z);
  if (near.dist <= W.offDist) return null;
  const p = route.at(Math.max(best, near.s) + W.backAhead);
  return { bearing: wrap(Math.atan2(p.x - car.x, -(p.z - car.z)) - car.heading), dist: near.dist };
}
