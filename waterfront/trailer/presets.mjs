// Trailer shots (owner's storyboard, 2026-11-30): the presets, their camera rigs and the taxi's
// driver. Pure: no DOM, no three.js, no clock. index.js runs them in the game (?trailer=<id>).
//
//   ?perf&trailer=powell-crest[&angle=front|corner|drone]   the taxi over the crest at Powell and California
//   ?perf&trailer=sutro-fog[&angle=east|orbit|skim|rise]    Sutro Tower over the fog bank, from a drone (rise: S05 v2)
//   ?perf&tune=race&trailer=dax-wreck[&angle=chase|bonnet|side|front]   S28: Dax clips the kerb and rolls; the taxi
//                                                            threads past and pulls ahead (dax-roll is the old name)
//   ?perf&tune=race&trailer=drift-palace[&angle=palace|chase|low|lowFinal|wide|side|drone]  S14: a drift round Beach St onto Baker St
//   ?perf&tune=race&trailer=drift-coit[&angle=square|chase]    S11: a drift off Filbert St onto Stockton St, Coit behind
//   ?perf&tune=race&trailer=drift-lombard[&angle=low|chase]   S12: up Leavenworth St, a drift onto Lombard St at the
//                                                            crooked block's foot, Coit Tower down the hill (drift-takes-2)
//   ?perf&tune=race&trailer=drift-ferry[&angle=low|crane|chase]    S10: down the Embarcadero past the clock tower, a drift
//                                                            onto Don Chee Way (drift-takes-2)
//   ?perf&tune=race&trailer=drift-cityhall[&angle=low|crane|chase] S17: down Polk St past the dome, a drift onto Grove St
//   ?perf&tune=race&trailer=race-start-ferry[&angle=push|low]  S02b: the field on a grid before the clock tower, the start
//                                                            lights, Go and the launch with smoke (drift-takes-2)
//   ?perf&tune=race&trailer=taxi-wins[&angle=line|nos|wide|line24][&card=1]  S36: the last stretch to the Marina line, three abreast,
//                                                            the taxi's NOS, it wins by more than a car length, a drift onto
//                                                            Baker St; &card=1 shows the race's banner and result card (finish.mjs)
// Every preset preloads the city round its whole shot before the first frame (index.js, preloadPoints below).
//
// Frame: metres, origin at the Ferry Building clock tower, +x east, +y up, +z south. Headings are
// compass bearings (radians clockwise from north): forward (sin h, -cos h), right (cos h, sin h).

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const lerp = (a, b, t) => a + (b - a) * t;
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const smooth = (t) => { const k = clamp(t, 0, 1); return k * k * (3 - 2 * k); };

/** Forward and right unit vectors of a compass heading. */
export const frameOf = (h) => ({ fx: Math.sin(h), fz: -Math.cos(h), rx: Math.cos(h), rz: Math.sin(h) });

/** A polyline [[x, z], ...] moved `offset` m to the right of its direction of travel. */
export function shiftPolyline(points, offset) {
  return points.map((p, i) => {
    const a = points[Math.max(0, i - 1)], b = points[Math.min(points.length - 1, i + 1)];
    const dx = b[0] - a[0], dz = b[1] - a[1], n = Math.hypot(dx, dz) || 1;
    // right of travel: (-dz, dx) / n in this frame (heading h: forward (sin h, -cos h), right (cos h, sin h))
    return [p[0] - dz / n * offset, p[1] + dx / n * offset];
  });
}

/** The point `ahead` m on along a polyline from the nearest point to (x, z): { x, z, heading, s, along, across }. */
export function pathAhead(points, x, z, ahead = 0) {
  let best = { d: Infinity, i: 0, u: 0 };
  for (let i = 0; i < points.length - 1; i++) {
    const [ax, az] = points[i], [bx, bz] = points[i + 1];
    const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1;
    const u = clamp(((x - ax) * dx + (z - az) * dz) / L2, 0, 1);
    const d = Math.hypot(ax + dx * u - x, az + dz * u - z);
    if (d < best.d) best = { d, i, u };
  }
  let s = 0;
  for (let i = 0; i < best.i; i++) s += Math.hypot(points[i + 1][0] - points[i][0], points[i + 1][1] - points[i][1]);
  const segLen = (i) => Math.hypot(points[i + 1][0] - points[i][0], points[i + 1][1] - points[i][1]);
  s += segLen(best.i) * best.u;
  const along = s;
  let want = s + ahead, i = 0, acc = 0;
  while (i < points.length - 2 && acc + segLen(i) < want) { acc += segLen(i); i++; }
  const u = clamp((want - acc) / (segLen(i) || 1), 0, 1.5);
  const [ax, az] = points[i], [bx, bz] = points[i + 1];
  const px = ax + (bx - ax) * u, pz = az + (bz - az) * u;
  const heading = Math.atan2(bx - ax, -(bz - az));
  const f = frameOf(heading);
  // (across: + to the right of the path where (x, z) stands)
  const across = (x - (points[best.i][0] + (points[best.i + 1][0] - points[best.i][0]) * best.u)) * f.rx
    + (z - (points[best.i][1] + (points[best.i + 1][1] - points[best.i][1]) * best.u)) * f.rz;
  return { x: px, z: pz, heading, along, across };
}

/**
 * The taxi's driver for a shot: pure pursuit on the path and a speed hold. car: { x, z, heading,
 * speed, lateral, yawRate }; want: m/s. Returns { throttle, steer, brake, actions: 0 } (the game's car input).
 */
export function followPath(car, points, want) {
  const v = Math.hypot(car.speed ?? 0, car.lateral ?? 0);
  const look = clamp(7 + .45 * v, 7, 22);
  const p = pathAhead(points, car.x, car.z, look);
  const f = frameOf(car.heading);
  const vx = f.fx * (car.speed ?? 0) + f.rx * (car.lateral ?? 0), vz = f.fz * (car.speed ?? 0) + f.rz * (car.lateral ?? 0);
  const chi = v > 1 ? Math.atan2(vx, -vz) : car.heading;
  const error = wrap(Math.atan2(p.x - car.x, -(p.z - car.z)) - chi);
  const steer = clamp(error * (1.5 + .06 * v) - (car.yawRate ?? 0) * .18, -1, 1);
  const over = v - want;
  return { throttle: over > 0 ? 0 : clamp(-over * .5 + .15, 0, 1), steer, brake: over > 1.5 ? clamp((over - 1.5) * .25, 0, .8) : 0, actions: 0 };
}

/** A gamepad's axes and buttons that give a car input through main.js manualInput (its 0.1 dead zone, RT gas, LT reverse, RB brake). */
export function padFor(input) {
  const s = clamp(input.steer ?? 0, -1, 1);
  const axis = s === 0 ? 0 : Math.sign(s) * (.1 + .9 * Math.abs(s));
  const gas = clamp(input.throttle ?? 0, -1, 1);
  return { axes: [axis, 0, 0, 0], buttons: { 5: clamp(input.brake ?? 0, 0, 1), 6: Math.max(0, -gas), 7: Math.max(0, gas) } };
}

// ------------------------------------------------------------------- the camera rigs
/**
 * The camera of a rig at shot time t (s). ctx: { t, car ({ x, y, z, heading }), dax (same, or null) }.
 * Rigs:
 *  - { kind: 'fixed', eye, target, fov, fromGround? (eye and target heights over the ground under the eye) }
 *  - { kind: 'keys', keys: [{ t, eye, target, fov }] } (smooth steps between keys)
 *  - { kind: 'follow', subject ('car' | 'dax'), ahead, side, up, lookAhead, lookUp, lookSide, fov, from?, to? }:
 *    in the subject's frame; `ahead`, `side` and `up` may be [from, to] over the shot's `duration`; with
 *    `groundUp` and ctx.ground(x, z) the eye stays `up` over the ground under it too.
 *  - { kind: 'orbit', centre, radius, height, from, to (deg, compass bearing of the eye from the centre), target, fov }
 *  - { kind: 'watch', eye, up?, subject, lookUp, fov, lead, toward?, k? }: a fixed eye that pans with the subject (with
 *    `toward`, a fixed point: it looks k of the way from the subject to that point; takes-4).
 *  - { kind: 'road', eye: [a, c, up], target: [a, c, up], fov }: fixed on the race route (route metres; ctx.road).
 *  - { kind: 'dolly', keys: [{ t, eye: [x, up, z] }], subject, lookAhead, lookUp, fov, end?: { from, to, target } }: the eye
 *    runs a smooth curve through its keys (`up` over ctx.ground, or y when there is none) and rests on the last; it looks at
 *    the subject (as 'follow', along ctx.pathHeading) and, from end.from to end.to s, turns to the fixed end.target.
 *  - { kind: 'spline', keys: [{ t, eye: [x, y, z], target: [x, y, z], fov }], v0?: [vx, vy, vz] }: eye, target and fov on one smooth
 *    curve through the keys (absolute y); `v0`, the eye's speed at the first key (m/s), continues another take's move
 *    (drift-takes-2: S02b's push carries on from the end of S02 air v2); it eases into the last key and rests there.
 * Returns { eye: [x, y, z], target: [x, y, z], fov }.
 */
export function cameraPose(rig, ctx, duration = 6) {
  // (`span`: the move runs over this many seconds, not the whole shot: a longer take holds the end of the move)
  const t = ctx.t ?? 0, k = clamp(t / (rig.span ?? duration), 0, 1);
  const val = (v) => (Array.isArray(v) ? lerp(v[0], v[1], smooth(k)) : v ?? 0);
  switch (rig.kind) {
    case 'fixed': {
      // (with `fromGround` and ctx.ground: eye[1] and target[1] are heights over the ground under the eye; drift-takes-1)
      const g = rig.fromGround && ctx.ground ? ctx.ground(rig.eye[0], rig.eye[2]) : 0;
      return { eye: [rig.eye[0], rig.eye[1] + g, rig.eye[2]], target: [rig.target[0], rig.target[1] + g, rig.target[2]], fov: rig.fov ?? 50 };
    }
    case 'keys': {
      const keys = rig.keys;
      let i = 0;
      while (i < keys.length - 2 && t > keys[i + 1].t) i++;
      const a = keys[i], b = keys[Math.min(i + 1, keys.length - 1)];
      const u = b === a ? 0 : smooth((t - a.t) / Math.max(1e-6, b.t - a.t));
      const mix = (p, q) => p.map((x, j) => lerp(x, q[j], u));
      return { eye: mix(a.eye, b.eye), target: mix(a.target, b.target), fov: lerp(a.fov ?? 50, b.fov ?? a.fov ?? 50, u) };
    }
    case 'follow': {
      // (subject 'pack': the rivals' middle, taxi-wins: the camera rides with them and the taxi pulls away in the frame)
      const c = rig.subject === 'dax' ? ctx.dax ?? ctx.car : rig.subject === 'pack' ? ctx.pack ?? ctx.car : ctx.car;
      // (heading 'path': the road's own way at the car, so a sliding car swings in the frame, not the camera)
      const h = rig.heading === 'fixed' ? (ctx.fixedHeading ?? c.heading) : rig.heading === 'path' ? (ctx.pathHeading ?? c.heading) : c.heading;
      const f = frameOf(h);
      const ahead = val(rig.ahead), side = val(rig.side), up = val(rig.up);
      const la = val(rig.lookAhead), lu = val(rig.lookUp ?? 1), ls = val(rig.lookSide);
      const ex = c.x + f.fx * ahead + f.rx * side, ez = c.z + f.fz * ahead + f.rz * side;
      // (on a hill the ground under the eye is not the car's: the eye keeps `up` over the higher of the two)
      const floor = rig.groundUp && ctx.ground ? ctx.ground(ex, ez) + up : -Infinity;
      return { eye: [ex, Math.max(c.y + up, floor), ez],
        target: [c.x + f.fx * la + f.rx * ls, c.y + lu, c.z + f.fz * la + f.rz * ls], fov: val(rig.fov ?? 50) };
    }
    case 'orbit': {
      const b = lerp(rig.from, rig.to, smooth(k)) * Math.PI / 180;
      return { eye: [rig.centre[0] + Math.sin(b) * rig.radius, val(rig.height), rig.centre[2] - Math.cos(b) * rig.radius], target: [...rig.target], fov: val(rig.fov ?? 40) };
    }
    case 'road': {
      // (in route metres: { eye: [a, c, up], target: [a, c, up] }, ctx.road(a, c) gives { x, y, z } on the road)
      const e = ctx.road(val(rig.eye[0]), val(rig.eye[1])), g = ctx.road(val(rig.target[0]), val(rig.target[1]));
      const pose = { eye: [e.x, e.y + val(rig.eye[2]), e.z], target: [g.x, g.y + val(rig.target[2]), g.z], fov: val(rig.fov ?? 40) };
      // (`aimDax`: the lens follows Dax's car by this share (stunt layer's near camera), `lookUp` m over its centre)
      if (rig.aimDax && ctx.dax) { const d = ctx.dax, w = rig.aimDax; pose.target = [lerp(pose.target[0], d.x, w), lerp(pose.target[1], d.y + (rig.lookUp ?? .6), w), lerp(pose.target[2], d.z, w)]; }
      // (`aimMan`: the lens on Dax himself, ctx.man (his hips; the stunt take's Dax camera), `manUp` m over them)
      if (rig.aimMan && ctx.man) { const d = ctx.man, w = rig.aimMan; pose.target = [lerp(pose.target[0], d.x, w), lerp(pose.target[1], d.y + (rig.manUp ?? .25), w), lerp(pose.target[2], d.z, w)]; }
      // (`tail`: { from, to, target: [a, c, up], eye: [a, c, up], fov }: after the move the camera turns (and moves) to a new point, eased)
      const tl = rig.tail;
      if (tl && t > tl.from) {
        const u = smooth((t - tl.from) / (tl.to - tl.from)), q = ctx.road(tl.target[0], tl.target[1]);
        pose.target = [lerp(pose.target[0], q.x, u), lerp(pose.target[1], q.y + tl.target[2], u), lerp(pose.target[2], q.z, u)];
        if (tl.fov) pose.fov = lerp(pose.fov, tl.fov, u);
        if (tl.eye) { const e2 = ctx.road(tl.eye[0], tl.eye[1]); pose.eye = [lerp(pose.eye[0], e2.x, u), lerp(pose.eye[1], e2.y + tl.eye[2], u), lerp(pose.eye[2], e2.z, u)]; }
      }
      return pose;
    }
    case 'dolly': {
      const keys = rig.keys, n = keys.length;
      let i = 0;
      while (i < n - 2 && t > keys[i + 1].t) i++;
      const a = keys[i], b = keys[Math.min(i + 1, n - 1)];
      const u = b === a ? 0 : clamp((t - a.t) / Math.max(1e-6, b.t - a.t), 0, 1);
      // (a Catmull-Rom curve in time: each key's tangent from its neighbours, so the eye never stops at a key; it eases
      // into the last key and rests there)
      const tan = (j, k) => {
        if (j <= 0 || j >= n - 1) return 0;
        const p = keys[j - 1], q = keys[j + 1];
        return (q.eye[k] - p.eye[k]) / (q.t - p.t) * (b.t - a.t);
      };
      const at = (k) => {
        if (b === a || t >= keys[n - 1].t) return keys[n - 1].eye[k];
        const m0 = tan(i, k), m1 = tan(i + 1, k), u2 = u * u, u3 = u2 * u;
        return (2 * u3 - 3 * u2 + 1) * a.eye[k] + (u3 - 2 * u2 + u) * m0 + (-2 * u3 + 3 * u2) * b.eye[k] + (u3 - u2) * m1;
      };
      const ex = at(0), ez = at(2), up = at(1);
      const ey = ctx.ground ? ctx.ground(ex, ez) + up : up;
      const c = rig.subject === 'dax' ? ctx.dax ?? ctx.car : ctx.car;
      const f = frameOf(ctx.pathHeading ?? c.heading), la = rig.lookAhead ?? 0;
      let target = [c.x + f.fx * la, c.y + (rig.lookUp ?? 1), c.z + f.fz * la];
      if (rig.end) { const w = smooth((t - rig.end.from) / Math.max(1e-6, rig.end.to - rig.end.from)); target = target.map((v, k) => lerp(v, rig.end.target[k], w)); }
      return { eye: [ex, ey, ez], target, fov: val(rig.fov ?? 46) };
    }
    case 'spline': {
      const keys = rig.keys, n = keys.length;
      if (t >= keys[n - 1].t || n === 1) { const e = keys[n - 1]; return { eye: [...e.eye], target: [...e.target], fov: e.fov ?? 40 }; }
      let i = 0;
      while (i < n - 2 && t > keys[i + 1].t) i++;
      const a = keys[i], b = keys[i + 1], h = b.t - a.t, u = clamp((Math.max(t, a.t) - a.t) / h, 0, 1);
      const u2 = u * u, u3 = u2 * u, h00 = 2 * u3 - 3 * u2 + 1, h10 = u3 - 2 * u2 + u, h01 = -2 * u3 + 3 * u2, h11 = u3 - u2;
      // (Catmull-Rom tangents in time; the first key's eye takes v0, the last key's tangent is zero: it eases in and rests)
      const tan = (j, get, k) => {
        if (j === 0) return get === 'eye' && rig.v0 ? rig.v0[k] * h : 0;
        if (j >= n - 1) return 0;
        const p = keys[j - 1], q = keys[j + 1], pv = get === 'fov' ? (p.fov ?? 40) : p[get][k], qv = get === 'fov' ? (q.fov ?? 40) : q[get][k];
        return (qv - pv) / (q.t - p.t) * h;
      };
      const at = (get, k) => {
        const av = get === 'fov' ? (a.fov ?? 40) : a[get][k], bv = get === 'fov' ? (b.fov ?? 40) : b[get][k];
        return h00 * av + h10 * tan(i, get, k) + h01 * bv + h11 * tan(i + 1, get, k);
      };
      return { eye: [0, 1, 2].map((k) => at('eye', k)), target: [0, 1, 2].map((k) => at('target', k)), fov: at('fov', 0) };
    }
    case 'watch': {
      const c = rig.subject === 'dax' ? ctx.dax ?? ctx.car : ctx.car;
      const f = frameOf(c.heading), lead = rig.lead ?? 0;
      // (with `up` and ctx.ground(x, z), the eye stands `up` over the ground; else at eye[1])
      const eye = rig.up !== undefined && ctx.ground ? [rig.eye[0], ctx.ground(rig.eye[0], rig.eye[2]) + rig.up, rig.eye[2]] : [...rig.eye];
      const aim = [c.x + f.fx * lead, c.y + (rig.lookUp ?? 1), c.z + f.fz * lead];
      if (!rig.toward) return { eye, target: aim, fov: val(rig.fov ?? 40) };
      // (takes-4: `toward` [x, y, z] and `k`: the lens looks between the subject and a fixed point (a landmark), k of the
      // way by direction, so the pan follows the cab and keeps the landmark in the frame)
      const unit = (p) => { const d = [p[0] - eye[0], p[1] - eye[1], p[2] - eye[2]], n = Math.hypot(...d) || 1; return d.map((v) => v / n); };
      const a = unit(aim), b = unit(rig.toward), k = rig.k ?? .5, m = a.map((v, i) => v * (1 - k) + b[i] * k);
      return { eye, target: m.map((v, i) => eye[i] + v * 50), fov: val(rig.fov ?? 40) };
    }
  }
  throw Error('unknown rig ' + rig.kind);
}

// ------------------------------------------------------------------- the presets
// California St, westbound, from east of Stockton St up through Powell St (the crest) to Mason St:
// the road graph's centre line (roads.json, California St c3536000..c3541000, nodes Grant -1078,338;
// Stockton -1217,361; Powell -1363,384, 73 m; Mason -1508,407, 87 m). The westbound lane is the
// north half of the 11 m two-way street: 2.6 m right of the centre line going west.
// Marina Blvd westbound (the north course's last stretch, the north carriageway), its centre line between the crossings
// (route.at(s, 0) at route metres 5130 to 6185 away from the nodes, where the route jogs to the node: finish.mjs), rounded.
const MARINA_WEST = roundCorners([[-3769.7, -1228.3], [-3829, -1219], [-3916.3, -1207.1], [-4015, -1191.2], [-4160.3, -1167.8], [-4234.4, -1155.8],
  [-4330.8, -1137.9], [-4404.8, -1125.9], [-4502.7, -1109.9], [-4552.1, -1101.9], [-4649.9, -1086.6], [-4699.3, -1078.6], [-4747, -1070.7], [-4801, -1060.4]], 150);
// (scout 1, from above: the boulevard is one two-way road, a double yellow line 2.4 m left of this line, then the westbound
// inner lane (centre -1.6 to -2), the outer lane (+1.4) and a parking lane (+4.8), the kerb at about +7.5. Scout 2: at Scott
// St (along 510) the kerb corner of Marina Green Dr stands at +3.9 (the taxi hit it in its outer lane): the three run on
// the inner lane (the taxi, -1.2), the outer lane (Lark, +2.2) and across the double yellow line in the eastbound inner
// lane (Priya, -4.6): the road is closed for the race)
export const TAXI_WINS_LANE = -1.2;
/** The taxi's line for taxi-wins: Marina Blvd's inner westbound lane, then left round the corner onto Baker St southbound (0.6 m right of its centre line). */
function marinaToBaker(lane = TAXI_WINS_LANE) {
  const pts = shiftPolyline(MARINA_WEST, lane);
  const out = [];
  for (let a = 0; a < 940; a += 25) { const p = pathAhead(pts, pts[0][0], pts[0][1], a); out.push([p.x, p.z]); }
  const c = pathAhead(pts, pts[0][0], pts[0][1], 963.1);
  // (Baker St 0.6 m right of its centre line: take 1 at 2.4 m ended its slide with the tail on the west kerb at 32.4 s, 9 m/s across)
  return roundCorners([...out, [c.x, c.z], [-4703.6, -967.9], [-4687.1, -863.9]], 18);
}

const CALIFORNIA_WEST = [[-1060, 335.2], [-1147, 349], [-1217, 361], [-1267, 369], [-1292, 373], [-1336, 380], [-1363, 384], [-1508, 407], [-1652, 430]];
export const POWELL = Object.freeze({ x: -1363, z: 384, y: 73 });

export const PRESETS = Object.freeze({
  'powell-crest': Object.freeze({
    title: 'Over the crest at Powell and California',
    kind: 'drive',
    weather: 'morning', // (dawn light down California St; ?weather=dusk for the golden-hour pass)
    duration: 6,
    path: shiftPolyline(CALIFORNIA_WEST, 2.6),
    start: { along: 262, speed: 12 }, // m along the path (45 m short of Powell St), m/s
    want: 13.5, // m/s held up the hill (about 30 mph)
    // A cable car on Powell St at its California St stop, just south of the crossing (?cableAt is the game's own
    // ?perf still hook, route metres from Powell and Market: the crossing is at about 815; capture-trailer.mjs passes it).
    cableAt: '792',
    angles: Object.freeze({
      // the camera backs up the hill in front of the taxi, low; the city falls away behind it
      front: { kind: 'follow', subject: 'car', groundUp: true, ahead: [16, 9], side: [-1.2, -.6], up: [1.0, 1.25], lookAhead: -14, lookUp: .2, lookSide: 0, fov: 42 },
      // a long lens up the street, 50 m west of Powell St: the taxi rises over the crest toward it, the cable car at its stop
      street: { kind: 'watch', eye: [-1413, 0, 391.2], up: 1.7, subject: 'car', lookUp: .8, lead: 0, fov: 24 },
      // a drone over Powell St looking east down California St
      drone: { kind: 'follow', subject: 'car', groundUp: true, heading: 'fixed', ahead: [62, 38], side: [0, 0], up: [46, 32], lookAhead: -50, lookUp: 2, lookSide: 0, fov: 50 },
    }),
  }),
  'sutro-fog': Object.freeze({
    title: 'Sutro Tower over the fog',
    kind: 'aerial',
    weather: 'morning',
    duration: 8,
    // The fog bank (fog-bank.js): its top at `top` m, down to `base` m, over a disc round `centre`.
    fog: { centre: [-3900, 3600], radius: 6800, top: 236, amp: 16, base: 120, layers: 14 },
    tower: [-5210, 4469],
    angles: Object.freeze({
      // from the east over Corona Heights, the tower and Twin Peaks standing out of the bank
      east: { kind: 'keys', keys: [{ t: 0, eye: [-3780, 330, 4180], target: [-5130, 380, 4500], fov: 38 }, { t: 8, eye: [-3920, 318, 4240], target: [-5150, 372, 4500], fov: 36 }] },
      // a slow drone orbit round the tower above the bank
      orbit: { kind: 'orbit', centre: [-5210, 0, 4469], radius: 1150, height: [372, 352], from: 60, to: 95, target: [-5150, 330, 4480], fov: 42 },
      // skimming the top of the bank toward the tower
      skim: { kind: 'keys', keys: [{ t: 0, eye: [-4000, 262, 3880], target: [-5210, 330, 4469], fov: 44 }, { t: 8, eye: [-4380, 258, 4060], target: [-5210, 345, 4469], fov: 44 }] },
      // rise (S05 v2, trailer notes v3 item C: "a real diagonal camera move"): a drone that rises and travels north at once,
      // from just over the bank south-east of Twin Peaks to the east of them; the tower comes in from the top right corner,
      // Twin Peaks pass in front of its foot (parallax), the city under the bank; it rests on the whole tower at 8 s.
      // The bank is the ray-marched volume (fog-volume.js): no slices, no step where it meets the hills.
      // S05 v3 (owner 2026-12-02, "the fog is off on the Sutro tower scene and the lighting"): a dense white marine layer
      // with a lumpy top (cauliflower lumps, strands in its top metres), wisps over the ridge from Twin Peaks to the
      // tower's hill, the low sun raking the lumps (they shade each other), the tower's long shadow on the bank, white
      // light softened from the sun's colour, a blue-white lee. The light of the sky and the tower: look/trailer-light.js.
      // look-fix-4 (owner 2026-12-02, "the fog doesn't look realistic ... it just needs to be a little bit thicker"): a deeper,
      // denser marine layer. Its top at 305 m buries Twin Peaks, the hills and every roof (bury: nothing shows through the
      // lumps) and the tower's legs to the first crossbar; big rolling billows with lumps over the whole bank, a soft
      // cotton top. The drone flies the same line 80 m higher, over the new top.
      // sutro-s05-5 (final polish against the aerial photograph of the tower in the bank): the bank swells over Mount Sutro
      // (its eucalyptus grove stood out of the top as a green chip) and round the tower's foot (tree tops showed as grey
      // ghosts by the legs): `mounds`. The top reads as cloud, not as snow dunes: puffs in the top itself (`fluff`), a thin
      // mist over it (`fuzz`), rounded hollows (`round`), no rows along the axes (`turn`), a softer and lighter shade from
      // lump to lump (`softSun`, self .34), a softer edge (soft 34), a whiter sun on it (warm .4) and a bluer lee. The far
      // bank melts into the haze and a veil of it stands over the horizon (`horizon`, `farFlat`): no line, no flat band.
      // The wisps over the ridge (`spill`, v3) are gone: with Twin Peaks buried they lay on the top as a flat grey patch.
      // The tower's shadow on the bank is half as strong (it read as a track across the swell over Mount Sutro).
      rise: { kind: 'spline', fog: { volume: true, radius: 30000, top: 312, amp: 18,
        billow: 20, lump: 36, spread: .7, cotton: .8, bury: 14, density: .3, fine: .4, wisp: .7, self: .34, crease: .1, face: 2.0,
        warm: .4, sunGain: 1.02, shadeGain: .84,
        lit: '#fff3e2', shade: '#9db6de', hazeColor: '#d9e1ec', soft: 34, steps: 80,
        tower: { at: [-5210, 4469], base: 255, top: 553, strength: .5 },
        mounds: [{ at: [-5590, 4140], radius: 260, top: 347 }, { at: [-5215, 4518], radius: 75, top: 319 }],
        fluff: 14, fuzz: 4, softSun: 10, round: .22, turn: .64, horizon: 1, farFlat: true, floor: 228 }, keys: [
        { t: 0, eye: [-3680, 342, 4940], target: [-4700, 205, 5180], fov: 28 },
        { t: 4, eye: [-3800, 380, 4640], target: [-5000, 315, 4740], fov: 26 },
        { t: 8, eye: [-3980, 425, 4360], target: [-5210, 430, 4469], fov: 21.5 },
      ] },
    }),
  }),
  'dax-wreck': Object.freeze({
    title: 'Dax rolls. The cab goes round.',
    scene: 'S28',
    kind: 'wreck',
    weather: 'dusk',
    tune: 'race',
    course: 'north',
    fps: 120, // game frames a second for the capture: the edit slows the roll 4 times
    duration: 13.5, // s: 2 s of race, the clip, the roll, rest, Dax climbs out of his window and shakes his fist, 2 s after
    // (v1 ran 9.5 s; the road cameras keep their v1 move over the first 9.5 s: `span`)
    // The lamps (wreck-lamps.js): the taxi's head lamps at this share of the dusk intensity (the low chase camera looks
    // down their pool) and the street lamps' pools on the road at `pools` (the bloomed patch by the median, chase f360-440).
    lamps: { taxi: .45, pools: .3 },
    // The wreck (wreck.mjs, its WRECK numbers): Dax's route metre when the shot starts, on The Embarcadero's
    // straight (route heading -0.62, the northbound carriageway: the median kerb at -7.3 m, parked cars and the
    // bike lane from +4.5 m).
    wreck: { s0: 760, seed: 2812, lane: -2.2 },
    // The taxi: `behind` m behind Dax at the start, in the right lane at `speed`; it holds `cruise` and moves out to
    // `pass` m from `passFrom` m before the wreck's rest point to `passTo` m after, then back to `lane`. Never brakes for him.
    taxi: { behind: 14, lane: 1.3, speed: 28, cruise: 29, pass: 2.3, passFrom: 70, passTo: 25 },
    angles: Object.freeze({
      // low behind the taxi: Dax goes over ahead, the taxi threads past him and drives on
      chase: { kind: 'follow', subject: 'car', groundUp: true, ahead: -8.5, side: -1.6, up: 2.6, lookAhead: 30, lookUp: .8, lookSide: -1.5, fov: 48 },
      // on the taxi's bonnet (the storyboard's camera): the roll right in front of the cab
      bonnet: { kind: 'follow', subject: 'car', ahead: 1.6, side: 0, up: 1.32, lookAhead: 30, lookUp: 1.0, lookSide: -1.2, fov: 56 },
      // from the median ahead of the wreck, panning back: the clip far off, the car rolling toward the lens, the taxi past
      // (v2: once the car is at rest the camera swings round onto the wreck: Dax climbs out of his window toward it)
      side: { kind: 'road', span: 9.5, eye: [[892, 888], -13, 2.4], target: [[832, 874], -3, .7], fov: 38,
        tail: { from: 7.0, to: 9.0, eye: [890.5, -10.5, 1.6], target: [884.6, -4.5, .85], fov: 30 } },
      // near (stunt layer, &stunt=1; trailer notes v3 item A, "the car is small and far from the camera"): on the median beside
      // where the car rolls, 1.5 m up; the lens follows the car: it rolls past 5 to 12 m from the lens, the taxi goes by behind it
      near: { kind: 'road', eye: [868, -9.2, 1.5], target: [850, -3.5, .7], aimDax: 1, lookUp: .5, fov: 40 },
      // dax (stunt layer, wreck test 2: "a second camera for this beat, Dax at one third of the frame height or more"): on the
      // median past the wreck's nose, 1.35 m up, 6 m from where he stands (he comes out on the near camera's side and steps
      // up by the nose); the lens holds on him (`aimMan`). He faces just past the lens, toward where the taxi went. Film it from 0.1 s before the car stops, 3 s.
      // (final takes, verdict note 6, "Dax is dark against the street": `fill`, a soft light from beside the lens on him, this
      // camera only: { intensity (cd), up (m over the eye), side (m to the lens's right), angle, penumbra, distance })
      dax: { kind: 'road', eye: [881, -9.2, 1.35], target: [877, -5.5, .5], aimMan: 1, manUp: .3, fov: 34,
        fill: { intensity: 60, up: 1.1, side: -1.2, angle: .5, penumbra: 1, distance: 16 } },
      // front85 (final takes, verdict take 3): on the road 62 m past the rest point (route m 878), 1.2 m up, an 85 mm lens
      // (14 deg tall at 16:9), just left of the taxi's lane (it runs at +1.3): the taxi comes up at the lens and goes past
      // it (leaves the frame at about 6.6 s) while the car rolls behind, 60 to 90 m off. Film take time 2.9 to 6.9 s.
      // The lens leans a little with the rolling car (`aimDax`).
      front85: { kind: 'road', eye: [940, -.3, 1.2], target: [872, -3.2, .9], aimDax: .3, lookUp: .8, fov: 14 },
      // far up the road, low, a long lens: the car rolls toward the lens, the taxi comes round it
      front: { kind: 'road', span: 9.5, eye: [915, -.6, 1.5], target: [835, -3, 1.4], fov: 26 },
    }),
  }),
  'drift-palace': Object.freeze({
    title: 'A drift past the Palace of Fine Arts',
    scene: 'S14',
    kind: 'drive',
    weather: 'morning',
    tune: 'race',
    duration: 8,
    // Beach St westbound, wide on the left of the street for the turn-in, a right-hand drift at the T onto Baker St
    // northbound (Baker St and Beach St, -4686.5, -864.0), Baker St on toward Jefferson St near its middle (the east kerb's corner is close). Beach St
    // points straight at the rotunda across the lagoon: it fills the background of the drift.
    // (smoke-2: a wide arc, 26 m (13 before), and the stunt tune (race/drift.mjs STUNT): the slide is held from 10 m before the arc
    // to its end, about 3.5 s at 25 to 36 degrees of slip, 72 down to 45 km/h; node probe on the city's colliders: no wall touched)
    // (shifted 3 m left of the old line: the wide arc cut in to the stop sign on the corner's inside, north-east)
    path: roundCorners(shiftPolyline([[-4395.2, -909.2], [-4542.1, -885.6], [-4685.5, -862.5], [-4702.2, -967.6], [-4718.9, -1072.3]], -3), 26),
    start: { along: 212, speed: 20 },
    want: 21,
    drift: { keys: [{ from: 244, to: 318, hold: 75, side: 1, kick: 3, entry: 21, throttle: 1, gain: 3.4 }] },
    stunt: true,
    // (kerb cars between the palace lens and the T: the line moved 3 m south, so the old 6.5 m line clearance missed them)
    clearZones: [[-4640, -876, 16], [-4665, -872, 12]],
    // (drift-takes-1, trailer verdict 2 fault 3: the slide's tail swept the litter bin on Baker St's west kerb at the lagoon
    // over at 4.7 s; it is kept off the shot, street-furniture-layer keepOut)
    clearProps: [[-4694.9, -877.9, 1.2]],
    angles: Object.freeze({
      // back down Beach St, a long lens over the taxi: it runs away from the lens and slides sideways across the T
      // with the rotunda and the lagoon behind it (the real view down Beach St)
      // (smoke-2, trailer verdict 1 "the cab is very small": the same lens place; the cab now passes it at the start and slides
      // 22 to 68 m away, and the lens closes to 16 then 15 degrees for the slide, the dome kept in the frame)
      palace: { kind: 'keys', keys: [{ t: 0, eye: [-4618, 5.7, -879.5], target: [-4818, 16, -830], fov: 24 }, { t: 1.1, eye: [-4618, 5.7, -879.5], target: [-4790, 12, -842], fov: 20 },
        { t: 2.6, eye: [-4619, 5.6, -879.3], target: [-4745, 10, -856], fov: 16 }, { t: 8, eye: [-4620, 5.6, -879], target: [-4745, 11.5, -859], fov: 15 }] },
      // low behind the cab on the road's line through the drift (the cab swings sideways in the frame), the rotunda ahead
      chase: { kind: 'follow', subject: 'car', heading: 'path', groundUp: true, ahead: -8.5, side: 0, up: 2.3, lookAhead: 9, lookUp: .8, lookSide: 0, fov: 50 },
      // smoke test (trailer brief, 12-01): low three-quarter front at wheel height that moves with the car, a static camera
      // at the side of the road, and the drone straight down over the corner
      low: { kind: 'follow', subject: 'car', heading: 'path', groundUp: true, ahead: 7, side: 3.6, up: .55, lookAhead: -1.5, lookUp: .6, lookSide: 0, fov: 46 },
      // S14 final low camera (drift-takes-1, trailer verdict 2): the smoke test's low camera in front of the slide, on a path
      // of its own that stays on the road: it rounds the T in the carriageway (the test camera cut over the north-east
      // corner's pavement and a pole wiped the lens at 3.4 s), comes to rest in Baker St's east lane at the test's best
      // frame (low f330: the cab with the rotunda behind it) and holds that framing while the cab slides out of it
      // (the test camera went on over the east pavement from 5.6 s)
      lowFinal: { kind: 'dolly', subject: 'car', lookAhead: -1.5, lookUp: .6, fov: 46,
        keys: [{ t: 0, eye: [-4611.8, .55, -875.3] }, { t: 1, eye: [-4632.3, .55, -872.0] }, { t: 2, eye: [-4652.8, .55, -870.6] },
          { t: 3, eye: [-4672.5, .55, -868.6] }, { t: 3.5, eye: [-4683.0, .55, -869.0] }, { t: 4, eye: [-4689.0, .55, -876.2] },
          { t: 4.5, eye: [-4691.6, .55, -884.0] }, { t: 5, eye: [-4690.0, .55, -891.0] }, { t: 5.6, eye: [-4686.9, .55, -895.4] }],
        end: { from: 5.3, to: 6.0, target: [-4694.7, 5.2, -889.1] } },
      // S14 wide (drift-takes-1): a crane 16 m over Beach St, 38 m east of the T on the line from the rotunda through the T,
      // a 42 degree lens: the cab comes in under the lens, slides across the T below the frame's middle, and the rotunda
      // with both colonnade wings and the lagoon fills the top half
      wide: { kind: 'fixed', eye: [-4650, 20, -872], target: [-4745, 6, -846], fov: 42 },
      // (smoke-2: the stunt slide starts 40 m east of the T, so the drone is higher and over the middle of the slide; the side
      // camera stays where test 1 had it: the slide now passes it at 6 to 12 m)
      side: { kind: 'fixed', eye: [-4660, 5.6, -878], target: [-4690, 5.2, -862], fov: 50 },
      drone: { kind: 'fixed', eye: [-4664, 78, -870], target: [-4664, 0, -869.9], fov: 42 },
    }),
  }),
  'drift-coit': Object.freeze({
    title: 'A drift with Coit Tower behind',
    scene: 'S11',
    kind: 'drive',
    weather: 'clear', // (an afternoon sun from the west, behind the camera: in the morning it looks into the sun)
    tune: 'race',
    duration: 8,
    // Filbert St westbound down from Grant Ave (the north lane), a left-hand drift onto Stockton St southbound at
    // Washington Square (Filbert and Stockton, -1380.1, -651.6). Coit Tower stands on Telegraph Hill behind.
    path: roundCorners(shiftPolyline([[-1212.0, -678.3], [-1239.2, -673.8], [-1271.2, -668.8], [-1308.1, -663.0], [-1341.3, -657.7], [-1380.1, -651.6], [-1364.3, -548.9], [-1348.8, -442.8]], 2.6), 14),
    start: { along: 100, speed: 17 },
    want: 19,
    // (the corner's arc runs from path metre 159 to 181; smoke-2: the stunt tune, the slide from 10 m before the arc, about
    // 2.3 s (1.3 s before). Filbert St is narrow and falls to Stockton St: a longer slide touched the kerb in every probe)
    drift: { keys: [{ from: 148, to: 210, hold: 50, side: -1, kick: 3, entry: 20, throttle: 1, gain: 2.5, release: .15 }] },
    stunt: true,
    // (the kerb cars in the foreground of the square lens, west of Stockton St)
    clearZones: [[-1406, -646, 13]],
    // (drift-takes-1: the slide's tail swept the litter bin on the corner's north-west kerb over at 4.2 s, and a bin stood in
    // front of the low lens; both kept off the shot, street-furniture-layer keepOut)
    clearProps: [[-1383.8, -635.8, 1.2], [-1394.3, -643.3, 1.2]],
    angles: Object.freeze({
      // in Filbert St west of Stockton St, low: the cab comes down at the lens and drifts left, Coit Tower above
      // (smoke-2, trailer verdict 1: a black street tree covered the tower's shaft and the cab was very small: the lens
      // 4 m south, so the tree stands left of the shaft, and 20 degrees (23 before))
      square: { kind: 'fixed', eye: [-1430, 29.6, -641.5], target: [-1300, 47, -675], fov: 20 },
      // S11 low (drift-takes-1, trailer verdict 2: a camera in front of the slide): low in front of the cab on the road's
      // line, a little to the outside of the left turn, looking back up Filbert St at the cab with Coit Tower above it
      // S11 low (drift-takes-1, trailer verdict 2: a second camera in front of the slide, the tower clear of trees): low in
      // Filbert St's westbound lane 20 m west of Stockton St, on the line from Coit Tower through the corner (the square lens's line, 25 m
      // nearer), a 28 degree lens: the cab comes down the hill at the lens and slides left across the corner below the tower
      low: { kind: 'fixed', fromGround: true, eye: [-1400, 1.3, -646.6], target: [-1306.2, 16, -681.4], fov: 28 },
      // S11 wide (drift-takes-1): 6 m further back on the same line, 2.4 m up, a 42 degree lens: the whole corner, the
      // houses of Filbert St and the slide across it, Coit Tower whole above the hill (the street trees stand to its sides)
      wide: { kind: 'fixed', fromGround: true, eye: [-1406, 2.4, -646.4], target: [-1312.2, 17, -681.2], fov: 42 },
      // low behind the cab on the road's line through the drift (the cab swings sideways in the frame)
      chase: { kind: 'follow', subject: 'car', heading: 'path', groundUp: true, ahead: -8.5, side: 0, up: 2.3, lookAhead: 9, lookUp: .8, lookSide: 0, fov: 50 },
    }),
  }),
  'drift-lombard': Object.freeze({
    title: 'Lombard, the last bend, Coit Tower behind',
    scene: 'S12',
    kind: 'drive',
    weather: 'clear', // (late morning, ?time=11:30: the lenses look east; at 09:30 Coit stands against the sun)
    tune: 'race',
    duration: 8,
    // Leavenworth St northbound from Greenwich St (the east lane), a right-hand drift at Lombard St (-2137.3, -743.8), the
    // foot of the crooked block, onto Lombard St eastbound, down the hill toward Coit Tower. The crooked block's bends (5 m
    // radius, 5.2 m of brick) hold no slide at 50 km/h: the slide is at their foot, where the last bend meets the street; its
    // tail swings out toward the last bend, where the lenses stand looking east down Lombard St to Coit Tower and the bay.
    // (Leavenworth St 1.5 m left of its centre line, the wide entry: from its east lane the kick slid the cab into the east
    // kerb before the corner in the node probe; Lombard St in its eastbound lane, 2.6 m right of the centre line)
    path: roundCorners([...shiftPolyline([[-2103.9, -537.3], [-2122.5, -640.1], [-2129.4, -688.9], [-2137.3, -743.8]], -1.5).slice(0, -1),
      [-2139.2, -741.2], ...shiftPolyline([[-2137.3, -743.8], [-2065, -755.4], [-1992.7, -767.0]], 2.6).slice(1)], 14),
    start: { along: 120, speed: 16 },
    want: 18,
    // (the arc runs from path metre 193 to 216; the stunt slide from 174, about 2.8 s at up to 36 degrees; node probe on the
    // city's colliders: no contact from 172 to 180 at 16 to 17 m/s, gain 2.5 to 3.2; 18 m/s touches the kerb)
    // (takes-4, first-looks verdict 1: the slide starts 8 m earlier, at 166, so the cab comes up to the corner already sideways
    // and is in the low lens's picture for 2 s; node probe on the city's colliders: no contact, slide 3.3 s, 5.7 m across)
    drift: { keys: [{ from: 166, to: 245, hold: 45, side: 1, kick: 3, entry: 16, throttle: 1, gain: 2.8, release: .15 }] },
    stunt: true,
    angles: Object.freeze({
      // low on the crooked block's last bend, 14 m above the Leavenworth St kerb, looking east down Lombard St: the cab comes
      // up Leavenworth St from the right, its tail swings out toward the lens, and it powers away down the hill toward
      // Coit Tower on Telegraph Hill and the bay
      // (scout 1: at 1.2 m the houses down the hill hid Coit Tower; 3.2 m up, 8 m nearer the corner, aimed on Coit's bearing)
      // (v1: from 3 m further back the backs of the crooked block's stop sign and street-name blade stood in the foreground;
      // now at the kerb line, past them)
      // (takes-4, first-looks verdict 1: half the distance, the cab 30 % of the frame width at mid-slide and in the picture
      // for 2 s; the bend lens dropped. From the old eye, 7 m nearer the corner, the corner house hid the cab's approach up
      // Leavenworth St: the eye stands on the crooked block's north side, 3 m up, and pans with the cab a third of the way to
      // Coit Tower, so the cab comes up the hill sideways, slides round under the tower and the corner's people, and drives
      // off toward it. Measured at 5.2 s: the cab 29 % of the frame width (box), 25 % (its own pixels).)
      low: { kind: 'watch', eye: [-2140, 0, -748], up: 3, subject: 'car', lookUp: 1, toward: [-1069.9, 52, -769.1], k: .35, fov: 44 },
      chase: { kind: 'follow', subject: 'car', heading: 'path', groundUp: true, ahead: -8.5, side: 0, up: 2.3, lookAhead: 9, lookUp: .8, lookSide: 0, fov: 50 },
    }),
  }),
  'drift-ferry': Object.freeze({
    title: 'A drift below the Ferry Building clock tower',
    scene: 'S10',
    kind: 'drive',
    weather: 'morning',
    tune: 'race',
    duration: 8,
    // The Embarcadero's southbound carriageway past the clock tower (DataSF c12553103), a right-hand drift at Don Chee Way
    // (38.4, 141.0) onto Don Chee Way toward Steuart St.
    // (the Embarcadero leg 2.5 m left of the centre line, the wide entry; the Don Chee Way leg 1.2 m right of its centre line:
    // the slide's exit touched the corner building's kerb on its south-east side in the node probe)
    path: roundCorners([...shiftPolyline([[-105.5, -37.1], [-80.6, 14.9], [-62.3, 45.8], [-44.5, 70.3], [-15, 98.2], [13.3, 120.4], [38.4, 141]], -2.5).slice(0, -1),
      [39.2, 138.2], [-15.0, 190.9]], 16),
    start: { along: 150, speed: 19 },
    want: 20,
    // (the arc runs from path metre 218 to 243; the stunt slide from 200, about 2.5 s at up to 36 degrees, 72 down to 45 km/h;
    // node probe on the city's colliders: no contact from 199 to 201 and gain 3.2 to 3.6; 198 or 22 m/s touch the kerb)
    drift: { keys: [{ from: 200, to: 275, hold: 45, side: 1, kick: 3, entry: 20, throttle: 1, gain: 3.4 }] },
    stunt: true,
    angles: Object.freeze({
      // low on the Embarcadero 30 m beyond the corner, in front of the slide: the cab comes down at the lens from the clock
      // tower and slides out toward it, then away round the corner into Don Chee Way
      // (scout 1: from the northbound side the slide crossed the frame far off; now in the southbound carriageway 18 m from the
      // corner, on the line from the clock tower through the corner)
      // (v1 aimed at the tower: the corner and the slide sat at the frame's left edge; now aimed 13 degrees further west)
      // (takes-4, first-looks verdict 1: v1 and v2 had the cab at 12 % of the frame width. Now 0.5 m up, 13 m from the corner
      // on the outside of the turn, south of it on the line from the clock tower through the slide, a 35 mm lens (32.3 deg):
      // the cab slides down the Embarcadero at the lens under the tower and passes 3 m to its right. 1 m west of the scout's
      // first place: an overhead-line pole stood in the frame. Measured at mid-slide (3.9 s): 28 % (box), 23 % (pixels).)
      low: { kind: 'fixed', fromGround: true, eye: [34.3, .5, 153.9], target: [15.93, 17.63, 57.11], fov: 32.27 },
      // a crane 12 m over Don Chee Way looking up the Embarcadero: the clock tower at the top, the cab slides round the
      // corner toward the lens and passes under it
      crane: { kind: 'fixed', fromGround: true, eye: [10, 12, 176], target: [22, 9, 118], fov: 50 },
      chase: { kind: 'follow', subject: 'car', heading: 'path', groundUp: true, ahead: -8.5, side: 0, up: 2.3, lookAhead: 9, lookUp: .8, lookSide: 0, fov: 50 },
    }),
  }),
  'drift-cityhall': Object.freeze({
    title: 'A drift below the City Hall dome',
    scene: 'S17',
    kind: 'drive',
    weather: 'clear', // (midday, ?time=12:30: the dome's gilding in a high sun)
    tune: 'race',
    duration: 8,
    // Dr Carlton B Goodlett Pl (Polk St) southbound past City Hall's east front (the west lane), a left-hand drift at Grove
    // St (-2160.2, 1888.1) onto Grove St eastbound along Civic Center Plaza. The dome stands behind the corner on the line
    // from the corner through City Hall; the slide's tail swings out toward the south kerb, where the low lens stands.
    // (Polk St 2.6 m right of its centre line, the wide entry; Grove St 1 m right: from 2.6 m the slide's tail ran onto the south
    // pavement and knocked its litter bin over in scout 1)
    path: roundCorners([...shiftPolyline([[-2202.7, 1634.6], [-2193.0, 1691.5], [-2160.2, 1888.1]], 2.6).slice(0, -1),
      [-2162.5, 1887.3], ...shiftPolyline([[-2160.2, 1888.1], [-2015.2, 1869.3]], 1).slice(1)], 14),
    start: { along: 170, speed: 18 },
    want: 19,
    // (the arc runs from path metre 245 to 262; the stunt slide from 220, about 3 s at up to 36 degrees; node probe on the
    // city's colliders: no contact from 214 to 226 at 18 to 20 m/s, gain 2.5 to 3)
    // (takes-4: from 220 at gain 2.8 the cab's nose hit Polk St's east kerb at 4.25 s in the game (sparks, a dead stop from
    // 56 km/h; v1 to v3 have it too); from 226 at gain 2.6 no contact in the game, the slide from 3.0 to 5.5 s)
    drift: { keys: [{ from: 226, to: 300, hold: 45, side: -1, kick: 3, entry: 19, throttle: 1, gain: 2.6, release: .15 }] },
    stunt: true,
    // (the kerb cars on Grove St's north side between the low lens and the corner; the litter bin on the south pavement)
    clearZones: [[-2143, 1879, 14]],
    clearProps: [[-2147.5, 1893.5, 3]],
    angles: Object.freeze({
      // low on Grove St's south kerb 40 m east of the corner, on the line from the dome through the corner: the cab comes
      // down Polk St under the dome, slides round toward the lens and passes it 9 m away
      // (v1: the corner sat at the frame's left edge, 40 m off, and the slide read small; now 5 m nearer, 2.5 m up and a
      // wider lens aimed between the corner and the dome; v2 on the pavement stood behind a street tree's trunk: v3 in the
      // carriageway's south edge, the cab passes it 7 m away)
      // (takes-4, first-looks verdict 1: v1 to v3 had the cab at 3 to 4 % of the frame width. Now at the corner of Polk and
      // Grove, Grove St's south side 9 m south-east of the corner (the side the slide's tail swings to), 0.5 m up, a 28 mm lens
      // (39.8 deg) tilted up so the dome stands over the cab: it slides down Polk St at the lens, round the corner, and passes
      // 6.6 m from it. Chosen on the clean slide's track (1 m further out than the first try, where it passed 3 m away).)
      low: { kind: 'fixed', fromGround: true, eye: [-2153, .5, 1894], target: [-2195.08, 21.75, 1833.06], fov: 39.76 },
      // a crane 16 m over Grove St, further east: the whole corner, the plaza and the dome (scout 1: over the south pavement
      // the auditorium's corner filled the left of the frame)
      crane: { kind: 'fixed', fromGround: true, eye: [-2110, 16, 1886], target: [-2190, 9, 1845], fov: 48 },
      chase: { kind: 'follow', subject: 'car', heading: 'path', groundUp: true, ahead: -8.5, side: 0, up: 2.3, lookAhead: 9, lookUp: .8, lookSide: 0, fov: 50 },
    }),
  }),
  'race-start-ferry': Object.freeze({
    title: 'The race starts at the Ferry Building',
    scene: 'S02b',
    kind: 'start',
    weather: 'clear', // (the takes add ?sky=sunrise&lowFog=1&day=12-16: S02's sunrise light; the ferry light profile, exposure -2/3 stop)
    tune: 'race',
    course: 'north',
    duration: 10,
    // Go at 6.5 s of shot time: the countdown is let go 3.6 s before (race/state.mjs GO_TICK), the three reds light at
    // 3.9, 4.9 and 5.9 s and the greens at Go
    go: 6.5,
    // The north course's field (Dax and six others, the taxi in a middle row) on a grid whose line is on the Embarcadero's
    // northbound carriageway 60 m north-west of the clock tower (route metre 300; the tower is abeam at about 240), so the
    // tower stands behind the grid from a lens ahead of it. The course's own line (metre 24, at Mission St) is unchanged.
    grid: { start: 300, ahead: 170, cruise: 40 },
    burn: { seconds: 1.7 },
    lights: { span: [-8.6, 8.6], height: 5.4 },
    angles: Object.freeze({
      // the S02 push-in, carried on lower from S02 air v2's last frame (its eye, aim, lens and speed): down past the tower's
      // west side onto the line; the move rests at 8 s, the field launches in its last 1.5 s
      push: { kind: 'spline', v0: [22.8, -3.6, 19.2], keys: [
        { t: 0, eye: [-142.9, 28.3, -102.7], target: [0, 44.1, 0], fov: 35.8 },
        { t: 3.6, eye: [-108, 15, -84], target: [-22, 22, -12], fov: 40 },
        // (takes-4, first-looks verdict 1: the move ended too high, each car 4 % of the frame width. It now ends 6 m over the
        // road, 20 m ahead of the front row and 7 m to the side away from the tower, so the grid runs across the frame on a
        // diagonal: the field 31 % of the frame width before Go, 45 % at 7.6 s, the whole tower above. On the centre line the
        // grid fills at most 24 % with the tower in the frame (it needs a 50 deg tall frame: the tower is 100 m off, the cars 20 m))
        { t: 8, eye: [-86.49, 8.9, -56.24], target: [-7.26, 15.0, 4.47], fov: 42 }] },
      // low in front of the grid on the median kerb, the clock tower above the field: they launch at the lens and go by on its right
      // (takes-4, first-looks verdict 1: the old low lens had the gantry over the tower and the cars small at the left. Now
      // 0.4 m up on the centre line 8 m ahead of the front row, a 28 mm lens (39.8 deg) tilted up: the whole tower above the
      // front row; at Go the cars pass the lens on both sides. The gantry is behind the lens. Film 5.0 to 9.0 s.)
      low: { kind: 'fixed', fromGround: true, eye: [-73.72, .4, -50.77], target: [-4.77, 29.0, 15.77], fov: 39.76 },
    }),
  }),
  'taxi-wins': Object.freeze({
    title: 'The taxi wins at the Marina',
    scene: 'S36',
    kind: 'finish',
    weather: 'clear', // (the takes add ?time=16:15&day=12-16: golden hour, the smoke test's golden light; no S26 take yet)
    tune: 'race',
    course: 'north',
    fps: 60,
    duration: 40,
    // The race from a grid on Marina Blvd (route metre 5210, the end of the bend by Fort Mason: 89 m along the shot's line),
    // held until the roll; Go at 3.6 s (race/state.mjs GO_TICK). The six others but `rivals` are off the course; Dax is out
    // (outOfRace: he wrecked in S28). The course's own line: route metre 5954.6 (Marina Green, at Broderick St), 816.8 m
    // along the shot's line.
    grid: { start: 5210, ahead: 980 },
    go: 3.6,
    centre: MARINA_WEST,
    finishAlong: 816.8,
    // The taxi (finish.mjs finishInput): its lane line (the middle of the carriageway, then Baker St), 39 m/s on its lane, the
    // NOS at `nos.at` m before the line (one press: one burst), full throttle to the line; past it the drift driver brakes
    // it to the slide's entry speed (`brakeFrom` m before the slide: from the line on) and slides it left onto Baker St.
    taxi: { lane: marinaToBaker(), laneOffset: TAXI_WINS_LANE, startAlong: 89.1, cruise: 39, top: 52, look: 8,
      nos: { at: 110, hold: .25 },
      // (take 1: from 928 at gain 2.8 the tail met the Baker St corner's west kerb at 32.4 s; from 937 at gain 3.4 it stays
      // 1.8 m clear in the node probe, the slide 30.8 to 33.0 s at up to 36 degrees)
      drift: { stopBrake: .5, keys: [{ from: 937, to: 1010, hold: 40, side: -1, kick: 3, entry: 20, throttle: 1, gain: 3.4, release: .15, brakeFrom: 112 }] } },
    // The rivals (race test fieldPin, finish.mjs createRivals): Priya's teal roadster in the left lane, Lark's orange sedan in
    // the right one. `knots`: metres ahead of the taxi by its distance to the line (abreast on the grid; Priya ahead and Lark
    // back down the stretch; nose to nose at the NOS); from the NOS their own speed (+`push` m/s^2); past the line they brake
    // and coast in, well behind the taxi's slide.
    // (retakes-v1, trailer editor on line v1: "right after the nitro shows a big gap, the orange car is on the taxi's bumper
    // at the finish". They gained speed after the NOS (push +.9, +.7) and were 10 and 12 m back at the line, then closed to
    // 5 m while the taxi braked for its slide. Now: level with the taxi at the NOS (Lark 1.2 m back), no more speed after it
    // (push -.6: 38 down to 36.5 m/s, the taxi goes to 44.8), 16 and 17 m back at the line (2.5 clear car lengths, +0.4 s),
    // a harder brake past it, and never nearer than `hold` m until the taxi's slide starts (`holdUntil`).)
    holdUntil: 937,
    rivals: [
      { key: 'race:priya', lane: -4.6, stopAt: 172, knots: [[700, 0], [560, 0], [400, 6], [260, 2.2], [110, 0]], push: -.6, brake: 13, hold: 14, coast: 11, sway: .1, phase: 0 },
      { key: 'race:lark', lane: 2.2, stopAt: 160, knots: [[700, 0], [560, 0], [400, -8], [260, -3.5], [110, -1.2]], push: -.6, brake: 12, hold: 15, coast: 9, sway: .14, phase: 2 },
    ],
    clear: 7,
    angles: Object.freeze({
      // low at the line, 28 m past it in the eastbound lanes, 4 m south of Priya's line (scout 1: the Marina Green kerb is the
      // promenade, with walkers and a bin; scout 3: north of the lanes the eye stood on the pavement by a lamp post), a 24 degree
      // lens back down the boulevard: the three come at the lens under the finish gantry, the taxi pulls clear and crosses
      // first, the rivals behind; they pass the lens 4 to 11 m off on its right
      // (retakes-v1, trailer editor: "the cars are small until the last 2 s: a longer lens further back so the pack fills
      // more". Now 75 m past the gantry (28 before), 0.55 m up, 1.5 m left of Priya's line, a long lens on the taxi's lane:
      // 5.5 degrees down the stretch (the cars twice to four times as wide in the frame from 21.5 s), 6.5 at the line (the
      // taxi under the banner, the rivals 16 m behind it), then it opens to 24 as the taxi brakes past the lens on its
      // right. Heights are absolute (the road is at 3.25 m here). `eye` and `target`: where nobody stands (finish.js).
      // The first lens is kept as `line24`.)
      line: { kind: 'keys', eye: [-4649.01, 3.8, -1079.65], target: [-4575.82, 5.85, -1096.97], keys: [
        { t: 21.5, eye: [-4649.01, 3.8, -1079.65], target: [-4411.16, 10.4, -1123.64], fov: 5.5 },
        { t: 25.8, eye: [-4649.01, 3.8, -1079.65], target: [-4575.82, 5.85, -1096.97], fov: 6.5 },
        { t: 27.6, eye: [-4649.01, 3.8, -1079.65], target: [-4608.63, 4.6, -1091.84], fov: 24 }] },
      // the NOS: low behind the pack, between the taxi and Priya, riding with the rivals' middle (the taxi pulls away in the frame)
      nos: { kind: 'follow', subject: 'pack', heading: 'path', groundUp: true, ahead: -7.5, side: -1.6, up: 1.05, lookAhead: 24, lookUp: .9, lookSide: .4, fov: 52 },
      // wide: on the south-east corner of Baker St and the boulevard, 2.2 m up, looking north-west over the corner and the
      // Marina Green: the Golden Gate Bridge behind, the taxi slides round the corner in front of the lens and into Baker St,
      // the rivals coast past behind it (from inside Baker St the corner house hides the bridge)
      wide: { kind: 'fixed', fromGround: true, eye: [-4707, 2.2, -1061.5], target: [-4791.8, 6, -1114.5], fov: 40 },
      line24: { kind: 'fixed', fromGround: true, eye: [-4602.34, .55, -1085.34], target: [-4445.54, 2.2, -1118.23], fov: 24 },
    }),
  }),
});

/** Old ids that still work: ?trailer=dax-roll is the new wreck. */
export const ALIASES = Object.freeze({ 'dax-roll': 'dax-wreck' });

export const PRESET_IDS = Object.freeze(Object.keys(PRESETS));

/** The preset and angle a URL asks for, or null: ?trailer=<id>&angle=<name> (the first angle by default). */
export function trailerFrom(params) {
  const asked0 = params?.get?.('trailer');
  const id = asked0 && Object.hasOwn(ALIASES, asked0) ? ALIASES[asked0] : asked0;
  const preset = id && Object.hasOwn(PRESETS, id) ? PRESETS[id] : null;
  if (!preset) return null;
  const names = Object.keys(preset.angles), asked = params.get('angle');
  const angle = names.includes(asked) ? asked : names[0];
  // (&pose=ex,ey,ez,tx,ty,tz,fov: a fixed scout camera in place of the angle (absolute heights); taxi-wins scouting)
  const pose = (params.get('pose') ?? '').split(',').map(Number);
  if (pose.length === 7 && pose.every(Number.isFinite)) return { id, preset, angle: 'pose', rig: { kind: 'fixed', eye: pose.slice(0, 3), target: pose.slice(3, 6), fov: pose[6] } };
  return { id, preset, angle, rig: preset.angles[angle] };
}

/** The pose the taxi starts a drive shot at: { x, z, heading, speed }. */
export function driveStart(preset) {
  const p = pathAhead(preset.path, preset.path[0][0], preset.path[0][1], preset.start.along);
  return { x: p.x, z: p.z, heading: p.heading, speed: preset.start.speed };
}


/** A polyline with each inner corner replaced by an arc of `radius` m (fewer if the legs are short), 8 points an arc. */
export function roundCorners(points, radius) {
  const out = [points[0]];
  for (let i = 1; i < points.length - 1; i++) {
    const [ax, az] = points[i - 1], [bx, bz] = points[i], [cx, cz] = points[i + 1];
    const l1 = Math.hypot(bx - ax, bz - az), l2 = Math.hypot(cx - bx, cz - bz);
    const u1 = [(bx - ax) / l1, (bz - az) / l1], u2 = [(cx - bx) / l2, (cz - bz) / l2];
    const turn = Math.acos(clamp(u1[0] * u2[0] + u1[1] * u2[1], -1, 1));
    if (turn < .05) { out.push(points[i]); continue; }
    const cut = Math.min(radius * Math.tan(turn / 2), l1 * .45, l2 * .45);
    const p0 = [bx - u1[0] * cut, bz - u1[1] * cut], p1 = [bx + u2[0] * cut, bz + u2[1] * cut];
    // (a quadratic curve through the corner: close to the arc and tangent to both legs)
    for (let k = 0; k <= 8; k++) {
      const t = k / 8, m = 1 - t;
      out.push([m * m * p0[0] + 2 * m * t * bx + t * t * p1[0], m * m * p0[1] + 2 * m * t * bz + t * t * p1[1]]);
    }
  }
  out.push(points[points.length - 1]);
  return out;
}

// ------------------------------------------------------------------- the story: who is out of the race
// The trailer's scenes in story order (trailer/shots.json). A car that wrecks in a scene is out of the race for every
// scene after it: index.js reads outOfRace(scene) for a race preset and takes that car off the course (race.test
// daxGone), and ?wrecked=dax does the same for any shot.
export const STORY = Object.freeze(['S01', 'S02', 'S03', 'S04', 'S05', 'S06', 'S07', 'S08', 'S09', 'S10', 'S11', 'S12', 'S13', 'S14', 'S15',
  'S16', 'S17', 'S18', 'S19', 'S20', 'S21', 'S22', 'S23', 'S24', 'S25', 'S26', 'S27', 'S28', 'S29', 'S30', 'S31', 'S32', 'S33', 'S34', 'S35', 'S36', 'S37']);
export const WRECKS = Object.freeze([Object.freeze({ car: 'dax', scene: 'S28', preset: 'dax-wreck' })]);

/** The cars out of the race in `scene` (they wrecked in an earlier scene): ['dax'] from S29 on. */
export function outOfRace(scene, params = null) {
  const at = STORY.indexOf(scene);
  const out = new Set(at < 0 ? [] : WRECKS.filter((w) => STORY.indexOf(w.scene) < at).map((w) => w.car));
  for (const car of (params?.get?.('wrecked') ?? '').split(',').filter(Boolean)) out.add(car);
  return [...out];
}

// ------------------------------------------------------------------- the wreck on the race route
/** Dax's wreck in road terms: the route metre and offset of the start, the taxi's start and its lane through the shot. */
export function wreckPlan(preset, sim) {
  const T = preset.taxi, s0 = preset.wreck.s0;
  const restA = s0 + (sim.rest.a - (sim.params.a0 ?? 0));
  return { daxS0: s0, taxiS0: s0 - T.behind, restS: restA,
    /** The taxi's lane (route metres right) at its route metre s: out to `pass` round the wreck, back after. */
    lane(s) {
      const a = restA - T.passFrom, b = restA + T.passTo;
      if (s <= a - 20 || s >= b + 25) return T.lane;
      const k = s < a ? (s - (a - 20)) / 20 : s > b ? 1 - (s - b) / 25 : 1;
      const e = clamp(k, 0, 1);
      return T.lane + (T.pass - T.lane) * e * e * (3 - 2 * e);
    } };
}

// ------------------------------------------------------------------- the preload (no pop-in)
/**
 * The ground points the city must have loaded before the first frame of a take: along what the taxi will drive and
 * where the camera will stand, every `step` m. ctx: { road(a, c) → { x, z } (race shots), car? }.
 * Returns [{ x, z }].
 */
export function preloadPoints(preset, rig, ctx = {}, step = 45) {
  const pts = [];
  const add = (x, z) => { if (Number.isFinite(x) && Number.isFinite(z)) pts.push({ x, z }); };
  if (preset.kind === 'drive') {
    const p0 = preset.start.along, p1 = p0 + preset.duration * preset.want * 1.25;
    for (let a = p0; a <= p1; a += step) { const p = pathAhead(preset.path, preset.path[0][0], preset.path[0][1], a); add(p.x, p.z); }
  } else if (preset.kind === 'start') {
    // (the race start, drift-takes-2: the grid and the road the field launches up)
    for (let a = preset.grid.start - 40; a <= preset.grid.start + (preset.grid.ahead ?? 160); a += step) { const p = ctx.road?.(a, 0); if (p) add(p.x, p.z); }
  } else if (preset.kind === 'wreck' || preset.kind === 'race') {
    const s0 = (preset.wreck?.s0 ?? 300) - (preset.taxi?.behind ?? 30), s1 = s0 + preset.duration * 32;
    for (let s = s0; s <= s1; s += step) { const p = ctx.road?.(s, 0); if (p) add(p.x, p.z); }
  }
  // the camera's own eye, where it does not follow the car
  for (let t = 0; t <= preset.duration; t += preset.duration / 6) {
    if (rig.kind === 'follow') break;
    try { const c = cameraPose(rig, { t, car: ctx.car ?? { x: pts[0]?.x ?? 0, y: 0, z: pts[0]?.z ?? 0, heading: 0 }, dax: null, road: ctx.road, ground: null }, preset.duration); add(c.eye[0], c.eye[2]); } catch {}
  }
  return pts;
}
