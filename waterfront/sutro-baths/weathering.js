// Age for the painted iron and wood: one small tiling grain, sampled in the
// hall's own metres so that no two posts carry the same stains.
import * as T from 'three';

let shared;
export function grain() {
  if (shared) return shared;
  let seed = 4711;
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  const size = 128, field = new Float32Array(size * size), pixels = new Uint8Array(size * size * 4);
  for (let n = 8; n <= 64; n *= 2) {
    const knots = Float32Array.from({ length: n * n }, random);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const u = x * n / size, v = y * n / size, i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j;
      const at = (p, q) => knots[(q % n) * n + p % n];
      field[x + y * size] += (1 - b) * ((1 - a) * at(i, j) + a * at(i + 1, j)) + b * ((1 - a) * at(i, j + 1) + a * at(i + 1, j + 1));
    }
  }
  for (let i = 0; i < field.length; i++) {
    pixels.fill(Math.min(255, Math.max(0, 128 + (field[i] - 2) * 135)), 4 * i, 4 * i + 3);
    pixels[4 * i + 3] = 255;
  }
  shared = new T.DataTexture(pixels, size, size);
  shared.wrapS = shared.wrapT = T.RepeatWrapping;
  shared.magFilter = T.LinearFilter; shared.minFilter = T.LinearMipmapLinearFilter;
  shared.generateMipmaps = true; shared.anisotropy = 4; shared.needsUpdate = true;
  return shared;
}

/** Dirt, salt runs, and rust where green or dark iron has lost its paint. For instanced parts. */
export function aged(material) {
  material.customProgramCacheKey = () => 'sutro-aged';
  material.onBeforeCompile = shader => {
    shader.uniforms.sutroGrain = { value: grain() };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vAge; varying vec3 vAgeSide;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        #ifdef USE_INSTANCING
          vAge = (instanceMatrix * vec4(position, 1.)).xyz;
          // Undo the stretch of a long bar before asking which way its side looks.
          vec3 ageScale = vec3(dot(instanceMatrix[0], instanceMatrix[0]), dot(instanceMatrix[1], instanceMatrix[1]), dot(instanceMatrix[2], instanceMatrix[2]));
          vAgeSide = mat3(instanceMatrix) * (normal / max(ageScale, vec3(1e-6)));
        #else
          vAge = position; vAgeSide = normal;
        #endif`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vAge; varying vec3 vAgeSide; uniform sampler2D sutroGrain;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 side = abs(normalize(vAgeSide));
        vec2 at = side.y > .7 ? vAge.xz : side.x > side.z ? vAge.zy : vAge.xy;
        float broad = texture2D(sutroGrain, at * .21).r;
        float fine = texture2D(sutroGrain, at * 1.63 + .37).r;
        float runs = side.y > .7 ? fine : texture2D(sutroGrain, vec2(at.x * 1.37, at.y * .083)).r;
        float dirt = smoothstep(.42, .78, .5 * broad + .5 * runs);
        diffuseColor.rgb *= mix(vec3(1.06), vec3(.58, .54, .46), .7 * dirt) * (.84 + .32 * fine);
        // Wood wears pale, iron rusts. Paint with more green than red is iron.
        float bare = smoothstep(.66, .80, .62 * fine + .38 * broad);
        vec3 under = diffuseColor.g >= diffuseColor.r * .99 ? vec3(.105, .038, .015) : diffuseColor.rgb * .55;
        diffuseColor.rgb = mix(diffuseColor.rgb, under, .85 * bare);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = min(1., roughnessFactor + .22 * dirt + .3 * bare);`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
        metalnessFactor *= 1. - bare;`);
  };
}

/** Opal glass: bright in the middle, warmer and dimmer toward the rim. */
export function frosted(material) {
  material.customProgramCacheKey = () => 'sutro-opal';
  material.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vOpal; varying vec3 vOpalEye;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        mat3 opalTurn = mat3(modelViewMatrix);
        #ifdef USE_INSTANCING
          opalTurn *= mat3(instanceMatrix);
        #endif
        vOpal = opalTurn * position; vOpalEye = -mvPosition.xyz;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vOpal; varying vec3 vOpalEye;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        float opal = clamp(dot(normalize(vOpal), normalize(vOpalEye)), 0., 1.);
        diffuseColor.rgb *= mix(vec3(.60, .43, .27), vec3(1.04, 1.02, .98), smoothstep(.0, .85, opal));`);
  };
}

/** Boards round the tanks: dry where people walk, dark and shining where water has splashed. */
export function wet(material) {
  material.customProgramCacheKey = () => 'sutro-wet';
  material.onBeforeCompile = shader => {
    shader.uniforms.sutroGrain = { value: grain() };
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D sutroGrain;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        float broadWet = texture2D(sutroGrain, vMapUv * .31).r, fineWet = texture2D(sutroGrain, vMapUv * 1.9).r;
        // The vertex shade is darkest at the rims.
        float puddle = smoothstep(.50, .92, .62 * broadWet + .38 * fineWet + .34 * (1. - vColor.r));
        diffuseColor.rgb *= mix(vec3(.82 + .36 * fineWet), vec3(.62, .62, .64), puddle);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor + .15 * (fineWet - .5), .2, puddle);`);
  };
  return material;
}
