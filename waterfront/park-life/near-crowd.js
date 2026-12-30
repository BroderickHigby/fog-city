// The people of a place that has its own list (Jefferson Street, Lombard, Aquatic Park, City Hall plaza):
// real bodies (near-bodies.js) for everybody close to the camera, the instanced figures (figures.js) for the rest.
//
//   const crowd = createNearCrowd(parent, figures);           // both in `parent`'s frame
//   crowd.draw(entries, camera, dt);                          // once per rendered frame (no camera: figures only)
//
// An entry: { m: { seed, kind, role, d, look }, wx, wy, wz, wh, pose } as park-life/index.js makes them; `dist` is
// set here. Keep `m` the same object from frame to frame. Phones keep the figures and load nothing.
import * as T from 'three';
import { ContactShadows } from '../../src/render/contact-shadows.ts';
import { characterFor, CROWD_FILES } from '../../src/render/crowd-humans.ts';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { AHEAD_M, CLOSE_M, createNearBodies, lookLike } from './near-bodies.js';
import { Figures } from './figures.js';
import { ownWay, stand, wayOf } from './moves.mjs';
import { bodyDims, rand, solvePose } from './rig.mjs';
import { jointsOf, pointsOf } from './tumbled.mjs';
import { upright } from '../promenade/tumble.mjs';

/** Real bodies in one place: at most FAR_BODIES of the people beyond CLOSE_M, and everybody within it (up to the pool). */
export const CROWD_NEAR_MAX = 14, FAR_BODIES = 8, CROWD_NEAR_M = 45;
const TAU = Math.PI * 2;
/** Every crowd made here, for tests and pictures: { name, parent, people() }. */
export const crowds = new Set();

const FOLKS_M = 70;
const turnOf = (m) => Math.atan2(-m[8], m[0]);
let nextId = 8e6, floorAt = null;
/**
 * The grown-ups of all crowds near the camera, for promenade.state.others: the player's car and the player on foot make
 * them step aside, leap or tumble (promenade/tumble.mjs), and draw() shows them where that has them.
 */
export const crowdFolks = () => [...crowds].flatMap((c) => c.folks());

/** Real bodies on this device? Not on a phone or a tablet; a computer keeps them at every quality setting. */
export function bodiesHere() {
  return typeof document !== 'undefined' && typeof matchMedia === 'function' && !matchMedia('(pointer: coarse)').matches;
}

/**
 * Somebody of a crowd: the rig size and a look whose shirt matches the real body's. `slot` is the place in the
 * crowd's list: neighbors in the list never get the same person.
 */
export function crowdMember(seed, { slot, height, build, look = {}, own = slot !== undefined }) {
  const n = CROWD_FILES.length;
  if (slot !== undefined) seed += 8 * (n + characterFor(slot) - (seed >>> 3) % n); // (near-bodies.js picks the file from seed >>> 3)
  const m = { kind: 'adult', role: 'visitor', seed, d: bodyDims({ height, build }) };
  if (own) m.d.own = ownWay(slot); // (who stands side by side does not stand alike: moves.mjs)
  m.look = Object.assign(lookLike(m), look);
  return m;
}

/** Adds breath and small turns of the head and the weight to a pose of somebody who stands or sits. */
export function alive(pose, t, seed) {
  const a = (seed % 97) / 97 * TAU, slow = Math.sin(t * 0.43 + a) + 0.6 * Math.sin(t * 0.171 + 2.3 * a);
  return { ...pose,
    cBend: (pose.cBend ?? 0) + 0.012 * Math.sin(t * 1.5 + a),
    cTurn: (pose.cTurn ?? 0) + 0.035 * slow,
    hTurn: (pose.hTurn ?? 0) + 0.2 * slow,
    hNod: (pose.hNod ?? 0) + 0.04 * Math.sin(t * 0.61 + 1.7 * a) };
}

/** The arms of somebody who takes a picture: both hands round a phone in front of the face. */
export function photoArms(d, t = 0, seed = 0) {
  // (one holds the phone higher, nearer or with wider elbows than the next, and looks at it there)
  const w = wayOf(d), up = 0.05 + 0.02 * Math.sin(t * 0.7 + seed) + 0.14 * w.back, out = -0.2 * d.H - 0.06 * w.lean, x = 0.06 * w.aside, wide = 0.5 + 0.5 * w.turn;
  return { handR: { c: [x - 0.105, up, out] }, handL: { c: [x + 0.105, up, out] }, elbowR: { c: [wide, -1, 0.1] }, elbowL: { c: [-wide, -1, 0.1] }, hNod: -0.04 - 0.07 * w.back };
}

/** A phone held sideways: the back with its lenses faces away from the holder (-z). */
function phoneShape() {
  const part = (w, h, d, x, y, z, hex) => {
    const g = new T.BoxGeometry(w, h, d).translate(x, y, z), c = new T.Color(hex), n = g.attributes.position.count;
    g.setAttribute('color', new T.BufferAttribute(new Float32Array(n * 3).map((_, i) => [c.r, c.g, c.b][i % 3]), 3));
    return g;
  };
  return mergeGeometries([part(0.15, 0.073, 0.009, 0, 0, 0, 0x5d6b7c), part(0.034, 0.036, 0.004, 0.05, 0.013, -0.006, 0x3d4754),
    part(0.012, 0.012, 0.002, 0.043, 0.021, -0.009, 0x0b0d10), part(0.012, 0.012, 0.002, 0.057, 0.005, -0.009, 0x0b0d10),
    part(0.142, 0.066, 0.001, 0, 0, 0.005, 0x9fc4dd)]);
}

/** The phones in those hands: begin(), put(entry, joints) for each, end(). One draw. */
export function createPhones(parent, cap) {
  const mesh = new T.InstancedMesh(phoneShape(), new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.4 }), cap);
  mesh.name = 'phones of a crowd'; mesh.frustumCulled = false; mesh.count = 0; mesh.visible = false;
  parent.add(mesh);
  const at = new T.Object3D();
  let n = 0;
  return {
    begin() { n = 0; },
    put(e, j) {
      if (n >= cap) return;
      const c = Math.cos(e.wh), s = Math.sin(e.wh), x = (j.wrL[0] + j.wrR[0]) / 2, y = (j.wrL[1] + j.wrR[1]) / 2 + 0.105, z = (j.wrL[2] + j.wrR[2]) / 2 - 0.055;
      at.position.set(e.wx + x * c - z * s, e.wy + y, e.wz + x * s + z * c);
      at.rotation.set(0.1, -e.wh, 0, 'YXZ'); at.updateMatrix();
      mesh.setMatrixAt(n++, at.matrix);
    },
    end() { mesh.count = n; mesh.visible = n > 0; mesh.instanceMatrix.needsUpdate = true; },
  };
}

/** Walks `length` metres there and back, with a short stop at each end. Returns the place, the walked metres and the turn. */
export function thereAndBack(t, length, speed, stop = 1.6) {
  const leg = length / speed, half = leg + stop, k = ((t % (2 * half)) + 2 * half) % (2 * half);
  const back = k >= half, u = back ? k - half : k, moving = u < leg, done = moving ? u * speed : length;
  // the turn takes the stop
  const turning = Math.max(0, Math.min(1, (u - leg) / stop));
  const turn = Math.PI * turning * turning * (3 - 2 * turning);
  return { s: back ? length - done : done, metres: done, moving, turn: back ? Math.PI + turn : turn };
}

/** The nearest people the camera can see, nearest first (those beside the player always count). */
export function nearestInView(entries, eye, dir, reach = CROWD_NEAR_M) {
  const l = Math.hypot(dir.x, dir.z);
  const seen = (e) => {
    if (e.dist < 5 || l < 0.3) return true;
    const dx = e.wx - eye.x, dz = e.wz - eye.z;
    return (dx * dir.x + dz * dir.z) / l > 0.5 * Math.hypot(dx, dz);
  };
  return entries.filter((e) => e.dist < reach && seen(e)).sort((a, b) => a.dist - b.dist)
    .filter((e, i) => e.dist < CLOSE_M || i < FAR_BODIES);
}

export function createNearCrowd(parent, figures, { max = CROWD_NEAR_MAX, reach = CROWD_NEAR_M, on = bodiesHere(), bodies = null, after = null, shade = 60, knock = true } = {}) {
  const near = on ? bodies ?? createNearBodies(parent, max, { shoeContact: true }) : null;
  const eye = new T.Vector3(), dir = new T.Vector3(), turn = new T.Quaternion();
  // A soft shadow under everybody who stands or walks within `shade` metres (0: the place has its own).
  const shadows = near && shade ? new ContactShadows(40) : null;
  if (shadows) parent.add(shadows.mesh);
  let shown = new Set(), drawn = [], folks = [];
  const spot = new T.Vector3(), inner = new T.Matrix4();
  /** The entry of somebody the car or the player can reach: as given, or where their fall has them. */
  function meet(e, yaw) {
    const { m } = e;
    if (e.dist > FOLKS_M || m.kind !== 'adult') { if (m.person) m.person.fall = null; return e; }
    const w = m.person ??= { id: nextId++, type: 'walker', knockable: true, v: 0, pointsNow: () => m.drawn && pointsOf(m.drawn.j, m.d, m.drawn.at) };
    parent.localToWorld(spot.set(e.wx, e.wy, e.wz));
    const { x, y, z } = spot, heading = e.wh + yaw;
    folks.push(w);
    if (!w.fall) { w.x = x; w.y = y; w.z = z; w.heading = heading; return e; }
    Object.assign(w.fall.home, { x, z, heading });
    const floor = floorAt ? y + floorAt(w.x, w.z) - floorAt(x, z) : y, body = w.fall.points ?? upright(w, floor);
    spot.set(w.x, floor, w.z).applyMatrix4(inner);
    return { ...e, wx: spot.x, wy: spot.y, wz: spot.z, wh: w.heading - yaw, pose: { ground: true }, body, at: { x: w.x, y: floor, z: w.z, heading: w.heading }, after: null };
  }
  function draw(entries, camera, dt) {
    figures.begin(); shadows?.begin(); drawn = entries; folks = [];
    let chosen = null;
    if (near && camera) {
      camera.getWorldPosition(eye); camera.getWorldDirection(dir);
      parent.updateWorldMatrix(true, false);
      parent.worldToLocal(eye); dir.applyQuaternion(parent.getWorldQuaternion(turn).invert());
      for (const e of entries) e.dist = Math.hypot(e.wx - eye.x, e.wy + 1 - eye.y, e.wz - eye.z);
      if (knock) {
        inner.copy(parent.matrixWorld).invert();
        const yaw = turnOf(parent.matrixWorld.elements);
        entries = entries.map((e) => meet(e, yaw));
      }
      near.ahead(entries.filter((e) => e.dist < AHEAD_M).sort((a, b) => a.dist - b.dist));
      near.begin();
      chosen = near.choose(nearestInView(entries, eye, dir, reach));
    }
    shown = new Set();
    for (const e of entries) {
      const j = e.body ? jointsOf(e.body, e.m.d, e.at) : solvePose(e.m.d, e.pose);
      if (e.m.person) e.m.drawn = { j, at: e.at ?? { x: e.m.person.x, y: e.m.person.y, z: e.m.person.z, heading: e.m.person.heading } };
      const body = !!chosen?.has(e);
      if (body) { near.draw(e, j); shown.add(e.m); }
      // (the figure stands there too until the programs and pictures of a new body are ready)
      if (!body || near.coming?.(e.m)) figures.person([e.wx, e.wy, e.wz], e.wh, j, e.m.d, e.m.look);
      if (shadows && e.dist < shade && !e.pose.seated && (e.body || !e.pose.ground)) shadows.add(e.wx, e.wy + 0.01, e.wz, e.wh, 0.52, 0.46);
      e.after?.(e, j, body);
    }
    if (camera) near?.end(dt);
    figures.end(); shadows?.end();
    after?.();
  }
  /** Nobody near any more: hide the bodies and let them go. */
  function rest() { for (const w of folks) w.fall = null; folks = []; shown = new Set(); shadows?.begin(); shadows?.end(); if (near) { near.begin(); near.end(60); } }
  const crowd = { name: figures.group.name, parent, people: () => drawn, folks: () => folks, draw, rest, near, bodies: () => shown.size, isBody: (m) => shown.has(m), info: () => ({ bodies: shown.size, ...near?.info() }) };
  crowds.add(crowd);
  return crowd;
}

const living = new Set();

/**
 * The people of a place without a step of its own. people(t) gives the entries at t seconds; they are drawn in every
 * frame while the camera is within `radius` of `centre` [x, z] (world), and stay as they are beyond it. With `far` (an
 * object with the simplest people) that one is shown beyond the radius, and always on a phone. main.js calls
 * stepCrowds(). Returns null where the simplest people do it alone.
 */
export function livingCrowd(parent, figures, people, { centre, radius = 130, far = null, on = bodiesHere(), bodies = null, drawn = null, shade, max, knock }) {
  if (far && !on) { figures.group.visible = false; return null; }
  const crowd = createNearCrowd(parent, figures, { on, bodies, after: drawn, shade, max, knock });
  if (far) figures.group.visible = false; else crowd.draw(people(0), null, 0);
  if (!on) return crowd;
  crowd.centre = centre;
  let close = false;
  crowd.step = (camera, eye, t, dt) => {
    let here = Math.hypot(eye.x - centre[0], eye.z - centre[1], Math.max(0, eye.y - 150)) < radius;
    for (let o = parent; here && o; o = o.parent) here = o.visible;
    if (here) crowd.draw(people(t), camera, dt);
    else if (close) { crowd.rest(); if (!far) crowd.draw(people(t), null, 0); }
    if (far) { figures.group.visible = here; far.visible = !here; }
    close = here;
  };
  living.add(crowd);
  return crowd;
}

const eyeAt = new T.Vector3();
let lastT = null;
/** One call in each rendered frame, before the picture is drawn. t: the game's clock (s), floor(x, z): the height people walk on. */
export function stepCrowds(camera, t, floor = null) {
  floorAt = floor;
  const dt = lastT === null ? 0 : Math.max(0, Math.min(0.5, t - lastT));
  lastT = t;
  camera.getWorldPosition(eyeAt);
  for (const crowd of living) crowd.step(camera, eyeAt, t, dt);
}

/** People who stand where a simpler group `far` stands from afar: spots [{ x, y, z, heading, seed }]. */
export function standingCrowd(parent, name, spots, centre, far, on = bodiesHere()) {
  if (!on) return null;
  const figures = new Figures(spots.length);
  figures.group.name = name;
  parent.add(figures.group);
  const cast = spots.map((p, slot) => {
    const m = crowdMember(p.seed, { slot, height: 1.56 + 0.28 * rand(p.seed, 1), build: 1.4 * rand(p.seed, 2) - 0.7 });
    return { m, wx: p.x, wy: p.y, wz: p.z, wh: p.heading, pose: stand(m.d) };
  });
  return livingCrowd(parent, figures, (t) => {
    for (const e of cast) e.pose = alive(stand(e.m.d), t, e.m.seed);
    return cast;
  }, { centre, radius: 110, far, on });
}
