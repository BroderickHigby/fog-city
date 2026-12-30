import * as THREE from 'three';
import { Builder, rgb } from '../marina-landmarks/geometry.js';
import { caltrainTracks } from './yard.mjs';

// Caltrain trains at 4th and King (owner, voice ride 2026-12-30: "It would be cute if there's some
// Caltrains parked there or coming and going"). Since the 2024 electrification the line runs Stadler
// KISS bilevel electric trains: silver-grey cars with a red skirt band, two decks of dark windows and
// a sloped cab at each end. Here a train is six 26 m cars.
//
// Cheap to draw: one car shape for cab cars and one for the cars between, each an InstancedMesh, so
// every train (parked and moving) costs two draw calls in all. Two trains run in and out on the main
// line (Tracks 5 and 6 to 16th Street), on a fixed timetable from the game clock; four stand parked.
export const CAR_M = 26;
export const CARS = 6;
const TRAIN_M = CAR_M * CARS;
const RAIL_TOP = .26;
/** Builder.box takes a compass heading; the car is built along +x, which is east. */
const EAST = Math.PI / 2;

/** Routes from the buffer stops out along the main line, by OpenStreetMap way, in order. */
export const ROUTES = Object.freeze({
  track6: ['osm-way-608569202', 'osm-way-639288279', 'osm-way-639288277', 'osm-way-110353426', 'osm-way-639288278'],
  track5: ['osm-way-608569194', 'osm-way-769520890', 'osm-way-639288275', 'osm-way-119709593', 'osm-way-119709592', 'osm-way-1031079613'],
});
/** Parked trains: a station track (its buffer end first) or a yard track. */
const PARKED = ['osm-way-26189869', 'osm-way-26189882', 'osm-way-37311502', 'osm-way-119709565'];
/** Past the last surveyed point the line runs on into its cutting toward the 22nd Street tunnel. */
const RUN_OFF = 260, SINK = 9;

const byId = new Map(caltrainTracks.map(t => [t.id, t]));
const same = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < .05;

/** The ways joined end to end into one polyline, each turned to meet the last. */
export function joinWays(ids) {
  let line = [];
  for (const id of ids) {
    let pts = byId.get(id)?.points;
    if (!pts) throw new Error('no track ' + id);
    if (line.length) {
      const end = line.at(-1);
      if (same(pts.at(-1), end)) pts = [...pts].reverse();
      else if (!same(pts[0], end)) throw new Error(id + ' does not meet the route');
      pts = pts.slice(1);
    }
    line = line.concat(pts.map(p => [...p]));
  }
  return line;
}

/** A polyline measured by distance: at(s) gives [x, z] (clamped, or run on straight past the end). */
export function measured(points, runOff = 0) {
  const cum = [0];
  for (let i = 1; i < points.length; i++) cum.push(cum[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
  const length = cum.at(-1);
  const [px, pz] = points.at(-2), [qx, qz] = points.at(-1), L = Math.hypot(qx - px, qz - pz) || 1;
  function at(s) {
    if (s <= 0) return [...points[0]];
    if (s >= length) { const d = Math.min(s, length + runOff) - length; return [qx + (qx - px) / L * d, qz + (qz - pz) / L * d]; }
    let lo = 0, hi = cum.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] <= s) lo = m; else hi = m; }
    const t = (s - cum[lo]) / (cum[hi] - cum[lo] || 1), a = points[lo], b = points[hi];
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  }
  return { at, length, end: length + runOff };
}

/**
 * Where the nose of a moving train stands (metres from the buffer stop) at time t of its cycle, or null
 * while it is away down the line. It comes in, waits at the platform, leaves and is gone a while.
 */
export function timetable(end, { stop = 6, vmax = 17, accel = .6, dwell = 150, away = 90 } = {}) {
  const D = end - stop, ramp = vmax * vmax / (2 * accel);
  const cruise = Math.max(0, D - 2 * ramp), tRamp = vmax / accel, run = 2 * tRamp + cruise / vmax;
  // Distance covered after time u of one run (accelerate, cruise, brake).
  const covered = u => u <= tRamp ? .5 * accel * u * u
    : u <= tRamp + cruise / vmax ? ramp + (u - tRamp) * vmax
    : D - .5 * accel * (run - u) ** 2;
  const period = run + dwell + run + away;
  return {
    period,
    nose(t) {
      const u = ((t % period) + period) % period;
      if (u < run) return end - covered(u); // coming in
      if (u < run + dwell) return stop;
      if (u < run + dwell + run) return stop + covered(u - run - dwell); // going out
      return null;
    },
  };
}

/** One car's shape, along +x, centred on x = 0, standing on y = 0 (the rail head). `cab`: a driving cab at +x. */
export function carGeometry(cab) {
  const b = new Builder(), H = CAR_M / 2, W = 1.45;
  const silver = rgb('#c3c7c9'), red = rgb('#b3262d'), glass = rgb('#1f262c'), skirt = rgb('#3b3f42');
  const roof = rgb('#8d9296'), door = rgb('#9aa0a3'), bogie = rgb('#2a2c2e'), lamp = rgb('#fff3c4');
  const nose = cab ? 2.4 : 0, x1 = H - nose;
  const bands = [[.55, .95, skirt], [.95, 1.35, red], [1.35, 1.7, silver], [1.7, 2.45, glass], [2.45, 3.0, silver], [3.0, 3.75, glass], [3.75, 4.3, silver]];
  for (const s of [-1, 1]) {
    for (const [y0, y1, c] of bands) b.quadFacing([-H, y0, s * W], [x1, y0, s * W], [x1, y1, s * W], [-H, y1, s * W], c, [0, 0, s]);
    // Two door pairs each side, a touch proud of the body.
    for (const dx of [-H / 2, H / 2 - nose / 2]) b.quadFacing([dx - .75, .95, s * (W + .01)], [dx + .75, .95, s * (W + .01)], [dx + .75, 2.95, s * (W + .01)], [dx - .75, 2.95, s * (W + .01)], door, [0, 0, s]);
  }
  // Roof: a low crown.
  b.quadFacing([-H, 4.3, -W], [x1, 4.3, -W], [x1, 4.55, -W * .6], [-H, 4.55, -W * .6], roof, [0, 1, -1]);
  b.quadFacing([-H, 4.3, W], [x1, 4.3, W], [x1, 4.55, W * .6], [-H, 4.55, W * .6], roof, [0, 1, 1]);
  b.quadFacing([-H, 4.55, -W * .6], [x1, 4.55, -W * .6], [x1, 4.55, W * .6], [-H, 4.55, W * .6], roof, [0, 1, 0]);
  // Ends.
  b.quadFacing([-H, .55, -W], [-H, .55, W], [-H, 4.55, W], [-H, 4.55, -W], roof, [-1, 0, 0]);
  if (cab) {
    // The sloped cab: a raked windscreen over a red nose with two lamps.
    const xa = x1, xb = H;
    for (const s of [-1, 1]) b.quadFacing([xa, .55, s * W], [xb, .55, s * W * .8], [xb - .4, 2.6, s * W * .78], [xa, 4.3, s * W], silver, [0, 0, s]);
    b.quadFacing([xb, .55, -W * .8], [xb, .55, W * .8], [xb, 1.6, W * .8], [xb, 1.6, -W * .8], red, [1, 0, 0]);
    b.quadFacing([xb, 1.6, -W * .8], [xb, 1.6, W * .8], [xb - .4, 2.6, W * .78], [xb - .4, 2.6, -W * .78], silver, [1, 0, 0]);
    b.quadFacing([xb - .4, 2.6, -W * .78], [xb - .4, 2.6, W * .78], [xa, 4.3, W], [xa, 4.3, -W], glass, [1, 1, 0]);
    b.quadFacing([xa, 4.3, -W], [xa, 4.3, W], [xa, 4.55, W * .6], [xa, 4.55, -W * .6], roof, [1, 1, 0]);
    for (const s of [-1, 1]) b.quadFacing([xb + .01, 1.15, s * .9], [xb + .01, 1.15, s * .5], [xb + .01, 1.4, s * .5], [xb + .01, 1.4, s * .9], lamp, [1, 0, 0]);
    // A pantograph on the cab car's roof.
    b.rod([-H + 5, 4.55, -.5], [-H + 6.5, 5.3, 0], .04, bogie, 4);
    b.rod([-H + 6.5, 5.3, 0], [-H + 5, 5.6, 0], .04, bogie, 4);
    b.box(-H + 5, 5.6, 0, .3, 1.6, .05, EAST, bogie);
  } else {
    b.quadFacing([H, .55, W], [H, .55, -W], [H, 4.55, -W], [H, 4.55, W], roof, [1, 0, 0]);
  }
  // Bogies and the dark underframe.
  for (const bx of [-H + 3.2, H - 3.2 - nose / 2]) b.box(bx, -.1, 0, 3.4, 2.4, .65, EAST, bogie);
  b.box(0, .2, 0, CAR_M - 9, 2.5, .35, EAST, bogie);
  return b.geometry();
}

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1), _y = new THREE.Vector3(0, 1, 0);
const HIDDEN = new THREE.Matrix4().makeScale(0, 0, 0);

/** The trains: parked ones placed once, the moving ones moved by update(seconds). */
export function createCaltrainTrains(scene, { ground, shadows = false }) {
  void shadows; // (the trains cast no shadow: that would be two more draw calls in the shadow pass)
  const routes = Object.values(ROUTES).map(ids => measured(joinWays(ids), RUN_OFF));
  const parked = PARKED.map(id => measured(byId.get(id).points));
  const lines = [...routes.map(r => ({ path: r, moving: true })), ...parked.map(p => ({ path: p, moving: false }))];
  const n = lines.length;
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .45, metalness: .35 });
  const cabs = new THREE.InstancedMesh(carGeometry(true), material, 2 * n);
  const middles = new THREE.InstancedMesh(carGeometry(false), material, (CARS - 2) * n);
  for (const [mesh, name] of [[cabs, 'cab cars'], [middles, 'cars']]) {
    mesh.name = 'Caltrain · ' + name;
    mesh.castShadow = false; mesh.receiveShadow = shadows;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    // One fixed sphere round the whole station and line (world metres): the instances move, the bound
    // does not, and hidden cars (scaled to nothing at the origin) must not stretch it to the Ferry Building.
    mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(-340, 0, 2580), 900);
    mesh.frustumCulled = true;
  }
  // The ground along each line, sampled every 4 m once (the moving trains read it every frame).
  const heights = lines.map(({ path }) => {
    const out = [];
    for (let s = 0; s <= path.end + 4; s += 4) {
      const [x, z] = path.at(s), g = ground(x, z);
      out.push((Number.isFinite(g) ? g : 2) - Math.max(0, Math.min(1, (s - path.length) / RUN_OFF)) * SINK);
    }
    return s => out[Math.max(0, Math.min(out.length - 1, Math.round(s / 4)))];
  });

  function place(line, nose) {
    const { path } = lines[line], height = heights[line];
    for (let i = 0; i < CARS; i++) {
      const mesh = i === 0 || i === CARS - 1 ? cabs : middles;
      const slot = i === 0 ? 2 * line : i === CARS - 1 ? 2 * line + 1 : (CARS - 2) * line + i - 1;
      if (nose === null) { mesh.setMatrixAt(slot, HIDDEN); continue; }
      const a = nose + i * CAR_M, [ax, az] = path.at(a), [bx, bz] = path.at(a + CAR_M);
      // Car 0's cab faces the buffer stop (down the path), the last car's faces out along the line.
      const back = i === 0, dx = back ? ax - bx : bx - ax, dz = back ? az - bz : bz - az;
      _q.setFromAxisAngle(_y, Math.atan2(-dz, dx));
      _p.set((ax + bx) / 2, (height(a) + height(a + CAR_M)) / 2 + RAIL_TOP, (az + bz) / 2);
      mesh.setMatrixAt(slot, _m.compose(_p, _q, _s));
    }
  }
  const timetables = routes.map(r => timetable(r.end));
  for (let k = 0; k < parked.length; k++) place(routes.length + k, 6 + 9 * k % 20);
  for (let k = 0; k < routes.length; k++) place(k, null);

  const group = new THREE.Group();
  group.name = 'Caltrain · trains';
  group.add(cabs, middles);
  scene.add(group);
  return {
    group, cabs, middles, timetables,
    /** Move the running trains to the game clock (seconds). */
    update(seconds) {
      for (let k = 0; k < routes.length; k++) place(k, timetables[k].nose(seconds + k * timetables[k].period / 2));
      cabs.instanceMatrix.needsUpdate = middles.instanceMatrix.needsUpdate = true;
    },
    noseAt: (k, seconds) => timetables[k].nose(seconds + k * timetables[k].period / 2),
  };
}
