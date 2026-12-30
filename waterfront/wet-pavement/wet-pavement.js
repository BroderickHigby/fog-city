// Wet pavement for the waterfront drive: pools from src/render/road-water.ts and a low-resolution
// planar reflection of the real city on the wet road, on the stock WebGLRenderer.
//
//   import { createWetPavement } from './wet-pavement/wet-pavement.js';
//   const wet = createWetPavement({ renderer, scene, camera, heightAt: city.heightAt, roads,
//     exclude: [cabChassis, cabContactShadow, landforms, ...trafficRoots] });
//   // nothing per frame: the pass runs from scene.onBeforeRender, before the screen render.
//   wet.info();   // counters; wet.setEnabled(false) and wet.dispose() put everything back.
//
// How it stays cheap and stable:
//  - One mirrored camera (three's Reflector math, mirror.js) renders the scene into a small
//    multisampled target, about 0.4 of the canvas on each side, with mips for the blur.
//  - The target is flagged like an XR target and stores display colour, so every material draws
//    with the program it already has for the screen: no second shader set, no compile hitch. The
//    road shader turns the display colour back into scene radiance (shader.js).
//  - The oblique near plane clips at the water (no clipping-plane variant). Road ribbons, the
//    `exclude` bodies (cab, traffic: lamps stay, so brake lights streak) and anything past the
//    step's cull distance are hidden in the pass; shadow maps are not re-rendered for it; the
//    road is never sampled while the target is bound.
//  - The plane is fitted to the drawn road ribbons ahead of the camera (road-surface.js: height
//    and grade, smoothed), so it moves with the view. Off the plane, far away, near the image edge or on a road that
//    tilts away from it, the road falls back to its HDR environment.
//  - Wetness is the city's own fcWet. Below road-water.ts WATER_SKIP_BELOW (clear weather) the
//    pass does not run and the road shader takes the unpatched path.
//  - The view is gated: an aerial camera, a steep grade, a cab far from any road or a view
//    without road below the horizon fade the pass out and then skip it.
//  - A governor watches each 2 s: the frame interval, and the pass's GPU time (when the browser has
//    a timer) against a high ceiling. Over budget, it steps to a smaller image and a nearer cull distance (the pass is
//    bound by geometry more than by pixels), then rests: the road returns to its unpatched look until
//    enough smooth seconds pass (governor.mjs). The first 10 s after loading are not judged. Missing capability or quality 'off' installs nothing at all.
import * as T from 'three';
import { fcUniforms } from '../../src/render/materials.ts';
import { POOL_WETNESS, WATER_SKIP_BELOW } from '../../src/render/road-water.ts';
import { createGovernor } from './governor.mjs';
import { asphaltCoverage, standingWater } from './puddles.mjs';
import { installRoadPatch } from './shader.js';
import { aimMirror, fitGrade, gradeNormal, heightAbove, passGate, viewSeesPlane } from './mirror.js';
import { roadDistance } from './road-distance.js';
import { roadSurface } from './road-surface.js';

/** Names of the city's shared materials (src/render/materials.ts createSharedMaterials). */
export const CITY_MATERIALS = Object.freeze({ road: 'fc:road', roadUv: 'fc:road-uv', freewayUv: 'fc:freeway-uv' });

/** Defaults; every one can be overridden in createWetPavement's options. */
export const DEFAULTS = Object.freeze({
  /**
   * The governor's ladder: mirror image size as a fraction of the drawing buffer, and the distance
   * (m) past which objects are left out of the pass (their reflection would fall on road beyond the
   * distance fade, so the sky shows there instead; a distance test, because Lengyel's oblique
   * projection skews the far plane).
   */
  steps: Object.freeze([Object.freeze({ scale: 0.4, far: 900 }), Object.freeze({ scale: 0.3, far: 500 }), Object.freeze({ scale: 0.25, far: 280 })]),
  /** MSAA samples in the mirror image (capped by the GPU). */
  samples: 4,
  /**
   * Frame interval budget, milliseconds (75th percentile over a 2 s window): below 50 fps steps
   * down. This is the main trigger: only missed frames cost the player anything.
   */
  frameBudgetMs: 20,
  /**
   * GPU ceiling for the pass, milliseconds (90th percentile over a 2 s window). Only a ceiling: at
   * 60 Hz an Apple GPU clocks down and the same pass reads 2 to 3 times slower than unthrottled,
   * so a tight GPU budget turned the effect off on frames that had room to spare.
   */
  budgetMs: 6,
  /**
   * The water masks read the city's fcWet times this. road-water.ts reads 1 as "just after a
   * downpour"; the waterfront's dusk look sets fcWet 0.72 for its old uniform sheen, which as pool
   * wetness turned whole lanes into mirrors. 0.7 makes dusk about 0.5: separate puddles.
   */
  wetnessScale: 0.7,
  /** Plane anchor: metres ahead of the camera, along its horizontal view direction. */
  anchorAhead: 8,
  /** The oblique clip sits this far above the plane, so coplanar ground and paint are not mirrored. */
  clipLift: 0.05,
  /** Height off the plane (m) and distance from the camera (m) over which the local image fades out. */
  heightFade: Object.freeze([0.06, 0.25]),
  distanceFade: Object.freeze([150, 360]),
  /**
   * Things that would be smaller than this in the mirror (radius over distance, radians) are left out of the pass:
   * at a third of the canvas and with the blur, they are a pixel or two. Lights, lamps and glows stay (their streaks
   * are the point). 0 keeps everything.
   */
  smallAngle: 0.025,
  /**
   * Past this distance (m) only things that shine are mirrored: at night a far dark wall is black in the wet road
   * anyway, and its lamps and windows are what reads. 0 mirrors everything out to `far`.
   */
  shineOnlyPast: 0,
  /**
   * The mirror is drawn on one frame in this many (the road reads the last one between). 1: every frame. Two made
   * every other frame heavy and missed 60 Hz on the Mac (p95 16.8 -> 33.3 ms, issue 722): draw fewer things instead.
   */
  every: 1,
  /** A frame after one longer than this (ms) does not draw the mirror: the slow moment is not made longer. */
  slowFrameMs: 25,
  /** Seconds: plane smoothing, and the pass's fade in and out. */
  planeLag: 0.2,
  fadeLag: 0.35,
});

/** The city's shared road materials found in `scene` by name (a city that does not expose them). */
export function findCityMaterials(scene) {
  const found = {};
  const names = new Map(Object.entries(CITY_MATERIALS).map(([k, v]) => [v, k]));
  scene?.traverse?.((o) => {
    const m = o.material;
    if (m && !Array.isArray(m) && names.has(m.name) && !found[names.get(m.name)]) found[names.get(m.name)] = m;
  });
  return found;
}

function stub(reason) {
  return Object.freeze({ info: () => ({ state: 'off', reason }), puddleAt: () => 0, setEnabled() {}, dispose() {} });
}

const smoothTo = (from, to, dt, lag) => from + (to - from) * (1 - Math.exp(-dt / Math.max(lag, 1e-3)));

/**
 * Install the wet pavement. Options: renderer, scene, camera (required); materials ({road, roadUv,
 * freewayUv}, else found by name); heightAt(x, z) (terrain height: the fallback, plus the ribbon's
 * learned lift, where no road ribbon is indexed);
 * roads (the road graph, for the off-road fade); exclude (objects whose meshes the mirror skips);
 * keep(mesh) (meshes under `exclude` that stay, default: lamp materials); wetness() (default
 * fcWet); quality ('auto' | 'off'); mirror (false: pools only); timing (GPU timer, default true);
 * plus any key of DEFAULTS. Returns {info(), setEnabled(on), dispose()}.
 */
export function createWetPavement(options = {}) {
  const { renderer, scene, camera } = options;
  if (options.quality === 'off') return stub('quality off');
  if (!renderer?.capabilities?.isWebGL2 || typeof renderer.render !== 'function') return stub('WebGL2 renderer unavailable');
  if (!scene?.isScene || !camera?.isPerspectiveCamera) return stub('scene or perspective camera missing');
  const opt = { ...DEFAULTS, ...options };
  const given = options.materials ?? findCityMaterials(scene);
  const roadMaterials = [given.road, given.roadUv, given.freewayUv].filter((m) => m?.isMeshStandardMaterial);
  if (!roadMaterials.length) return stub('city road materials not found');
  const mirrorOn = opt.mirror !== false;
  const terrain = typeof opt.heightAt === 'function' ? opt.heightAt : null;
  const surface = roadSurface(scene, roadMaterials);
  const contactColor = new T.Color();
  let surfaceOffset = 0;
  // The drawn ribbon where there is one; elsewhere the terrain plus the ribbon's learned lift.
  const sampleHeight = (x, z) => {
    const y = surface.height(x, z), t = terrain ? terrain(x, z) : NaN;
    if (Number.isFinite(y)) {
      stats.ribbonSamples++;
      if (Number.isFinite(t) && Math.abs(y - t) < 1) surfaceOffset += (y - t - surfaceOffset) * 0.05;
      return y;
    }
    return Number.isFinite(t) ? t + surfaceOffset : NaN;
  };
  const wetness = typeof opt.wetness === 'function' ? opt.wetness : () => fcUniforms.fcWet.value;
  const clock = typeof opt.now === 'function' ? opt.now : () => performance.now();
  const offRoad = opt.roads ? roadDistance(opt.roads) : null;

  const target = new T.WebGLRenderTarget(4, 4, {
    type: T.UnsignedByteType, format: T.RGBAFormat, colorSpace: T.SRGBColorSpace, depthBuffer: true,
    stencilBuffer: false, generateMipmaps: true, minFilter: T.LinearMipmapLinearFilter, magFilter: T.LinearFilter,
    samples: Math.max(0, Math.min(opt.samples, renderer.capabilities.maxSamples ?? 0)),
  });
  // Same program parameters as the screen (sRGB output, the renderer's tone mapping), stored
  // without a second sRGB encode: the road shader decodes it.
  target.isXRRenderTarget = true;
  target.texture.internalFormat = 'RGBA8';
  target.texture.name = 'wf:wet-pavement';

  const uniforms = {
    fcWpMap: { value: target.texture },
    fcWpMatrix: { value: new T.Matrix4() },
    fcWpPlane: { value: new T.Vector4(0, 1, 0, 0) },
    fcWpFade: { value: new T.Vector4(opt.heightFade[0], opt.heightFade[1], opt.distanceFade[0], opt.distanceFade[1]) },
    fcWpState: { value: new T.Vector4(0, 0, 0, 1) },
    fcWpSize: { value: new T.Vector2(4, 4) },
    fcWpWet: { value: 0 },
  };
  const patches = roadMaterials.map((m) => installRoadPatch(m, uniforms));

  const keep = typeof opt.keep === 'function' ? opt.keep : (mesh) => /light|lamp/i.test(mesh.material?.name ?? '');
  const excluded = [];
  for (const root of opt.exclude ?? []) {
    root?.traverse?.((o) => { if ((o.isMesh || o.isLine || o.isPoints || o.isSprite) && !keep(o)) excluded.push(o); });
  }

  const mirror = new T.PerspectiveCamera(); mirror.userData.mirror = true; // (air-perf/mirror-first-draws.mjs)
  mirror.matrixAutoUpdate = true;
  const normal = new T.Vector3(0, 1, 0), dir = new T.Vector3(), anchor = new T.Vector3(), probe = new T.Vector3();
  const plane = { height: 0, grade: 0, ready: false };
  const size = new T.Vector2();
  const gl = renderer.getContext();
  const timer = opt.timing !== false ? gl.getExtension('EXT_disjoint_timer_query_webgl2') : null;
  const queries = [];
  const steps = Array.isArray(opt.steps) && opt.steps.length ? opt.steps : DEFAULTS.steps;
  const governor = createGovernor({ steps: steps.length, frameBudgetMs: opt.frameBudgetMs, budgetMs: opt.budgetMs, recover: opt.recover });
  const stats = {
    state: 'on', reason: null, frames: 0, passes: 0, skipped: 0, draws: 0, triangles: 0, cpuMs: 0, gpuMs: null,
    gpuP90: null, frameP75: null, step: 0, gate: 0, weight: 0, wet: 0, plane: null, offRoad: null, excluded: excluded.length,
    ribbonSamples: 0, reused: 0, small: 0, shining: 0,
  };
  let enabled = opt.enabled !== false, weight = 0, last = null, disposed = false, busy = false, failed = false;
  // Shadow-casting lights, refreshed now and then: a light whose shadow map the screen pass has not
  // made yet would bind three's empty shadow texture in the mirror pass (a sampler mismatch).
  let shadowLights = [], lightsAt = -Infinity;
  const shadowsReady = () => {
    if (stats.frames - lightsAt >= 30) {
      lightsAt = stats.frames; shadowLights = [];
      scene.traverseVisible((o) => { if (o.isLight && o.castShadow && o.shadow) shadowLights.push(o); });
    }
    return renderer.shadowMap.enabled !== true || shadowLights.every((l) => !l.visible || !l.castShadow || l.shadow.map);
  };

  // Distance culling for the pass: meshes the frustum test keeps (it ignores the far plane here).
  let cullable = [];
  const skip = new Set(excluded), center = new T.Vector3(), far = [];
  const shines = (o) => [o.material].flat().some((m) => m && (/light|lamp|glow|window|sign|neon/i.test(m.name ?? '') || (m.emissive && m.emissiveIntensity > 0 && (m.emissive.r + m.emissive.g + m.emissive.b > 0 || m.emissiveMap))));
  function collectCullable() {
    cullable = []; stats.shining = 0;
    scene.traverse((o) => {
      if ((o.isMesh || o.isPoints || o.isLine) && o.frustumCulled && !skip.has(o) && !roadMaterials.includes(o.material)) { o.userData.fcWpShines = shines(o); if (o.userData.fcWpShines) stats.shining++; cullable.push(o); }
    });
    stats.cullable = cullable.length;
  }
  function farAway(eye) {
    far.length = 0;
    for (const o of cullable) {
      if (!o.visible || !o.parent) continue;
      // Instanced, batched and skinned meshes carry their own sphere (three computes it for its
      // frustum test); the geometry's would cover one instance at the origin. No sphere: keep it.
      let sphere = o.boundingSphere;
      if (sphere === undefined) {
        if (o.geometry && !o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
        sphere = o.geometry?.boundingSphere;
      }
      if (!sphere) continue;
      center.copy(sphere.center).applyMatrix4(o.matrixWorld);
      const radius = sphere.radius * o.matrixWorld.getMaxScaleOnAxis(), d = center.distanceTo(eye);
      if (d - radius > steps[stats.step].far) far.push(o);
      else if (o.userData.fcWpShines) continue;
      else if (opt.smallAngle > 0 && d > radius && radius < d * opt.smallAngle) { far.push(o); stats.small++; }
      else if (opt.shineOnlyPast > 0 && d - radius > opt.shineOnlyPast) { far.push(o); stats.small++; }
    }
    return far;
  }

  function readTimers() {
    while (queries.length) {
      const q = queries[0];
      if (!gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) break;
      const disjoint = gl.getParameter(timer.GPU_DISJOINT_EXT);
      const ms = gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6;
      gl.deleteQuery(q); queries.shift();
      if (!disjoint) { stats.gpuMs = ms; governor.gpu(ms); }
    }
  }

  /** The governor's verdict: a smaller or larger image, or a rest (the road takes its unpatched path). */
  function govern(now) {
    governor.tick(now);
    const { step, reason, frameP75, gpuP90 } = governor.info();
    stats.step = step; stats.frameP75 = frameP75; stats.gpuP90 = gpuP90;
    stats.state = governor.resting ? 'off' : 'on'; stats.reason = reason;
  }

  function fitPlane(view, dt) {
    view.getWorldDirection(dir);
    dir.y = 0;
    if (dir.lengthSq() < 1e-6) dir.set(0, 0, -1);
    dir.normalize();
    anchor.copy(view.position).addScaledVector(dir, opt.anchorAhead);
    const fit = fitGrade(sampleHeight, anchor, dir);
    if (fit) {
      const jump = !plane.ready || Math.abs(fit.height - plane.height) > 1.5;
      plane.height = jump ? fit.height : smoothTo(plane.height, fit.height, dt, opt.planeLag);
      plane.grade = jump ? fit.grade : smoothTo(plane.grade, fit.grade, dt, opt.planeLag);
      plane.ready = true;
    }
    anchor.y = plane.height;
    gradeNormal(plane.grade, dir, normal);
    return -normal.dot(anchor);
  }

  const hiddenList = [], visibleList = [];
  function renderMirror(view, w) {
    const width = renderer.domElement.width, height = renderer.domElement.height;
    const scale = steps[stats.step].scale;
    size.set(Math.max(16, Math.round(width * scale)), Math.max(16, Math.round(height * scale)));
    if (target.width !== size.x || target.height !== size.y) target.setSize(size.x, size.y);
    if (!aimMirror(mirror, view, normal, w, uniforms.fcWpMatrix.value, opt.clipLift)) return false;
    const shadow = renderer.shadowMap, auto = shadow.autoUpdate, needs = shadow.needsUpdate;
    const previous = renderer.getRenderTarget();
    // (reused lists: a few thousand far meshes were copied into new arrays every frame; air-perf 2026-12-01)
    const hidden = hiddenList; hidden.length = 0;
    for (const o of excluded) hidden.push(o);
    for (const o of farAway(mirror.position)) hidden.push(o);
    const visible = visibleList; visible.length = hidden.length;
    for (let i = 0; i < hidden.length; i++) visible[i] = hidden[i].visible;
    const shown = roadMaterials.map((m) => m.visible);
    const t0 = performance.now();
    let query = null;
    try {
      shadow.autoUpdate = false; shadow.needsUpdate = false;
      hidden.forEach((o) => { o.visible = false; });
      roadMaterials.forEach((m) => { m.visible = false; });
      if (timer && queries.length < 4) { query = gl.createQuery(); gl.beginQuery(timer.TIME_ELAPSED_EXT, query); }
      renderer.setRenderTarget(target);
      renderer.render(scene, mirror);
    } finally {
      if (query) { gl.endQuery(timer.TIME_ELAPSED_EXT); queries.push(query); }
      renderer.setRenderTarget(previous);
      hidden.forEach((o, i) => { o.visible = visible[i]; });
      roadMaterials.forEach((m, i) => { m.visible = shown[i]; });
      shadow.autoUpdate = auto; shadow.needsUpdate = needs;
    }
    stats.cpuMs = performance.now() - t0;
    stats.culled = hidden.length - excluded.length;
    stats.draws = renderer.info.render.calls;
    stats.triangles = renderer.info.render.triangles;
    uniforms.fcWpSize.value.copy(size);
    uniforms.fcWpState.value.z = Math.floor(Math.log2(Math.max(size.x, size.y)));
    return true;
  }

  // (resting over a dry road says nothing about the wet one)
  const resting = () => governor.resting && uniforms.fcWpWet.value > WATER_SKIP_BELOW;
  const state0 = () => uniforms.fcWpState.value.y > 0;
  let drawnAt = -Infinity;
  function frame(view) {
    const now = clock();
    const interval = last === null ? 0 : now - last;
    const dt = last === null ? 1 / 60 : Math.min(0.25, Math.max(0, (now - last) / 1000));
    // Frame intervals while the pass runs or rests (a pause or a hidden tab is not a slow frame).
    if (last !== null && enabled && (state0() || resting()) && now - last < 250) governor.frame(now - last);
    last = now;
    stats.frames++;
    if (timer) readTimers();
    if (enabled) govern(now);
    if (stats.frames % 90 === 1) { surface.refresh(); collectCullable(); }
    surface.tick();
    const wet = Math.max(0, wetness() * opt.wetnessScale);
    stats.wet = +wet.toFixed(3);
    uniforms.fcWpWet.value = wet;
    const state = uniforms.fcWpState.value;
    state.x = enabled && !governor.resting && wet > WATER_SKIP_BELOW ? 1 : 0;
    state.w = renderer.toneMappingExposure;
    let gate = 0, w = 0;
    if (mirrorOn && state.x > 0) {
      w = fitPlane(view, dt);
      probe.setFromMatrixPosition(view.matrixWorld);
      stats.offRoad = offRoad ? offRoad(anchor.x, anchor.z) : 0;
      gate = passGate({ wet, skipBelow: WATER_SKIP_BELOW, cameraHeight: heightAbove(normal, w, probe), grade: plane.grade, offRoad: stats.offRoad });
      if (gate > 0 && !viewSeesPlane(view, normal)) gate = 0;
    }
    // Masks off (dry, disabled or over budget): nothing to mirror into, so no fade-out pass either.
    weight = state.x > 0 && (gate > 0 || weight > 0) ? smoothTo(weight, gate, dt, opt.fadeLag) : 0;
    if (weight < 0.002 && gate === 0) weight = 0;
    stats.gate = gate; stats.weight = weight;
    stats.plane = plane.ready ? { height: +plane.height.toFixed(3), grade: +plane.grade.toFixed(4), lift: +surfaceOffset.toFixed(3) } : null;
    // (between two drawn mirrors the road keeps the last one, with the plane and matrix it was drawn with)
    // (a run of slow frames still draws it one frame in four: the governor, not this, takes it away)
    const since = stats.frames - drawnAt;
    const fresh = since < Math.max(1, opt.every) || (since < 4 && interval > opt.slowFrameMs && interval < 250);
    if (weight > 0 && drawnAt > -Infinity && state.y > 0 && fresh) {
      state.y = weight;
      stats.reused++;
    } else if (weight > 0 && shadowsReady() && (stats.small = 0, renderMirror(view, w))) {
      uniforms.fcWpPlane.value.set(normal.x, normal.y, normal.z, w);
      state.y = weight;
      stats.passes++;
      drawnAt = stats.frames;
    } else {
      state.y = 0;
      stats.skipped++;
    }
  }

  const previousHook = scene.onBeforeRender;
  const hook = function (r, s, view, renderTarget) {
    previousHook.call(this, r, s, view, renderTarget);
    if (busy || disposed || view !== camera || renderTarget !== null) return;
    busy = true;
    try { frame(view); } catch (err) {
      failed = true; stats.state = 'off'; stats.reason = `pass failed: ${err instanceof Error ? err.message : String(err)}`;
      enabled = false; uniforms.fcWpState.value.set(0, 0, 0, 1);
      console.warn('[wet-pavement]', stats.reason);
    } finally { busy = false; }
  };
  scene.onBeforeRender = hook;

  return {
    /** Standing water at a wheel on a drawn asphalt ribbon, in world coordinates. */
    puddleAt(x, z, contactY) {
      const wet = uniforms.fcWpWet.value;
      if (!uniforms.fcWpState.value.x || wet <= POOL_WETNESS[0]) return 0;
      const pool = standingWater(x, z, wet);
      if (!pool || !Number.isFinite(surface.height(x, z, contactColor, contactY))) return 0;
      return pool * asphaltCoverage(contactColor.r, contactColor.g, contactColor.b);
    },
    /** Counters for overlays and tests. */
    info() {
      const broken = patches.map((p) => p.failed()).filter(Boolean);
      const compiled = patches.reduce((n, p) => n + p.compiled(), 0);
      const mips = 1 + Math.floor(Math.log2(Math.max(target.width, target.height)));
      return {
        ...stats,
        state: broken.length ? 'off' : stats.state,
        reason: broken[0] ?? stats.reason,
        enabled: enabled && !governor.resting, mirror: mirrorOn, compiledRoadPrograms: compiled,
        // What the road shader reads now: water masks on, and the local image's weight.
        shading: { masks: uniforms.fcWpState.value.x, image: +uniforms.fcWpState.value.y.toFixed(3) }, materials: roadMaterials.map((m) => m.name),
        target: { width: target.width, height: target.height, samples: target.samples, mips,
          // Colour with mips, plus multisampled colour and depth (or one depth buffer without MSAA).
          bytes: Math.round(target.width * target.height * 4 * (4 / 3 + (target.samples ? 2 * target.samples : 1))) },
        timer: Boolean(timer), roadSegments: offRoad?.segments ?? 0, surface: { ...surface.stats },
      };
    },
    /** Off: the road takes its unpatched path at once and the pass stops; on resumes it. */
    setEnabled(on) {
      enabled = Boolean(on) && !failed;
      if (!enabled) { weight = 0; uniforms.fcWpState.value.x = 0; uniforms.fcWpState.value.y = 0; }
    },
    /** Remove the hook, the shader patch and the target. */
    dispose() {
      if (disposed) return;
      disposed = true;
      uniforms.fcWpState.value.set(0, 0, 0, 1);
      if (scene.onBeforeRender === hook) scene.onBeforeRender = previousHook;
      for (const p of patches) p.restore();
      for (const q of queries) gl.deleteQuery(q);
      queries.length = 0;
      target.dispose();
    },
  };
}
