// The top of Telegraph Hill round Coit Tower: the parking loop of Telegraph Hill Blvd with its
// painted stalls on the tower side, a granite kerb on that side and the rubble-stone parapet on
// the downhill side, and the bronze Columbus statue on its granite plinth in the parking court
// below the north stair. Pioneer Park's trees are waterfront/coit-park/crowns.json (placed by world.mjs).
// Road centre lines: public/tiles/sf/roads.json, Telegraph Hill Blvd (c12479001, c12479002),
// widthM 11. Coordinates: Fog City metres (+x east, +z south).
// Second pass (coit-tower-2): cars in two thirds of the stalls, visitors at the parapet, in the
// court and on the north stair, two coin telescopes at the parapet, and the close-up concrete of
// the tower (tower-detail.js). The statue figure is its own mesh: options.statue (default true,
// or ?coitStatue=0) hides it and leaves the empty plinth, as the hill has been since June 2020.
import * as T from 'three';
import { STREET_COLORS } from '../fleet-colors.mjs';
import {REAL_CAR_MODELS} from '../street-life/kerb-cars.mjs';
import {pointGrid} from '../street-life/plan.mjs';
import {streetModel} from '../street-vehicles.mjs';
import {parkingShade} from '../parked-detail.mjs';
import {tyreSupport} from '../kerb-physics.mjs';
import {fleetDrawLift} from '../vehicle-ground.mjs';
import {Builder, rgb} from '../marina-landmarks/geometry.js';
import {parkCars} from '../marina-landmarks/cars.js';
import {standingCrowd} from '../park-life/near-crowd.js';
import {personParts, CLOTHES, SKIN} from '../cable-car/model.js';
import {coitPoint, STATUE} from './stair.mjs';
import {addTowerDetail} from './tower-detail.js';
import {createCoitFarTier} from './far-tier.js';
import {FAR_FROM_M, wantFar} from './far.mjs';

export const TOWER = [-1069.89, -769.13];
export const LOOP = [
  [-1070.2,-806.77],[-1061.3,-797.99],[-1032.49,-755.75],[-1028.43,-743.12],[-1027.93,-731.94],
  [-1028.51,-721.56],[-1032.39,-713.89],[-1038.21,-708.07],[-1047.34,-701.47],[-1057.09,-697.78],
  [-1066.73,-698.44],[-1076.13,-701.98],[-1085.85,-709.46],[-1094.08,-718.88],[-1101.43,-730.02],
  [-1111.63,-757.77],[-1121.69,-783.86],
];
const HALF = 5.5;          // half the road width
const STALL = 2.6, DEPTH = 5.0, REACH = 62;
// The Columbus statue's place and heading (and its collider) live in stair.mjs, which the sim world reads.
export {STATUE};

/** Unit normal of segment a->b that points toward the tower. */
function inward(a, b) {
  const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz);
  let nx = -dz / len, nz = dx / len;
  const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2;
  if ((TOWER[0] - mx) * nx + (TOWER[1] - mz) * nz < 0) { nx = -nx; nz = -nz; }
  return [nx, nz, dx / len, dz / len, len];
}

/** Stall lines: [[a, b], ...] across the inner 5 m of the loop, every 2.6 m. */
export function stallLines(loop = LOOP) {
  const lines = [];
  for (let i = 1; i < loop.length; i++) {
    const a = loop[i - 1], b = loop[i], [nx, nz, tx, tz, len] = inward(a, b);
    for (let s = 1.0; s < len - 1.0; s += STALL) {
      const x = a[0] + tx * s, z = a[1] + tz * s;
      if (Math.hypot(x - TOWER[0], z - TOWER[1]) > REACH) continue;
      const edge = [x + nx * (HALF - .15), z + nz * (HALF - .15)];
      lines.push([[edge[0] - nx * DEPTH, edge[1] - nz * DEPTH], edge]);
    }
  }
  return lines;
}

function edgeLine(loop, side) {
  return loop.map((p, i) => {
    const a = loop[Math.max(0, i - 1)], b = loop[Math.min(loop.length - 1, i + 1)];
    const [nx, nz] = inward(a, b);
    return [p[0] + nx * side, p[1] + nz * side];
  });
}

/** The default for the statue: shown. The owner may choose the empty plinth (the real hill since 2020). */
export const SHOW_STATUE = true;

function plinth(b, ground) {
  const {x, z, heading} = STATUE, g = ground(x, z);
  const granite = rgb('#9a958b'), dark = rgb('#7d786f');
  const h = heading * Math.PI / 180;
  // Stepped granite plinth.
  b.box(x, g - .3, z, 3.4, 3.4, .55, h, dark);
  b.box(x, g + .25, z, 2.7, 2.7, .35, h, granite);
  b.box(x, g + .6, z, 2.0, 2.0, 2.3, h, granite);
  b.box(x, g + 2.9, z, 2.3, 2.3, .28, h, dark);
}

/** The bronze figure alone, so a flag can hide it and leave the plinth. */
function statue(b, ground) {
  const {x, z, heading} = STATUE, g = ground(x, z);
  const bronze = rgb('#4e4634'), patina = rgb('#55604f');
  const h = heading * Math.PI / 180;
  // The standing figure (about 3.7 m), cloak over the shoulders, facing the bay.
  const y = g + 3.18, fx = Math.sin(h), fz = -Math.cos(h), sx = -fz, sz = fx;
  const at = (fwd, side, up) => [x + fx * fwd + sx * side, y + up, z + fz * fwd + sz * side];
  b.box(x, y, z, 1.25, 1.25, .16, h, bronze);
  for (const side of [-.2, .2]) {
    b.rod(at(.05, side, .12), at(0, side * .9, 1.65), .15, bronze, 8);
  }
  b.rod(at(0, 0, 1.55), at(0, 0, 2.55), .36, bronze, 10);
  b.rod(at(0, 0, 2.55), at(0, 0, 2.95), .42, bronze, 10);
  b.ball(...at(.02, 0, 3.3), .21, bronze, 1.15, 1);
  b.rod(at(0, 0, 2.95), at(0, 0, 3.1), .1, bronze, 6);
  // Cloak falls behind to the knees.
  b.quad(at(-.25, -.5, 2.95), at(-.25, .5, 2.95), at(-.55, .62, .9), at(-.55, -.62, .9), patina);
  b.quad(at(-.55, -.62, .9), at(-.55, .62, .9), at(-.25, .5, 2.95), at(-.25, -.5, 2.95), patina);
  // Arms: one at the side, one holding the cloak edge forward.
  b.rod(at(0, -.48, 2.9), at(.05, -.55, 1.9), .1, bronze, 6);
  b.rod(at(0, .48, 2.9), at(.35, .5, 2.15), .1, bronze, 6);
}

/** Stall centres: between neighbouring stall lines of one segment, nose to the kerb. */
export function stalls(loop = LOOP) {
  const lines = stallLines(loop), out = [];
  for (let i = 1; i < lines.length; i++) {
    const [a0, b0] = lines[i - 1], [a1, b1] = lines[i];
    const gap = Math.hypot(b1[0] - b0[0], b1[1] - b0[1]);
    if (gap > STALL + .2 || gap < STALL - .2) continue; // a corner between segments
    const x = (a0[0] + b0[0] + a1[0] + b1[0]) / 4, z = (a0[1] + b0[1] + a1[1] + b1[1]) / 4;
    const dx = b0[0] - a0[0], dz = b0[1] - a0[1];
    out.push({x, z, heading: Math.atan2(dx, -dz), row: 'coit', index: out.length});
  }
  return out;
}

function hash01(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  h ^= h >>> 13; h = Math.imul(h, 0x5bd1e995); h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

const CAR_TYPES = ['sedan', 'hatch', 'suv', 'sedan', 'hatch', 'suv', 'pickup'];
/** Two of every three stalls hold a car (seeded, the same every run). */
export function parkedInStalls(list = stalls(), occupancy = .7) {
  return list.filter((s) => hash01('coit:' + s.index) < occupancy).map(s => {
    const type = CAR_TYPES[Math.floor(hash01('coit-m' + s.index) * CAR_TYPES.length)];
    return {...s, type, model: REAL_CAR_MODELS[type],
      colour: STREET_COLORS[Math.floor(hash01('coit-c' + s.index) * STREET_COLORS.length)],
      nudge: (hash01('coit-n' + s.index) - .5) * .3};
  });
}

// The loop has both a grade and a crossfall. Fit one rigid plane through
// the four tyre patches after the car's small shift towards the kerb.
function stallPose(car, ground, stoneTop) {
  const {wheelbaseM, trackM} = streetModel(car.model);
  const sin = Math.sin(car.heading), cos = Math.cos(car.heading);
  const {x, z} = car;
  // A shove can carry the front wheels up onto a streamed pavement.
  // Sample the stone under the rolling tyre only while moving a parked car.
  const step = (px, pz) => {
    const top = stoneTop(px, pz);
    return top == null ? 0 : Math.max(0, top - ground(px, pz) - fleetDrawLift(px, pz));
  };
  const height = (right, forward) => {
    const px = x + cos * right + sin * forward, pz = z + sin * right - cos * forward;
    return ground(px, pz) + (stoneTop ? tyreSupport(step, px, pz, sin, -cos) : 0);
  };
  const fl = height(-trackM / 2, wheelbaseM / 2), fr = height(trackM / 2, wheelbaseM / 2);
  const rl = height(-trackM / 2, -wheelbaseM / 2), rr = height(trackM / 2, -wheelbaseM / 2);
  car.y = (fl + fr + rl + rr) / 4;
  const y = car.y + fleetDrawLift(x, z);
  const pitch = Math.atan((fl + fr - rl - rr) / (2 * wheelbaseM));
  // With YXZ rotation the roll is about the pitched longitudinal axis.
  const roll = Math.atan((fr + rr - fl - rl) / (2 * trackM) * Math.cos(pitch));
  return new T.Matrix4().makeRotationFromEuler(new T.Euler(pitch, -car.heading, roll, 'YXZ')).setPosition(x, y, z);
}

/** Points along a polyline every `step` metres, with the unit direction there. */
function along(line, step, start = 0) {
  const out = [];
  let left = start;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1], b = line[i], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    for (; left < l; left += step) out.push({x: a[0] + (b[0] - a[0]) * left / l, z: a[1] + (b[1] - a[1]) * left / l, tx: (b[0] - a[0]) / l, tz: (b[1] - a[1]) / l});
    left -= l;
  }
  return out;
}

/** The two coin telescopes on the parapet, facing out over the bay and the city. */
export function telescopes(loop = LOOP) {
  const outer = edgeLine(loop, -(HALF + .35)), out = [];
  for (const t of [.38, .7]) {
    const pts = along(outer, 1).filter((p) => Math.hypot(p.x - TOWER[0], p.z - TOWER[1]) < REACH);
    const p = pts[Math.floor(t * (pts.length - 1))];
    const nx = -p.tz, nz = p.tx, out1 = (TOWER[0] - p.x) * nx + (TOWER[1] - p.z) * nz > 0 ? -1 : 1;
    out.push({x: p.x - nx * out1 * .9, z: p.z - nz * out1 * .9, look: Math.atan2(nx * out1, -nz * out1)});
  }
  return out;
}

/**
 * Visitors: [{x, z, yaw, y?}], at the parapet looking out, in the court near the statue, and on
 * the north stair. y is given where the person stands on a tread; else the ground decides.
 */
export function visitors(ground) {
  const out = [];
  const outer = edgeLine(LOOP, -(HALF + .35));
  const rail = along(outer, 2.9, 1.2).filter((p) => Math.hypot(p.x - TOWER[0], p.z - TOWER[1]) < REACH - 2);
  rail.forEach((p, i) => {
    if (hash01('coit-v' + i) > .22) return;
    const nx = -p.tz, nz = p.tx, s = (TOWER[0] - p.x) * nx + (TOWER[1] - p.z) * nz > 0 ? 1 : -1;
    const d = .7 + hash01('coit-d' + i) * .5;
    out.push({x: p.x + nx * s * d, z: p.z + nz * s * d, yaw: Math.atan2(-nx * s, nz * s) + (hash01('coit-y' + i) - .5) * .8});
  });
  // The court below the stair, round the statue.
  for (const [ax, an, look] of [[-2.6, 31.2, 2.8], [3.9, 30.4, -2.6], [5.2, 34.8, .3], [-3.8, 36.1, 3.6], [1.9, 37.2, 0], [-.9, 28.6, 3.1]]) {
    const [x, z] = coitPoint(ax, an);
    out.push({x, z, yaw: look});
  }
  // On the stair: tread i top = the foot + 0.17 (i + 1); the foot is the court at the outer end.
  const [fx, fz] = coitPoint(.8, 25.6), foot = ground(fx, fz);
  for (const [ax, i, up] of [[-1.6, 3, 1], [2.9, 7, 1], [-.4, 12, 0], [1.7, 17, 1], [3.2, 21, 0]]) {
    const north = 24.98 - (i + .5) * .55, [x, z] = coitPoint(ax, north);
    const [ux, uz] = coitPoint(ax, north - 1);
    const yaw = Math.atan2(ux - x, -(uz - z)) + (up ? 0 : Math.PI);
    out.push({x, z, yaw, y: foot + .17 * (i + 1)});
  }
  return out;
}

function people(list, ground) {
  const parts = personParts().standing, mat = new T.MeshStandardMaterial({vertexColors: true, roughness: .82});
  const group = new T.Group();
  group.name = 'Coit Tower visitors';
  const pose = new T.Object3D(), col = new T.Color();
  for (const [part, geometry] of [['clothes', parts.clothes], ['skin', parts.skin]]) {
    const mesh = new T.InstancedMesh(geometry, mat, list.length);
    list.forEach((v, i) => {
      pose.position.set(v.x, v.y ?? ground(v.x, v.z), v.z);
      pose.rotation.set(0, -v.yaw, 0);
      pose.scale.setScalar(.92 + hash01('coit-s' + i) * .16);
      pose.updateMatrix();
      mesh.setMatrixAt(i, pose.matrix);
      mesh.setColorAt(i, col.set(part === 'skin' ? SKIN[i * 5 % SKIN.length] : CLOTHES[(i * 7 + 3) % CLOTHES.length]));
    });
    mesh.castShadow = part === 'clothes';
    mesh.computeBoundingSphere();
    group.add(mesh);
  }
  return group;
}

function telescope(b, ground, {x, z, look}) {
  const g = ground(x, z), steel = rgb('#3d4a48'), dark = rgb('#22282a'), brass = rgb('#8a7a4a');
  b.box(x, g - .05, z, .42, .42, .12, look, dark);
  b.cylinder(x, g + .05, z, .07, 1.05, steel, 8);
  const fx = Math.sin(look), fz = -Math.cos(look);
  // The binocular head: a rounded body with two eyepieces back and a hood forward.
  b.rod([x - fx * .2, g + 1.25, z - fz * .2], [x + fx * .32, g + 1.3, z + fz * .32], .17, steel, 10);
  b.rod([x + fx * .32, g + 1.3, z + fz * .32], [x + fx * .45, g + 1.31, z + fz * .45], .19, dark, 10);
  for (const s of [-1, 1]) b.rod([x - fx * .2 + fz * s * .07, g + 1.27, z - fz * .2 - fx * s * .07], [x - fx * .32 + fz * s * .07, g + 1.27, z - fz * .32 - fx * s * .07], .035, dark, 6);
  b.box(x + fx * .05, g + 1.02, z + fz * .05, .14, .16, .16, look, brass);
}

function buildPlaza(ground) {
  const b = new Builder();
  const paint = rgb('#d9d6cb'), kerb = rgb('#a19c92'), stone = rgb('#8b8273'), cap = rgb('#a39b8d');
  // Paint follows the same raised ribbon as the tyres, even across grade changes.
  const pavement = (x, z) => ground(x, z) + fleetDrawLift(x, z);
  for (const [a, c] of stallLines()) b.stripe(a, c, .10, pavement, .013, paint, .5);
  // Granite kerb on the tower side, the rubble parapet on the downhill side, near the tower only.
  const inner = edgeLine(LOOP, HALF + .12), outer = edgeLine(LOOP, -(HALF + .35));
  for (let i = 1; i < LOOP.length; i++) {
    const near = (p) => Math.hypot(p[0] - TOWER[0], p[1] - TOWER[1]) < REACH + 4;
    if (!near(LOOP[i - 1]) || !near(LOOP[i])) continue;
    const [a, c] = [inner[i - 1], inner[i]];
    b.beam(a[0], ground(...a) - .1, a[1], c[0], ground(...c) - .1, c[1], .26, .26, kerb);
    const [p, q] = [outer[i - 1], outer[i]];
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]), n = Math.max(1, Math.ceil(len / 2.2));
    for (let k = 0; k < n; k++) {
      const t0 = k / n, t1 = (k + 1) / n;
      const u = [p[0] + (q[0] - p[0]) * t0, p[1] + (q[1] - p[1]) * t0];
      const v = [p[0] + (q[0] - p[0]) * t1, p[1] + (q[1] - p[1]) * t1];
      b.beam(u[0], ground(...u) - .2, u[1], v[0], ground(...v) - .2, v[1], .5, .85, stone);
      b.beam(u[0], ground(...u) + .65, u[1], v[0], ground(...v) + .65, v[1], .58, .1, cap);
    }
  }
  plinth(b, ground);
  for (const t of telescopes()) telescope(b, ground, t);
  const material = new T.MeshStandardMaterial({vertexColors: true, roughness: .88, polygonOffset: true, polygonOffsetFactor: -1});
  const mesh = new T.Mesh(b.geometry(), material);
  mesh.name = 'Coit Tower parking loop, kerb, parapet, statue plinth and telescopes';
  mesh.receiveShadow = true; mesh.castShadow = true;
  const f = new Builder();
  statue(f, ground);
  const figure = new T.Mesh(f.geometry(), material);
  figure.name = 'Coit Tower Columbus statue figure';
  figure.castShadow = true;
  return {mesh, figure};
}

function statueFlag(option) {
  if (option !== undefined) return !!option;
  try {
    const q = new URLSearchParams(globalThis.location?.search ?? '').get('coitStatue');
    if (q !== null) return q !== '0' && q !== 'false';
  } catch { /* no location: tests */ }
  return SHOW_STATUE;
}

/** The hilltop ground streams in after start: build once the ground under the tower is there.
 * Call state.update(eye) each frame: it swaps the tower's far tier by distance (far.mjs). */
export function addCoitPlaza(scene, ground, options = {}) {
  const farTier = createCoitFarTier(scene);
  // Keep the parallel kerb planner out of every painted bay, including
  // empty ones, even before the hill or its cars finish streaming.
  const bays = stalls(), reserved = pointGrid(bays.map(({x, z}) => [x, z]));
  const occupied = (x, z) => Math.abs(x - TOWER[0]) < REACH + 4 && Math.abs(z - TOWER[1]) < REACH + 4 && reserved.near(x, z, 4);
  let towerY, lot, shade, loaded, changed = false, distant = true;
  function refreshLot() {
    lot.refresh();
    let n = 0;
    for (const c of loaded) {
      if (c.hidden) continue;
      const model = streetModel(c.model);
      shade.place(n++, c.pose, model.bodyWidthM, model.lengthM);
    }
    shade.finish(n);
    changed = false;
  }
  function lotChanged(c) {
    if (!c.hidden) {
      c.heading = Math.PI - c.angle;
      c.pose = stallPose(c, ground, c.sim && options.stoneTop);
    }
    changed = true;
  }
  const state = {mesh: null, figure: null, visitors: null, cars: null, statue: STATUE, showStatue: statueFlag(options.statue),
    far: farTier.state, carsReady: null, occupied, update};

  function update(eye) {
    farTier.update(eye);
    const group = state.cars;
    if (!eye || !group) return;
    // The Ferry grid looks straight towards this lot over a kilometre away.
    // Start preparing it at the outer edge of the tower's tier transition.
    const dy = (eye.y ?? towerY) - towerY;
    const distance = Math.hypot(eye.x - TOWER[0], dy, eye.z - TOWER[1]);
    distant = wantFar(distant, distance);
    if (!state.carsReady && distance <= FAR_FROM_M) {
      const cars = parkedInStalls(bays);
      for (const c of cars) {
        // Apply the parking offset once. The drawing, impacts and doors
        // must share one centre, even after a shove on the sloped loop.
        c.x += Math.sin(c.heading) * c.nudge;
        c.z -= Math.cos(c.heading) * c.nudge;
        c.pose = stallPose(c, ground);
        const {halfLength, halfWidth, bodyHeight} = streetModel(c.model).dimensions;
        c.id = 'coit-' + c.index;
        c.angle = Math.PI - c.heading;
        c.half = halfLength;
        c.r = halfWidth;
        c.height = bodyHeight;
        c.color = new T.Color(c.colour).toArray();
      }
      state.carsReady = parkCars(group, cars, {
        load: options.loadVehicle, loadFar: options.loadVehicleFar,
        ground, shadows: true, disposed: () => false,
      }).then(result => {
        // A failed family must leave neither bodies nor shadows.
        loaded = cars.filter(c => result.models.has(c.model));
        if (!loaded.length) return;
        shade = parkingShade(group, loaded.length);
        options.registerLot?.(loaded, lotChanged);
        lot = result;
        refreshLot();
      }).catch(error => console.warn('[coit] parked cars', error));
    }
    // Use the current camera even when it moved away during a load. Never
    // show the temporary all-near batches as individual families arrive.
    group.visible = !distant && !!lot;
    if (changed) refreshLot();
    if (shade) shade.mesh.visible = distance < 150 && shade.mesh.count > 0;
    if (group.visible) lot.setViewer(eye.x, eye.z, dy);
  }
  const attempt = () => {
    towerY = ground(...TOWER);
    if (!(towerY > 60)) { if (typeof setTimeout === 'function') setTimeout(attempt, 1000)?.unref?.(); return; }
    const built = buildPlaza(ground);
    state.mesh = built.mesh;
    state.figure = built.figure;
    state.figure.visible = state.showStatue;
    state.mesh.add(state.figure);
    scene.add(state.mesh);
    state.visitors = people(visitors(ground), ground);
    scene.add(state.visitors);
    standingCrowd(scene, 'Coit Tower visitors near', visitors(ground).map((v, i) => ({x: v.x, y: v.y ?? ground(v.x, v.z), z: v.z, heading: v.yaw, seed: 41000 + i * 977})), TOWER, state.visitors);
    if (options.cars !== false && (typeof document !== 'undefined' || options.loadVehicle)) {
      const group = new T.Group();
      group.name = 'Coit Tower parked cars';
      group.visible = false;
      scene.add(group);
      state.cars = group;
    }
  };
  attempt();
  state.detail = addTowerDetail(scene);
  return state;
}
