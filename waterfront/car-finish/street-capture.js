// The real street in the player's car paint, glass and wheels: the city round the car, drawn into a small cube
// picture that the car's reflections read (street-shine.js). Before, all cars mirrored an imagined street, so the
// Ferry Building, a row of painted houses or a lit shop never showed in the paint.
//
// Cheap on purpose:
//  - one side of the cube at a time, and for a parked car only one round every 3 s;
//  - only what stands within REACH: the haze and the skyline behind it come from the paint's own sky;
//  - only what shows in a car door: no benches, litter bins, lane lines, roof parts or people (SMALL);
//  - never in a frame that runs long, less often when frames are slow, and not at all when they are very slow (pace);
//  - no shadow pass: the main picture's shadow map is read again;
//  - the target has the main picture's colour space and tone mapping, so no material needs a second shader program.
// The side that looks down is never drawn: under the car the paint shows plain road.
//
// The near plane stands just outside the car's body, so its lamps' glow and its driver are not in its own mirror.
// Where nothing was drawn (the sky) the picture's alpha is 0. Not on Low (phones). ?carMirror=0 turns it off, ?carMirror=1 keeps it at its full pace on a slow computer.
import * as T from 'three';
import { pageQuality } from '../load-time/quality.js';
import { live, shineOn } from './street-shine.js';

const flag = typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('carMirror');
export const captureOn = shineOn && flag !== '0';

/** Side of the picture (pixels), how far it sees (m), frames from one side to the next, by quality. */
export const CAPTURE = Object.freeze({
  high: Object.freeze({ size: 256, reach: 90, every: 5 }),
  medium: Object.freeze({ size: 128, reach: 70, every: 6 }),
});
/** Outside the car's corners when it stands across the axes (2.2 m long half, 1 m wide half), m. */
export const NEAR = 2.35;
/** Height of the eye over the car's wheels, m. */
export const EYE = 0.85;
/** A side is drawn again when the car went this far since (m), or after this time while it drives (s) or stands (s). */
export const AGAIN = Object.freeze({ metres: 0.35, driving: 0.25, standing: 3 });

/** A fast car is some metres on before all sides are new. So the eye goes ahead of it by half of that way, m at most; and the
 *  middle that the paint measures from is never further than this from the car. */
export const AHEAD = 3, BEHIND = 5;

/** The sides in the order in which they are drawn, as places in T.CubeCamera's children (+x -x +y -y +z -z). Not the one that looks down. */
export const SIDES = Object.freeze([0, 5, 1, 4, 2]);

/** Groups that a car's paint would hardly show and that cost much to draw: people, dogs, hills, boats, small things on the walks. */
const LEFT_OUT = new Set(['promenade', 'park life', 'silly things', 'south-waterfront', 'waterfront-harbor', 'harbor-grade', 'Powell–Hyde cable car line']);
const LEFT_OUT_INSIDE = ['atmosphere-sky', 'atmosphere-landforms', 'grass'];

/** Small and flat things by a part of their name, and all bodies with bones (cyclists): a third of the triangles, some pixels in the paint. */
const SMALL = new RegExp([
  'street-furniture|cabinet|delineator|shrub|kite|swans|bay-boats|air taxis|far masts|mast-frames|lantern-frames|wires', // on the walks, in the air and on the bay
  'bike line|sidewalk-finishes|lane-paint|streetcar-track|tire impressions|contact-shadow|roof-detail|detail-lines', // flat on the road, or lines on a far thing
  'traffic:distance|street-life:far|streetcar-cabin|car:bits|spill-|tyre-smoke|road-rush|nos-sparks|atmosphere-water', // far cars, seats, crash parts and the car's own smoke: many are drawn in every direction
].join('|'), 'i');
const isSmall = new WeakMap(); // (thousands of meshes, asked again and again)
const small = (o) => {
  let is = isSmall.get(o);
  if (is === undefined) isSmall.set(o, is = o.isSkinnedMesh === true || SMALL.test(o.name) || (!Array.isArray(o.material) && SMALL.test(o.material?.name ?? '')) || SMALL.test(o.parent?.name ?? ''));
  return is;
};

/** The mean time of a frame (ms) from which the mirror takes half as many pictures, from which it rests, and under which it comes back. */
export const SLOW = Object.freeze({ half: 20, rest: 34, back: 27 });
/** How often the mirror draws at this mean time of a frame: 1 full pace, 2 half of it, 0 rests. `was`: the pace until now. Pure, for the spec. */
export const pace = (mean, was = 1) => (mean > SLOW.rest || (was === 0 && mean > SLOW.back) ? 0 : mean > SLOW.half ? 2 : 1);
/** A frame this much longer than the mean one gets no picture on top, but no picture waits longer than so many frames. */
const LONG = 1.35, WAIT = 12;

const hasLight = (o) => { let found = false; o.traverse((c) => { found ||= c.isLight === true; }); return found; };

/**
 * What the car's mirror leaves out: the groups above and the car's own meshes. Nothing with a light in it: when the count of the
 * lights changes, three.js makes every material's program anew. Nor SMALL things and empty rows. `ready`: has this mesh been drawn before? The others stay out too:
 * the first drawing of what stands behind the camera made programs and sent pictures, and one frame waited 171 ms for it.
 */
export function leftOut(scene, own = null, ready = null) {
  const out = scene.children.filter((o) => LEFT_OUT.has(o.name) && !hasLight(o));
  for (const name of LEFT_OUT_INSIDE) { const o = scene.getObjectByName(name); if (o && !hasLight(o)) out.push(o); }
  own?.traverse((o) => { if (o.isMesh && !hasLight(o)) out.push(o); });
  if (ready) scene.traverseVisible((o) => { if ((o.isMesh || o.isPoints || o.isLine || o.isSprite) && (small(o) || o.count === 0 || !ready(o)) && !hasLight(o)) out.push(o); });
  return out;
}
/** The city is read again for them this often, s (it grows while the car drives). */
const LOOK_AGAIN = 1.5;

/** Which side to draw now, or -1. `drawn`: per side { x, z, at, light } of its last picture (null: none yet). Pure, for the spec. */
export function sideDue(drawn, from, { x, z, seconds, moving, light }) {
  for (let i = 0; i < drawn.length; i++) {
    const n = (from + i) % drawn.length, d = drawn[n];
    if (!d || d.light !== light) return n;
    if (Math.hypot(x - d.x, z - d.z) > AGAIN.metres || seconds < d.at || seconds - d.at > (moving ? AGAIN.driving : AGAIN.standing)) return n;
  }
  return -1;
}

/**
 * The mirror of the player's car. update(car, { seconds, light }) once a frame, after the picture was drawn (its shadow map is
 * there then); null leaves the paint with the imagined street. `light`: any value that changes with the weather. `own`: the car's body.
 */
export function createStreetCapture(scene, renderer, { level = pageQuality.level } = {}) {
  const set = CAPTURE[level] ?? CAPTURE.high;
  const stats = { on: captureOn, size: set.size, pictures: 0, draws: 0, triangles: 0, ms: 0, frameMs: 0, pace: 1 };
  let target = null, eye = null, drawn = SIDES.map(() => null), next = 0, frame = 0, broken = false, hidden = [], hiddenFor, hiddenAt = -Infinity, last = null, clock = null, waited = 0;
  /** Every material of the mesh has a finished program. */
  const ready = (o) => (Array.isArray(o.material) ? o.material : [o.material]).every((m) => {
    if (!m || !renderer.properties?.has(m)) return !m || !renderer.properties;
    return renderer.properties.get(m).currentProgram?.isReady?.() ?? false;
  });
  const showed = [];
  const cleared = new T.Color();

  function make() {
    target = new T.WebGLCubeRenderTarget(set.size, { type: T.UnsignedByteType, generateMipmaps: true, minFilter: T.LinearMipmapLinearFilter, magFilter: T.LinearFilter });
    // (as look/post.js makes its picture: tone mapped, sRGB)
    target.isXRRenderTarget = true;
    target.texture.colorSpace = T.SRGBColorSpace;
    target.texture.internalFormat = 'RGBA8';
    eye = new T.CubeCamera(NEAR, set.reach, target);
    eye.coordinateSystem = renderer.coordinateSystem;
    eye.updateCoordinateSystem();
  }

  /** Notes the time of the last frame. True: it ran long, so this one gets no picture. */
  function ranLong(now) {
    const ms = clock === null ? 0 : now - clock; clock = now;
    if (!(ms > 0 && ms < 250)) return false; // (the first one, or the page was hidden)
    stats.frameMs = stats.frameMs ? stats.frameMs + (ms - stats.frameMs) * .05 : ms;
    if (flag !== '1') stats.pace = pace(stats.frameMs, stats.pace);
    return ms > stats.frameMs * LONG;
  }

  function draw(side, x, y, z) {
    if (!target) make();
    eye.position.set(x, y, z);
    eye.updateMatrixWorld(true);
    const old = renderer.getRenderTarget(), side0 = renderer.getActiveCubeFace?.() ?? 0, mirrored = live.fcLive.value, background = scene.background, shadows = renderer.shadowMap.autoUpdate, places = scene.matrixWorldAutoUpdate;
    const alpha = renderer.getClearAlpha(), xr = renderer.xr.enabled, counts = { ...renderer.info.render };
    showed.length = 0;
    renderer.getClearColor(cleared);
    // (other cars with this paint stand in the picture: none can read the picture while it is drawn)
    live.fcLive.value = null;
    try {
      renderer.xr.enabled = false;
      renderer.shadowMap.autoUpdate = false;
      scene.matrixWorldAutoUpdate = false; // (every place in the city was worked out for the picture a moment ago)
      scene.background = null;
      // (the sky too: its deep blue in orange paint is pink, and the paint has its own pale sky)
      for (const o of hidden) { showed.push(o.visible); o.visible = false; }
      renderer.setClearColor(0x000000, 0);
      renderer.setRenderTarget(target, SIDES[side]);
      renderer.clear();
      renderer.render(scene, eye.children[SIDES[side]]);
      stats.draws = renderer.info.render.calls; stats.triangles = renderer.info.render.triangles;
    } finally {
      scene.background = background;
      for (let i = showed.length - 1; i >= 0; i--) hidden[i].visible = showed[i]; // (from the end: one can be in the list twice)
      renderer.setRenderTarget(old, side0);
      live.fcLive.value = mirrored;
      renderer.setClearColor(cleared, alpha);
      renderer.shadowMap.autoUpdate = shadows;
      scene.matrixWorldAutoUpdate = places;
      renderer.xr.enabled = xr;
      // (the page's own counts are the picture and this one)
      for (const k of ['calls', 'triangles', 'points', 'lines']) renderer.info.render[k] += counts[k] ?? 0;
    }
  }

  return {
    info: () => ({ ...stats, live: live.fcLiveAt.value.w }),
    get texture() { return target?.texture ?? null; },
    /** The next pictures are all made new (the city round the car is another one: a jump over the map). */
    forget() { drawn = SIDES.map(() => null); live.fcLiveAt.value.w = 0; },
    update(car, { seconds, light = 0, own = null, now = performance.now() }) {
      if (!captureOn || broken) return;
      const long = ranLong(now);
      if (!car) { live.fcLiveAt.value.w = 0; return; }
      const at = live.fcLiveAt.value;
      live.fcLiveCar.value.set(car.x, car.y + EYE, car.z);
      let vx = last ? car.x - last.x : 0, vz = last ? car.z - last.z : 0; // (the way of one frame)
      last = { x: car.x, z: car.z };
      if (Math.hypot(vx, vz) > 4) vx = vz = 0;
      if (drawn.some(Boolean) && Math.hypot(car.x - at.x, car.z - at.z) > 30) this.forget(); // (`at` is at most BEHIND from the car)
      if (!stats.pace) { // (very slow frames: the paint goes back to the imagined street, softly)
        at.w = Math.max(0, at.w - .04);
        if (!at.w && drawn.some(Boolean)) drawn = SIDES.map(() => null);
        return;
      }
      const whole = drawn.every(Boolean), every = set.every * stats.pace;
      if (++frame >= (whole ? every : stats.pace) && (!long || ++waited > WAIT)) {
        frame = waited = 0;
        const side = sideDue(drawn, next, { x: car.x, z: car.z, seconds, moving: Math.abs(car.speed ?? 0) > .5, light });
        if (side >= 0) {
          const t0 = performance.now();
          if (hiddenFor !== own || seconds < hiddenAt || seconds - hiddenAt > LOOK_AGAIN) { hidden = leftOut(scene, own, ready); hiddenFor = own; hiddenAt = seconds; }
          const way = Math.hypot(vx, vz), lead = way > 0 ? Math.min(AHEAD, way * every * SIDES.length / 2) / way : 0;
          const x = car.x + vx * lead, z = car.z + vz * lead;
          try { draw(side, x, car.y + EYE, z); } catch (error) { broken = true; at.w = 0; console.warn('[car mirror]', error); return; }
          stats.ms = performance.now() - t0; stats.pictures++;
          drawn[side] = { x, z, at: seconds, light };
          next = (side + 1) % SIDES.length;
          live.fcLive.value = target.texture;
        }
      }
      // (the middle that the paint measures from: the mean of the sides' places, so that no side jumps when another is made)
      if (drawn.every(Boolean)) {
        let x = 0, z = 0;
        for (const d of drawn) { x += d.x; z += d.z; }
        x = x / drawn.length - car.x; z = z / drawn.length - car.z;
        const back = Math.min(1, BEHIND / Math.max(BEHIND, Math.hypot(x, z)));
        at.set(car.x + x * back, car.y + EYE, car.z + z * back, Math.min(1, at.w + .08));
      } else { at.x = car.x; at.z = car.z; }
    },
    dispose() { target?.dispose(); target = null; live.fcLive.value = null; live.fcLiveAt.value.w = 0; },
  };
}
