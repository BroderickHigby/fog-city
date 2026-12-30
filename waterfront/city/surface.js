// City surface materials for the waterfront drive: the game's shared tile materials
// (src/render/materials.ts) with two waterfront rules on top.
//  - The road ribbons keep their grain, cracks, scanned asphalt and wet sheen, but not the
//    painted centre dashes or the pale kerb strips at each ribbon edge: the waterfront route
//    supplies its own markings and curbs, and where boulevard ribbons overlap (Marina Blvd,
//    the Embarcadero) the kerb strips z-fight into broken pale lines in mid-road.
//  - The game's global height fog is a scene-wide shader patch. The atmosphere owner
//    decides the fog, so the patch is removed again unless the caller asks for it.
import * as THREE from 'three';
import { createSharedMaterials } from '../../src/render/materials.ts';
import { installFortPointCover } from '../landscape/fort-point-cover.js';
import { openWharfWater } from '../marine-drive/wharf-water.js';
import { trimWharfTerrain } from '../fishermans-wharf/shore.js';
import { installRinconPaving } from './rincon-paving.js';
import { installPlazaPaving } from '../embarcadero/plaza-paving.js';
import { installPierHalfPaving } from './pier-half-paving.js';
import { installAsphaltWear } from './asphalt-wear.mjs';
import { installLotAge, installWallAge } from './street-age.mjs';
import { createRoadLight } from '../night-lights/road-light.js';
import { installWallLight } from './wall-light.mjs';

/** The road shader's paint mix factors (materials.ts ROAD_UV_FRAGMENT): dashes, kerb strip. Tests lock this text. */
export const ROAD_PAINT = Object.freeze(['line * dash * ( 1.0 - far )', 'kerb * 0.85']);

const FOG_CHUNKS = ['fog_pars_vertex', 'fog_vertex', 'fog_pars_fragment', 'fog_fragment'];

/**
 * Remove the painted dashes and kerb strips from one UV road material. Returns a probe that
 * reports whether the last compile found every paint term (null before the first compile).
 */
export function withoutRoadPaint(material) {
  const original = material.onBeforeCompile;
  const key = material.customProgramCacheKey;
  let found = null;
  material.onBeforeCompile = function (shader, renderer) {
    original.call(this, shader, renderer);
    let next = shader.fragmentShader;
    found = true;
    for (const term of ROAD_PAINT) {
      const cut = next.replace(term, '0.0');
      if (cut === next) found = false;
      next = cut;
    }
    if (!found) console.warn('[city] road paint term not found: painted lines may show');
    shader.fragmentShader = next;
  };
  material.customProgramCacheKey = () => `${key.call(material)}|wf:no-road-paint`;
  material.needsUpdate = true;
  return () => found;
}

/** The shared tile materials, road paint removed, scene fog left as the atmosphere owner set it. */
export function createCityMaterials({ heightFog = false, streetWear = true, agedRoads = true, wallLight = false } = {}) {
  const before = FOG_CHUNKS.map((k) => THREE.ShaderChunk[k]);
  const proto = THREE.Material.prototype.onBeforeCompile;
  const shared = createSharedMaterials();
  if (wallLight) for (const wall of [shared.building, shared.buildingFlat]) installWallLight(wall);
  installPierHalfPaving(shared.ground);
  installFortPointCover(shared.ground);
  installRinconPaving(shared.ground);
  installPlazaPaving(shared.ground);
  trimWharfTerrain(shared.ground);
  openWharfWater(shared.ground);
  const patchedNow = THREE.ShaderChunk.fog_fragment !== before[3];
  if (patchedNow && !heightFog) {
    FOG_CHUNKS.forEach((k, i) => { THREE.ShaderChunk[k] = before[i]; });
    THREE.Material.prototype.onBeforeCompile = proto;
  }
  const probes = [withoutRoadPaint(shared.roadUv), withoutRoadPaint(shared.freewayUv)];
  const roadLight = createRoadLight();
  for (const road of [shared.road, shared.roadUv, shared.freewayUv]) {
    installAsphaltWear(road, { streets: streetWear, aged: agedRoads });
    roadLight.bind(road, { elevated: road === shared.freewayUv });
  }
  if (streetWear) {
    for (const wall of [shared.building, shared.buildingFlat]) installWallAge(wall);
    installLotAge(shared.ground);
  }
  return {
    roadLight,
    shared,
    /** null until a UV road compiles; then whether every compiled variant lost its paint. */
    roadPaintRemoved: () => {
      const seen = probes.map((p) => p()).filter((v) => v !== null);
      return seen.length ? seen.every(Boolean) : null;
    },
    dispose() { roadLight.dispose(); shared.all.forEach(m => m.dispose()); },
  };
}

const clamp01 = (v) => Math.min(1, Math.max(0, v));

/** Blue hour with damp streets: the waterfront's opening look. */
export const DEFAULT_LOOK = Object.freeze({ wet: 0.2, night: 0.82 });

/** The waterfront's own weather ids (waterfront/main.js): wet dusk, marine fog, clear day. */
export const WEATHER_LOOKS = Object.freeze({
  dusk: Object.freeze({ wet: 0.72, night: 0.86 }),
  fog: Object.freeze({ wet: 0.42, night: 0.6 }),
  clear: Object.freeze({ wet: 0.06, night: 0.04 }),
  morning: Object.freeze({ wet: 0.06, night: 0.08 }),
  golden: Object.freeze({ wet: 0.06, night: 0.22 }),
  'blue-hour': Object.freeze({ wet: 0.06, night: 0.99 }),
  // Night streets are wet, as wet dusk's (owner, 2026-12-28: "at nighttime, it needs to look more slick... reflections on
  // the ground"): the wet pavement's film and pools mirror the lamps, windows and lights. A damp 0.4 only darkened the
  // asphalt (issue 722 pictures). Looks only: the car's grip reads art/presets.js WEATHER_CHOICES roadFilm, 0 at night.
  night: Object.freeze({ wet: 0.72, night: 1 }),
});

/**
 * Map a weather id to surface wetness and window light (0..1 each). Known ids use
 * WEATHER_LOOKS; other ids are read for weather and time-of-day words. An object with
 * numeric `wetness`/`wet` and `night` fields sets the values directly.
 */
export function weatherLook(id) {
  if (typeof id === 'string' && Object.hasOwn(WEATHER_LOOKS, id)) return { ...WEATHER_LOOKS[id] };
  if (id && typeof id === 'object') {
    const wet = Number.isFinite(id.wetness) ? id.wetness : id.wet;
    return {
      wet: Number.isFinite(wet) ? clamp01(wet) : DEFAULT_LOOK.wet,
      night: Number.isFinite(id.night) ? clamp01(id.night) : DEFAULT_LOOK.night,
    };
  }
  const s = String(id ?? '').toLowerCase();
  let wet = DEFAULT_LOOK.wet;
  if (/storm|downpour|heavy|pour/.test(s)) wet = 0.95;
  else if (/rain|shower|wet/.test(s)) wet = 0.85;
  else if (/drizzle|mizzle/.test(s)) wet = 0.55;
  else if (/fog|mist|marine|overcast|haze|grey|gray|cloud/.test(s)) wet = 0.32;
  else if (/clear|sun|dry|noon/.test(s)) wet = 0.1;
  // Weather words leave the window light alone; only time-of-day words change it.
  let night = DEFAULT_LOOK.night;
  if (/midnight|night/.test(s)) night = 1;
  else if (/blue|dusk|twilight|evening/.test(s)) night = 0.82;
  else if (/golden|sunset|sunrise|dawn/.test(s)) night = 0.35;
  else if (/noon|daytime|day\b|morning|afternoon/.test(s)) night = 0.04;
  return { wet, night };
}
