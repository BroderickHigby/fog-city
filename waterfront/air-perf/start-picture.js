// The first picture on a phone or tablet (2026-12-24).
//
// On a first visit the device has none of the game's graphics programs yet. The chip's driver builds each one (50 to
// 60 ms in the iPhone simulator, some 130 for the first picture), and the first draw of each stops the page for 30 ms
// more. The first frame drew every part of that picture, so the page stood still until the driver had built the last
// one: one invisible object (night-lights-driver, asked for last) was enough. The first start of the iPhone app stood at
// "Preparing the controls" for 25 s, with a dead page behind the loading bar.
//
// So the first picture comes over several frames, the parts that fill most of it first:
//   - ask() (main.js, when the districts stand and again when the city does): the programs of the large parts the camera
//     sees. The driver builds them while the start goes on.
//   - open() (the start is built): from now on each frame hands the driver a few more, the largest part first, so what
//     it still has to do is always short. Parts that came or changed since ask() are among them.
//   - turn(object, material), for each draw of the scene (shader-gate.js): a part is left out until all programs of its
//     material are built. Behind the loading bar a frame draws only parts that no frame has drawn yet, large ones first,
//     for at most FIRST_USE_MS: nobody sees that picture, and the page stays awake for the bar and its words.
//     A material often needs another program when its picture arrives: a part on screen keeps the old one until then.
//   - ready(): a whole frame showed every large part. The menu opens then; the small parts follow in the next frames.
// It ends by itself once nothing is left out. A program that never comes does not hold the game up: after STALL_MS
// without a new one, every draw goes through and waits, as it did before.
// Only where the driver builds in the background (KHR_parallel_shader_compile). ?startPicture=0 turns it off on a
// phone or tablet, ?startPicture=1 turns it on elsewhere, for a measurement.
import { Frustum, Matrix4, Sphere, Vector3 } from 'three';
import { AIR_LITE } from './lite.js';
import { phase } from './ready.js';

/** A part whose radius takes this share of the picture's height or more is a large one. */
export const LARGE = 0.05;
/** Programs the driver has in hand at a time, once the start is built. */
export const AT_ONCE = 12;
/** First draws in one frame, in ms (at least one): while the player waits, and in play. */
export const FIRST_USE_MS = 40, PLAY_FIRST_USE_MS = 3;
/** A large part that comes after this many frames does not hold the menu up (the city arrives for some seconds more). */
export const FIRST_FRAMES = 3;
/** A material that changes more often than this is left to three. */
export const RENEWALS = 6;
/** No program came for this long: do not wait for the rest. */
export const STALL_MS = 6000;
/** The menu opens after this long whatever is missing, and the picture ends. */
export const OPEN_MS = 30000, END_MS = 60000;

const HELD = 0, DRAW = 1, FIRST = 2;
const materialsOf = (object) => (Array.isArray(object.material) ? object.material : [object.material]);
const drawable = (object) => (object.isMesh || object.isPoints || object.isLine || object.isSprite) && object.material;

const eye = new Vector3(), at = new Vector3(), sphere = new Sphere(), matrix = new Matrix4();
/** Radius over distance, times the lens: the share of half the picture's height. 1 at most (the camera is inside it). */
const share = (radius, distance, lens) => (distance <= radius ? 1 : Math.min(1, (radius / distance) * lens));

/** How large a drawable object is in the camera's picture, 0 to 1. Of an instanced one: its largest instance. */
export function sizeInPicture(object, camera) {
  const lens = camera.projectionMatrix.elements[5] || 1;
  eye.setFromMatrixPosition(camera.matrixWorld);
  const geometry = object.geometry;
  if (!geometry?.attributes?.position) return object.isSprite ? share(object.matrixWorld.getMaxScaleOnAxis() / 2, at.setFromMatrixPosition(object.matrixWorld).distanceTo(eye), lens) : 0;
  if (object.isBatchedMesh || (object.isMesh && !object.isInstancedMesh && object.frustumCulled === false)) return 1; // (the sky, the bay: not to be judged by their shape)
  if (geometry.boundingSphere === null) geometry.computeBoundingSphere();
  if (!object.isInstancedMesh) {
    sphere.copy(geometry.boundingSphere).applyMatrix4(object.matrixWorld);
    return share(sphere.radius, sphere.center.distanceTo(eye), lens);
  }
  let largest = 0;
  for (let i = 0; i < object.count && largest < 1; i++) {
    object.getMatrixAt(i, matrix);
    sphere.copy(geometry.boundingSphere).applyMatrix4(matrix.premultiply(object.matrixWorld));
    if (sphere.radius > 0) largest = Math.max(largest, share(sphere.radius, sphere.center.distanceTo(eye), lens));
  }
  return largest;
}

/** What the camera sees now, the largest part last: [{ object, size }]. */
export function partsInView(scene, camera) {
  scene.updateMatrixWorld();
  camera.updateMatrixWorld();
  const frustum = new Frustum().setFromProjectionMatrix(new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  const parts = [];
  const walk = (object) => {
    if (!object.visible) return;
    if (drawable(object)) {
      let seen = true;
      try { if (object.frustumCulled) seen = object.isSprite ? frustum.intersectsSprite(object) : frustum.intersectsObject(object); } catch { /* no shape yet: it counts as seen */ }
      if (seen) parts.push({ object, size: sizeOf(object, camera) });
    }
    for (const child of object.children) walk(child);
  };
  walk(scene);
  return parts.sort((a, b) => a.size - b.size);
}
const sizeOf = (object, camera) => { try { return sizeInPicture(object, camera); } catch { return 0; } };

export function createStartPicture({ renderer, scene, camera, enabled = true, now = () => performance.now() } = {}) {
  const on = Boolean(enabled && AIR_LITE && renderer?.extensions?.get?.('KHR_parallel_shader_compile') && !renderer.debug?.checkShaderErrors);
  const stats = { on, large: 0, askedAhead: 0, programs: 0, renewed: 0, held: 0, readyMs: null, endMs: null, why: null };
  const asked = new WeakSet(), met = new WeakSet(), large = new WeakSet(); // objects
  const used = new WeakSet(), linking = new Set(); // programs: drawn before; with the driver
  const askedFor = new WeakMap(), renewals = new WeakMap(); // material -> its version when it was asked for; how often it changed
  const changed = new Map(), next = new Map(); // material on screen that changed -> its part; -> what takes over once it is built
  const drawnIn = new WeakMap(); // part -> the frame that drew it first (behind the loading bar)
  let waiting = [], sorted = true; // parts to ask for, the largest last
  let openedAt = null, builtAt = 0, over = !on, frames = 0;
  let looked = false, whole = false, missing = 0, missingLarge = 0, turns = 0, spent = 0; // this frame (whole: it draws every part it can)
  let largeLeft = true, turnsLeft = false, left = 0; // the last frame that was drawn

  const programsOf = (material) => renderer.properties.get(material).programs;
  function compile(objects) {
    for (const object of objects) asked.add(object);
    let materials = [];
    try { materials = renderer.compile({ traverse(visit) { objects.forEach(visit); }, traverseVisible() {} }, camera, scene); } catch { /* drawn and waited for, as before */ }
    for (const material of materials) {
      askedFor.set(material, material.version);
      for (const program of programsOf(material)?.values() ?? []) {
        if (used.has(program) || linking.has(program) || program.isReady()) continue;
        linking.add(program);
        stats.programs++;
      }
    }
  }
  /** Whether to follow this material's newest version (one that changes all the time is left to three). */
  function follow(material) {
    const seen = renewals.get(material) ?? { version: null, times: 0 };
    if (seen.version !== material.version) { seen.version = material.version; seen.times++; }
    renewals.set(material, seen);
    return seen.times <= RENEWALS;
  }
  /** A material that changed after it was asked for (its picture came) may need another program: three takes that at the
   *  next draw, and waits for it there. HELD: a part that no frame has drawn yet waits for the new program. DRAW: one on
   *  screen goes on with the old program, which three keeps while it sees no new version. FIRST: the new one takes over.
   *  null: nothing has changed. */
  function change(object, material, own) {
    if (material.transparent === true && material.forceSinglePass === false) return null; // (three itself changes these at each draw: back, then front)
    const taker = next.get(material);
    if (taker && !linking.has(taker.own.currentProgram)) {
      next.delete(material);
      Object.assign(own, taker.own, { __version: taker.version });
      used.add(own.currentProgram);
      return FIRST;
    }
    if (!taker && !changed.has(material)) {
      if (own.__version === material.version || askedFor.get(material) === material.version || !follow(material)) return null;
      if (own.__version === undefined) { asked.delete(object); want(object); return HELD; }
      changed.set(material, object);
    }
    own.__version = material.version;
    return DRAW;
  }
  /** Before a frame: asks for the programs of the parts on screen that changed in the last one. */
  function renew() {
    const parts = [...changed].map(([material, object]) => ({ material, object, before: { ...renderer.properties.get(material) } }));
    changed.clear();
    compile(parts.map((part) => part.object));
    for (const { material, before } of parts) {
      const own = renderer.properties.get(material);
      if (!linking.has(own.currentProgram)) { own.__version = -1; continue; } // (the same program, or one that is built: three takes it now)
      next.set(material, { own: { ...own }, version: material.version });
      Object.assign(own, before);
      stats.renewed++;
    }
  }
  function want(object, size = sizeOf(object, camera)) {
    if (size >= LARGE && frames <= FIRST_FRAMES) large.add(object);
    waiting.push({ object, size });
    sorted = false;
  }
  function hold(object) {
    missing++; stats.held++;
    if (large.has(object)) missingLarge++;
    drawnIn.delete(object); // (another of its materials may have been drawn: the part comes as one)
    return HELD;
  }
  function end(why) {
    over = true; stats.endMs = Math.round(now()); stats.why = why;
    waiting = []; linking.clear();
    for (const [material, taker] of next) { const own = renderer.properties.get(material); if (own.programs) Object.assign(own, taker.own, { __version: -1 }); } // (three looks again at the next draw)
    for (const material of changed.keys()) renderer.properties.get(material).__version = -1;
    next.clear(); changed.clear();
  }

  return {
    on, scene,
    ask() {
      if (over) return;
      const parts = partsInView(scene, camera).filter((part) => part.size >= LARGE).reverse().map((part) => part.object).filter((object) => !asked.has(object));
      compile(parts);
      stats.large += parts.length; stats.askedAhead = stats.programs;
      builtAt = now();
    },
    open() {
      if (over) return;
      // (asked again too: a material that changed since ask() needs another program)
      for (const { object, size } of partsInView(scene, camera)) { asked.delete(object); met.add(object); want(object, size); }
      openedAt = builtAt = now();
    },
    /** Before each frame is drawn (shader-gate.js). */
    frame() {
      if (over || openedAt === null) return;
      const quiet = looked && !missing;
      if (looked) { largeLeft = missingLarge > 0; turnsLeft = turns > 0; left = missing; frames++; } // (the menu draws only some frames while the city arrives)
      whole = stats.readyMs !== null || (looked && !largeLeft);
      looked = false; missing = missingLarge = turns = spent = 0;
      const t = now();
      for (const program of linking) if (program.program === undefined || program.isReady()) { linking.delete(program); builtAt = t; }
      if (!linking.size) builtAt = t;
      if (quiet && !waiting.length && !linking.size) return end('complete');
      if (t - builtAt > STALL_MS) return end('stalled');
      if (t - openedAt > END_MS) return end('time');
      if (!sorted) { waiting.sort((a, b) => a.size - b.size); sorted = true; }
      const some = [];
      let room = AT_ONCE - linking.size;
      while (waiting.length && room > 0) {
        const { object } = waiting.pop();
        some.push(object);
        for (const material of materialsOf(object)) if (material && !programsOf(material)) room--;
      }
      if (some.length) compile(some);
      if (changed.size) renew();
    },
    /** May this draw go ahead? 0: left out. 1: yes. 2: yes, and it is a first one (tell its time to spend()). */
    turn(object, material) {
      looked = true;
      if (!asked.has(object)) {
        if (!met.has(object)) { met.add(object); want(object); }
        return hold(object);
      }
      const own = renderer.properties.get(material);
      if (!own.programs) { // (the object wears another material now; one that is not its own is the pass's: that draws)
        if (!materialsOf(object).includes(material)) return DRAW;
        asked.delete(object); want(object);
        return hold(object);
      }
      const news = change(object, material, own);
      if (news === HELD) return hold(object);
      if (news === FIRST) return FIRST;
      if (news === null) for (const program of own.programs.values()) if (linking.has(program)) return hold(object);
      const program = own.currentProgram, known = used.has(program);
      const first = whole ? undefined : drawnIn.get(object);
      if (first !== undefined && first !== frames) return HELD; // (a frame before this one drew it, and nobody looks yet)
      if (known && (whole || first === frames)) return DRAW;
      const budget = stats.readyMs === null || phase.settling ? FIRST_USE_MS : PLAY_FIRST_USE_MS;
      if (spent >= budget || (largeLeft && !large.has(object))) { turns++; return hold(object); }
      used.add(program);
      if (!whole) drawnIn.set(object, frames);
      return FIRST;
    },
    spend(ms) { spent += ms; },
    /** A part another gate leaves out of the picture (its pictures are on the way): its programs can be built meanwhile. */
    note(object) { if (!met.has(object)) { met.add(object); want(object); } },
    /** The graphics context is gone: nothing here will be built. */
    stop() { if (!over) end('stopped'); },
    /** Whether the frame just drawn is a whole one that shows every large part. Stays true from then on. */
    ready() {
      if (stats.readyMs !== null) return true;
      if (!over && openedAt !== null && !(whole && looked && !missingLarge) && now() - openedAt < OPEN_MS) return false;
      stats.readyMs = Math.round(now());
      return true;
    },
    /** Parts were left out of the last frame only because it had no time for them: draw the next one now. */
    filling: () => !over && (turns > 0 || turnsLeft),
    /** Parts the last frame left out. */
    missing: () => (over ? 0 : Math.max(missing, looked ? 0 : left) + waiting.length + linking.size),
    get over() { return over; },
    info: () => ({ ...stats, waiting: waiting.length, linking: linking.size, missing: over ? 0 : Math.max(missing, left) }),
  };
}
