// Surface finish of the ferry zone's pier fronts, in the one shader program the zone's glass panes
// already use (central-bulkheads.js applyPierGlazing). A per-vertex byte, `pierPane`, picks the finish:
//
//   0              the material as it is (rails, lamps, benches, riprap)
//   1              glass pane: smooth dielectric (roughness 0.24, no metal), so windows reflect the sky
//   2 + top * 10   weathered paint on a vertical face whose element top edge is at `top` metres
//                  (0.1 m steps, 0 to 24.7 m; 255 means "no edge in reach": tide line and tone only)
//   250            a railing bar (RAIL)
//   251, 252       the two long edges of a Pier 7 picket (PICKET, PICKET + 1)
//   253            a pile standing in the bay (PILE)
//
// Weathered paint, all in world metres and filtered by the pixel's footprint (no shimmer far away):
//  - rain streaks: dirt washed down from the top edge of each element (cornice, sill, parapet,
//    pilaster cap), in columns about 0.5 m wide that die out over 1 to 5.6 m below the edge;
//  - broad tone: uneven repaint and sun fade, +-6 %, in patches of 2 to 8 m;
//  - the tide line: below San Francisco Bay's high-water mark (0.8 to 1 m over the game's still
//    water plane; mean higher high water is about 0.9 m above mean sea level at the Golden Gate)
//    a dark band of mussel beds and weed, wet and glossy near the water; above it 1.2 m of damp.
// Far away each detail falls back to its own average, so a far wall keeps its near brightness.
//
// Piles (round 2): wet timber or concrete in the Bay's intertidal zone, from the water up: green weed
// and slime (glossy), a belt of blue-black mussels (glossy), the pale barnacle crust that marks high
// water (rough), a damp splash band, and dry sun-greyed wood with vertical grain above. Each pile has
// its own tone and its own wavy line; the bands soften with the pixel's footprint, so a far pile keeps
// a clean dark-pale-damp banding instead of crawling speckle.
//
// Railings (round 2): a bar a few centimetres thick goes below a pixel within 30 to 50 m. Its lit top
// and shaded sides then alias into sparkle. As the bar's width in pixels drops under one, every face
// turns to the whole bar's average response (a normal toward the eye and a little up, rough), so a
// far railing reads as a steady line. Pier 7's pickets (2.4 cm, every 0.2 m) are also thinned in the
// vertex stage once narrower than a pixel: a stable random share of them is kept, each widened to
// about a pixel, so the fence keeps its average coverage without moire.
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

/** The highest weather code (element top edge 24.7 m); the codes above it name parts. */
export const WEATHER_MAX = 249;
/** A railing bar: rails, posts and handrails a few centimetres thick. */
export const RAIL = 250;
/** A Pier 7 picket: PICKET on the edge at -PICKET_HALF (x and z), PICKET + 1 on the edge at +PICKET_HALF. */
export const PICKET = 251;
/** A pile standing in the bay. */
export const PILE = 253;
/** Half the x and z offset of a Pier 7 picket's long edges from its centre line (m): the quad runs diagonally. */
export const PICKET_HALF = 0.012;
/** A picket's true width (m): the diagonal of PICKET_HALF each way. */
export const PICKET_WIDTH = 2 * Math.SQRT2 * PICKET_HALF;
/** Thickness (m) the railing LOD compares the pixel with, for rails and for pickets. */
export const BAR = Object.freeze({rail: 0.05, picket: +PICKET_WIDTH.toFixed(4)});
/** The drawing-buffer height (px) the picket LOD assumes; the kept pickets' mean coverage does not depend on it. */
export const PICKET_SCREEN_PX = 1080;
/** The Bay's lines on a pile, metres over the still water plane (MHHW about 0.9 m over mean sea level). */
export const PILE_BANDS = Object.freeze({weed: 0.22, mussel: 0.6, highWater: 0.92, damp: 0.85});

/** The finish code of a wall face whose element top edge is at `top` metres. */
export function weatherCode(top) {
  return 2 + Math.max(0, Math.min(WEATHER_MAX - 2, Math.round(top * 10)));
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

/**
 * Part codes for a non-indexed triangle soup (a zone's metal draw) from vertex ranges [start, end):
 * `panes` (PANE), `rails` (RAIL), `piles` (PILE) and `pickets`. A picket range holds whole pickets,
 * each one quad as the Builder writes it (two triangles, six vertices); a vertex gets PICKET or
 * PICKET + 1 by its side of the picket's centre line. Everything else stays 0 (as drawn).
 */
export function pierPartCodes(position, {panes = [], rails = [], pickets = [], piles = []} = {}) {
  const count = Math.floor(position.length / 3), codes = new Uint8Array(count);
  const fill = (ranges, code) => { for (const [a, b] of ranges) codes.fill(code, Math.max(0, a), Math.min(count, b)); };
  fill(panes, PANE); fill(rails, RAIL); fill(piles, PILE);
  for (const [a, b] of pickets) {
    for (let q = Math.max(0, a); q + 6 <= Math.min(count, b); q += 6) {
      let cx = 0, cz = 0;
      for (let v = q; v < q + 6; v++) { cx += position[v * 3] / 6; cz += position[v * 3 + 2] / 6; }
      for (let v = q; v < q + 6; v++) codes[v] = position[v * 3] - cx + position[v * 3 + 2] - cz < 0 ? PICKET : PICKET + 1;
    }
  }
  return codes;
}

/**
 * A JS mirror of the vertex stage's picket LOD: the width scale (0: folded away) of a picket `wpx`
 * pixels wide whose stable hash is `h` (0 to 1). Kept with a 1/8 ramp centred on h' = 0.9375 h, so
 * every picket is whole at wpx = 1 (no jump) and the mean coverage stays within 7 % of the true one.
 */
export function picketScale(wpx, h) {
  if (!(wpx < 1)) return 1;
  const w = Math.max(wpx, 0.02);
  return Math.min(1, Math.max(0, (w - 0.9375 * h) * 8 + 0.5)) / w;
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

/** The fragment GLSL of a railing bar or picket (inside the RAIL..PICKET + 1 branch). Exported for the spec. */
export function railGlsl() {
  return /* glsl */ `
    // The pixel against the bar's thickness, both across the face: over 1 the bar is under a pixel wide.
    vec3 railEye = normalize(vViewPosition);
    float railBar = paneWeight > ${f(RAIL + 0.5)} ? ${f(BAR.picket)} : ${f(BAR.rail)};
    float thin = smoothstep(0.7, 2.5, pierPx * max(abs(dot(normal, railEye)), 0.05) / railBar);
    // The whole bar's mean response: its visible faces average to a normal toward the eye, tipped up
    // by its lit top; rough, so no face flashes the sun on its own.
    vec3 railMean = normalize(railEye + 0.35 * viewMatrix[1].xyz);
    normal = normalize(mix(normal, railMean, thin));
    roughnessFactor = mix(roughnessFactor, 0.9, thin);`;
}

/** The fragment GLSL of a pile (inside the PILE branch). Exported for the spec. */
export function pileGlsl(waterY = 0) {
  const B = PILE_BANDS;
  return /* glsl */ `
    vec3 wp = vPierWorld, wn = vPierNormal;
    // Metres round the pile (along each face) and over the still water.
    float s = dot(wp.xz, vec2(-wn.z, wn.x)) * inversesqrt(max(dot(wn.xz, wn.xz), 1e-4));
    float h = wp.y - ${f(waterY)};
    float fine = 1.0 - smoothstep(0.008, 0.03, pierPx);
    float mid = 1.0 - smoothstep(0.03, 0.12, pierPx);
    float soft = min(pierPx, 0.5);
    // Each pile its own tone (piles stand 4 m apart; this varies over about 3 m).
    float pile = pierNoise(wp.xz * 0.37 + 5.3);
    // Dry wood above the splash: sun-greyed, with vertical grain and checks.
    float grain = mix(0.5, pierNoise(vec2(s * 14.0, wp.y * 0.7)), fine);
    vec3 col = diffuseColor.rgb * (0.86 + 0.28 * pile) * (0.9 + 0.2 * grain);
    float rough = 0.86;
    // High water: the top of the barnacles, wavy round the pile and a little different on each.
    float wob = mix(0.5, pierNoise(vec2(s * 3.1, 7.9 + pile * 9.0)), mid);
    float high = ${f(B.highWater)} + 0.16 * (pile - 0.5) + 0.08 * (wob - 0.5);
    float damp = 1.0 - smoothstep(high, high + ${f(B.damp)}, h);
    col *= 1.0 - 0.34 * damp;
    rough = mix(rough, 0.58, damp);
    // Below the damp band (a coherent branch: most of a pile's height skips it).
    if (h < high + 0.6 + soft) {
      // Barnacle crust: pale and rough, with dark gaps between the shells.
      float crust = 1.0 - smoothstep(high - 0.03 - soft, high + 0.03 + soft, h);
      float spots = mix(0.5, smoothstep(0.3, 0.7, pierNoise(vec2(s * 24.0, wp.y * 24.0))), fine);
      col = mix(col, mix(vec3(0.15, 0.145, 0.13), vec3(0.44, 0.43, 0.4), spots), crust);
      rough = mix(rough, 0.93, crust);
      // Mussel beds: blue-black clumps, wet and glossy.
      float clump = mix(0.5, pierNoise(vec2(s * 9.0, wp.y * 7.0) + 3.7), fine);
      float musselTop = ${f(B.mussel)} + 0.12 * (pile - 0.5) + 0.1 * (wob - 0.5);
      float mussel = 1.0 - smoothstep(musselTop - 0.04 - soft, musselTop + 0.04 + soft, h);
      col = mix(col, mix(vec3(0.018, 0.02, 0.028), vec3(0.06, 0.06, 0.065), clump), mussel);
      rough = mix(rough, 0.32 + 0.2 * clump, mussel);
      // Green weed and slime at the water, the glossiest of all.
      float weedTop = ${f(B.weed)} + 0.1 * (wob - 0.5);
      float weed = 1.0 - smoothstep(weedTop - 0.04 - soft, weedTop + 0.04 + soft, h);
      col = mix(col, vec3(0.04, 0.05, 0.024) * (0.8 + 0.4 * clump), weed);
      rough = mix(rough, 0.24, weed);
    }
    diffuseColor.rgb = col;
    roughnessFactor = rough;
    metalnessFactor = 0.0;`;
}

/** The vertex GLSL of the picket LOD (in <common>). Exported for the spec. */
export function picketVertexGlsl() {
  return /* glsl */ `
float pierPicketHash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
// A picket narrower than a pixel: a stable share of the pickets (as many as its width in pixels) is
// kept, each widened to about a pixel; the rest fold to their centre line (no fragments).
vec3 pierPicket(vec3 p, float code) {
  vec3 halfW = vec3(${f(PICKET_HALF)}, 0.0, ${f(PICKET_HALF)}) * (code < ${f(PICKET + 0.5)} ? -1.0 : 1.0);
  vec3 centre = p - halfW;
  float depth = max(-(modelViewMatrix * vec4(centre, 1.0)).z, 0.05);
  float wpx = ${f(PICKET_WIDTH)} * projectionMatrix[1][1] * ${f(PICKET_SCREEN_PX / 2)} / depth;
  if (wpx >= 1.0) return p;
  float w = max(wpx, 0.02);
  float keep = clamp((w - 0.9375 * pierPicketHash(floor(centre.xz * 5.0 + 0.5))) * 8.0 + 0.5, 0.0, 1.0);
  return centre + halfW * (keep / w);
}`;
}

// The pane finish as it was (central-bulkheads.js, before this module): kept byte for byte.
const PANE_GLSL = /* glsl */ `
        float grazing = 1.0 - clamp(abs(dot(normal, normalize(vViewPosition))), 0.0, 1.0);
        diffuseColor.rgb += vec3(.16,.18,.20) * pow(grazing, 2.5);
        roughnessFactor = .24;
        metalnessFactor = 0.0;`;

/** The program cache key: one program for every material of the same finish on a page. */
export function pierFinishKey({weather = false, waterY = 0} = {}) {
  return weather ? `south-waterfront-pier-finish:v3:${f(waterY)}` : 'south-waterfront-pier-finish:panes';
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
    .replace('#include <common>', '#include <common>\nattribute float pierPane;\nvarying float paneWeight;\nvarying vec3 vPierWorld;\nvarying vec3 vPierNormal;' + picketVertexGlsl())
    .replace('#include <begin_vertex>', `#include <begin_vertex>
if (pierPane > ${f(PICKET - 0.5)} && pierPane < ${f(PICKET + 1.5)}) transformed = pierPicket(transformed, pierPane);
paneWeight = pierPane;
vPierWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
vPierNormal = mat3(modelMatrix) * objectNormal;`);
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', '#include <common>\nvarying float paneWeight;\nvarying vec3 vPierWorld;\nvarying vec3 vPierNormal;' + NOISE)
    .replace('#include <lights_physical_fragment>', `
      // Metres per pixel, taken before the branches (derivatives are undefined inside divergent ones).
      float pierPx = max(length(dFdx(vPierWorld)), length(dFdy(vPierWorld)));
      if (paneWeight > 0.5 && paneWeight < 1.5) {${PANE_GLSL}
      } else if (paneWeight > ${f(RAIL - 0.5)} && paneWeight < ${f(PICKET + 1.5)}) {${railGlsl()}
      } else if (paneWeight > ${f(PILE - 0.5)} && paneWeight < ${f(PILE + 0.5)}) {${pileGlsl(waterY)}
      } else if (paneWeight > 1.5) {${weatherGlsl(waterY)}
      }
      #include <lights_physical_fragment>
    `);
  return shader;
}
