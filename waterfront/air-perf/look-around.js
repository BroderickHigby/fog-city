// Look-around (air-perf, 2026-12-24): what stands around the car is made ready for the graphics chip before the
// camera turns to it.
//
// The shader gate and the texture gate only learn about an object when it is in view. At a street corner everything
// on the new side came into view at once: its programs, pictures and shapes were all asked for in the same few
// frames, so frames were dropped and parts of the street came in late. Here, while the player drives:
//   - the scene is read a few hundred objects a frame; a visible mesh within RADIUS_M of the car (AHEAD_M along the
//     way it is going) that no frame has drawn yet is a candidate, nearest first;
//   - a few candidates at a time pass the view test (src/render/look-around.ts), so the gates see them and prepare
//     them within their own budgets, and each is drawn once out of view. Then it is ready, and leaves the set.
// Objects with a draw hook of their own are left alone (a mirror would draw its picture for nothing). Off on phones
// (memory), with ?quality=cinema, ?trailer= or ?lookAround=0. window.__airPerf.info().lookAround has its counts.
import * as T from 'three';
import { installLookAround, lookAround } from '../../src/render/look-around.ts';
import { toWay } from './first-stretch.mjs';
import { phase } from './ready.js';

export const RADIUS_M = 160;
/** How far ahead of the car, in seconds of its present way, the circle reaches. */
export const AHEAD_S = 5;
/** Objects read a frame, and the rest between two readings of the scene. */
export const READ_PER_FRAME = 400, REST_MS = 300;
/** Objects being prepared at once, and new ones a frame. */
export const MAX_OPEN = 12, NEW_PER_FRAME = 2;
/** Bytes of new shapes a frame (one object of any size always goes). */
export const SHAPE_BYTES = 600_000;
/** An object that is not ready after this many frames gives its place back, and is tried again later. */
export const GIVE_UP_FRAMES = 240;
/** What is there gives way to its better version after this long in view in any case (a program that never gets ready). On a
 *  first visit the walls of the Ferry Building took 11 s: their first draws come after everything that is missing. */
export const HAND_OVER_MS = 60_000;
/** An object the renderer does not even ask for (no instances, another layer) gives its place back after this many. */
export const UNASKED_FRAMES = 4;

let drawnOnce = null;
/** True once a draw of this object got through the gates (a new one is held back until its shader and pictures are ready).
 *  Always true where nothing keeps count (phones, tests). */
export const wasDrawn = (object) => drawnOnce === null || drawnOnce.has(object);

const plainHook = T.Object3D.prototype.onBeforeRender;
const sphere = new T.Sphere(), eye = new T.Vector3(), frustum = new T.Frustum(), toClip = new T.Matrix4();

/** Does this camera see it? (What is made ready passes three's own test in any case.) */
export function inView(cam, object) {
  const bounds = object.boundingSphere ?? object.geometry.boundingSphere;
  if (!bounds) return true;
  frustum.setFromProjectionMatrix(toClip.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse), cam.coordinateSystem, cam.reversedDepth);
  return frustum.intersectsSphere(sphere.copy(bounds).applyMatrix4(object.matrixWorld));
}

/** True for a mesh that may be drawn out of view without a side effect. */
export function mayPrepare(o) {
  return o.isMesh === true && o.frustumCulled && !o.isSkinnedMesh && o.geometry?.attributes?.position !== undefined &&
    (o.onBeforeRender === plainHook || o.userData.passCullSafe === true || o.userData.passCullSplit === true);
}

const bytesOf = (geometry) => {
  let n = geometry.index?.array?.byteLength ?? 0;
  for (const k in geometry.attributes) n += (geometry.attributes[k].array ?? geometry.attributes[k].data?.array)?.byteLength ?? 0;
  return n;
};

const PLAY = { open: MAX_OPEN, each: NEW_PER_FRAME, bytes: SHAPE_BYTES, read: READ_PER_FRAME, restMs: REST_MS };
/** While a race counts, the picture stands still: a little more a frame, for all that stands along the way (first-stretch.mjs). */
export const COUNT = { open: 2 * MAX_OPEN, each: 2 * NEW_PER_FRAME, bytes: 2 * SHAPE_BYTES, read: 3 * READ_PER_FRAME, restMs: REST_MS / 3 };
/** Behind the loading photo nobody sees how long a picture takes, and few are drawn (main.js): each brings much more.
 *  (The way of the first 900 m went up in 4 to 6 pictures with these numbers, in 17 to 22 with a quarter of them.) */
export const BEHIND = { open: 32 * MAX_OPEN, each: 48 * NEW_PER_FRAME, bytes: 40 * SHAPE_BYTES, read: 20 * READ_PER_FRAME, restMs: 0 };
/** A large thing is seen from farther off: it counts within RADIUS_M and this many times its own size of the way. */
export const LARGE = 6;

/**
 * The picker, without a renderer (tests drive it). asked(o) and reached(o) come from the draw path: the renderer wanted
 * to draw a part of o, and the part got through the gates. frame(root, at, way) runs once a frame. `away(sphere)`: another
 * measure of how far off a thing is than the circle round the car (Infinity: it does not count). `limitsNow()`: how much a frame may bring.
 */
export function createLookAround({ open = lookAround, now = () => performance.now(), limitsNow = () => PLAY, away = null, seen = new WeakSet() } = {}) {
  const stats = { on: true, prepared: 0, gaveUp: 0, unasked: 0, open: 0, waiting: 0, readings: 0, left: null };
  // (seen: drawn at least once, in view or not)
  const work = new Map(); // object in the set -> { asked, reached, frames }
  const later = new WeakMap(); // object that gave up -> when it may be tried again
  let stack = null, found = [], list = [], restUntil = 0;
  const leave = (o) => { open.delete(o); work.delete(o); };
  function read(root, at, way, limits) {
    if (!stack) {
      if (now() < restUntil) return;
      stack = [root]; found = [];
    }
    const x = at.x + way.x * AHEAD_S / 2, z = at.z + way.z * AHEAD_S / 2, r = RADIUS_M + Math.hypot(way.x, way.z) * AHEAD_S / 2;
    for (let n = 0; n < limits.read && stack.length; n++) {
      const o = stack.pop();
      if (!o.visible) continue;
      for (const c of o.children) stack.push(c);
      if (seen.has(o) || open.has(o) || !mayPrepare(o) || later.get(o) > now()) continue;
      const bounds = o.isInstancedMesh || o.isBatchedMesh ? o.boundingSphere : o.geometry.boundingSphere;
      if (!bounds) continue; // (three makes it at the first view test; the next reading finds it)
      sphere.copy(bounds).applyMatrix4(o.matrixWorld);
      const d = away ? away(sphere) : Math.hypot(sphere.center.x - x, sphere.center.z - z) - sphere.radius;
      if (d < r) found.push({ o, d });
    }
    if (stack.length) return;
    stack = null; restUntil = now() + limits.restMs; stats.readings++;
    list = found.sort((a, b) => a.d - b.d); found = [];
    stats.left = list.length;
  }
  return {
    stats, seen,
    asked(o) { const w = work.get(o); if (w) w.asked++; },
    reached(o) { const w = work.get(o); if (w) w.reached++; else if (!seen.has(o)) seen.add(o); },
    frame(root, at, way = { x: 0, z: 0 }) {
      const limits = limitsNow();
      for (const [o, w] of work) {
        if (w.asked > 0 && w.reached >= w.asked) { seen.add(o); leave(o); stats.prepared++; continue; }
        w.unasked = w.asked > 0 ? 0 : w.unasked + 1;
        w.asked = w.reached = 0;
        if (w.unasked >= UNASKED_FRAMES) { leave(o); later.set(o, now() + 10000); stats.unasked++; continue; }
        if (++w.frames > GIVE_UP_FRAMES) { leave(o); later.set(o, now() + 10000); stats.gaveUp++; }
      }
      read(root, at, way, limits);
      for (let n = 0, bytes = 0; n < limits.each && list.length && work.size < limits.open && bytes < limits.bytes;) {
        const { o } = list.shift();
        if (seen.has(o) || open.has(o) || !o.parent) continue;
        open.add(o); work.set(o, { asked: 0, reached: 0, frames: 0, unasked: 0 });
        bytes += bytesOf(o.geometry); n++;
      }
      stats.open = work.size; stats.waiting = list.length;
    },
    /** Nothing is prepared while the game waits for the city: the gates then serve what is on screen. */
    pause() { for (const o of [...work.keys()]) leave(o); },
  };
}

/** The street round the car, as far as its detailed tiles are waited for (../city.js READY_RADIUS_M). */
const STREET_M = 450;
/** Whatever is this near counts, behind a house too. */
const CLOSE_M = 40;
const LANDMARK = /^landmark(-light)?:/;
/** The landmark that it is a part of (its light version too), or null. */
const landmarkOf = (object) => { for (let o = object; o; o = o.parent) if (LANDMARK.test(o.name)) return o.name.replace(LANDMARK, ''); return null; };
/** Is it a part of a landmark that this start shows? The photo waits until all of its parts are drawn, small ones too. */
export const ofShownLandmark = (object) => { const id = landmarkOf(object); return id !== null && phase.landmarks?.(id) === true; };
/** A thing smaller than this part of the picture (as a disc) may come later. */
const SMALL = 1e-3;
/** Would somebody see that this part is missing? It is solid, not small, in the street or on a landmark that the start shows
 *  (`phase.landmarks`: ../city/first-landmarks.js), and no row of houses hides it (`phase.inSight`: in-sight.mjs). */
export function isMissed(object, camera) {
  if (![object.material].flat().some((m) => m && !m.transparent && m.colorWrite)) return false;
  const bounds = object.boundingSphere ?? object.geometry?.boundingSphere;
  if (!bounds) return true;
  sphere.copy(bounds).applyMatrix4(object.matrixWorld);
  const d = eye.setFromMatrixPosition(camera.matrixWorld).distanceTo(sphere.center), across = sphere.radius * camera.projectionMatrix.elements[5] / d;
  if (d <= sphere.radius) return true;
  if (across * across * Math.PI / 4 * camera.projectionMatrix.elements[0] / camera.projectionMatrix.elements[5] < SMALL) return false;
  const landmark = landmarkOf(object), shown = landmark === null ? undefined : phase.landmarks?.(landmark);
  if (shown !== undefined) return shown;
  const reach = landmark === null ? STREET_M : Infinity;
  const away = d - sphere.radius;
  return away < CLOSE_M || (away < reach && (phase.inSight?.(object, camera, reach) ?? true));
}

/**
 * What the gates left out of a picture: it stands in the view, and its program or its picture is not ready. The poster in
 * front of the game waits until nothing is (../menu-starts/curtain.mjs), and a model that is there stays until nothing of
 * its better version is left out.
 */
export function createLeftOut({ now: clock = () => performance.now() } = {}) {
  let now = new Set(), last = new Set();
  // The better versions that wait: { roots, leave, pictures, since, seen: a part of it is in the picture that is being drawn,
  // late: and one of these was left out }, and which of them each root belongs to.
  const waits = new Set(), byRoot = new Map();
  const none = [];
  const forget = (w) => {
    waits.delete(w);
    for (const root of w.roots) { const all = byRoot.get(root); all.delete(w); if (!all.size) byRoot.delete(root); }
  };
  const isBetter = (object) => { for (let o = object; o; o = o.parent) if (byRoot.has(o)) return true; return false; };
  return {
    add(object) {
      now.add(object);
      if (waits.size) for (let o = object; o; o = o.parent) for (const w of byRoot.get(o) ?? none) w.late = true;
    },
    /** This picture asks for the object, whether it can be drawn or not. */
    asked(object) { if (waits.size) for (let o = object; o; o = o.parent) for (const w of byRoot.get(o) ?? none) w.seen = true; },
    get size() { return last.size; },
    /** Is this a part of a better version whose old one still stands there? Then nothing is missing without it. */
    better: isBetter,
    /** The parts themselves, for tests. */
    parts: () => [...last],
    /** Does the picture of this camera lack something that somebody would miss? */
    lacks(camera) { for (const o of last) if (isMissed(o, camera) && !isBetter(o)) return true; return false; },
    /** All of it, for tests. */
    missing: (camera) => [...last].filter((o) => isMissed(o, camera) && !isBetter(o)),
    /** A picture was drawn: the answers are about it from now on. */
    picture() {
      [last, now] = [now, last]; now.clear();
      for (const w of [...waits]) {
        const { seen, late } = w;
        w.seen = w.late = false; w.shown = seen;
        // (out of the view both stay: its programs would be drawn for the first time when the player looks there)
        if (seen) { w.since ??= clock(); w.pictures++; }
        const done = seen && w.pictures > 1 && (!late || clock() - w.since > HAND_OVER_MS);
        if (!done && w.roots.some((root) => root.parent)) continue;
        forget(w); // (or it is gone from the scene itself)
        w.leave();
      }
    },
    /** Better versions that the last picture showed a part of, while the old ones still stand beside them. */
    get handing() { let n = 0; for (const w of waits) if (w.shown) n++; return n; },
    /** A better version is in the scene: `leave` (it takes the old one away) runs once two pictures showed it and the last one had all of it. */
    whenDrawn(roots, leave) {
      const w = { roots, leave, pictures: 0, since: null, seen: false, late: false };
      waits.add(w);
      for (const root of roots) { if (!byRoot.has(root)) byRoot.set(root, new Set()); byRoot.get(root).add(w); }
    },
  };
}

/** Before the gates: the draws that get through them. Returns install(), for after the gates: the draws that are asked for. */
export function installLookAroundDraws({ renderer, enabled = true }) {
  const leftOut = createLeftOut();
  if (typeof requestAnimationFrame !== 'function') return { stats: { on: false }, leftOut, install() {} };
  const seen = new WeakSet(), picker = enabled ? createLookAround({ seen }) : null;
  if (picker) drawnOnce = seen;
  // (while the race counts: all that stands along the way of the first half minute, first-stretch.mjs)
  const ahead = enabled ? createLookAround({ seen, limitsNow: () => (phase.settling ? BEHIND : COUNT), away: ({ center, radius }) => toWay(center.x, center.z) - radius * LARGE }) : null;
  let active = picker;
  const inner = renderer.renderBufferDirect;
  let through = false;
  renderer.renderBufferDirect = function (cam, sc, geometry, material, object, group) {
    const out = inner.call(this, cam, sc, geometry, material, object, group); // (behind the loading photo it may stop here: behind-photo.mjs)
    through = true;
    if (active && sc !== null && sc.isScene && !renderer.__fcProgramOnly) active.reached(object);
    return out;
  };
  return {
    stats: picker?.stats ?? { on: false }, ahead: ahead?.stats, leftOut,
    /** While the race counts: is a thing along the way not drawn yet? */
    waitsAhead: () => ahead !== null && phase.ahead === true && (active !== ahead || ahead.stats.left !== 0 || ahead.stats.open > 0),
    install() {
      if (picker) installLookAround();
      const outer = renderer.renderBufferDirect;
      renderer.renderBufferDirect = function (cam, sc, geometry, material, object, group) {
        let aside = false;
        if (lookAround.size > 0 && sc !== null && sc.isScene) {
          if (renderer.__fcMenuDraw?.(cam, sc, geometry, material, object, group)) return;
          active?.asked(object);
          aside = lookAround.has(object) && !inView(cam, object);
        }
        through = false;
        const seen = sc !== null && cam === phase.view?.camera;
        if (seen) leftOut.asked(object);
        // (out of the picture: what notes the programs of a start wants to know it, scripts/qa/waterfront/program-list.page.js)
        phase.aside = aside;
        const out = outer.call(this, cam, sc, geometry, material, object, group);
        phase.aside = false;
        if (!through && seen) leftOut.add(object);
        return out;
      };
      if (!picker) return;
      const at = new T.Vector3(), before = new T.Vector3(), way = { x: 0, z: 0 };
      let last = 0, picture = 0;
      const tick = (t) => {
        requestAnimationFrame(tick);
        const view = phase.view, ready = view?.scene && view.camera && document.body.classList.contains('city-ready');
        const next = ready && phase.ahead ? ahead : picker;
        if (next !== active) { active.pause(); active = next; next.stats.left = null; last = 0; }
        if (!ready || (phase.settling && active !== ahead)) { active.pause(); last = 0; return; }
        at.setFromMatrixPosition(view.camera.matrixWorld);
        // (behind the photo not every frame has a picture, and only a picture says which of the things it asked for are ready)
        if (active === ahead) { if (picture !== (picture = renderer.info.render.frame)) ahead.frame(view.scene, at); return; }
        const s = (t - last) / 1000;
        // (the camera's own way over the ground; a jump to another place is not a way)
        const k = last && s > 0 && at.distanceTo(before) < 60 * s + 1 ? Math.min(1, s * 3) : 0;
        way.x = k ? way.x + ((at.x - before.x) / s - way.x) * k : 0;
        way.z = k ? way.z + ((at.z - before.z) / s - way.z) * k : 0;
        before.copy(at); last = t;
        picker.frame(view.scene, at, way);
      };
      requestAnimationFrame(tick);
    },
  };
}
