// The shared look of every view: light balance, haze, shadow fit, texture filtering, ambient occlusion,
// antialiasing, sharpening and grade, from one settings table (waterfront/look/settings.js).
//
// Hooks in waterfront/main.js (three calls):
//   const look = createLook(renderer, { level: lookLevelFromParams(params) }); // right after the renderer, before any texture loads
//   look.attach(scene, sky, { ground });   // once the atmosphere exists (ground(x, z): terrain height)
//   look.render(scene, camera);            // in place of renderer.render(scene, camera)
// Extras: look.setLevel(id | settings), look.settings (current), look.info().
// Time of day: createLook moves the weather presets' sun to a clock time (look/day.js; ?time=HH:MM for the
// clear weather) before the atmosphere reads them, and attach adds the far water and shore finish (look/air.js).
//
// How the scene still sees "the screen": with the post passes on, the scene renders into an off-screen
// picture (look/post.js). Code that acts only on the screen render (src/render/pass-cull.ts,
// wet-pavement) checks for a null render target in scene.onBeforeRender / onAfterRender, so the look
// wraps those two hooks (outermost) and hands them null for its picture.
import * as T from 'three';
import { lookSettings, weatherLook, airLook, weatherTable } from './settings.js';
import { PRESETS } from '../art/presets.js';
import { applyDay, timeFromParams, dayFromParams } from './day.js';
import { sunriseFromParams, applySunrise, lowFogFromParams, installLowFog } from './sunrise.js';
import { installAir } from './air.js';
import { installHaze, installHazeAir } from './haze.js';
import { installSkyFill, setSkyFill } from './sky-fill.js';
import { SKY_LIGHT_NAME } from './sky-light.js';
import { trailerLightFromParams, trailerSettings, trailerSunrise, installSoftShadow } from './trailer-light.js';
import { createPost } from './post.js';
import { filterDepthComparisons } from './depth-filter.js';
import { patchCoverage } from './coverage.js';
import { fitShadow, shadowReach, installTentShadow } from './shadow-fit.js';
import { createCinema } from './cinema.js';
import { cinemaLights } from './cinema-lights.js';
import { LATE_LAYER, lateUniforms, routeLate } from './late.js';
import { fcUniforms } from '../../src/render/materials.ts';
import { useTextureLevel } from './texture-roles.mjs';

let chunksPatched = false;
/** Shader chunk changes, made once before any program compiles: a soft fade at the shadow map's
 * border (no hard line where the fitted shadow ends) and a texture LOD bias for the colour map. */
function patchChunks(mipBias, edge = 0.06, manualShadows = false) {
  if (chunksPatched) return;
  chunksPatched = true;
  const pcf = T.ShaderChunk.shadowmap_pars_fragment;
  const anchor = 'return mix( 1.0, shadow, shadowIntensity );';
  if (pcf.includes(anchor)) {
    const fade = `
      float lookEdge = min( min( shadowCoord.x, 1.0 - shadowCoord.x ), min( shadowCoord.y, 1.0 - shadowCoord.y ) );
      shadow = mix( 1.0, shadow, smoothstep( 0.0, LOOK_SHADOW_EDGE, lookEdge ) );
    `;
    const filtered = manualShadows ? filterDepthComparisons(pcf, fade) : pcf.replace(anchor, fade + anchor);
    T.ShaderChunk.shadowmap_pars_fragment = `#ifndef LOOK_SHADOW_EDGE\n#define LOOK_SHADOW_EDGE ${Math.max(0.001, Number(edge) || 0.06).toFixed(3)}\n#endif\n` + filtered;
  }
  if (mipBias) {
    T.ShaderChunk.map_fragment = T.ShaderChunk.map_fragment.replace('texture2D( map, vMapUv )', `texture2D( map, vMapUv, ${Number(mipBias).toFixed(3)} )`);
  }
}

export function createLook(renderer, { level, settings: given, manualShadows = false } = {}) {
  let s = given ? structuredClone(given) : lookSettings(level);
  const query = typeof location !== 'undefined' ? new URLSearchParams(location.search) : null;
  if (query) s.debug = query.get('lookDebug');
  // a trailer preset's own light (look/trailer-light.js; only ?trailer=california-jump so far)
  const trailerLight = trailerLightFromParams(query);
  // (a trailer profile and ?sky=sunrise bring their own sky and light: they keep the balance they were tuned with)
  if (trailerLight || sunriseFromParams(query)) s.weather = structuredClone(weatherTable('low'));
  if (trailerLight) s = trailerSettings(s, trailerLight);
  // the presets are read when the atmosphere is made, so the sun moves now (main.js makes the look first)
  // (trailer requests R5, R6: ?sky=sunrise, ?lowFog, ?day=; nothing changes without them, or ?trailer for the day)
  const dayOfYear = dayFromParams(query);
  if (sunriseFromParams(query)) {
    applySunrise(PRESETS, s.day, { time: timeFromParams(query), dayOfYear });
    if (trailerLight) trailerSunrise(PRESETS, s.day, trailerLight, { time: timeFromParams(query), dayOfYear });
  }
  const lowFog = installLowFog(lowFogFromParams(query));
  const day = applyDay(PRESETS, s.day, { time: timeFromParams(query), dayOfYear });
  const maxAniso = renderer.capabilities?.getMaxAnisotropy?.() ?? 1;
  T.Texture.DEFAULT_ANISOTROPY = useTextureLevel(s, maxAniso); // (also the level of the city's texture roles: look/texture-roles.mjs)
  installSoftShadow(s.shadowTaps);
  // (Medium and High: a smooth tent in place of three's noisy turned taps; look/shadow-fit.js)
  if (s.shadow.filter === 'tent' && !manualShadows) installTentShadow();
  patchChunks(s.mipBias, s.shadow.edge, manualShadows);
  patchCoverage(T.ShaderChunk, s.post && s.msaa > 0); // cut-out edges centred on the cut-off (look/coverage.js)
  // (the haze along the ray, its layer and its colour by direction, look/haze.js: Medium and up; Low keeps three's fog)
  const haze = s.level === 'low' ? null : installHaze();
  // (the sky counted once where the environment map is the sky light, look/sky-fill.js: Medium and up)
  const skyFill = s.level === 'low' ? null : installSkyFill();
  if (renderer.shadowMap) renderer.shadowMap.type = manualShadows ? T.BasicShadowMap : T.PCFShadowMap;

  const post = createPost(renderer, () => s);
  // the trailer finish (level `cinema`): made only when asked for, so other levels pay nothing
  let cinema = null, lights = null;
  if (s.cinema?.on) {
    cinema = createCinema(renderer, () => s);
    renderer.setPixelRatio(Math.min(globalThis.devicePixelRatio ?? 1, s.cinema.pixelRatio ?? 2));
  }
  let scene = null, sky = null, sun = null, hemi = null, ground = null;
  let hooked = null, fogBase = null, fogWritten = null, lastFit = null, air = null, hazeAir = null;
  const size = new T.Vector2();
  const stats = { level: s.level, post: false, reach: 0, texel: 0, ms: 0, height: 0, skyCut: 0 };

  function findLights() {
    if (!scene) return;
    sun = scene.getObjectByName('atmosphere-sun') ?? null;
    hemi = scene.getObjectByName('atmosphere-hemisphere') ?? null;
    if (!sun) scene.traverse((o) => { if (!sun && o.isDirectionalLight && o.castShadow) sun = o; });
    if (!hemi) scene.traverse((o) => { if (!hemi && o.isHemisphereLight) hemi = o; });
  }

  function configureShadow() {
    if (!sun?.shadow) return;
    const want = s.shadow.on ? s.shadow.mapSize : sun.shadow.mapSize.x;
    if (sun.shadow.mapSize.x !== want) {
      sun.shadow.mapSize.set(want, want);
      sun.shadow.map?.dispose(); sun.shadow.map = null;
    }
    sun.shadow.radius = s.shadow.radius;
    sun.shadow.intensity = s.shadow.intensity;
  }

  /** scene: the game scene; sky: the atmosphere (weather, sunDirection); ground(x, z): terrain height. */
  function attach(theScene, theSky, options = {}) {
    scene = theScene; sky = theSky; ground = options.ground ?? null;
    findLights();
    air = installAir(scene);
    hazeAir = installHazeAir(scene, haze, renderer);
    configureShadow();
  }

  let masked = false;
  const realGetTarget = renderer.getRenderTarget;
  const nullTarget = () => null;
  function mask() { masked = true; renderer.getRenderTarget = nullTarget; }
  function unmask() { if (masked) { masked = false; renderer.getRenderTarget = realGetTarget; } }

  // The screen-render hooks of the scene see null for the look's picture (see the header).
  function wrapHooks() {
    if (hooked && scene.onBeforeRender === hooked.before) return;
    const prevBefore = scene.onBeforeRender, prevAfter = scene.onAfterRender;
    const before = function (r, sc, cam, target, ...rest) {
      unmask();
      return prevBefore.call(this, r, sc, cam, target && target === post.picture ? null : target, ...rest);
    };
    const after = function (r, sc, cam, ...rest) {
      if (r.getRenderTarget() !== post.picture) return prevAfter.call(this, r, sc, cam, ...rest);
      const real = r.getRenderTarget;
      r.getRenderTarget = nullTarget;
      try { return prevAfter.call(this, r, sc, cam, ...rest); } finally { r.getRenderTarget = real; }
    };
    scene.onBeforeRender = before; scene.onAfterRender = after;
    hooked = { before, after };
  }

  // Light and haze: multipliers on what the atmosphere sets. It writes the light colours and the fog
  // density only while a weather blends, never the light intensities, so both can be set every frame.
  function applyLight() {
    const w = weatherLook(s, sky?.weather);
    const a = airLook(s, sky?.weather);
    air?.set(s.debug === 'notown' ? { ...a, town: 0 } : s.debug === 'town' ? { ...a, debug: 1 } : a);
    if (sun) sun.intensity = w.sun;
    if (hemi) hemi.intensity = w.hemi;
    const fog = scene?.fog;
    if (fog?.isFogExp2) {
      if (fogWritten === null || fog.density !== fogWritten) fogBase = fog.density;
      fog.density = fogWritten = fogBase * w.haze;
    }
  }

  function applyShadow(camera) {
    if (!sun?.shadow || !s.shadow.on || !renderer.shadowMap?.enabled || !sun.castShadow || !camera.isPerspectiveCamera) return;
    const dir = sky?.sunDirection;
    if (!dir || dir.y < 0.02) return;
    const p = camera.position;
    const h = stats.height;
    const reach = Math.max(30, shadowReach(s.shadow, h) * (weatherLook(s, sky?.weather).shadowReach ?? 1));
    lastFit = fitShadow(sun, camera, dir, reach, { mapSize: sun.shadow.mapSize.x });
    const range = sun.shadow.camera.far - sun.shadow.camera.near;
    // the filter reaches `radius` texels across a sloped receiver: push along the normal that far
    sun.shadow.normalBias = lastFit.texel * (1.2 + s.shadow.radius);
    sun.shadow.bias = -lastFit.texel / range;
    stats.reach = Math.round(reach); stats.texel = +lastFit.texel.toFixed(3);
  }

  function render(theScene, camera) {
    const t0 = performance.now();
    if (theScene !== scene) { scene = theScene; findLights(); configureShadow(); }
    // (a trailer light profile's exposure, look/trailer-light.js: the Ferry Building takes; drift-takes-2)
    if (Number.isFinite(s.exposure) && renderer.toneMappingExposure !== s.exposure) renderer.toneMappingExposure = s.exposure;
    applyLight();
    hazeAir?.frame(camera, sky?.weather);
    const cp = camera.position;
    stats.height = ground ? cp.y - (Number(ground(cp.x, cp.z)) || 0) : cp.y;
    applyShadow(camera);
    const wl = weatherLook(s, sky?.weather);
    setSkyFill(skyFill, scene.environment?.name === SKY_LIGHT_NAME ? wl.skyCut : 0, scene.environmentIntensity * (wl.env ?? 1));
    stats.skyCut = skyFill ? +skyFill.value[0].toFixed(3) : 0;
    if (!s.post) {
      stats.post = false;
      const envLow = scene.environmentIntensity;
      scene.environmentIntensity = envLow * (weatherLook(s, sky?.weather).env ?? 1);
      try { renderer.render(scene, camera); } finally { scene.environmentIntensity = envLow; }
      stats.ms = performance.now() - t0;
      return;
    }
    renderer.getDrawingBufferSize(size);
    post.resize(size.x, size.y);
    wrapHooks();
    const previous = renderer.getRenderTarget();
    const envBefore = scene.environmentIntensity;
    scene.environmentIntensity = envBefore * (weatherLook(s, sky?.weather).env ?? 1);
    // (the cinema level: the late meshes (tyre smoke) leave the main picture; look/late.js)
    const lateCount = routeLate(Boolean(cinema && s.cinema?.on));
    renderer.setRenderTarget(post.picture);
    // A wrapper of renderer.render that looks for the screen render (the postcard hold) sees null;
    // the scene's first hook puts the real answer back before anything else runs.
    mask();
    try { renderer.render(scene, camera); } finally { unmask(); }
    // keep the scene's own counts in renderer.info (the HUD, the postcard settle check)
    scene.environmentIntensity = envBefore;
    const { calls, triangles, points, lines } = renderer.info.render;
    const fogDensity = scene.fog?.isFogExp2 ? scene.fog.density : 0;
    // (the occlusion leaves the sun's share of a sunlit face alone: look/post.js)
    post.setLight(sun, hemi, scene.environment ? envBefore * (weatherLook(s, sky?.weather).env ?? 1) : 0);
    if (cinema && s.cinema?.on) {
      if (!lights) lights = cinemaLights(scene, s.cinema.lights);
      lights.tick();
      cinema.resize(size.x, size.y);
      // (the late layer, look/late.js: the smoke over the depth passes, not under them)
      const late = lateCount ? drawLate(camera) : null;
      post.finish(camera, fogDensity, cinema.graded);
      cinema.finish(camera, post.picture.depthTexture, {
        late,
        night: fcUniforms.fcNight.value, weather: sky?.weather, fog: fogDensity,
        sunDir: sky?.sunDirection ?? null, sunColor: sun?.color ?? null, height: stats.height,
      });
    } else post.finish(camera, fogDensity);
    Object.assign(renderer.info.render, { calls, triangles, points, lines });
    renderer.setRenderTarget(previous);
    stats.post = true;
    stats.ms = performance.now() - t0;
  }

  // The late picture (look/late.js): the late meshes alone, over a clear picture, the same tone mapping and colour
  // space as the main picture (premultiplied: rgb is colour x coverage, a the coverage), softly depth tested in their
  // own shaders against the main picture's depth. Only the lights (made visible to the late layer) and the fog light them.
  let lateRt = null, lateLights = 0;
  const clearKeep = new T.Color();
  function drawLate(camera) {
    const [w, h] = [size.x, size.y];
    if (!lateRt || lateRt.width !== w || lateRt.height !== h) {
      lateRt?.dispose();
      lateRt = new T.WebGLRenderTarget(w, h, { type: T.UnsignedByteType, depthBuffer: true, stencilBuffer: false });
      lateRt.isXRRenderTarget = true;
      lateRt.texture.colorSpace = T.SRGBColorSpace;
      lateRt.texture.internalFormat = 'RGBA8';
      lateRt.texture.generateMipmaps = false;
      lateRt.texture.minFilter = lateRt.texture.magFilter = T.LinearFilter;
    }
    // (every light also on the late layer, looked for again now and then: lights come and go with the weather)
    if (lateLights-- <= 0) { scene.traverse((o) => { if (o.isLight) o.layers.enable(LATE_LAYER); }); lateLights = 120; }
    const U = lateUniforms;
    U.fcLateOn.value = 1; U.fcLateDepth.value = post.picture.depthTexture;
    U.fcLateClip.value.set(camera.near, camera.far); U.fcLateRes.value.set(w, h);
    const mask0 = camera.layers.mask, bg = scene.background, auto = renderer.shadowMap.autoUpdate, alpha0 = renderer.getClearAlpha();
    renderer.getClearColor(clearKeep);
    camera.layers.set(LATE_LAYER); scene.background = null; renderer.shadowMap.autoUpdate = false;
    renderer.setClearColor(0x000000, 0);
    renderer.setRenderTarget(lateRt);
    try { renderer.clear(true, true, false); renderer.render(scene, camera); }
    finally {
      camera.layers.mask = mask0; scene.background = bg; renderer.shadowMap.autoUpdate = auto;
      renderer.setClearColor(clearKeep, alpha0); U.fcLateOn.value = 0;
    }
    return lateRt.texture;
  }

  function setLevel(next) {
    s = typeof next === 'string' ? lookSettings(next) : structuredClone(next);
    if (typeof next === 'string' && (trailerLight || sunriseFromParams(query))) s.weather = structuredClone(weatherTable('low'));
    if (trailerLight && typeof next === 'string') s = trailerSettings(s, trailerLight);
    stats.level = s.level;
    T.Texture.DEFAULT_ANISOTROPY = useTextureLevel(s, maxAniso);
    configureShadow();
  }

  const api = {
    attach, render, setLevel,
    get settings() { return s; },
    info: () => ({ ...stats, day, trailerLight: s.trailerLight ?? null, lowFog, cinema: cinema && s.cinema?.on ? { ...cinema.info(), lights: lights?.info() ?? null } : null, air: air?.info() ?? null, haze: hazeAir?.info() ?? null, ao: s.post && s.ao.on, msaa: s.post ? s.msaa : 0, shadowMap: sun?.shadow?.mapSize.x ?? 0 }),
    /** Objects for pictures and tests: the scene, the sun and hemisphere lights, the renderer. */
    get parts() { return { scene, sun, hemi, renderer, post, cinema }; },
    /** Cinema level: hold focus at `m` metres for a shot (0: focus on the middle of the frame). */
    setFocus(m) { cinema?.setFocus(m); },
    dispose() { post.dispose(); cinema?.dispose(); },
  };
  if (typeof window !== 'undefined') window.__look = api; // for the info panel and pictures
  return api;
}
