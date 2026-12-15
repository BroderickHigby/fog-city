// Surface finish of the ferry zone's pier fronts, in the one shader program the zone's glass panes
// already use (central-bulkheads.js applyPierGlazing). A per-vertex byte, `pierPane`, picks the finish:
//
//   0              the material as it is (rails, lamps, benches, riprap)
//   1              glass pane: smooth dielectric (roughness 0.24, no metal), so windows reflect the sky
//   2 + top * 10   weathered paint on a vertical face whose element top edge is at `top` metres
//                  (0.1 m steps, 0 to 25.3 m; 255 means "no edge in reach": tide line and tone only)
//
// Weathered paint, all in world metres and filtered by the pixel's footprint (no shimmer far away):
//  - rain streaks: dirt washed down from the top edge of each element (cornice, sill, parapet,
//    pilaster cap), in columns about 0.5 m wide that die out over 1 to 5.6 m below the edge;
//  - broad tone: uneven repaint and sun fade, +-6 %, in patches of 2 to 8 m;
//  - the tide line: below San Francisco Bay's high-water mark (0.8 to 1 m over the game's still
//    water plane; mean higher high water is about 0.9 m above mean sea level at the Golden Gate)
//    a dark band of mussel beds and weed, wet and glossy near the water; above it 1.2 m of damp.
// Far away each detail falls back to its own average, so a far wall keeps its near brightness.
// No uniform, texture or render target; one byte per vertex. Low keeps the panes-only source.

/** The finish code of a glass pane. */
export const PANE = 1;
/** Top-edge code for faces that stand in the water: no edge in reach, so no streaks. */
export const NO_EDGE = 255;
/** Glass tones of the ferry zone's builders (north-piers GLASS, central bulkheads, models COLORS.glass). */
export const GLASS_TONES = Object.freeze([
  [0.040, 0.064, 0.069], [0.092, 0.143, 0.15], [0.058, 0.096, 0.10], [0.14, 0.22, 0.211], [0.16, 0.2, 0.23],
].map((c) => Object.freeze(c)));
/** Faces with |normal.y| under this are walls. */
export const WALL_SLOPE = 0.35;
/** Wall triangles lower than this (m) are trim bands, flags and fittings: they keep the plain finish. */
export const MIN_WALL_HEIGHT = 0.8;
/** Faces whose foot is within this of the water plane (m) get the tide line wherever they are. */
export const WET_FOOT = 1.0;

/** The finish code of a wall face whose element top edge is at `top` metres. */
export function weatherCode(top) {
  return 2 + Math.max(0, Math.min(253, Math.round(top * 10)));
}

const isGlass = (r, g, b, tones) => tones.some(([R, G, B]) => Math.abs(r - R) < 1e-4 && Math.abs(g - G) < 1e-4 && Math.abs(b - B) < 1e-4);

/**
 * Finish codes for a non-indexed triangle soup (the Builder's geometry: three vertices per
 * triangle, one colour and one normal per triangle). `position`, `normal`, `color` are flat
 * number arrays (or attribute .array). `walls` lists vertex ranges [start, end) of pier fronts
 * whose tall vertical faces weather. Glass tones anywhere become panes; vertical faces anywhere
 * whose foot is within WET_FOOT of `waterY` get the tide line.
 */
export function pierFinishCodes(position, normal, color, {walls = [], waterY = 0, glass = GLASS_TONES} = {}) {
  const count = Math.floor(position.length / 3), codes = new Uint8Array(count);
  const inWalls = (i) => walls.some(([a, b]) => i >= a && i < b);
  for (let t = 0; t + 2 < count; t += 3) {
    if (isGlass(color[t * 3], color[t * 3 + 1], color[t * 3 + 2], glass)) { codes.fill(PANE, t, t + 3); continue; }
    if (Math.abs(normal[t * 3 + 1]) >= WALL_SLOPE) continue;
    const y0 = Math.min(position[t * 3 + 1], position[t * 3 + 4], position[t * 3 + 7]);
    const y1 = Math.max(position[t * 3 + 1], position[t * 3 + 4], position[t * 3 + 7]);
    if (inWalls(t) && y1 - y0 >= MIN_WALL_HEIGHT) codes.fill(weatherCode(y1), t, t + 3);
    else if (y0 < waterY + WET_FOOT) codes.fill(NO_EDGE, t, t + 3);
  }
  return codes;
}

// Hash without sin (stable at world coordinates of a few km in highp) and smooth value noise.
const NOISE = /* glsl */ `
float pierHash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float pierNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(pierHash(i), pierHash(i + vec2(1.0, 0.0)), f.x), mix(pierHash(i + vec2(0.0, 1.0)), pierHash(i + vec2(1.0, 1.0)), f.x), f.y);
}`;

/** Mean of smoothstep(STREAK_LO, STREAK_HI, column) over the wall: the far fallback (the spec measures it). */
export const STREAK_MEAN = 0.17;
export const STREAK = Object.freeze({lo: 0.52, hi: 0.86, dark: 0.2});

const f = (v) => (+v).toFixed(4);

/** The fragment GLSL of the weathered-paint finish (inside `if (paneWeight > 1.5)`). Exported for the spec. */
export function weatherGlsl(waterY = 0) {
  return /* glsl */ `
    vec3 wp = vPierWorld, wn = vPierNormal;
    // Metres along the wall: horizontal and across the face normal.
    float s = dot(wp.xz, vec2(-wn.z, wn.x)) * inversesqrt(max(dot(wn.xz, wn.xz), 1e-4));
    float streakDetail = 1.0 - smoothstep(0.05, 0.22, pierPx);
    float grainDetail = 1.0 - smoothstep(0.02, 0.07, pierPx);
    float toneDetail = 1.0 - smoothstep(0.4, 1.6, pierPx);
    // Rain streaks below the element's top edge.
    float below = max((paneWeight - 2.0) * 0.1 - wp.y, 0.0);
    float column = 0.72 * pierNoise(vec2(s * 1.9, wp.y * 0.45)) + 0.28 * mix(0.5, pierNoise(vec2(s * 6.3, wp.y * 0.9 + 4.1)), grainDetail);
    float run = exp(-below / (1.0 + 4.6 * pierNoise(vec2(s * 0.61 + 13.7, 2.9))));
    float streak = mix(${f(STREAK_MEAN)}, smoothstep(${f(STREAK.lo)}, ${f(STREAK.hi)}, column), streakDetail) * run;
    // Uneven repaint and sun fade.
    float tone = 0.62 * pierNoise(vec2(s * 0.19, wp.y * 0.37) + 31.1) + 0.38 * mix(0.5, pierNoise(vec2(s * 0.71, wp.y * 1.3) + 7.7), toneDetail);
    vec3 paint = diffuseColor.rgb * (0.94 + 0.12 * tone) * (1.0 - ${f(STREAK.dark)} * streak);
    float rough = clamp(roughnessFactor + 0.07 * streak - 0.05 * (tone - 0.5), 0.3, 1.0);
    // The tide line: weed and mussels below high water, damp above it, glossy at the water.
    // Skipped (a coherent branch) on the dry wall above the damp, which is most of it.
    float above = wp.y - ${f(waterY)};
    if (above < 2.5) {
      float line = 0.78 + 0.15 * pierNoise(vec2(s * 0.85, 9.3)) + 0.06 * mix(0.5, pierNoise(vec2(s * 4.1, 3.3)), grainDetail);
      float edge = min(pierPx, 1.0);
      float growth = 1.0 - smoothstep(line - 0.1 - edge, line + 0.06 + edge, above);
      float damp = 1.0 - smoothstep(line, line + 1.2, above);
      paint *= 1.0 - 0.14 * damp;
      // Mussel beds (near black) and weed (dark olive) in patches of about half a metre.
      float bed = mix(0.5, pierNoise(vec2(s * 1.3, wp.y * 2.2) + 17.0), streakDetail);
      paint = mix(paint, paint * mix(vec3(0.34, 0.36, 0.27), vec3(0.19, 0.19, 0.17), bed), growth);
      rough = mix(rough, 0.38, growth * (1.0 - smoothstep(0.1, 0.8, above)));
    }
    diffuseColor.rgb = paint;
    roughnessFactor = rough;`;
}

// The pane finish as it was (central-bulkheads.js, before this module): kept byte for byte.
const PANE_GLSL = /* glsl */ `
        float grazing = 1.0 - clamp(abs(dot(normal, normalize(vViewPosition))), 0.0, 1.0);
        diffuseColor.rgb += vec3(.16,.18,.20) * pow(grazing, 2.5);
        roughnessFactor = .24;
        metalnessFactor = 0.0;`;

/** The program cache key: one program for every material of the same finish on a page. */
export function pierFinishKey({weather = false, waterY = 0} = {}) {
  return weather ? `south-waterfront-pier-finish:v2:${f(waterY)}` : 'south-waterfront-pier-finish:panes';
}

/**
 * Patches `shader` (onBeforeCompile) for the pier finish. `weather` false gives the panes-only
 * source (Low, and every level before this module).
 */
export function pierFinishShader(shader, {weather = false, waterY = 0} = {}) {
  if (!weather) {
    shader.vertexShader = 'attribute float pierPane; varying float paneWeight;\n' + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\npaneWeight = pierPane;');
    shader.fragmentShader = 'varying float paneWeight;\n' + shader.fragmentShader;
    shader.fragmentShader = shader.fragmentShader.replace('#include <lights_physical_fragment>', `
      if (paneWeight > 0.5) {${PANE_GLSL}
      }
      #include <lights_physical_fragment>
    `);
    return shader;
  }
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nattribute float pierPane;\nvarying float paneWeight;\nvarying vec3 vPierWorld;\nvarying vec3 vPierNormal;')
    .replace('#include <begin_vertex>', `#include <begin_vertex>
paneWeight = pierPane;
vPierWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
vPierNormal = mat3(modelMatrix) * objectNormal;`);
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', '#include <common>\nvarying float paneWeight;\nvarying vec3 vPierWorld;\nvarying vec3 vPierNormal;' + NOISE)
    .replace('#include <lights_physical_fragment>', `
      // Metres per pixel, taken before the branches (derivatives are undefined inside divergent ones).
      float pierPx = max(length(dFdx(vPierWorld)), length(dFdy(vPierWorld)));
      if (paneWeight > 0.5 && paneWeight < 1.5) {${PANE_GLSL}
      } else if (paneWeight > 1.5) {${weatherGlsl(waterY)}
      }
      #include <lights_physical_fragment>
    `);
  return shader;
}
