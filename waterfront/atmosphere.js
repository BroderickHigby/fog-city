// Waterfront atmosphere: sky, clouds, sun and fill light, scene fog, environment map, the Bay's
// water and the land beyond San Francisco, as one module with time-of-day and weather presets.
//
//   const atmosphere = createAtmosphere(scene, renderer);
//   atmosphere.setWeather('night');             // choose an id exported by WEATHER_IDS
//   atmosphere.update(dt, camera, seconds);     // once per frame, before renderer.render
//   atmosphere.waterY;                          // 0: the water plane, metres
// Extras (optional): setWeather(id, { instant: true }), atmosphere.weather (current id),
// atmosphere.sunDirection (unit Vector3 toward the sun), atmosphere.dispose().
// createAtmosphere(scene, renderer, { landforms: false, environment: false }) drops the far land
// or the environment map (e.g. when the route streams its own far terrain).
//
// The opening screen and driving HUD select these presets. A waterfront URL can share
// one directly (for example ?view=marina&weather=blue-hour). Tests without a GPU:
// node --test waterfront/art/atmosphere.spec-node.mjs
//
// Renderer it is tuned for (set these in the route's main, this module does not change them):
//   renderer.toneMapping = THREE.ACESFilmicToneMapping;
//   renderer.toneMappingExposure = 1.0;         // one exposure across presets
//   renderer.outputColorSpace = THREE.SRGBColorSpace;   // three's default
//   camera.far = 14000 (the water disc and the far hills fit whatever far plane the camera has)
//
// What it owns: scene.fog (FogExp2), scene.background (the fog colour, under the sky),
// scene.environment and scene.environmentIntensity (unless { environment: false }, which leaves
// both to the route), one DirectionalLight (the sun) and one HemisphereLight. Remove any other sky, fog, sun, hemisphere light or water plane from the route.
// Its own meshes draw after the city's opaque objects (renderOrder 1000-1002) so the GPU skips
// every covered pixel; three draw calls in total.
//
// Visual assumptions:
// - Coordinates are the project's: metres, origin at the Ferry Building clock tower, +x east,
//   -z north, y up, water at y = 0. Terrain above sea level hides the water; openings show it.
// - Dusk is a late-spring evening: sun 2.4 degrees up at compass 296 degrees, over the Marin
//   Headlands just right of the Golden Gate, so the view north-west from the waterfront holds the
//   peach horizon and the long warm glint on the water. Fog keeps the road readable at 100 m and
//   hides buildings by about 250 m. Clear is a breezy afternoon with the sun in the south-west.
// - three.js mixes fog after tone mapping, in display space. The sky does the same with the same
//   colour, so fogged buildings meet the horizon with no seam. One fog colour serves the whole
//   frame: each frame it is the horizon colour averaged across the camera's view, which is why
//   it warms when you look toward the sunset and cools when you look away.
// - Preset colours are written as the colour they should show on screen and converted through
//   the inverse of three's ACES curve (art/tonemap.js) at exposure 1.0. A different exposure or
//   tone mapping still works but shifts every colour together.
import * as T from 'three';
import { PRESETS, WEATHER_IDS, DEFAULT_WEATHER } from './art/presets.js';
import { displayHexToScene, hexToLinear, acesFilmic, linearToSrgb } from './art/tonemap.js';
import { cloudNoiseTexture, waterSlopeTexture } from './art/noise.js';
import { createSkyUniforms, createSkyMaterial, createSkyMesh, horizonRadiance } from './art/sky.js';
import { stripTexture } from './cloud-strip/shader.js';
import { createHarborReflection } from './art/harbor-reflection.js';
import { createWater, createLagoonMaterial } from './art/water.js';
import { landformsSteps } from './art/landforms.js';
import { runSteps } from './air-perf/steps.mjs';

export { WEATHER_IDS };

const RAD = Math.PI / 180;
const BLEND_SECONDS = 2.5;

function sunDirection(azimuthDeg, elevationDeg) {
  const a = azimuthDeg * RAD, e = elevationDeg * RAD;
  return [Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e)];
}

const scale = (v, k) => v.map((x) => x * k);
const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/** A preset in uniform-ready linear numbers. */
export function resolvePreset(p) {
  const { sun, sky, clouds, water, land } = p;
  return {
    sunDir: sunDirection(sun.azimuth, sun.elevation),
    sunTint: hexToLinear(sky.glow.tint),
    sunLight: scale(hexToLinear(sun.color), sun.intensity),
    hemiSky: scale(hexToLinear(p.hemi.sky), p.hemi.intensity),
    hemiGround: scale(hexToLinear(p.hemi.ground), p.hemi.intensity),
    envIntensity: p.envIntensity,
    zenith: displayHexToScene(sky.zenith),
    mid: displayHexToScene(sky.mid),
    horizon: displayHexToScene(sky.horizon),
    horizonSun: displayHexToScene(sky.horizonSun),
    haze: displayHexToScene(sky.haze),
    hazeSun: displayHexToScene(sky.hazeSun),
    warmPow: sky.warmPow,
    hazeStop: Math.sin(sky.stops[0] * RAD), midStop: Math.sin(sky.stops[1] * RAD),
    glowWide: sky.glow.wide, glowMid: sky.glow.mid, glowTight: sky.glow.tight,
    sunDisc: sun.disc, sunRadius: sun.radius * RAD,
    stars: sky.stars ?? 0,
    bandLo: Math.sin(sky.band[0] * RAD), bandHi: Math.sin(sky.band[1] * RAD),
    envGround: displayHexToScene(sky.ground),
    low: [clouds.low.cover, clouds.low.altitude, clouds.low.softness, clouds.low.opacity],
    lowLit: displayHexToScene(clouds.low.lit), lowShade: displayHexToScene(clouds.low.shade),
    high: [clouds.high.cover, clouds.high.altitude, clouds.high.softness, clouds.high.opacity],
    highLit: displayHexToScene(clouds.high.lit), highShade: displayHexToScene(clouds.high.shade),
    strip: clouds.strip ?? 1, stripNear: clouds.near ?? 1,
    bankAmount: clouds.bank.amount, bankHeight: Math.sin(clouds.bank.height * RAD),
    bankAz: wrapAngle(clouds.bank.azimuth * RAD), bankHalfWidth: (clouds.bank.width / 2) * RAD,
    bankColor: displayHexToScene(clouds.bank.color), bankRim: clouds.bank.rim,
    windLow: clouds.wind.low.slice(), windHigh: clouds.wind.high.slice(), bankDrift: clouds.wind.bank,
    fogDensity: p.fog.density,
    waterDeep: displayHexToScene(water.deep),
    water: [water.waves, water.roughNear, water.roughFar, water.spec], waterHaze: water.haze,
    land: [land.visibility, land.hazeHeight, land.lowBoost, land.fogScale],
  };
}

function lerpState(a, b, t) {
  const out = {};
  for (const k of Object.keys(b)) {
    const x = a[k], y = b[k];
    if (Array.isArray(y)) out[k] = y.map((v, i) => x[i] + (v - x[i]) * t);
    else if (k === 'fogDensity') out[k] = Math.exp(Math.log(x) + (Math.log(y) - Math.log(x)) * t);
    else if (k === 'bankAz') out[k] = x + wrapAngle(y - x) * t;
    else out[k] = x + (y - x) * t;
  }
  const d = out.sunDir, l = Math.hypot(d[0], d[1], d[2]) || 1;
  out.sunDir = d.map((v) => v / l);
  return out;
}

const mod = (x, m) => ((x % m) + m) % m;

export function createAtmosphere(...given) { return runSteps(atmosphereSteps(...given)); }
/** The same in steps (air-perf/steps.mjs): the far land takes a tenth of a second. */
export function* atmosphereSteps(scene, renderer, options = {}) {
  const { landforms: withLand = true, environment: withEnv = true } = options;
  const caps = renderer.capabilities;
  const anisotropy = Math.min(8, caps.getMaxAnisotropy?.() ?? 1);
  const reversedDepth = caps.reversedDepthBuffer === true;

  const cloudTex = cloudNoiseTexture(anisotropy);
  yield;
  const slopeTex = waterSlopeTexture(anisotropy);
  yield;
  const stripTex = stripTexture();
  const U = createSkyUniforms(cloudTex, stripTex);

  const sky = createSkyMesh(createSkyMaterial(U, { reversedDepth }));
  const water = createWater(U, slopeTex);
  yield;
  const land = withLand ? yield* landformsSteps(U, options.surveyedIsland) : null;
  const group = new T.Group();
  group.name = 'atmosphere';
  group.add(sky, water.mesh);
  if (land) group.add(land.mesh);

  const sun = new T.DirectionalLight(0xffffff, 1);
  sun.name = 'atmosphere-sun';
  if (options.shadows) {
    sun.castShadow = true;
    sun.shadow.mapSize.set(1536,1536);
    Object.assign(sun.shadow.camera,{left:-52,right:52,top:52,bottom:-52,near:540,far:945});
    sun.shadow.camera.updateProjectionMatrix();
    sun.shadow.bias = -.00017;
    sun.shadow.normalBias = .035;
    sun.shadow.intensity = .7;
  }
  const hemi = new T.HemisphereLight(0xffffff, 0x000000, 1);
  hemi.name = 'atmosphere-hemisphere';
  group.add(sun, sun.target, hemi);
  scene.add(group);

  const fog = new T.FogExp2(0x808890, 0.0002);
  scene.fog = fog;
  scene.background = fog.color;

  // Environment maps: one per weather, made on first use from the same sky (no sun disc, a dark
  // city-and-water ground below the horizon), so car paint and glass reflect this sky.
  const pmrem = withEnv ? new T.PMREMGenerator(renderer) : null;
  const envScene = new T.Scene();
  const envSky = createSkyMesh(createSkyMaterial(U, { env: true, reversedDepth }));
  envScene.add(envSky);
  const envTargets = new Map();

  const resolved = Object.fromEntries(WEATHER_IDS.map((id) => [id, resolvePreset(PRESETS[id])]));
  let current = resolved[DEFAULT_WEATHER], from = current, to = current, progress = 1;
  const everyFrame = options.everyFrameReflections ?? (() => false);
  const harborReflection = createHarborReflection(scene,renderer,water.uniforms,[sun,hemi],{ everyFrame });
  const lagoonMaterial=createLagoonMaterial(water.mesh.material);
  const lagoonReflection=createHarborReflection(scene,renderer,lagoonMaterial.uniforms,[sun,hemi],{
    bounds:new T.Box3(new T.Vector3(-4839,1,-960),new T.Vector3(-4699,2,-715)), layer:24, everyFrame
  });
  let weatherId = DEFAULT_WEATHER, waterY = 0, lastSeconds = null, envId = null;
  let stripIn = stripTex.userData.ready ? 1 : 0; // the baked clouds fade in once their picture is on the GPU
  const phase = { lowA: [0, 0], lowB: [0, 0], high: 0, bank: 0, strip: 0, w1: [0, 0], w2: [0, 0], w3: [0, 0] };
  const sunDirection = new T.Vector3();
  const tmp = new T.Vector3();

  function apply(s) {
    U.uSunDir.value.fromArray(s.sunDir);
    U.uSunTint.value.fromArray(s.sunTint);
    U.uZenith.value.fromArray(s.zenith);
    U.uMid.value.fromArray(s.mid);
    U.uHorizon.value.fromArray(s.horizon);
    U.uHorizonSun.value.fromArray(s.horizonSun);
    U.uHaze.value.fromArray(s.haze);
    U.uHazeSun.value.fromArray(s.hazeSun);
    U.uSkyShape.value.set(s.warmPow, s.hazeStop, s.midStop, s.stars);
    U.uGlow.value.set(s.glowWide, s.glowMid, s.glowTight, s.sunDisc);
    U.uSunCos.value.set(Math.cos(s.sunRadius), Math.cos(s.sunRadius * 0.7));
    U.uBand.value.set(s.bandLo, s.bandHi);
    U.uLow.value.fromArray(s.low);
    U.uLowLit.value.fromArray(s.lowLit);
    U.uLowShade.value.fromArray(s.lowShade);
    U.uStrip.value.x = s.strip * stripIn;
    U.uStripNear.value = s.stripNear;
    U.uHigh.value.fromArray(s.high);
    U.uHighLit.value.fromArray(s.highLit);
    U.uHighShade.value.fromArray(s.highShade);
    const hw = Math.hypot(s.windHigh[0], s.windHigh[1]) || 1;
    U.uHighDir.value.set(s.windHigh[0] / hw, s.windHigh[1] / hw);
    U.uBank.value.set(s.bankAmount, s.bankHeight, s.bankAz, s.bankHalfWidth);
    U.uBankColor.value.set(s.bankColor[0], s.bankColor[1], s.bankColor[2], s.bankRim);
    U.uEnvGround.value.fromArray(s.envGround);
    U.uSunLight.value.fromArray(s.sunLight);
    U.uHemiSky.value.fromArray(s.hemiSky);
    U.uHemiGround.value.fromArray(s.hemiGround);
    water.uniforms.uWaterDeep.value.fromArray(s.waterDeep);
    water.uniforms.uWater.value.fromArray(s.water);
    lagoonMaterial.uniforms.uWaterDeep.value.set(0x486b5c).multiplyScalar(Math.min(1, .1 + .58*s.hemiSky[1] + .15*s.sunLight[1]));
    lagoonMaterial.uniforms.uWater.value.x=.27+.23*s.water[0];
    water.uniforms.uWater2.value.x = s.waterHaze;
    if (land) land.uniforms.uLandAir.value.fromArray(s.land);
    sun.color.setRGB(s.sunLight[0], s.sunLight[1], s.sunLight[2], T.LinearSRGBColorSpace);
    hemi.color.setRGB(s.hemiSky[0], s.hemiSky[1], s.hemiSky[2], T.LinearSRGBColorSpace);
    hemi.groundColor.setRGB(s.hemiGround[0], s.hemiGround[1], s.hemiGround[2], T.LinearSRGBColorSpace);
    fog.density = s.fogDensity;
    // with { environment: false } the route owns scene.environment and its intensity
    if (pmrem) scene.environmentIntensity = s.envIntensity;
    sunDirection.fromArray(s.sunDir);
  }

  function environmentFor(id) {
    if (!pmrem) return null;
    if (!envTargets.has(id)) {
      apply(resolved[id]);
      envTargets.set(id, pmrem.fromScene(envScene, 0, 0.1, 10, { size: 128 }));
      apply(current);
    }
    return envTargets.get(id).texture;
  }

  function setEnvironment(id) {
    if (!pmrem || envId === id) return;
    scene.environment = environmentFor(id);
    envId = id;
  }

  let fogShown = null;
  // The scene fog colour: the display colour of the horizon across the camera's view.
  function updateFogColour(camera) {
    camera.getWorldDirection(tmp);
    const az = Math.atan2(tmp.x, -tmp.z);
    const aspect = camera.aspect ?? 1, vfov = (camera.fov ?? 60) * RAD;
    const hfov = 2 * Math.atan(Math.tan(vfov / 2) * aspect);
    const exposure = renderer.toneMappingExposure ?? 1;
    const aces = renderer.toneMapping !== T.NoToneMapping;
    let r = 0, g = 0, b = 0, wsum = 0;
    for (let i = -3; i <= 3; i++) {
      const t = i / 3, w = 1 - 0.55 * Math.abs(t);
      const lin = horizonRadiance(current, az + t * hfov * 0.5);
      const disp = aces ? acesFilmic(lin, exposure) : lin.map((x) => Math.min(1, x));
      r += linearToSrgb(disp[0]) * w; g += linearToSrgb(disp[1]) * w; b += linearToSrgb(disp[2]) * w; wsum += w;
    }
    r /= wsum; g /= wsum; b /= wsum;
    // (a change of under a quarter of one color level is not sent: the fog color goes to every shader program)
    const was = fogShown;
    if (was && Math.max(Math.abs(r - was[0]), Math.abs(g - was[1]), Math.abs(b - was[2])) < 0.001 && fog.color.r === was[3]) return;
    fog.color.setRGB(r, g, b, T.SRGBColorSpace);
    fogShown = [r, g, b, fog.color.r];
  }

  function advance(s, ds) {
    // (behind the loading picture they are there at once: the sky does not change before the player's eyes)
    if (stripIn < 1 && stripTex.userData.ready) stripIn = globalThis.__fcAirPhase?.settling ? 1 : Math.min(1, stripIn + ds / 1.5);
    U.uStrip.value.x = s.strip * stripIn;
    const vl = s.windLow;
    phase.lowA = [mod(phase.lowA[0] - vl[0] * ds, 32000), mod(phase.lowA[1] - vl[1] * ds, 32000)];
    // the detail layer runs a little faster and across, so the banks change shape as they drift
    phase.lowB = [mod(phase.lowB[0] - (vl[0] * 1.3 - vl[1] * 0.25) * ds, 6400), mod(phase.lowB[1] - (vl[1] * 1.3 + vl[0] * 0.25) * ds, 6400)];
    phase.high = mod(phase.high - (Math.hypot(s.windHigh[0], s.windHigh[1]) / 52000) * ds, 1);
    phase.bank = mod(phase.bank + s.bankDrift * ds, 1);
    phase.strip = mod(phase.strip - s.bankDrift * 0.35 * ds, 1);
    U.uStrip.value.y = phase.strip;
    U.uWindLow.value.set(phase.lowA[0], phase.lowA[1], phase.lowB[0], phase.lowB[1]);
    U.uWindHigh.value.set(phase.high, 0, phase.bank, 0);
    // water: swell along the wind, chop and ripples on rotated frames (match ROT_A / ROT_B in GLSL)
    const wl = Math.hypot(vl[0], vl[1]) || 1, ux = vl[0] / wl, uz = vl[1] / wl;
    const k = Math.min(1.4, 0.35 + wl * 0.12);
    const step = (p, vx, vz, tile) => [mod(p[0] - (vx * ds) / tile, 1), mod(p[1] - (vz * ds) / tile, 1)];
    phase.w1 = step(phase.w1, ux * 0.9 * k, uz * 0.9 * k, 63);
    const ax = 0.8 * ux + 0.6 * uz, az = -0.6 * ux + 0.8 * uz;
    phase.w2 = step(phase.w2, ax * 0.55 * k, az * 0.55 * k, 17);
    const bx = 0.28 * ux - 0.96 * uz, bz = 0.96 * ux + 0.28 * uz;
    phase.w3 = step(phase.w3, bx * 0.32 * k, bz * 0.32 * k, 4.6);
    water.uniforms.uWaterOff.value.set(phase.w1[0], phase.w1[1], phase.w2[0], phase.w2[1]);
    water.uniforms.uWaterOff2.value.set(phase.w3[0], phase.w3[1], 0, 0);
  }

  function setWeather(id, { instant = false } = {}) {
    if (!Object.hasOwn(PRESETS, id)) {
      console.warn(`atmosphere: unknown weather "${id}"; use one of ${WEATHER_IDS.join(', ')}`);
      return false;
    }
    environmentFor(id);
    weatherId = id;
    from = current;
    to = resolved[id];
    progress = instant ? 1 : 0;
    if (instant) { current = to; apply(current); setEnvironment(id); }
    return true;
  }

  function update(dt, camera, seconds) {
    if (progress < 1) {
      progress = Math.min(1, progress + Math.max(0, dt || 0) / BLEND_SECONDS);
      const t = progress * progress * (3 - 2 * progress);
      current = lerpState(from, to, t);
      apply(current);
      if (t >= 0.5) setEnvironment(weatherId);
    }
    const now = Number.isFinite(seconds) ? seconds : (lastSeconds ?? 0) + (dt || 0);
    const ds = lastSeconds === null ? 0 : Math.min(0.25, Math.max(0, now - lastSeconds));
    lastSeconds = now;
    advance(current, ds);
    if (!camera) return;

    const far = camera.far || 14000;
    const radius = Math.min(far * 0.985, 30000);
    water.mesh.position.set(camera.position.x, waterY, camera.position.z);
    water.mesh.scale.set(radius, 1, radius);
    water.uniforms.uWater2.value.y = radius;
    if (land) {
      const maxR = far * 0.955;
      land.uniforms.uLandFit.value.x = maxR * 0.63;
      land.uniforms.uLandFit.value.y = maxR;
    }
    sun.position.copy(camera.position).addScaledVector(sunDirection, 800);
    sun.target.position.copy(camera.position);
    updateFogColour(camera);
    harborReflection.update(camera,now,waterY);
    lagoonReflection.update(camera,now,1.65);
  }

  function dispose() {
    scene.remove(group);
    for (const m of [sky, water.mesh, envSky, land?.mesh]) { if (!m) continue; m.geometry.dispose(); m.material.dispose(); }
    harborReflection.dispose();
    lagoonReflection.dispose(); lagoonMaterial.dispose();
    cloudTex.dispose(); stripTex.dispose(); slopeTex.dispose();
    for (const rt of envTargets.values()) rt.dispose();
    pmrem?.dispose();
    if (scene.fog === fog) scene.fog = null;
    if (scene.background === fog.color) scene.background = null;
    if (envId) scene.environment = null;
  }

  apply(current);
  setEnvironment(DEFAULT_WEATHER);

  return {
    setWeather,
    update,
    harborReflection, lagoonMaterial, lagoonReflection,
    get waterY() { return waterY; },
    set waterY(y) { waterY = Number(y) || 0; },
    get weather() { return weatherId; },
    /** Unit vector toward the sun, world space (read only). */
    sunDirection,
    dispose,
  };
}
