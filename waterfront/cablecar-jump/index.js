// The cable car jump (owner's trailer storyboard, 2026-11-30): the Hyde St crest at Chestnut St (crest.mjs,
// graded in world.mjs), the running-board riders who look up and gasp when a car flies over (riders.js, every
// game), the driver who lifts in his seat in big air (air-lift.mjs, vehicle.js), and the trailer preset:
//
//   ?trailer=cablecar-jump[&cam=front|side|drone|inside]   (with &tune=race for the race taxi)
//
// The preset stages the taxi on Hyde St just north of Lombard St in the west lane, a cable car (car 1) on the
// first block below Chestnut St climbing toward the crest, and the other cars far off on Powell St. It runs
// the taxi at TRAILER.speed to the lip (towed, as the specs do), lets it fly and land on the game's own car
// step, holds the cable car so it is under the taxi's apex (it moves at the cable speed all the while), and
// slides Dax's Riptide Spider round the corner from Chestnut St onto Hyde St behind the taxi just after it
// lands (a scripted beat of this preset only: race and story code are untouched). The camera is one of four
// trailer angles. Without ?perf it plays by itself, then again from the next angle; with ?perf a script
// drives it frame by frame (window.__trailer, work/cablecar-jump/trailer/record.mjs).
//   &pre=<s>: a longer run-up (trailer requests R1). The cable car climbs at cable speed for `pre` seconds before
//   the taxi reaches the lip; the taxi waits at its start, below the crest, and is let go on time (run.mjs).
// In the preset the riders film the taxi with their phones before the jump and cheer after the landing, one of
// them still filming (riders.js crowd; R2). Dax and the pinned cable car are drawn between sim steps (R4).
//
// main.js: attachCablecarJump(ctx) once; drive(car) at the top of each fixed step; frame(dt, alpha) after the view.
import * as T from 'three';
import { hydeRoute, lipMetre, HYDE_NODES } from './crest.mjs';
import { createBoardRiders } from './riders.js';
import { raceAutopilot } from '../race/autopilot.mjs';
import { poseAt } from '../cable-car/route.mjs';
import { CABLE_SPEED } from '../cable-car/route.mjs';
import { restingSuspension, wheelSupports } from '../suspension.mjs';
import { makeCar } from '../../src/sim/car.ts';
import { runUp, lerpPose } from './run.mjs';
import { attachCaliforniaJump } from '../california-jump/index.js';

const DAX_PAINT = '#d4127a';
// The front camera (Hyde metres past the apex, metres right of travel, height; aim; vertical field of view).
// ?frontBack=..&frontSide=..&frontFov=.. move it for a take.
const FRONT = (() => {
  const q = typeof location !== 'undefined' ? new URLSearchParams(location.search) : new URLSearchParams();
  const n = (k, d) => (Number.isFinite(parseFloat(q.get(k))) ? parseFloat(q.get(k)) : d);
  return { back: n('frontBack', 40), side: n('frontSide', 0.2), h: n('frontH', 1.5), aimU: n('frontAimU', -4), aimD: n('frontAimD', 1.2), aimH: n('frontAimH', 5.0), fov: n('frontFov', 20) };
})(); // (race/index.js DAX_PAINT: his Riptide Spider)

export const TRAILER = Object.freeze({
  id: 'cablecar-jump',
  /** The taxi's speed to the lip (m/s), the start (m short of the lip) and its lane (m, + right of travel: over the
   *  inbound track at -1.75, a half metre in from it to keep clear of the cars parked at Chestnut St). */
  speed: 40, start: 80, lane: -1.25,
  /** The apex, m past the lip at `speed` (crest.spec-node.mjs measures it; it scales with speed^2). */
  apex: 27.7,
  /** The cable car pinned under the apex: its id, and the other cars' places (route metres, Powell St). */
  car: 1, away: Object.freeze([300, 700, 1100, 5900, 6400]),
  /** Dax: starts round the corner when the taxi is this far short of the lip; corner and run speeds (m/s). */
  daxCue: 14, daxCorner: 19, daxRun: 27, daxSlip: 0.62,
  /** Seconds of the shot (from the run start). */
  length: 7.2,
  cams: Object.freeze(['front', 'side', 'drone', 'inside']),
});

export function attachCablecarJump({ params, scene, camera, ground, cablecars, roads, createDaxView = null, createCarView = null, get, place, traffic = null, obstacles = null, taxiView = null, parked = null, streetLife = null }) {
  // ?trailer=california-jump: the jump at California St and Powell St (california-jump/index.js), the same hooks
  if (params.get('trailer') === 'california-jump') return attachCaliforniaJump({ params, scene, camera, ground, cablecars, roads, get, place, traffic, createCarView, obstacles, taxiView, parked, streetLife });
  const riders = createBoardRiders(scene, cablecars);
  let dax = null; // { view, c, springs, s, active }
  const on = params.get('trailer') === TRAILER.id;
  const perf = params.has('perf');
  const S = on ? setup() : null;
  // (R1: seconds the taxi waits at its start after the run begins, so the run-up lasts `pre` s to the lip)
  const R = runUp({ pre: params.get('pre'), start: TRAILER.start, speed: TRAILER.speed, length: TRAILER.length });
  let phase = on ? 'stage' : 'off', t = 0, cam = [...TRAILER.cams, 'board', 'cab'].includes(params.get('cam')) ? params.get('cam') : 'front', staged = 0, taxiU = -Infinity, landedAt = null, airAt = null, peak = 0, peakU = null, minClear = Infinity, ccU = null;
  const look = new T.Vector3(), eye = new T.Vector3(), smoothEye = new T.Vector3(), smoothLook = new T.Vector3();
  let smoothed = false, sideEye = null;
  // A camera spot clear of parked cars and street furniture near Hyde metre u (past the lip), offset d, height h.
  function clearSpot(u, d, h) {
    for (const du of [0, 2, -2, 4, -4, 6, -6, 9, -9, 12, -12]) {
      const p = S.route.at(S.lip + u + du, d);
      const near = (obstacles?.({ x: p.x, z: p.z, y: ground(p.x, p.z) }) ?? []).some((o) => Math.hypot(o.x - p.x, o.z - p.z) < (o.r ?? 0.5) + 2.6);
      if (!near) return new T.Vector3(p.x, ground(p.x, p.z) + h, p.z);
    }
    const p = S.route.at(S.lip + u, d);
    return new T.Vector3(p.x, ground(p.x, p.z) + h, p.z);
  }

  function setup() {
    const { route, marks } = hydeRoute(roads);
    const lip = lipMetre(marks);
    const lane = { ...route, lane: () => TRAILER.lane };
    // the inbound cable track along Hyde St: cable route metre at each Hyde metre (s falls as u grows)
    const cr = cablecars.route, at0 = route.at(lip, TRAILER.lane);
    let s0 = cr.outbound, bd = Infinity;
    for (let s = cr.outbound; s < cr.length; s += 0.25) { const p = poseAt(cr, s), d = Math.hypot(p.x - at0.x, p.z - at0.z); if (d < bd) { bd = d; s0 = s; } }
    // Dax's path: along Chestnut St from the west, round the corner, north down Hyde St in the east lane
    const node = roads.nodes.find((n) => n.id === HYDE_NODES.chestnut);
    const edge = roads.edges.find((e) => e.name === 'Chestnut St' && (e.a === node.id || e.b === node.id) && e.points.some(([x]) => x < node.x - 20));
    const pts = edge.a === node.id ? edge.points.slice().reverse() : edge.points.slice();
    const west = pts[0], dx = node.x - west[0], dz = node.z - west[1], L = Math.hypot(dx, dz), ux = dx / L, uz = dz / L;
    const path = [];
    for (let k = 70; k >= 9; k -= 1) path.push([node.x - ux * k + uz * 1.8, node.z - uz * k - ux * 1.8]);
    const a = path.at(-1), b = route.at(marks.chestnut, 1.9), c = route.at(marks.chestnut + 14, 1.9);
    for (let k = 1; k <= 24; k++) { const q = k / 24, m = 1 - q; path.push([m * m * a[0] + 2 * m * q * b.x + q * q * c.x, m * m * a[1] + 2 * m * q * b.z + q * q * c.z]); }
    for (let u = 15; u <= 150; u += 1) { const p = route.at(marks.chestnut + u, 1.9); path.push([p.x, p.z]); }
    const cum = [0];
    for (let i = 1; i < path.length; i++) cum.push(cum[i - 1] + Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]));
    const corner = cum[70 - 9 + 12];
    return { route, marks, lip, lane, s0, path, cum, corner, uOf: (x, z) => route.nearest(x, z).s - lip };
  }
  function pathAt(d) {
    const { path, cum } = S;
    let i = 1;
    while (i < cum.length - 1 && cum[i] < d) i++;
    const q = Math.max(0, Math.min(1, (d - cum[i - 1]) / (cum[i] - cum[i - 1] || 1)));
    const [x0, z0] = path[i - 1], [x1, z1] = path[i];
    return { x: x0 + (x1 - x0) * q, z: z0 + (z1 - z0) * q, heading: Math.atan2(x1 - x0, -(z1 - z0)) };
  }
  const apexU = () => TRAILER.apex * (TRAILER.speed / 40) ** 2;
  // Traffic on Hyde St between Lombard St and Bay St goes elsewhere on its own path for the shot.
  function clearTraffic() {
    if (!traffic) return;
    const inside = (x, z) => { const n = S.route.nearest(x, z); return n.dist < 16 && n.s > -25 && n.s < S.route.length + 25; };
    const hub = S.route.at(S.marks.chestnut);
    for (const v of traffic.vehicles) {
      if (v.taken) continue;
      // (a car already on this part of Hyde St, or one near the crest whose next 80 m turn onto it from a cross street)
      const L = v.path.length;
      let enters = inside(v.state.x, v.state.z);
      if (!enters && Math.hypot(v.state.x - hub.x, v.state.z - hub.z) < 260) {
        for (let d = 8; d <= 80 && !enters; d += 8) { const q = v.path.at((v.s + d) % L, v.path.lane((v.s + d) % L)); enters = inside(q.x, q.z); }
      }
      if (!enters) continue;
      for (let k = 1; k < 24; k++) {
        const s = (v.s + (k * L) / 24) % L, p = v.path.at(s, v.path.lane(s));
        if (inside(p.x, p.z) || Math.hypot(p.x - S.route.at(S.marks.chestnut).x, p.z - S.route.at(S.marks.chestnut).z) < 220) continue;
        v.s = s; v.state = { ...makeCar(p.x, p.z, p.heading, ground(p.x, p.z)), speed: v.cruise }; v.hitTime = 0;
        break;
      }
    }
  }
  function pinCars(u) {
    ccU = u;
    const pins = { [TRAILER.car]: { s: S.s0 - u, v: CABLE_SPEED } };
    TRAILER.away.forEach((s, i) => { pins[i + 2] = { s, v: 0 }; });
    cablecars.pin(pins);
  }
  function startPose() {
    const p = S.route.at(S.lip - TRAILER.start, TRAILER.lane);
    return { x: p.x, z: p.z, heading: p.heading, y: ground(p.x, p.z) };
  }
  function run(which) {
    if (!on) return false;
    if (which && [...TRAILER.cams, 'board', 'cab'].includes(which)) cam = which;
    phase = 'run'; t = 0; sideEye = null; taxiU = -TRAILER.start; landedAt = null; airAt = null; peak = 0; peakU = null; minClear = Infinity; smoothed = false;
    place(startPose());
    if (dax) { dax.active = false; dax.d = 0; dax.c = null; dax.prev = null; dax.view.setVisible(false); }
    return true;
  }
  if (on && createDaxView) createDaxView().then((view) => {
    view.setVisible(false);
    view.setPaint?.(DAX_PAINT);
    dax = { view, d: 0, v: TRAILER.daxCorner, active: false, c: null, springs: null, prev: null };
  }).catch(() => {});

  // (Dax on his path: speed, the slide's angle and the ground under him)
  function stepDax(dt) {
    if (!dax?.active) return;
    const turning = dax.d > S.corner - 26 && dax.d < S.corner + 6;
    dax.prev = dax.c;
    dax.v += ((turning ? TRAILER.daxCorner : TRAILER.daxRun) - dax.v) * (1 - Math.exp(-dt * 1.6));
    dax.d += dax.v * dt;
    const p = pathAt(dax.d), q = pathAt(dax.d + 3);
    // (the tail out to the right in the left turn: the nose points into the corner, then he catches it)
    const into = dax.d - (S.corner - 22), slip = into < 0 ? 0 : into < 14 ? TRAILER.daxSlip * Math.min(1, into / 6) : TRAILER.daxSlip * Math.max(0, 1 - (into - 14) / 18);
    const heading = Math.atan2(q.x - p.x, -(q.z - p.z)) - slip;
    const fx = Math.sin(heading), fz = -Math.cos(heading);
    const y = ground(p.x, p.z), pitch = Math.atan2(ground(p.x + fx * 1.3, p.z + fz * 1.3) - ground(p.x - fx * 1.3, p.z - fz * 1.3), 2.6);
    dax.c = { x: p.x, y, z: p.z, heading, pitch, roll: -slip * 0.05, speed: dax.v, lateral: dax.v * Math.sin(slip), steer: slip > 0.05 ? 0.35 : 0.05, grounded: true, yawRate: 0, vy: 0 };
    dax.springs ??= restingSuspension(wheelSupports(dax.c, () => 0));
  }

  function aimCamera(dt) {
    const car = get().car, cr = cablecars.pose(TRAILER.car);
    if (!cr) return;
    const at = (u, d = 0, h = 0) => { const p = S.route.at(S.lip + u, d); return eye.set(p.x, ground(p.x, p.z) + h, p.z).clone(); };
    let fov = 50, e, l;
    const taxi = new T.Vector3(car.x, car.y + 0.8, car.z), ccTop = new T.Vector3(cr.x, cr.y + 2.2, cr.z);
    const A = apexU();
    if (cam === 'front') {
      // low in the street below the cable car, looking up the hill at the lip: the taxi comes over the crest,
      // over the cable car and over the camera
      // (long lens, as the owner's reference picture: far down the hill and east of the tracks, so the cable car fills
      //  about a third of the frame at the jump and the taxi comes past on its right, toward the lens)
      e = at(A + FRONT.back, FRONT.side, FRONT.h); l = at(A + FRONT.aimU, FRONT.aimD, FRONT.aimH); fov = FRONT.fov;
    } else if (cam === 'side') {
      // street level on the east pavement across from the cable car, looking west at its side
      // (from up the hill, so the bay and Alcatraz are behind the jump; head high, over the parked cars' roofs)
      e = sideEye ??= clearSpot(A - 18, 5.4, 3.4); l = at(A + 10, -4.5, 3.2); fov = 54;
      l.lerp(taxi, Math.max(0, Math.min(0.3, 1 - Math.abs(taxiU - A) / 45)));
    } else if (cam === 'drone') {
      // a drone high over Hyde St down the hill, looking up at the crest, easing in toward it
      const u = A + 48 - 16 * Math.min(1, t / R.length);
      e = at(u, -2.5, 30); l = at(A - 6, -1, 3).lerp(taxi, taxiU < A + 12 ? 0.25 : 0); fov = 34;
    } else if (cam === 'cab') {
      // (a still of the taxi's driver, for the pictures: level with the cab, off its left side)
      const fx = Math.sin(car.heading), fz = -Math.cos(car.heading);
      e = new T.Vector3(car.x + fz * 3.6 + fx * 0.6, car.y + 1.5, car.z - fx * 3.6 + fz * 0.6); l = new T.Vector3(car.x, car.y + 1.05, car.z); fov = 45;
    } else if (cam === 'board') {
      // (a still of the running-board riders, for the pictures: close, beside the car)
      e = cablecars.worldSpot(TRAILER.car, [4.2, 2.1, 0.4]); l = cablecars.worldSpot(TRAILER.car, [1.3, 1.7, -2.4]); fov = 50;
    } else {
      // inside the cable car: on the front bench of the open grip car, looking forward and up the hill to the crest
      e = cablecars.worldSpot(TRAILER.car, [0.5, 1.68, -3.1]);
      const ahead = cablecars.worldSpot(TRAILER.car, [0.1, 7.5, -22]);
      l = ahead.lerp(taxi, taxiU > -12 && taxiU < A + 8 ? 0.25 : 0); fov = 72; // (a low tilt: the roof never hides the taxi)
    }
    if (!smoothed) { smoothEye.copy(e); smoothLook.copy(l); smoothed = true; }
    const fixed = cam === 'inside' || cam === 'board' || cam === 'cab';
    const k = fixed ? 1 : 1 - Math.exp(-Math.max(0, dt) * 9);
    smoothEye.lerp(e, fixed ? 1 : k); smoothLook.lerp(l, fixed ? 1 : k);
    camera.position.copy(smoothEye);
    camera.up.set(0, 1, 0);
    camera.lookAt(smoothLook);
    if (camera.fov !== fov) { camera.fov = fov; camera.updateProjectionMatrix(); }
  }

  // R2: the riders' crowd moment in the preset: phones up while the taxi comes, a cheer after it lands.
  function crowd() {
    if (phase !== 'run') return null;
    const cheer = landedAt !== null && t - landedAt > 0.25;
    return { film: !cheer, cheer, keep: 1 };
  }

  const api = {
    active: () => phase !== 'off',
    /** At the top of each fixed step: the scripted taxi ({ car, input }) or null (the player drives). */
    drive(car) {
      if (phase === 'off') return null;
      if (phase === 'stage') {
        // hold the taxi at the start, the cars pinned, while the city round it streams in
        if (staged === 0) place(startPose());
        staged++;
        pinCars(apexU() + CABLE_SPEED * (R.hold + (TRAILER.start + apexU()) / TRAILER.speed));
        if (staged % 20 === 1) clearTraffic();
        if (!perf && staged > 180) run();
        return { car: get().car, input: { throttle: 0, steer: 0, brake: 1, actions: 0 } };
      }
      const DT = 1 / 60;
      t += DT;
      clearTraffic(); // (every step: a car from a cross street never reaches the shot)
      if (t <= R.hold) {
        // (R1: the taxi waits at its start, the cable car climbing toward the crest; let go at t = hold)
        pinCars(apexU() + CABLE_SPEED * (R.hold - t + (TRAILER.start + apexU()) / TRAILER.speed));
        taxiU = -TRAILER.start;
        if (!perf && t > R.length) { cam = TRAILER.cams[(TRAILER.cams.indexOf(cam) + 1) % TRAILER.cams.length]; run(); }
        return { car: { ...car, speed: 0, lateral: 0, yawRate: 0 }, input: { throttle: 0, steer: 0, brake: 1, actions: 0 } };
      }
      const near = S.route.nearest(car.x, car.z);
      taxiU = near.s - S.lip;
      let c = car;
      if (taxiU < -2) {
        // (towed on its line to the lip, as the specs tow it: the speed, the heading along Hyde St, no slide)
        const p = S.route.at(near.s, TRAILER.lane), k = Math.min(1, 6 * DT);
        const dh = Math.atan2(Math.sin(p.heading - car.heading), Math.cos(p.heading - car.heading));
        c = { ...car, x: car.x + (p.x - car.x) * k, z: car.z + (p.z - car.z) * k, heading: car.heading + dh * k * 2, speed: TRAILER.speed, lateral: 0, yawRate: 0 };
      }
      // the cable car: under the apex when the taxi gets there, at the cable speed throughout
      const A = apexU();
      if (taxiU < A) pinCars(A + CABLE_SPEED * Math.max(0, (A - taxiU) / Math.max(5, TRAILER.speed)));
      else pinCars(ccU - CABLE_SPEED * DT);
      // flight record (for the report and the specs of the in-game run)
      const over = c.y - ground(c.x, c.z);
      if (!c.grounded && taxiU > -5) {
        airAt ??= t;
        if (over > peak) { peak = over; peakU = taxiU; }
        // (the tyres over the roof where the taxi is, while their footprints overlap along the street)
        const cr = cablecars.pose(TRAILER.car);
        if (cr && Math.abs((c.x - cr.x) * cr.tx + (c.z - cr.z) * cr.tz) < 4.2 + 2.3) minClear = Math.min(minClear, c.y - (ground(c.x, c.z) + cablecars.lift(c.x, c.z) + 3.2));
      } else if (airAt !== null && landedAt === null) { if (t - airAt > 0.4) landedAt = t; else airAt = null; }
      if (dax && !dax.active && taxiU > -TRAILER.daxCue) { dax.active = true; dax.d = 0; dax.v = TRAILER.daxCorner; dax.view.setVisible(true); }
      stepDax(DT);
      const ap = raceAutopilot(S.lane, c, near, { lateral: 17, cruise: TRAILER.speed, drift: false, boost: false });
      const after = landedAt !== null && t - landedAt > 1.2;
      const input = { throttle: taxiU < 0 ? ap.throttle : after ? 0 : 0.5, steer: ap.steer, brake: after ? 0.35 : 0, actions: 0 };
      if (!perf && t > R.length) { cam = TRAILER.cams[(TRAILER.cams.indexOf(cam) + 1) % TRAILER.cams.length]; run(); }
      return { car: c, input };
    },
    /** Each frame, after the game's camera: the riders, Dax's car and the trailer camera. */
    frame(dt, alpha = 1) {
      // (R4: the pinned cable car and Dax drawn between sim steps, as main.js draws the taxi)
      if (phase !== 'off') cablecars.setAlpha?.(alpha);
      const car = get().car;
      const bodies = [{ key: 'taxi', x: car.x, y: car.y, z: car.z, grounded: car.grounded !== false }];
      if (dax?.active && dax.c) {
        const d = lerpPose(dax.prev, dax.c, alpha);
        bodies.push({ key: 'dax', x: d.x, y: d.y, z: d.z, grounded: true });
        dax.view.update(d, dax.springs, dt, false, 0);
        dax.view.occupants?.update(dt, { driverSeated: true, steer: d.steer });
      }
      for (const v of get().others ?? []) bodies.push(v);
      if (phase !== 'off') aimCamera(dt);
      riders.frame(dt, camera, bodies, crowd());
    },
    info() {
      return { phase, t: +t.toFixed(3), cam, taxiU: +taxiU.toFixed(2), airAt, landedAt, peak: +peak.toFixed(2), peakU: peakU === null ? null : +peakU.toFixed(1),
        pre: R.pre, hold: +R.hold.toFixed(3), length: +R.length.toFixed(2),
        minClear: Number.isFinite(minClear) ? +minClear.toFixed(2) : null, cableU: ccU === null ? null : +ccU.toFixed(2), dax: dax ? { active: dax.active, d: +dax.d.toFixed(1), slip: dax.c ? +(dax.c.lateral / Math.max(1, dax.v)).toFixed(2) : 0 } : null,
        lift: +(get().lift ?? 0).toFixed(3), riders: riders.info(),
        eye: camera.position.toArray().map((v) => +v.toFixed(1)), cable: (({ x, y, z }) => [+x.toFixed(1), +y.toFixed(1), +z.toFixed(1)])(cablecars.pose(TRAILER.car) ?? { x: 0, y: 0, z: 0 }) };
    },
    run,
    /** (tests) the obstacles the car step meets within r m of (x, z). */
    obstaclesNear(x, z, r = 4) { return (obstacles?.({ x, z, y: ground(x, z), heading: 0, speed: 0 }) ?? []).filter((o) => Math.hypot(o.x - x, o.z - z) < r + (o.r ?? 0)).map((o) => ({ ...o, body: undefined })); },
  };
  // (window.__trailer belongs to the trailer-shots presets when ?trailer names one of theirs: no shadowing)
  if (on || perf) window.__cablecarJump = api;
  if (on || (perf && !params.has('trailer'))) window.__trailer = api;
  return api;
}
