// Textured deck tops for wharves, piers and floats: weathered pier timber and marine concrete.
// Each set is a tileable colour + normal + ORM (R occlusion, G roughness, B metalness) trio that
// covers DECK_TILE_M[kind] metres per repeat. The three maps of a kind are loaded once and shared
// by every material that uses them.
//
// Two ways to use a set:
//
// 1. New deck-top meshes (Fisherman's Wharf). A deck keeps its old flat colour as a vertex-colour
//    tint relative to the reference colour of its kind: tint = deck colour / DECK_FLAT[kind]. The
//    material divides the colour map by its own mean, so each deck keeps its old average colour.
//
//      const top = createDeckTop('timber');                 // one per surface kind
//      top.add(ring, holes, y, tintOf('#b3b0a2', 'timber')); // any number of decks
//      scene.add(top.mesh('Hyde Street Pier timber deck'));
//
// 2. An existing vertex-colour mesh (south waterfront, Marina harbor). The mesh keeps its geometry,
//    material name and vertex colours; deckUVs() adds world-metre UVs (deck tops follow their own
//    run, other faces a planar projection) and useDeckMaps() adds the maps as detail relative to
//    the set's mean, so each part keeps its old average colour (times `gain`).
//
//      deckUVs(geometry, 'concrete', [{start, end, origin: ring[0], axis: deckAxis(ring)}]);
//      useDeckMaps(material, 'concrete', {gain: 0.9});
//
// 3. A surface that already has its own colour map (the Hyde Street Pier's surveyed plan map, a few
//    pixels per metre). The plan map stays; useDeckDetail() multiplies a set over it from world x/z,
//    relative to the set's mean, and adds the set's normal and roughness.
//
//      useDeckDetail(material, 'asphalt', {worldAxis: [0.69, 0.72]});
//
// Sources and licences: SOURCES.md in this folder.
import * as T from 'three';
import { waitForSurfaceMaps } from '../air-perf/texture-gate.js';
import { pageQuality } from '../load-time/quality.js';
import {Builder, rgb, triangulate} from '../marina-landmarks/geometry.js';

// How near a vertex colour must be to skipColor: a phone or tablet keeps it to 0.0005 (air-perf/thin-lists.js).
const SAME_COLOR = pageQuality.handheld ? '0.001' : '0.0005';

/** World metres covered by one repeat of each set (square tiles). */
export const DECK_TILE_M = Object.freeze({timber: 4.5, concrete: 4, asphalt: 4.04});
/**
 * The average colour a deckMaterial() of each kind shows: the flat stand-in until the maps have
 * loaded, and the mean of the textured result after (the colour map is divided by its own mean).
 * Timber and concrete equal DECK_FLAT, so a deck is as bright as it was when it was flat.
 */
export const DECK_MEAN = Object.freeze({timber: '#918778', concrete: '#a6a196', boardwalk: '#665d52', asphalt: '#85827e'});
/** Linear-light mean of each colour map, per channel (measured by the generator, meta.json). */
export const DECK_MEAN_LINEAR = Object.freeze({timber: [0.2384, 0.2016, 0.15], concrete: [0.3003, 0.2832, 0.2349], asphalt: [0.2396, 0.2247, 0.2116]});
/** The old flat deck colour of each kind. A deck of this colour gets tint 1. */
export const DECK_FLAT = Object.freeze({timber: '#918778', concrete: '#a6a196'});

// Literal URLs so the bundler finds and hashes each file.
const FILES = {
  timber: [new URL('./timber-deck_albedo.webp', import.meta.url), new URL('./timber-deck_normal.webp', import.meta.url), new URL('./timber-deck_orm.webp', import.meta.url)],
  concrete: [new URL('./marine-concrete_albedo.webp', import.meta.url), new URL('./marine-concrete_normal.webp', import.meta.url), new URL('./marine-concrete_orm.webp', import.meta.url)],
  // Pale, oxidised asphalt: the wearing course on the Hyde Street Pier (detail under its plan map).
  asphalt: [new URL('./pier-asphalt_albedo.webp', import.meta.url), new URL('./pier-asphalt_normal.webp', import.meta.url), new URL('./pier-asphalt_orm.webp', import.meta.url)],
  // The Pier 39 boardwalk keeps its own 2.56 m x 8 m map and its surveyed UV.
  boardwalk: [new URL('../pier39/timber.webp', import.meta.url), new URL('../pier39/timber-normal.webp', import.meta.url), new URL('../pier39/timber-orm.webp', import.meta.url)],
};

/** Vertex-colour tint for a deck whose old flat colour was `hex`, relative to DECK_FLAT[kind]. */
export function tintOf(hex, kind) {
  const a = rgb(hex), b = rgb(DECK_FLAT[kind]);
  return [a[0] / b[0], a[1] / b[1], a[2] / b[2]];
}

/** Unit vector [x, z] along the longest edge of a ring: the run of a pier or a float. */
export function deckAxis(ring) {
  let best = 0, ax = 1, az = 0;
  for (let i = 0; i < ring.length; i++) {
    const [x, z] = ring[i], [xx, zz] = ring[(i + 1) % ring.length], len = Math.hypot(xx - x, zz - z);
    if (len > best) { best = len; ax = (xx - x) / len; az = (zz - z) / len; }
  }
  return [ax, az];
}

// One set of textures per kind, shared by every material (one upload per map, not per module).
const shared = {};
function deckMaps(kind) {
  if (shared[kind]) return shared[kind];
  const loader = new T.TextureLoader();
  const textures = [];
  const ready = Promise.all(FILES[kind].map((url, i) => new Promise((resolve, reject) => {
    const texture = loader.load(url.href, resolve, undefined, reject);
    texture.wrapS = texture.wrapT = T.RepeatWrapping;
    texture.anisotropy = 8;
    if (i === 0) texture.colorSpace = T.SRGBColorSpace;
    textures[i] = texture;
  }))).then(async () => {
    if (!await waitForSurfaceMaps(textures)) throw Error('Unavailable deck scan: ' + kind);
    return textures;
  });
  return (shared[kind] = ready);
}

// Large-scale tone and damp patches from world position. They break the repeat on a deck that
// is hundreds of metres long and cost no texture. Same pattern as marina terrainCover().
// `deckSkip` marks fragments whose vertex colour is excluded (see useDeckMaps skipColor).
const MACRO_HEAD = /* glsl */ `
  varying vec2 deckWorldXZ;
  float deckDamp = 0.0;
  bool deckSkip = false;
  float deckHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float deckNoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(deckHash(i), deckHash(i + vec2(1, 0)), f.x), mix(deckHash(i + vec2(0, 1)), deckHash(i + vec2(1, 1)), f.x), f.y);
  }`;
const MACRO_COLOR = /* glsl */ `
  if (!deckSkip) {
    vec2 dp = deckWorldXZ;
    float broad = deckNoise(dp * 0.031 + 17.3), mid = deckNoise(dp * 0.097 + 3.1), small = deckNoise(dp * 0.43 + 1.7);
    float wide = deckNoise(mat2(0.8, 0.6, -0.6, 0.8) * dp * 0.058 + 41.9);
    diffuseColor.rgb *= 0.82 + 0.17 * broad + 0.10 * wide + 0.07 * mid + 0.03 * small;
    diffuseColor.rgb *= mix(vec3(1.025, 1.0, 0.965), vec3(0.975, 1.0, 1.035), 0.5 * (mid + wide));
    deckDamp = smoothstep(0.56, 0.74, 0.55 * broad + 0.45 * deckNoise(dp * 0.21 + 9.7));
    diffuseColor.rgb *= 1.0 - 0.11 * deckDamp;
  }`;

// Past about 12 m the colour map is blended half and half with a second sample of itself, 2.7 times
// larger and turned 27 degrees. The square repeat of a tile then stops reading as a grid on a long
// deck seen at a low angle. Used for the sets without a direction (concrete, asphalt), not for boards.
const FAR_UV = /* glsl */ `(mat2(0.3297, 0.1680, -0.1680, 0.3297) * `, FAR_MIX = /* glsl */ `0.5 * smoothstep(12.0, 30.0, length(vViewPosition))`;
const FAR_MAP = T.ShaderChunk.map_fragment.replace('diffuseColor *= sampledDiffuseColor;', /* glsl */ `
    sampledDiffuseColor = mix(sampledDiffuseColor, texture2D(map, ${FAR_UV}vMapUv + vec2(0.37, 0.61))), ${FAR_MIX});
    diffuseColor *= sampledDiffuseColor;`);
/** True for the sets that have no direction: their far view gets the second, larger sample. */
const farKind = (kind) => kind === 'concrete' || kind === 'asphalt';

/**
 * Adds the world-space tone variation (and, optionally, an excluded vertex colour) to a material,
 * after any onBeforeCompile it already has. `skipColor` [r, g, b] (linear vertex colour): those
 * fragments keep the plain colour, normal and roughness they had before the maps.
 */
function withMacro(material, {macro = true, skipColor = null, skipRoughness = 0.9, worldUV = null, detail = null, far = false} = {}) {
  const previous = material.onBeforeCompile, cache = material.customProgramCacheKey;
  // worldUV {kind, axis}: map UVs from world x/z in the shader, for merged meshes that carry no uv attribute.
  const f = (v) => (+v).toFixed(6);
  const uvFromWorld = worldUV ? /* glsl */ `
    {
      vec2 deckP = (modelMatrix * vec4(transformed, 1.0)).xz / ${f(DECK_TILE_M[worldUV.kind])};
      float deckAlong = dot(deckP, vec2(${f(worldUV.axis[0])}, ${f(worldUV.axis[1])})), deckAcross = dot(deckP, vec2(${f(-worldUV.axis[1])}, ${f(worldUV.axis[0])}));
      vec2 deckUv = ${worldUV.kind === 'concrete' ? 'vec2(deckAcross, deckAlong)' : 'vec2(deckAlong, deckAcross)'};
      ${worldUV.keepMap ? '' : `#ifdef USE_MAP
        vMapUv = deckUv;
      #endif`}
      #ifdef USE_NORMALMAP
        vNormalMapUv = deckUv;
      #endif
      #ifdef USE_AOMAP
        vAoMapUv = deckUv;
      #endif
      #ifdef USE_ROUGHNESSMAP
        vRoughnessMapUv = deckUv;
      #endif
    }` : '';
  const skip = skipColor ? /* glsl */ `
    #ifdef USE_COLOR
      deckSkip = all(lessThan(abs(vColor.rgb - vec3(${skipColor.map((v) => v.toFixed(4)).join(', ')})), vec3(${SAME_COLOR})));
    #endif
    if (deckSkip) diffuseColor.rgb = vec3(1.0);` : '';
  // detail {kind, axis, uniforms}: a set's colour map multiplied over the material's own map, from world x/z.
  const detailHead = detail ? '\nuniform sampler2D deckDetailMap;\nuniform float deckDetailOn;' : '';
  const detailColor = detail ? /* glsl */ `
    {
      vec2 deckDp = deckWorldXZ / ${f(DECK_TILE_M[detail.kind])};
      vec2 deckDuv = vec2(dot(deckDp, vec2(${f(detail.axis[0])}, ${f(detail.axis[1])})), dot(deckDp, vec2(${f(-detail.axis[1])}, ${f(detail.axis[0])})));
      vec3 deckD = texture2D(deckDetailMap, deckDuv).rgb;
      ${farKind(detail.kind) ? `deckD = mix(deckD, texture2D(deckDetailMap, ${FAR_UV}deckDuv + vec2(0.37, 0.61))).rgb, ${FAR_MIX});` : ''}
      deckD /= vec3(${DECK_MEAN_LINEAR[detail.kind].map(f).join(', ')});
      diffuseColor.rgb *= max(mix(vec3(1.0), deckD, deckDetailOn), vec3(0.0));
    }` : '';
  material.onBeforeCompile = function (shader, renderer) {
    previous.call(this, shader, renderer);
    if (detail) Object.assign(shader.uniforms, detail.uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 deckWorldXZ;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\ndeckWorldXZ = (modelMatrix * vec4(transformed, 1.0)).xz;' + uvFromWorld);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + MACRO_HEAD + detailHead)
      .replace('#include <map_fragment>', (far ? FAR_MAP : '#include <map_fragment>') + '\n' + skip + detailColor)
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + (macro ? MACRO_COLOR : ''))
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = deckSkip ? ${skipRoughness.toFixed(3)} : clamp(roughnessFactor * (1.0 - 0.2 * deckDamp), 0.04, 1.0);`)
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nif (deckSkip) normal = nonPerturbedNormal;');
  };
  const key = `deck-surface-macro${macro ? '' : '-flat'}${skipColor ? '-skip' + skipColor.join('_') : ''}${worldUV ? `-world-${worldUV.kind}-${worldUV.axis.map(f).join('_')}${worldUV.keepMap ? '-keepmap' : ''}` : ''}${detail ? '-detail-' + detail.kind : ''}${far ? '-far' : ''}`;
  material.customProgramCacheKey = () => cache.call(material) + '|' + key;
  return material;
}

// One-pixel pictures that change nothing. With them a deck has its final shader program from the start, and the
// loaded maps only take their place. Without them each deck needed a second program when its maps came, at the first
// frames of a drive: 0.2 to 0.3 s each on a player's first visit (Mac, 2026-12-24).
let plain = null;
const pixel = (r, g, b, colorSpace = T.NoColorSpace) => {
  const t = new T.DataTexture(new Uint8Array([r, g, b, 255]), 1, 1);
  t.colorSpace = colorSpace; t.needsUpdate = true;
  return t;
};
function holdPlaces(material) {
  plain ??= {map: pixel(255, 255, 255, T.SRGBColorSpace), normal: pixel(128, 128, 255), orm: pixel(255, 255, 255)};
  material.map ??= plain.map;
  material.normalMap ??= plain.normal;
  material.aoMap ??= plain.orm;
  material.roughnessMap ??= plain.orm;
  material.needsUpdate = true;
}

function attach(material, maps, {map = true} = {}) {
  // (a material that went without its places, as in a test, needs its program made again)
  if ((map && !material.map) || !material.normalMap || !material.aoMap || !material.roughnessMap) material.needsUpdate = true;
  if (map) material.map = maps[0];
  material.normalMap = maps[1];
  material.aoMap = material.roughnessMap = maps[2];
  material.roughness = 1;
}

/**
 * A MeshStandardMaterial for one deck kind. It starts as the old flat look (DECK_MEAN[kind],
 * roughness 0.92) and switches to the three maps when all of them have loaded, so a deck is
 * never drawn black and keeps its old average brightness. `vertexColors` carries the per-deck tint. Set `macro: false` to drop the
 * world-space tone variation.
 */
export function deckMaterial(kind, {vertexColors = true, macro = true, anisotropy = 8, ...params} = {}) {
  if (!FILES[kind]) throw Error(`deckMaterial: unknown kind "${kind}"`);
  const material = new T.MeshStandardMaterial({color: DECK_MEAN[kind], roughness: 0.92, metalness: 0, envMapIntensity: 0.6, vertexColors, ...params});
  material.name = 'deck-surface:' + kind;
  if (macro || farKind(kind)) withMacro(material, {macro, far: farKind(kind)});
  if (typeof document !== 'undefined' && document.createElementNS) {
    holdPlaces(material);
    deckMaps(kind).then((maps) => {
      for (const map of maps) map.anisotropy = Math.max(map.anisotropy, anisotropy);
      // The colour map is divided by its own mean, so the textured deck averages DECK_MEAN[kind]
      // (the old flat colour) times its vertex tint. Kinds without a recorded mean show the map as it is.
      const mean = DECK_MEAN_LINEAR[kind];
      if (mean) material.color.setRGB(material.color.r / mean[0], material.color.g / mean[1], material.color.b / mean[2]);
      else material.color.set(0xffffff);
      attach(material, maps);
    }, () => {});
  }
  return material;
}

/**
 * Puts a deck set on an existing vertex-colour material as detail relative to the set's mean:
 * once the maps have loaded, material.color = gain / DECK_MEAN_LINEAR[kind], so a part keeps its
 * old vertex colour on average (times gain) and gains the scan's variation, normal and roughness.
 * The material keeps its name and its other settings. Until the maps load nothing changes.
 * The geometry needs a uv attribute in metres / DECK_TILE_M[kind] (deckUVs), or pass
 * `worldAxis` [x, z] (the deck's run) to map from world x/z in the shader instead: for merged
 * meshes without UVs whose faces all look up.
 */
export function useDeckMaps(material, kind, {gain = 1, macro = true, skipColor = null, skipRoughness = material.roughness, worldAxis = null} = {}) {
  const mean = DECK_MEAN_LINEAR[kind];
  if (!mean) throw Error(`useDeckMaps: unknown kind "${kind}"`);
  withMacro(material, {macro, skipColor, skipRoughness, worldUV: worldAxis ? {kind, axis: worldAxis} : null, far: farKind(kind)});
  material.userData.deckSurface = kind;
  if (typeof document !== 'undefined' && document.createElementNS) {
    holdPlaces(material);
    deckMaps(kind).then((maps) => {
      material.color.setRGB(gain / mean[0], gain / mean[1], gain / mean[2]);
      attach(material, maps);
    }, () => {});
  }
  return material;
}

/**
 * Lays a deck set under a material that already has its own colour map (a plan map at a few pixels
 * per metre, on the mesh's own uv). The plan map stays in `material.map`. Once the set has loaded,
 * its colour map multiplies the result from world x/z, relative to the set's mean (so the average
 * colour stays as it was), and its normal and ORM maps go to the standard slots, also mapped from
 * world x/z. `worldAxis` [x, z] is the run of the surface; `strength` scales the colour detail
 * (1 = the scan's own contrast). The material keeps its name and colour. All faces must look up.
 */
export function useDeckDetail(material, kind, {strength = 1, macro = true, worldAxis = [1, 0]} = {}) {
  if (!DECK_MEAN_LINEAR[kind] || !FILES[kind]) throw Error(`useDeckDetail: unknown kind "${kind}"`);
  const uniforms = {deckDetailMap: {value: null}, deckDetailOn: {value: 0}};
  withMacro(material, {macro, worldUV: {kind, axis: worldAxis, keepMap: true}, detail: {kind, axis: worldAxis, uniforms}});
  material.userData.deckSurface = kind;
  material.userData.deckDetail = uniforms;
  if (typeof document !== 'undefined' && document.createElementNS) {
    holdPlaces(material); // (the plan map's place too: its owner puts it in when it has loaded)
    deckMaps(kind).then((maps) => {
      uniforms.deckDetailMap.value = maps[0];
      uniforms.deckDetailOn.value = strength;
      attach(material, maps, {map: false});
    }, () => {});
  }
  return material;
}

/**
 * World-metre UVs for an existing mesh: one UV unit = DECK_TILE_M[kind] metres. Faces that look up
 * are projected from above; walls run the texture's u up the wall and v along it, so pour joints
 * stand vertical. `ranges` lists vertex ranges [start, end) of deck tops that follow their own run
 * (origin [x, z], axis [x, z] along the run, as createDeckTop): their up-facing vertices get UVs
 * along and across the deck instead of world x/z.
 */
export function deckUVs(geometry, kind, ranges = []) {
  const tile = DECK_TILE_M[kind];
  if (!tile) throw Error(`deckUVs: unknown kind "${kind}"`);
  const p = geometry.attributes.position, n = geometry.attributes.normal, uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), nx = Math.abs(n.getX(i)), ny = Math.abs(n.getY(i)), nz = Math.abs(n.getZ(i));
    if (ny >= 0.7) { uv[i * 2] = x / tile; uv[i * 2 + 1] = z / tile; }
    else { uv[i * 2] = y / tile; uv[i * 2 + 1] = (nx >= nz ? z : x) / tile; }
  }
  for (const {start, end, origin: [x0, z0], axis: [ax, az]} of ranges) {
    for (let i = start; i < end; i++) {
      if (n.getY(i) < 0.7) continue;
      const dx = p.getX(i) - x0, dz = p.getZ(i) - z0;
      const along = (dx * ax + dz * az) / tile, across = (dz * ax - dx * az) / tile;
      uv[i * 2] = kind === 'concrete' ? across : along;
      uv[i * 2 + 1] = kind === 'concrete' ? along : across;
    }
  }
  geometry.setAttribute('uv', new T.BufferAttribute(uv, 2));
  return geometry;
}

/**
 * Collects flat deck tops of one kind and gives them world-scale UVs: one UV unit is
 * DECK_TILE_M[kind] metres, turned to each deck's own run.
 *  - timber: boards cross the deck (the texture's v, the board length, runs across the run);
 *  - concrete: pour joints cross the deck every 4 m along the run.
 */
export function createDeckTop(kind) {
  const builder = new Builder(), spans = [], tile = DECK_TILE_M[kind];
  if (!tile) throw Error(`createDeckTop: unknown kind "${kind}"`);
  return {
    builder,
    /** Add one deck top at height y. `tint` is a vertex colour (see tintOf). `axis` overrides the run direction. */
    add(ring, holes, y, tint = [1, 1, 1], axis = deckAxis(ring)) {
      const start = builder.p.length / 3;
      for (const tri of triangulate(ring, holes)) builder.triFacing(...tri.map(([x, z]) => [x, y, z]), tint, [0, 1, 0]);
      spans.push([start, builder.p.length / 3, ring[0][0], ring[0][1], axis[0], axis[1]]);
    },
    get triangles() { return builder.triangles; },
    geometry() {
      const geometry = builder.geometry(), p = builder.p, uv = new Float32Array(p.length / 3 * 2);
      for (const [start, end, x0, z0, ax, az] of spans) {
        for (let i = start; i < end; i++) {
          const dx = p[i * 3] - x0, dz = p[i * 3 + 2] - z0;
          const along = (dx * ax + dz * az) / tile, across = (dz * ax - dx * az) / tile;
          uv[i * 2] = kind === 'concrete' ? across : along;
          uv[i * 2 + 1] = kind === 'concrete' ? along : across;
        }
      }
      geometry.setAttribute('uv', new T.BufferAttribute(uv, 2));
      return geometry;
    },
    /** The finished mesh, or null when no deck was added. */
    mesh(name, material = deckMaterial(kind)) {
      if (!builder.triangles) return null;
      const mesh = new T.Mesh(this.geometry(), material);
      mesh.name = name;
      mesh.receiveShadow = true;
      return mesh;
    },
  };
}
