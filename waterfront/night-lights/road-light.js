import { DataTexture, LinearFilter, RedFormat, Vector2 } from 'three';
import { LAMP_CELL } from './plan.mjs';

// A metre per texel, locked to the city grid. A 16 m step leaves enough
// padding to fade to the distant lamps before any edge of the texture.
const size = 256, step = 16, reach = 17;

// What lies on the road takes the same lamp light as the asphalt under it: lane paint, crosswalks,
// the green lane and wear patches (lightRoadOverlay). Their materials are made before the city's
// road light, so they share these uniforms; the road light that is alive writes them.
const overlay = { streetLevel: { value: 0 }, streetOrigin: { value: new Vector2() }, streetLampMap: { value: null } };
export const ROAD_OVERLAY_LIGHT_KEY = '|road-light-overlay-v1';

// The street's light on a lit surface. world: the fragment's world position; pool: the lamp map's value there.
const lampLight = (world, pool) => `
          if (streetLevel > 0.) {
            float closeUp = 1. - smoothstep(62., 106., distance(${world}, cameraPosition));
            float pool = ${pool};
            reflectedLight.indirectDiffuse += diffuseColor.rgb * vec3(1.95, 1.30, .79)
              * streetLevel * closeUp * (.20 + pool);
          }`;
const lampSample = world => `texture2D(streetLampMap, (${world}.xz - streetOrigin) / ${size}.).r`;

/**
 * Give a road overlay's shader the street light the asphalt under it gets, so a lamp's pool does not
 * stop at the edge of a painted line or a patch. `world`: the name of the fragment shader's world
 * position varying. Call it last in the material's onBeforeCompile and add ROAD_OVERLAY_LIGHT_KEY to
 * its program cache key. One texture read; no new program.
 */
export function lightRoadOverlay(shader, world) {
  if (shader.fragmentShader.includes('streetLampMap')) return;
  Object.assign(shader.uniforms, overlay);
  shader.fragmentShader = 'uniform sampler2D streetLampMap; uniform vec2 streetOrigin; uniform float streetLevel;\n'
    + shader.fragmentShader.replace('#include <lights_fragment_end>', `
          #include <lights_fragment_end>${lampLight(world, lampSample(world))}`);
}

function illuminate(pixels, x, z, nx, nz) {
  const lo = t => Math.max(0, Math.floor(t - reach));
  const hi = t => Math.min(size, Math.ceil(t + reach));
  for (let j = lo(z); j < hi(z); j++) {
    for (let i = lo(x); i < hi(x); i++) {
      const u = i + .5 - x, v = j + .5 - z;
      const across = (nx * u + nz * v) / 11, along = (nx * v - nz * u) / reach;
      const r2 = across * across + along * along;
      if (r2 >= 1) continue;
      const falloff = (1 - r2) / (1 + 2 * r2);
      const index = j * size + i;
      pixels[index] = Math.min(255, pixels[index] + Math.round(213 * falloff * falloff));
    }
  }
}

export function createRoadLight() {
  const data = new Uint8Array(size * size);
  const map = new DataTexture(data, size, size, RedFormat);
  map.minFilter = map.magFilter = LinearFilter;
  map.needsUpdate = true;
  const origin = new Vector2();
  const strength = { value: 0 };
  let cells, valid = false;
  overlay.streetLampMap.value = map;
  const shared = () => overlay.streetLampMap.value === map;
  return {
    setLamps(byCell) { cells = byCell; valid = false; },
    update({ x, z }, level) {
      strength.value = cells ? level : 0;
      if (shared()) overlay.streetLevel.value = strength.value;
      if (!cells || level <= 0) return;
      const left = Math.floor(x / step) * step - size / 2;
      const top = Math.floor(z / step) * step - size / 2;
      if (valid && left === origin.x && top === origin.y) return;
      valid = true;
      origin.set(left, top);
      if (shared()) overlay.streetOrigin.value.copy(origin);
      data.fill(0);
      const first = p => Math.floor((p - reach - 4) / LAMP_CELL);
      const last = p => Math.floor((p + size + reach + 4) / LAMP_CELL);
      for (let i = first(left); i <= last(left); i++) {
        for (let j = first(top); j <= last(top); j++) {
          for (const lamp of cells.get(i + ',' + j) ?? []) {
            const u = lamp.x - 3.4 * lamp.nx - left, v = lamp.z - 3.4 * lamp.nz - top;
            if (u > -reach && u < size + reach && v > -reach && v < size + reach)
              illuminate(data, u, v, lamp.nx, lamp.nz);
          }
        }
      }
      map.needsUpdate = true;
    },
    bind(material, { elevated = false } = {}) {
      const before = material.onBeforeCompile, key = material.customProgramCacheKey;
      // The lamp plan is for surface streets. A deck above one gets the
      // ambient wash but must not pick up its pools at the same x/z.
      const pool = elevated ? '0.' : lampSample('vFcWorld');
      material.onBeforeCompile = function (shader, renderer) {
        before.call(this, shader, renderer);
        shader.uniforms.streetLevel = strength;
        if (!elevated) Object.assign(shader.uniforms, {
          streetOrigin: { value: origin }, streetLampMap: { value: map },
        });
        // Light the actual surface. Keep asphalt grain, wet spots and the
        // separate headlight highlights. There is no extra plane to clip.
        shader.fragmentShader = `${elevated ? '' : 'uniform sampler2D streetLampMap; uniform vec2 streetOrigin;'}
          uniform float streetLevel;
        ` + shader.fragmentShader.replace('#include <lights_fragment_end>', `
          #include <lights_fragment_end>${lampLight('vFcWorld', pool)}`);
      };
      material.customProgramCacheKey = () => key.call(material) + (elevated ? '|road-light-deck' : '|road-light');
    },
    dispose() {
      if (shared()) { overlay.streetLampMap.value = null; overlay.streetLevel.value = 0; }
      map.dispose(); cells = null;
    },
  };
}
