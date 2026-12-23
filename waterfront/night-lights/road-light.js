import { DataTexture, LinearFilter, RedFormat, Vector2 } from 'three';
import { LAMP_CELL } from './plan.mjs';
import { POOL_UNIFORMS, headPools } from './head-pools.mjs';
import { pageQuality } from '../load-time/quality.js';

// (phones keep the shorter road shader)
const HEADS = pageQuality.level !== 'low';
if (!HEADS) headPools.off = true;

// A metre per texel, locked to the city grid. A 16 m step leaves enough
// padding to fade to the distant lamps before any edge of the texture.
const size = 256, step = 16, reach = 17;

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
  return {
    setLamps(byCell) { cells = byCell; valid = false; },
    update({ x, z }, level) {
      strength.value = cells ? level : 0;
      if (!cells || level <= 0) return;
      const left = Math.floor(x / step) * step - size / 2;
      const top = Math.floor(z / step) * step - size / 2;
      if (valid && left === origin.x && top === origin.y) return;
      valid = true;
      origin.set(left, top);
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
      const pool = elevated ? '0.' : `texture2D(streetLampMap, (vFcWorld.xz - streetOrigin) / ${size}.).r`;
      material.onBeforeCompile = function (shader, renderer) {
        before.call(this, shader, renderer);
        shader.uniforms.streetLevel = strength;
        if (!elevated) Object.assign(shader.uniforms, {
          streetOrigin: { value: origin }, streetLampMap: { value: map },
        });
        if (HEADS) Object.assign(shader.uniforms, {
          headCount: headPools.count, headAt: { value: headPools.at }, headWay: { value: headPools.way },
        });
        // Light the actual surface. Keep asphalt grain, wet spots and the
        // separate headlight highlights. There is no extra plane to clip.
        shader.fragmentShader = `${elevated ? '' : 'uniform sampler2D streetLampMap; uniform vec2 streetOrigin;'}
          uniform float streetLevel;
          ${HEADS ? POOL_UNIFORMS : ''}
        ` + shader.fragmentShader.replace('#include <lights_fragment_end>', `
          #include <lights_fragment_end>
          if (streetLevel > 0.) {
            float closeUp = 1. - smoothstep(62., 106., distance(vFcWorld, cameraPosition));
            float pool = ${pool};
            reflectedLight.indirectDiffuse += diffuseColor.rgb * vec3(1.95, 1.30, .79)
              * streetLevel * closeUp * (.20 + pool);
          }
          ${HEADS ? 'if (headCount > 0) reflectedLight.directDiffuse += diffuseColor.rgb * vec3(5.6, 5.3, 4.7) * headPool(vFcWorld);' : ''}`);
      };
      material.customProgramCacheKey = () => key.call(material) + (elevated ? '|road-light-deck' : '|road-light');
    },
    dispose() { map.dispose(); cells = null; },
  };
}
