// Aquatic Park surfaces: drawn in the shader from world position, so no image is loaded.
//
//   materials = { ...createMaterials(), ...createShoreMaterials(), ...createAquaticMaterials() }   (marina-landmarks/index.js)
//   setWeather: setAquaticNight(shoreNight)
//
// apWalk   weathered grey promenade concrete: broad stains, aggregate speckle, darker rain streaks
// apSand   the cove beach: dry pale sand with drift ripples and footprints, a damp then a wet dark band, a
//          broken foam line at the water and a dark wrack line of kelp at the last high tide
// apShell  the museum's gleaming white render; at night a soft warm wash rises from the foot of each storey
// apGlass  dark reflective glass in the museum bays; panes painted with a warm vertex colour glow at night
// Photographs: Commons r01..r09 (work/aquatic-park/refs), SOURCES.md of aquatic-park-2.
import * as T from 'three';

/** Night level 0..1 shared by every Aquatic Park shader (SHORE_NIGHT in marina-landmarks/shore-sites.mjs). */
export const aquaticNight = { value: 0 };
const nightMaterials = new Set();
/** A material whose emissiveIntensity follows the night (`k` at full night). */
export function followNight(material, k = 1) { nightMaterials.add([material, k]); material.emissiveIntensity = aquaticNight.value * k; }
export function setAquaticNight(night = 0) {
  aquaticNight.value = night;
  for (const [m, k] of nightMaterials) m.emissiveIntensity = night * k;
  return night;
}

const NOISE = `
  varying vec3 apPoint;
  uniform float apNight;
  float apHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float apNoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(apHash(i), apHash(i + vec2(1, 0)), f.x), mix(apHash(i + vec2(0, 1)), apHash(i + vec2(1, 1)), f.x), f.y);
  }
  float apFbm(vec2 p) { return apNoise(p) * .55 + apNoise(p * 2.13 + 7.1) * .3 + apNoise(p * 4.7 + 3.3) * .15; }
`;

function worldShader(material, key, { fragment = '', emissive = '' }) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.apNight = aquaticNight;
    shader.vertexShader = 'varying vec3 apPoint;\n' + shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\napPoint = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    let f = NOISE + shader.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n' + fragment);
    if (emissive) f = f.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n' + emissive);
    shader.fragmentShader = f;
  };
  material.customProgramCacheKey = () => 'aquatic:' + key;
  return material;
}

/** The sand's levels over the drawn water (y 0): see site.mjs beachY. */
export const SAND_BANDS = Object.freeze({ foam: [-0.02, 0.12], wet: 0.75, damp: 1.3, wrack: [0.95, 1.12] });

export function createAquaticMaterials() {
  const std = (name, props) => {
    const m = new T.MeshStandardMaterial({ vertexColors: true, ...props });
    m.name = 'aquatic:' + name;
    return m;
  };
  const offset = { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 };
  const apWalk = worldShader(std('walk', { roughness: 0.93, metalness: 0, envMapIntensity: 0.3, ...offset }), 'walk', {
    fragment: `
      vec2 p = apPoint.xz;
      float near = 1.0 - smoothstep(0.08, 0.6, length(fwidth(p)));
      float stain = apFbm(p * 0.21), patchy = apFbm(p * 0.9 + 4.0);
      float speck = apHash(floor(p * 38.0)) * near;
      // Darker weathered patches, lighter worn tracks, a fine aggregate.
      float tone = 0.80 + 0.28 * stain + 0.10 * patchy - 0.12 * smoothstep(0.6, 0.85, apNoise(p * 0.55 + 2.0));
      tone += (speck - 0.5) * 0.07;
      // Rust-brown run-off stains and dark gum spots near the walking line.
      float rust = smoothstep(0.78, 0.92, apNoise(p * vec2(0.35, 1.6) + 9.0)) * 0.12;
      float spot = step(0.985, apHash(floor(p * 3.3) + 17.0)) * (1.0 - smoothstep(0.08, 0.16, length(fract(p * 3.3) - 0.5))) * near;
      diffuseColor.rgb *= tone * (1.0 - spot * 0.35);
      diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.02, 0.94, 0.84), rust);
    `,
  });
  const apSand = worldShader(std('sand', { roughness: 0.97, metalness: 0, envMapIntensity: 0.25, ...offset }), 'sand', {
    fragment: `
      vec2 p = apPoint.xz;
      float y = apPoint.y;
      float near = 1.0 - smoothstep(0.06, 0.5, length(fwidth(p)));
      float broad = apFbm(p * 0.12), fine = apNoise(p * 6.0);
      float wob = (apNoise(p * 0.45) - 0.5) * 0.12;
      float wet = 1.0 - smoothstep(${SAND_BANDS.wet.toFixed(2)} * 0.45, ${SAND_BANDS.wet.toFixed(2)}, y + wob);
      float damp = 1.0 - smoothstep(${SAND_BANDS.wet.toFixed(2)}, ${SAND_BANDS.damp.toFixed(2)}, y + wob);
      // Drift ripples in the dry sand, across the onshore wind.
      float ripple = sin(dot(p, vec2(0.6, 1.9)) * 4.2 + apNoise(p * 0.8) * 5.0) * 0.5 + 0.5;
      // Footprints: a few soft hollows per square metre, more of them at the top of the beach by the steps.
      vec2 cell = floor(p * 1.7), f = fract(p * 1.7) - 0.5;
      float h = apHash(cell);
      float density = 0.18 + 0.5 * smoothstep(1.1, 2.6, y);
      vec2 q = f - (vec2(apHash(cell + 3.1), apHash(cell + 5.7)) - 0.5) * 0.5;
      float a = apHash(cell + 9.0) * 6.283;
      q = mat2(cos(a), -sin(a), sin(a), cos(a)) * q;
      float print = step(1.0 - density, h) * (1.0 - smoothstep(0.05, 0.13, length(q * vec2(2.6, 1.0)))) * near * (1.0 - damp);
      float tone = (0.92 + 0.13 * broad + 0.05 * fine) * mix(1.0, 0.93 + 0.07 * ripple, near * (1.0 - damp));
      tone *= 1.0 - print * 0.16;
      vec3 c = diffuseColor.rgb * tone;
      // Paler and cooler where the sand dries highest; damp then dark wet sand toward the water.
      c = mix(c, c * vec3(1.04, 1.03, 1.0), smoothstep(1.4, 2.8, y) * 0.6);
      c = mix(c, c * vec3(0.80, 0.78, 0.76), damp * 0.55);
      c = mix(c, vec3(0.36, 0.32, 0.26) * (0.9 + 0.2 * broad), wet * 0.8);
      // The wrack line: dark kelp and drift in a broken band.
      float wrackBand = smoothstep(${SAND_BANDS.wrack[0].toFixed(2)}, ${SAND_BANDS.wrack[0].toFixed(2)} + 0.05, y + wob * 0.5)
        * (1.0 - smoothstep(${SAND_BANDS.wrack[1].toFixed(2)} - 0.05, ${SAND_BANDS.wrack[1].toFixed(2)}, y + wob * 0.5));
      float kelp = wrackBand * smoothstep(0.55, 0.75, apNoise(p * vec2(2.5, 2.5) + 31.0)) * (0.5 + 0.5 * near);
      c = mix(c, vec3(0.16, 0.15, 0.08), kelp * 0.8);
      // The foam line where the last wave ran up, broken and lacy.
      float lace = smoothstep(0.3, 0.62, apNoise(p * vec2(0.7, 0.7) + 12.0) + apNoise(p * 5.0) * 0.25);
      float foam = smoothstep(${SAND_BANDS.foam[0].toFixed(2)}, ${SAND_BANDS.foam[0].toFixed(2)} + 0.03, y + wob * 0.3)
        * (1.0 - smoothstep(${SAND_BANDS.foam[1].toFixed(2)} - 0.04, ${SAND_BANDS.foam[1].toFixed(2)}, y + wob * 0.3));
      c = mix(c, vec3(0.88, 0.89, 0.86), foam * lace * 0.85);
      diffuseColor.rgb = c;
    `,
  });
  // The museum's walls: a gleaming, slightly glossy white render.
  const apShell = worldShader(std('shell', { roughness: 0.5, metalness: 0, envMapIntensity: 0.75, emissive: new T.Color(0xffe4c2), emissiveIntensity: 1 }), 'shell', {
    fragment: `
      float grime = apFbm(apPoint.xz * 0.3 + apPoint.y * 0.2);
      diffuseColor.rgb *= 0.96 + 0.05 * grime;
    `,
    // Uplights at the foot of each storey (museum floor y 3.8: decks at +4.48, +9.1, +11.04, +15.39).
    emissive: `
      float hy = apPoint.y - 3.8;
      float base = hy < 4.48 ? 0.0 : hy < 9.1 ? 4.48 : hy < 11.04 ? 9.1 : hy < 15.39 ? 11.04 : 15.39;
      float wash = exp(-(hy - base) * 0.75) * 0.55 + 0.06;
      totalEmissiveRadiance *= apNight * wash;
    `,
  });
  const apGlass = worldShader(std('glass', { roughness: 0.05, metalness: 0.55, envMapIntensity: 1.5, emissive: new T.Color(0xffc98a), emissiveIntensity: 1 }), 'glass', {
    emissive: `totalEmissiveRadiance *= apNight * 0.9 * step(vColor.b + 0.004, vColor.r);`,
  });
  return { apWalk, apSand, apShell, apGlass };
}

/**
 * A quad with a colour at each corner (soft shadows at the kerb and the risers, sand blown onto the
 * walk), seen from the side `dir` points to. Writes straight into a geometry.js Builder.
 */
export function shadedQuad(builder, pts, cols, dir) {
  const [a, b, c] = pts;
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
  const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
  const order = nx * dir[0] + ny * dir[1] + nz * dir[2] < 0 ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3];
  for (const k of order) {
    builder.p.push(pts[k][0], pts[k][1], pts[k][2]);
    builder.c.push(cols[k][0], cols[k][1], cols[k][2]);
  }
}

const FALLBACK = { apWalk: 'ground', apSand: 'sand', apShell: 'matte', apGlass: 'glass', lit: 'matte' };
/**
 * Make sure a geometry.js Kit has the Aquatic Park builders. A kit made without createAquaticMaterials (the node
 * specs) draws them with its plain builders instead: hidden aliases, so Kit.build makes no extra mesh.
 */
export function ensureAquatic(kit) {
  for (const [k, fb] of Object.entries(FALLBACK)) {
    if (!kit.b[k]) Object.defineProperty(kit.b, k, { value: kit.b[fb], enumerable: false, configurable: true });
  }
  return kit;
}
