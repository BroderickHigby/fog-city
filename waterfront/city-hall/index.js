// San Francisco City Hall. The building, the Civic Center Plaza groves, the lamps and the flags are
// one landmark model (content/landmarks.json "city-hall", drawn by assets/blender/models/city_hall.py).
// This layer adds, once the landmark is in the scene:
//  - the far tier (public/models/city-hall_far.glb, under 3,000 triangles) past 900 m;
//  - the night lighting colour: the stone, dome and gilding are light_tower_flood materials (the
//    city's NightLights scales their strength with the night); this layer sets their colour from
//    the scheme for today's date (warm white most nights, colours on some days, lighting.mjs).
//    globalThis.__cityHallLight = '<scheme>' overrides it (tests and pictures);
//  - the night pools: each flood material's emissive is multiplied by the model's baked shade (the
//    vertex colour: dark loggias, soffits and the gap behind the drum colonnade stay dark at night;
//    its alpha holds the floodlight falloff up each order for the stone without a night map),
//    and on the walls the night map's alpha marks every other column bay, lit in altColor() (red and
//    green bays in December);
//  - Civic Center Plaza life (plaza.js): the pollarded plane groves and people walking.
// One call from main.js each frame: cityHall(scene, eye). It looks for the landmark at most every
// 0.5 s until it has loaded, then only measures a distance.
import { findLandmark } from '../city/find-landmark.mjs';
import { CITY_ASSET_ROOT } from '../asset-root.mjs';
import { createTileLoader } from '../../src/render/gltf-loader.ts';
import { fcUniforms } from '../../src/render/materials.ts';
import { LIGHT_NIGHT_INTENSITY } from '../../src/render/lights.ts';
import { LANDMARK_NAME, altColor, roleColor, schemeFor, useFarTier } from './lighting.mjs';
import { createPlaza } from './plaza.js';

let state = null;

function floodMaterials(root, roles) {
  const out = [];
  const seen = new Set();
  root.traverse((o) => {
    if (!o.isMesh) return;
    for (const m of [o.material].flat()) {
      if (!m || seen.has(m) || !m.emissive) continue;
      const base = (m.name ?? '').replace(/\.\d+$/, '');
      const role = roles?.[m.name] ?? (base === 'light_tower_flood' ? 'wall' : null);
      if (!role) continue;
      seen.add(m);
      out.push({ material: m, role, alt: patchPools(m, role === 'wall' || role === 'base') });
    }
  });
  return out;
}

/**
 * Shader patch of one flood material: emissive x vertex colour, and (walls) the marked bays in the
 * alternate colour. Returns the alternate-colour uniform (null when the material has none). The game's
 * own onBeforeCompile (the shared fog uniforms) runs first.
 */
function patchPools(m, bays) {
  if (m.userData.cityHallPools) return m.userData.cityHallPools.alt;
  const alt = bays ? { value: m.emissive.clone() } : null;
  m.userData.cityHallPools = { alt };
  const before = m.onBeforeCompile;
  const key = m.customProgramCacheKey;
  m.onBeforeCompile = function (shader, renderer) {
    before.call(this, shader, renderer);
    let mix = '';
    if (alt) {
      shader.uniforms.chAlt = alt;
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 chAlt;');
      mix = 'totalEmissiveRadiance = mix( totalEmissiveRadiance, chAlt, chE.a );';
    }
    shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', `#ifdef USE_EMISSIVEMAP
  vec4 chE = texture2D( emissiveMap, vEmissiveMapUv );
  ${mix}
  totalEmissiveRadiance *= chE.rgb;
#endif
#if defined( USE_COLOR_ALPHA )
  totalEmissiveRadiance *= vColor.rgb * vColor.a;
#elif defined( USE_COLOR )
  totalEmissiveRadiance *= vColor.rgb;
#endif`);
  };
  m.customProgramCacheKey = function () { return key.call(this) + (alt ? '|city-hall-pools:bays:v2' : '|city-hall-pools:v2'); };
  m.needsUpdate = true;
  return alt;
}

function currentScheme() {
  const forced = globalThis.__cityHallLight;
  if (typeof forced === 'string' && forced) return forced;
  const d = new Date();
  return schemeFor(d.getMonth() + 1, d.getDate());
}

function paint(list, scheme) {
  for (const e of list) {
    const [r, g, b] = roleColor(scheme, e.role);
    e.material.emissive.setRGB(r, g, b);
    e.altRGB = altColor(scheme, e.role);
  }
}

/** The alternate-bay colour follows the material's emissiveIntensity (the city's night level). */
function syncAlt(list) {
  for (const e of list) {
    if (!e.alt || !e.altRGB) continue;
    const k = e.material.emissiveIntensity;
    e.alt.value.setRGB(e.altRGB[0] * k, e.altRGB[1] * k, e.altRGB[2] * k);
  }
}

function loadFar(s) {
  s.farLoading = true;
  createTileLoader().loadAsync(CITY_ASSET_ROOT + (s.farUrl ?? 'models/city-hall_far.glb')).then((gltf) => {
    const far = gltf.scene;
    far.name = LANDMARK_NAME + ' far';
    far.position.copy(s.root.position);
    far.quaternion.copy(s.root.quaternion);
    far.scale.copy(s.root.scale);
    far.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    const extras = far.children.find((c) => c.userData?.flood)?.userData ?? far.userData ?? {};
    s.farFlood = floodMaterials(far, extras.flood);
    paint(s.farFlood, s.scheme);
    s.night = -1;
    (s.root.parent ?? s.scene).add(far);
    s.far = far;
  }).catch((err) => console.warn('[city-hall] far tier', err));
}

/** State for tests and pictures (the page exposes it as globalThis.__cityHall). */
export function cityHallInfo(detail = false) {
  const s = state;
  if (!s) return { found: false };
  if (detail) return { materials: s.flood.map(({ material: m, role, alt }) => ({ name: m.name, role, emissive: m.emissive.toArray().map((v) => +v.toFixed(3)),
    intensity: +m.emissiveIntensity.toFixed(3), map: Boolean(m.emissiveMap), vertexColors: m.vertexColors, alt: alt ? alt.value.toArray().map((v) => +v.toFixed(3)) : null })) };
  return { found: Boolean(s.root), far: Boolean(s.far), useFar: s.useFar, scheme: s.scheme, flood: s.flood.length,
    bays: s.flood.filter((e) => e.alt).length, modelVisible: s.root ? s.root.visible : false, plaza: s.plaza ? s.plaza.info() : null };
}
if (typeof globalThis !== 'undefined') globalThis.__cityHall = cityHallInfo;

/** Per frame: find the landmark, keep its lighting scheme, swap the far tier by distance. */
export function cityHall(scene, eye, camera = null, t = null) {
  if (!scene || !eye) return;
  if (!state || state.scene !== scene) state = { scene, root: null, nextLook: 0, far: null, farLoading: false, useFar: false, flood: [], farFlood: [], scheme: null, night: -1, nextScheme: 0, plaza: null };
  const s = state;
  const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
  if (!s.root) {
    if (now < s.nextLook) return;
    s.nextLook = now + 500;
    const root = findLandmark(scene, LANDMARK_NAME);
    if (!root) return;
    s.root = root;
    const model = root.children.find((c) => c.userData?.flood) ?? root;
    s.farUrl = model.userData?.far;
    s.flood = floodMaterials(root, model.userData?.flood);
    s.plaza = createPlaza(root, model.userData?.plaza);
  }
  if (now >= s.nextScheme) {
    s.nextScheme = now + 2000;
    const scheme = currentScheme();
    if (scheme !== s.scheme) {
      s.scheme = scheme;
      paint(s.flood, scheme);
      paint(s.farFlood, scheme);
    }
  }
  syncAlt(s.flood);
  const p = s.root.position;
  const dist = Math.hypot(eye.x - p.x, eye.y - p.y, eye.z - p.z);
  s.useFar = useFarTier(s.useFar, dist);
  s.plaza?.update(eye, t ?? now / 1000, fcUniforms.fcNight.value, camera);
  if (s.useFar && !s.far && !s.farLoading) loadFar(s);
  const swap = s.useFar && Boolean(s.far);
  s.root.visible = !swap;
  if (s.far) {
    s.far.visible = swap;
    // The far tier is not tracked by the city's NightLights: follow the same night level here.
    const night = fcUniforms.fcNight.value;
    if (Math.abs(night - s.night) > 0.01) {
      s.night = night;
      const k = (LIGHT_NIGHT_INTENSITY.light_tower_flood ?? 1.5) * night;
      for (const { material } of s.farFlood) material.emissiveIntensity = k;
    }
  }
}
