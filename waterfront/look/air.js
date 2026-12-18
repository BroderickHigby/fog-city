// The bay's colour far out and the texture of the far shores (waterfront/look/index.js).
//
//   const air = installAir(scene);        // once the atmosphere exists (look.attach)
//   air.set({ fresnelFar, body, town });  // every frame, from settings.air[weather]
//
// Both are small additions to the atmosphere's own shaders, made by text at known anchors before
// the programs compile. If an anchor is missing the shader is left as it was (one warning).
//
// Water: a flat mirror turns the bay white toward the horizon. Real water roughened by the wind
// shows the sky at a spread of angles, so far out the mirror share is lower and the bay keeps its
// own deep blue-green (Commons aerials of the Golden Gate and downtown). `fresnelFar` caps it.
// Shores: the East Bay flats and the lower hills (Oakland, Berkeley, Richmond, Alameda) and the
// San Bruno side are built land in the photographs: a street grid, pale and terracotta roofs and
// yard trees. They are drawn here from world position, faded to their average where a block
// shrinks under a few pixels (no shimmer). The upper ridges stay grass, brush and trees.
import * as T from 'three';

const WATER_PARS = 'uniform vec3 uWaterDeep;';
const WATER_F = 'float F = 0.02 + 0.98 * pow(1.0 - NdV, 5.0);';
const WATER_BODY = 'vec3 col = mix(body, refl,';

const LAND_PARS = 'uniform vec4 uLandAir;';
const LAND_ANCHOR = 'vec3 nRelief = normalize(vec3(n.x * 2.1, n.y, n.z * 2.1));';
const LAND_LOWHAZE = 'fogF = max(fogF, low * smoothstep(1500.0, 26000.0, dist) * 0.7);';

// Built land: ids below, then filtered by height and slope in the shader.
export const TOWN_GLSL = /* glsl */ `
  {
    vec2 q = vLandXZ;
    // East of the bay's middle (x > 6 km from the Ferry Building) and the San Bruno side (z > 8 km).
    float east = smoothstep(5600.0, 7400.0, q.x);
    float south = smoothstep(7600.0, 9200.0, q.y) * (1.0 - smoothstep(-2000.0, 1000.0, q.x));
    float area = max(east, south) * (1.0 - marin) * (1.0 - built) * (1.0 - lamp) * (1.0 - leafy);
    vec4 nz = texture2D(tCloud, q / 5200.0);
    // Houses climb the hills to about 250 m; the ridges above are parkland.
    float line = 210.0 + (nz.r - 0.5) * 180.0;
    float low = 1.0 - smoothstep(line - 50.0, line + 40.0, vHeight);
    float flatGround = 1.0 - smoothstep(0.16, 0.42, steep);
    float town = area * low * mix(0.35, 1.0, flatGround) * uLookTown.x;
    // Derivatives first, outside the branch (they are undefined in non-uniform control flow).
    // The grid turns by district.
    float ang = mix(-0.28, 0.34, nz.g);
    float ca = cos(ang), sa = sin(ang);
    vec2 g = vec2(ca * q.x - sa * q.y, sa * q.x + ca * q.y);
    vec2 cell = g / vec2(124.0, 92.0);
    vec2 fw = fwidth(cell);
    vec2 lot = g / vec2(12.5, 30.0);
    vec2 lfw = fwidth(lot);
    if (town > 0.002) {
      vec2 f = abs(fract(cell) - 0.5);
      float sw = 0.075;
      vec2 st = smoothstep(0.5 - sw - fw, 0.5 - sw + fw, f);
      float street = max(st.x, st.y);
      float blockDetail = 1.0 - smoothstep(0.12, 0.34, max(fw.x, fw.y));
      vec2 bid = floor(cell);
      float hb = fract(sin(dot(bid, vec2(12.9898, 78.233))) * 43758.5453);
      // lots: about 12 x 30 m, each its own roof
      float hl = fract(sin(dot(floor(lot), vec2(39.3468, 11.1350))) * 24634.6345);
      float lotDetail = 1.0 - smoothstep(0.35, 0.9, max(lfw.x, lfw.y));
      // roofs: mostly grey and beige, some white, some terracotta, a few dark
      vec3 roof = mix(vec3(0.13, 0.125, 0.118), vec3(0.22, 0.205, 0.19), hl);
      roof = mix(roof, vec3(0.33, 0.325, 0.31), step(0.88, hl) * 0.8);   // white stucco and membrane
      roof = mix(roof, vec3(0.24, 0.14, 0.095), step(0.72, hl) * (1.0 - step(0.8, hl)));  // tile roofs
      roof = mix(roof, vec3(0.09, 0.09, 0.095), step(0.95, hl));           // tar and dark shingle
      // yard and street trees, thicker in the hills and in some districts
      float leafN = texture2D(tCloud, q / 210.0).b + (hl - 0.5) * 0.2;
      float leafy2 = 0.3 * (1.0 - flatGround) + 0.18 * nz.b;
      float trees = smoothstep(0.66 - leafy2, 0.9 - leafy2, leafN);
      vec3 leaf = vec3(0.04, 0.058, 0.03);
      vec3 lotC = mix(roof, leaf, trees * 0.85);
      // Districts read at any distance: leafy patches, pale flats of stucco and concrete, the odd park.
      vec4 dz = texture2D(tCloud, q / 1500.0 + 0.37);
      float district = smoothstep(0.3, 0.75, dz.r);
      vec3 blockAvg = mix(vec3(0.14, 0.135, 0.126), vec3(0.25, 0.243, 0.232), district);
      blockAvg = mix(blockAvg, leaf, clamp(0.14 + 0.35 * (1.0 - flatGround) + 0.6 * smoothstep(0.5, 0.8, dz.g), 0.0, 0.85));
      // commercial and port blocks near the shore: wide pale-grey roofs, no trees
      float shoreLow = 1.0 - smoothstep(10.0, 45.0, vHeight);
      float works = mix(0.2, step(0.8, hb), blockDetail) * shoreLow;   // its average where blocks are sub-pixel
      lotC = mix(lotC, vec3(0.27, 0.27, 0.265) * (0.85 + 0.3 * hl), works);
      blockAvg = mix(blockAvg, vec3(0.22, 0.22, 0.215), works);
      vec3 blockC = mix(blockAvg, lotC, lotDetail);
      vec3 streetC = vec3(0.075, 0.075, 0.08);
      vec3 townC = mix(blockC, streetC, street * 0.9);
      townC = mix(mix(blockAvg, streetC, 0.2), townC, blockDetail);
      townC *= mix(1.0, 0.92 + 0.16 * hb, blockDetail);
      albedo = mix(albedo, townC, town * 0.9);
      if (uLookTown.z > 0.5) albedo = mix(albedo, vec3(1.0, 0.0, 0.0), town);   // ?lookDebug=town
    }
    // Wild land outside Marin's surveyed cover (the East Bay ridges, Angel Island, San Bruno):
    // oak, bay and eucalyptus groves in the folds and on the faces that look north, grass between.
    float wild = (1.0 - marin) * (1.0 - built) * (1.0 - lamp) * (1.0 - leafy) * (1.0 - min(1.0, town * 1.4))
      * smoothstep(6.0, 30.0, vHeight) * step(450.0, length(q - uIsle)) * uLookTown.x;
    if (wild > 0.002) {
      float grove = texture2D(tCloud, q / 520.0).g * 0.65 + texture2D(tCloud, q / 1900.0 + 0.5).r * 0.35;
      grove += -n.z * 0.35 + (vShade - 0.9) * 0.6;      // north faces and folds hold the trees
      float trees = smoothstep(0.4, 0.62, grove);
      vec3 grass = mix(vec3(0.13, 0.135, 0.06), vec3(0.2, 0.17, 0.085), smoothstep(0.3, 0.7, nz.a));
      vec3 wildC = mix(grass, vec3(0.032, 0.05, 0.026), trees);
      albedo = mix(albedo, wildC * (0.8 + 0.4 * clamp(dot(albedo, vec3(0.3, 0.6, 0.1)) / 0.15, 0.5, 1.5)), wild * 0.7);
    }
  }
`;

function replaceOnce(src, anchor, by) {
  return src.includes(anchor) ? src.replace(anchor, by) : null;
}

export function patchWaterShader(src) {
  let out = replaceOnce(src, WATER_PARS, `${WATER_PARS}\nuniform vec4 uLookWater; // far mirror cap, body gain`);
  out = out && replaceOnce(out, WATER_F, `${WATER_F}\n  F = min(F, mix(1.0, uLookWater.x, smoothstep(250.0, 4500.0, dist)));`);
  out = out && replaceOnce(out, WATER_BODY, `body *= uLookWater.y;\n  ${WATER_BODY}`);
  return out;
}

export function patchLandShader(src) {
  let out = replaceOnce(src, LAND_PARS, `${LAND_PARS}\nuniform vec4 uLookTown; // town strength, low sea-haze scale`);
  out = out && replaceOnce(out, LAND_ANCHOR, `${TOWN_GLSL}\n  ${LAND_ANCHOR}`);
  out = out && replaceOnce(out, LAND_LOWHAZE, 'fogF = max(fogF, low * smoothstep(1500.0, 26000.0, dist) * 0.7 * uLookTown.y);');
  return out;
}

export function installAir(scene) {
  const water = { value: new T.Vector4(1, 1, 0, 0) };
  const town = { value: new T.Vector4(0, 1, 0, 0) };
  const done = { water: false, land: false };
  function patch(name, key, fn, uniformName, uniform) {
    const mesh = scene?.getObjectByName(name);
    const m = mesh?.material;
    if (!m?.fragmentShader || !m.uniforms) return;
    const next = fn(m.fragmentShader);
    if (!next) { console.warn(`[look] ${name}: shader anchor not found; left as it was`); done[key] = 'skipped'; return; }
    m.fragmentShader = next;
    m.uniforms[uniformName] = uniform;
    m.needsUpdate = true;
    done[key] = true;
  }
  patch('atmosphere-water', 'water', patchWaterShader, 'uLookWater', water);
  patch('atmosphere-landforms', 'land', patchLandShader, 'uLookTown', town);
  return {
    set({ fresnelFar = 1, body = 1, town: t = 0, lowHaze = 1, debug = 0 } = {}) {
      water.value.set(fresnelFar, body, 0, 0);
      town.value.set(t, lowHaze, debug, 0);
    },
    info: () => ({ ...done, fresnelFar: water.value.x, town: town.value.x }),
  };
}
