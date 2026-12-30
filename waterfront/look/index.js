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
import { lookSettings, weatherLook, airLook } from './settings.js';
import { PRESETS } from '../art/presets.js';
import { applyDay, timeFromParams, dayFromParams } from './day.js';
import { sunriseFromParams, applySunrise, lowFogFromParams, installLowFog } from './sunrise.js';
import { installAir } from './air.js';
import { trailerLightFromParams, trailerSettings, trailerSunrise, installSoftShadow } from './trailer-light.js';
import { createPost } from './post.js';
import { installLampLoop } from './lamp-loop.mjs';
import { nearGate } from './gate-fog.js';
import { createFarShadow, farCastUniform } from './far-shadow.js';
import { roofMask, veilColors } from './open-air.js';
import { bindWallSky } from '../city/wall-light.mjs';
import { filterDepthComparisons, smoothShadowEdges } from './depth-filter.js';
import { fitShadow, shadowReach } from './shadow-fit.js';
import { createCinema } from './cinema.js';
import { cinemaLights } from './cinema-lights.js';
import { LATE_LAYER, lateUniforms, routeLate } from './late.js';
import { fcUniforms } from '../../src/render/materials.ts';

let chunksPatched = false;
/** A multiplier on the haze from outside the look (1 = none): the Hawk Hill ride thins it with the rider's height, as the
 *  air over the Headlands is clearer than the street's (hawk-hill/index.js). */
let hazeScale = 1;
export function setHazeScale(k) { hazeScale = Number.isFinite(k) && k > 0 ? k : 1; }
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
    const filtered = manualShadows ? filterDepthComparisons(pcf, fade) : smoothShadowEdges(pcf).replace(anchor, fade + anchor);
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
  T.Texture.DEFAULT_ANISOTROPY = Math.max(1, Math.min(maxAniso, s.anisotropy));
  installSoftShadow(s.shadowTaps);
  if (query?.get('lampLoop') !== '0') installLampLoop(); // (?lampLoop=0: three's own text, to compare)
  patchChunks(s.mipBias, s.shadow.edge, manualShadows);
  if (renderer.shadowMap) renderer.shadowMap.type = manualShadows ? T.BasicShadowMap : T.PCFShadowMap;

  const post = createPost(renderer, () => s);
  // (?farShadow=0: the street past the shadow map stays sunny, as before)
  const farShadow = s.post && query?.get('farShadow') !== '0' ? createFarShadow(renderer) : null;
  const openSkyOn = query?.get('openSky') !== '0', veilOn = query?.get('veil') !== '0';
  // the trailer finish (level `cinema`): made only when asked for, so other levels pay nothing
  let cinema = null, lights = null;
  if (s.cinema?.on) {
    cinema = createCinema(renderer, () => s);
    renderer.setPixelRatio(Math.min(globalThis.devicePixelRatio ?? 1, s.cinema.pixelRatio ?? 2));
  }
  let scene = null, sky = null, sun = null, hemi = null, ground = null;
  let hooked = null, fogBase = null, fogWritten = null, lastFit = null, air = null;
  const size = new T.Vector2(), sunAirColor = new T.Color(), mistDrift = new T.Vector2(), shadeDrift = new T.Vector2(), gateDrift = new T.Vector2(), gateLit = new T.Color(), gateShade = new T.Color();
  let noise = null;
  const stats = { level: s.level, post: false, reach: 0, texel: 0, ms: 0, height: 0 };

  // The sky's own uniforms. A search by name reads thousands of objects: the found mesh is kept while it is in the scene, and where there
  // is none (the light sky of phones and of weak computers) nobody searches again before the scene has got or lost a part.
  let skyMesh = null, withoutSky = -1; // (withoutSky: so many parts had the scene when the search found none)
  function skyUniforms() {
    if (!skyMesh?.parent && scene?.children.length !== withoutSky) {
      skyMesh = scene?.getObjectByName('atmosphere-sky') ?? null;
      withoutSky = skyMesh ? -1 : scene?.children.length;
    }
    return skyMesh?.material.uniforms;
  }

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
    configureShadow();
  }

  let wallSky = false;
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
    // The walls' glass mirrors this sky (city/wall-light.mjs); its uniforms are shared, so once is enough.
    if (!wallSky) wallSky = bindWallSky(skyUniforms());
    if (sun) sun.intensity = w.sun;
    if (hemi) hemi.intensity = w.hemi;
    const fog = scene?.fog;
    if (fog?.isFogExp2) {
      if (fogWritten === null || fog.density !== fogWritten) fogBase = fog.density;
      fog.density = fogWritten = fogBase * w.haze * hazeScale;
    }
  }

  const inSteps = (x) => 2 ** (Math.round(Math.log2(x) * 48) / 48);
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
    // (in steps of 1.5 %: a value that drifts goes to every shader program again in every frame)
    sun.shadow.normalBias = inSteps(lastFit.texel * (1.2 + s.shadow.radius));
    sun.shadow.bias = -inSteps(lastFit.texel / range);
    stats.reach = Math.round(reach); stats.texel = +lastFit.texel.toFixed(3);
  }

  function render(theScene, camera) {
    const t0 = performance.now();
    if (theScene !== scene) { scene = theScene; findLights(); configureShadow(); }
    // (a trailer light profile's exposure, look/trailer-light.js: the Ferry Building takes; drift-takes-2)
    if (Number.isFinite(s.exposure) && renderer.toneMappingExposure !== s.exposure) renderer.toneMappingExposure = s.exposure;
    applyLight();
    const cp = camera.position;
    stats.height = ground ? cp.y - (Number(ground(cp.x, cp.z)) || 0) : cp.y;
    applyShadow(camera);
    if (!s.post) {
      stats.post = false;
      const envLow = scene.environmentIntensity;
      scene.environmentIntensity = envLow * (weatherLook(s, sky?.weather).env ?? 1);
      try { renderer.render(scene, camera); } finally { scene.environmentIntensity = envLow; }
      stats.ms = performance.now() - t0;
      return;
    }
    const cinematic = Boolean(cinema && s.cinema?.on), row = weatherLook(s, sky?.weather);
    const made = farShadow && !cinematic && row.cast > 0 && sun?.castShadow && lastFit ? farShadow.update(sky?.sunDirection) : null;
    farCastUniform.value = made ? 0 : 1;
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
    } else post.finish(camera, fogDensity, null, airOf(row, camera, made));
    Object.assign(renderer.info.render, { calls, triangles, points, lines });
    renderer.setRenderTarget(previous);
    stats.post = true;
    stats.ms = performance.now() - t0;
  }

  // What the finish adds to the air in this weather (settings.js weather rows; post.js finish).
  function airOf(w, camera, made) {
    const gate = w.gate && nearGate(camera.position) ? w.gate : null;
    if ((w.mist || w.clouds || gate) && !noise) noise = skyUniforms()?.tCloud?.value ?? null;
    if (w.mist) { const t = performance.now() / 1000 * w.mist.drift / 620; mistDrift.set(-t % 1, (t * 0.2) % 1); }
    const roofs = openSkyOn && w.openSky ? roofMask() : null;
    const tint = veilOn && w.veil ? veilColors(skyUniforms(), renderer.toneMappingExposure) : null;
    const now = performance.now() / 1000;
    if (w.clouds) shadeDrift.set(-now * w.clouds.drift / 3400 % 1, -now * w.clouds.drift * 0.3 / 3400 % 1);
    if (gate) gateDrift.set(-now * gate.drift / 2400 % 1, now * gate.drift * 0.15 / 2400 % 1);
    return {
      noise, fogColor: scene.fog?.color ?? null,
      bloom: w.bloom, sunDir: sky?.sunDirection ?? null,
      sunAir: w.sunAir ? { ...w.sunAir, color: sunAirColor.set(w.sunAir.color) } : null,
      mist: w.mist ? { ...w.mist, drift: mistDrift } : null,
      open: roofs && sky?.sunDirection ? { roofs, strength: w.openSky } : null,
      veil: tint && sky?.sunDirection ? { ...w.veil, ...tint } : null,
      cast: made ? { ...made, strength: w.cast, near: sun.shadow.matrix } : null,
      clouds: w.clouds ? { ...w.clouds, drift: shadeDrift } : null,
      gate: gate ? { ...gate, drift: gateDrift, lit: gateLit.set(gate.lit), shade: gateShade.set(gate.shade) } : null,
    };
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
    if (trailerLight && typeof next === 'string') s = trailerSettings(s, trailerLight);
    stats.level = s.level;
    T.Texture.DEFAULT_ANISOTROPY = Math.max(1, Math.min(maxAniso, s.anisotropy));
    configureShadow();
  }

  const api = {
    attach, render, setLevel,
    /** The programs of the last steps are asked for now, before the city's (post.js warm). */
    warm() { if (s.post && !s.cinema?.on) { renderer.getDrawingBufferSize(size); post.warm(size.x, size.y); } },
    get settings() { return s; },
    info: () => ({ ...stats, day, trailerLight: s.trailerLight ?? null, lowFog, cinema: cinema && s.cinema?.on ? { ...cinema.info(), lights: lights?.info() ?? null } : null, air: air?.info() ?? null, ao: s.post && s.ao.on, msaa: s.post ? s.msaa : 0, shadowMap: sun?.shadow?.mapSize.x ?? 0 }),
    /** Objects for pictures and tests: the scene, the sun and hemisphere lights, the renderer. */
    get parts() { return { scene, sun, hemi, renderer, post, cinema, farShadow }; },
    /** Cinema level: hold focus at `m` metres for a shot (0: focus on the middle of the frame). */
    setFocus(m) { cinema?.setFocus(m); },
    dispose() { post.dispose(); cinema?.dispose(); farShadow?.dispose(); farCastUniform.value = 1; },
  };
  if (typeof window !== 'undefined') window.__look = api; // for the info panel and pictures
  return api;
}
