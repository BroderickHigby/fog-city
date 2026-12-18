// Weathered stone for the Palace of Fine Arts: the 1960s cast concrete runs from gold to rust,
// with dark rain streaks below the cornices and darker hollows (Commons photographs by
// Dietmar Rabich and King of Hearts). Added to the model's own materials in the shader, so the
// model keeps its plain colours and no image is loaded. The burnt-orange dome is left clean.
const NOISE = /* glsl */ `
varying vec3 vWeatherPos;
varying vec3 vWeatherNormal;
float wHash(vec3 p) { p = fract(p * .3183099 + .1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float wNoise(vec3 x) {
  vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(wHash(i), wHash(i + vec3(1, 0, 0)), f.x), mix(wHash(i + vec3(0, 1, 0)), wHash(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(wHash(i + vec3(0, 0, 1)), wHash(i + vec3(1, 0, 1)), f.x), mix(wHash(i + vec3(0, 1, 1)), wHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
`;

/** GLSL that darkens and warms diffuseColor in place. Exported for the spec. */
export const WEATHER_GLSL = /* glsl */ `
{
  vec3 p = vWeatherPos;
  float broad = wNoise(p * .045) * .65 + wNoise(p * .13) * .35;
  // Gold in the light, rust where the stone has stained.
  vec3 rust = vec3(.74, .50, .33);
  diffuseColor.rgb *= mix(vec3(1.1, 1.07, 1.02), rust, smoothstep(.42, .78, broad) * .42);
  // Rain streaks: long vertical runs, stretched 20 times along y.
  float streak = wNoise(vec3(p.x * 1.1, p.y * .045, p.z * 1.1)) * .7 + wNoise(vec3(p.x * 3.3, p.y * .1, p.z * 3.3)) * .3;
  float side = 1.0 - abs(vWeatherNormal.y);
  diffuseColor.rgb *= 1.0 - smoothstep(.5, .84, streak) * .42 * side;
  // Hollows and undersides stay dark; the foot of the walls is damp.
  diffuseColor.rgb *= mix(1.0, .62, smoothstep(-.2, -.8, vWeatherNormal.y));
  diffuseColor.rgb *= mix(.84, 1.0, smoothstep(.0, 2.8, p.y - uWeatherFloor));
  // Fine grain so flat faces are not flat.
  diffuseColor.rgb *= .93 + .14 * wNoise(p * 1.9);
}
`;

const SKIP = /roof|dome|glass/i;

/** Patch every stone material of the Palace model once. */
export function weatherPalace(model) {
  const floor = { value: model.position?.y ?? 0 };
  model.traverse((mesh) => {
    if (!mesh.isMesh) return;
    for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      if (!material || material.userData.weathered || SKIP.test(material.name)) continue;
      material.userData.weathered = true;
      const previous = material.onBeforeCompile;
      material.onBeforeCompile = (shader, renderer) => {
        previous?.call(material, shader, renderer);
        shader.uniforms.uWeatherFloor = floor;
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', '#include <common>\nvarying vec3 vWeatherPos;\nvarying vec3 vWeatherNormal;')
          .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n'
            + 'vWeatherPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\n'
            + 'vWeatherNormal = normalize(mat3(modelMatrix) * objectNormal);');
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', '#include <common>\nuniform float uWeatherFloor;\n' + NOISE)
          .replace('#include <color_fragment>', '#include <color_fragment>\n' + WEATHER_GLSL);
      };
      const key = material.customProgramCacheKey?.bind(material);
      material.customProgramCacheKey = () => (key ? key() : '') + '|palace-weather';
      material.needsUpdate = true;
    }
  });
}
