// Alamo Square park, the block between Steiner, Scott, Hayes and Fulton: the painted ground (park-ground.webp,
// draped on the city's terrain triangles), the trees of the survey as the game's vegetation models (cypress,
// pine and broadleaf, three detail levels, instanced), concrete edge walls and steps where the lawn stands above
// the sidewalk, the grand stair at Fulton and Steiner, the playground, the restroom, the tennis court, the flower
// bed, park lamps, benches and bins. Also the round street trees in front of Postcard Row.
import { LAWN_OLIVE_GLSL } from '../landscape/lawn-olive.mjs';
import * as T from 'three';
import { lawnBlades, LAWN_BLADES_GLSL } from '../landscape/lawn-blades.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { CITY_ASSET_ROOT } from '../asset-root.mjs';
import { usedAt } from '../load-time/used-at.mjs';
import survey from './park-survey.json' with { type: 'json' };
import { parkRing, streetPoint, ALONG, TOWARD } from './site.mjs';
import { PLAYGROUND, RESTROOM, TENNIS, BEDS, gridPoint, parkSides, pathEdgeSites, keptCrowns } from './park-plan.mjs';
import { Mesher, rgb, tone } from './mesher.js';
import { PAT, buildMeshes } from './materials.js';
import { fcUniforms } from '../../src/render/materials.ts';
import { conifersSteps, squareTrunkRadius } from './conifers.js';
import { cullInstances } from '../../src/render/pass-cull.ts';
import { runSteps } from '../air-perf/steps.mjs';
import { knockedMatrix } from '../knockables/pose.js';

const GROUND_URL = new URL('./park-ground.webp', import.meta.url).href;
const CLASSES_URL = new URL('./park-classes.png', import.meta.url).href;
const PATHS_URL = new URL('./park-paths.png', import.meta.url).href;
const TURF_URL = new URL('../landscape/turf-detail.webp', import.meta.url).href;
/** From farther away (m) nobody misses a bench or a bin: the start on Fillmore Street, 250 m from the park, does not wait for them. */
const SEEN_M = 200;
const GROUND = { x0: survey.grid.x0, z0: survey.grid.z0, x1: survey.grid.x0 + survey.grid.nx * survey.grid.cell, z1: survey.grid.z0 + survey.grid.nz * survey.grid.cell };

const seeded = (seed) => { let s = seed >>> 0; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296); };
const hash = (x, z) => { const s = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453; return s - Math.floor(s); };

// ------------------------------------------------------------------------------------------- trees
/** Species forms: model file, native height and crown diameter (from the models' extras), leaf tint. */
const FORMS = {
  cypress: { file: 'conifer-cypress', h: 10.5, d: 6.0, tint: '#7f9478' },
  pine: { file: 'conifer-pine', h: 10.5, d: 5.5, tint: '#8a9a80' },
  spreading: { file: 'broadleaf-spreading', h: 6.6, d: 5.5, tint: '#c7d0a8' },
  round: { file: 'broadleaf-round', h: 6.6, d: 5.5, tint: '#c4cfa4' },
  willow: { file: 'broadleaf-spreading', h: 6.6, d: 5.5, tint: '#e6edb0' },
  ficus: { file: 'broadleaf-round', h: 6.6, d: 5.5, tint: '#d6e0a4' },
};
const LEVELS = [['', 35], ['_lod1', 140], ['_lod2', 1800]];

/** The trees of the park: survey crowns (minus the built features) and the hand-placed willows and street trees. */
export function plantTrees(clearTreeSite) {
  const trees = [];
  // Built features, the open postcard lawn, and specks (shrubs and shadow on the lawns) carry no tree.
  for (const [x, z, r, fill] of keptCrowns(survey.crowns)) {
    const h = hash(x, z);
    if (fill) {
      // Canopy fill between the big crowns (v2): cypress and pine filling the grove as the aerial shows it.
      const form = h < 0.55 ? 'cypress' : 'pine';
      trees.push({ x, z, form, crown: r * 3.2, height: Math.min(20, Math.max(10, r * 3.4)), turn: h * 6.283 });
      continue;
    }
    let form;
    if (r >= 4.5) form = h < 0.62 ? 'cypress' : 'pine';
    else if (r >= 2.8) form = h < 0.5 ? 'cypress' : h < 0.85 ? 'pine' : 'broad';
    else form = h < 0.35 ? 'broad' : 'pine';
    const conifer = form === 'cypress' || form === 'pine';
    const height = conifer ? Math.min(24, Math.max(7, r * 2.5)) : Math.min(10, Math.max(5.5, r * 2.2));
    // The survey disks are the crowns' cores (distance to the canopy edge): the drawn crowns reach about 1.4 times out.
    trees.push({ x, z, form, crown: r * (conifer ? 3.3 : 2.6), height: conifer ? Math.min(25, height * 1.12) : height, turn: h * 6.283 });
  }
  // Weeping willows at the Hayes and Steiner corner and along Scott (photographs, SOURCES.md).
  for (const [x, z] of [[-3478, 2186], [-3468, 2172], [-3489, 2193], [-3741, 2208], [-3744, 2182]]) trees.push({ x, z, form: 'willow', crown: 10, height: 11, turn: hash(z, x) * 6.283 });
  // The clipped round street trees in the curb strip in front of the row (one more stands in the city's list).
  // Clipped Indian laurel figs: dense round crowns about 6 m across over the garage level (2022 photographs).
  for (const s of [28.8, 35.9, 43.0, 50.1, 57.2, 14.4]) { const [x, z] = streetPoint(s, 6.6); trees.push({ x, z, form: 'ficus', crown: 7.4, height: 7.4, turn: s * 1.7 }); }
  return clearTreeSite ? trees.filter(t => clearTreeSite(t.x, t.z, t.height, 0, squareTrunkRadius(t))) : trees;
}

function* treesSteps(parent, terrain, { shadows, feather = true, passCull = null, clearTreeSite }) {
  const all = plantTrees(clearTreeSite);
  for (const t of all) t.y = terrain(t.x, t.z);
  // Cypresses and pines are drawn by conifers.js; the broadleaf trees use the game's vegetation models.
  const textures = {};
  if (typeof document !== 'undefined') {
    const tl = new T.TextureLoader();
    textures.bark = tl.load(CITY_ASSET_ROOT + 'textures/vegetation/bark-fibrous.webp');
    textures.bark.colorSpace = T.SRGBColorSpace; textures.bark.wrapS = textures.bark.wrapT = T.RepeatWrapping;
    textures.leaf = tl.load(CITY_ASSET_ROOT + 'textures/vegetation/leaf-atlas-conifer.webp');
    textures.leaf.colorSpace = T.SRGBColorSpace; textures.leaf.anisotropy = 4;
    textures.broadleaf = tl.load(CITY_ASSET_ROOT + 'textures/vegetation/leaf-atlas-broadleaf.webp');
    textures.broadleaf.colorSpace = T.SRGBColorSpace; textures.broadleaf.anisotropy = 4;
  }
  const drawn = () => true; // v2: every tree is drawn by conifers.js (no GLB tree files are loaded)
  const conifers = yield* conifersSteps(all.filter(drawn), { shadows, textures, passCull, feather });
  parent.add(conifers.group);
  const trees = all.filter((t) => !drawn(t));
  const byForm = new Map();
  for (const t of trees) { if (!byForm.has(t.form)) byForm.set(t.form, []); byForm.get(t.form).push(t); }
  const sets = []; // { form, level, meshes: [InstancedMesh] }
  const loader = new GLTFLoader();
  const o = new T.Object3D(), tint = new T.Color();
  let loaded = 0, failed = 0;
  const files = new Set([...byForm.keys()].map((f) => FORMS[f].file));
  const geometry = new Map();
  // Models load in the browser only (Node has no fetch for these URLs and no renderer).
  if (typeof document !== 'undefined') for (const file of files) for (const [suffix] of LEVELS) {
    const url = CITY_ASSET_ROOT + 'models/vegetation/' + file + suffix + '.glb';
    loader.load(url, (gltf) => {
      const parts = [];
      gltf.scene.traverse((m) => { if (m.isMesh) parts.push({ name: m.name, geometry: m.geometry, material: m.material }); });
      geometry.set(file + suffix, parts);
      loaded++;
      for (const [form, list] of byForm) {
        if (FORMS[form].file !== file) continue;
        const level = LEVELS.findIndex(([s]) => s === suffix);
        const meshes = parts.map(({ name, geometry: g, material }) => {
          const mesh = new T.InstancedMesh(g, material, list.length);
          mesh.name = 'Alamo Square ' + form + suffix + ':' + name;
          mesh.count = 0; mesh.frustumCulled = false;
          mesh.castShadow = shadows && level < 2; mesh.receiveShadow = true;
          // With view culling the mesh gets bounds per instance and normal frustum culling.
          if (passCull) cullInstances(mesh, passCull);
          const leaf = /lea|crown|foliage/i.test(name);
          for (let i = 0; i < list.length; i++) {
            const k = 0.9 + 0.2 * hash(list[i].x * 3, list[i].z);
            mesh.setColorAt(i, leaf ? tint.set(FORMS[form].tint).multiplyScalar(k) : tint.setRGB(1, 1, 1));
          }
          parent.add(mesh);
          return mesh;
        });
        sets.push({ form, list, level, meshes });
      }
      lastX = Infinity;
    }, undefined, (error) => { failed++; console.warn('[alamo-square] tree model', url, error?.message ?? error); });
  }
  let lastX = Infinity, lastZ = Infinity, lastY = Infinity;
  function update(eye) {
    conifers.update(eye);
    if (Math.hypot(eye.x - lastX, eye.z - lastZ, eye.y - lastY) < 6) return;
    lastX = eye.x; lastZ = eye.z; lastY = eye.y;
    for (const set of sets) {
      const near = set.level ? LEVELS[set.level - 1][1] : 0, far = LEVELS[set.level][1];
      let n = 0;
      for (let i = 0; i < set.list.length; i++) {
        const t = set.list[i], d = Math.hypot(t.x - eye.x, t.y + t.height * 0.5 - eye.y, t.z - eye.z);
        if (d < near || d >= far) continue;
        const f = FORMS[t.form], sxz = t.crown / f.d, sy = t.height / f.h;
        o.position.set(t.x, t.y - 0.15, t.z); o.rotation.set(0, t.turn, 0); o.scale.set(sxz, sy, sxz * (0.92 + 0.16 * hash(t.z, t.x)));
        o.updateMatrix();
        for (const mesh of set.meshes) mesh.setMatrixAt(n, o.matrix);
        n++;
      }
      for (const mesh of set.meshes) { mesh.count = n; mesh.instanceMatrix.needsUpdate = true; }
    }
  }
  return { update, info: () => ({ trees: all.length, drawn: all.length - trees.length, conifers: conifers.info(), forms: Object.fromEntries([...byForm].map(([k, v]) => [k, v.length])), loaded, failed }) };
}

// ------------------------------------------------------------------------------------------- ground
export function createGround(terrain, renderer) {
  const step = 2.5, x0 = Math.floor(GROUND.x0 / 10) * 10, z0 = Math.floor(GROUND.z0 / 10) * 10;
  const nx = Math.ceil((GROUND.x1 - x0) / step) + 1, nz = Math.ceil((GROUND.z1 - z0) / step) + 1;
  const pos = new Float32Array(nx * nz * 3), uv = new Float32Array(nx * nz * 2), index = [];
  for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) {
    const x = x0 + i * step, z = z0 + k * step, at = k * nx + i;
    pos[at * 3] = x; pos[at * 3 + 1] = terrain(x, z) + 0.07; pos[at * 3 + 2] = z;
    uv[at * 2] = (x - GROUND.x0) / (GROUND.x1 - GROUND.x0); uv[at * 2 + 1] = 1 - (z - GROUND.z0) / (GROUND.z1 - GROUND.z0);
    if (i + 1 < nx && k + 1 < nz) index.push(at, at + nx, at + 1, at + 1, at + nx, at + nx + 1);
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.BufferAttribute(pos, 3)); geo.setAttribute('uv', new T.BufferAttribute(uv, 2)); geo.setIndex(index);
  geo.computeVertexNormals(); geo.computeBoundingSphere();
  const anisotropy = Math.min(8, renderer?.capabilities?.getMaxAnisotropy?.() ?? 4);
  const mat = new T.MeshStandardMaterial({ name: 'alamo:park-ground', roughness: 0.97, metalness: 0, alphaTest: 0.5, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4, envMapIntensity: 0.3 });
  // Until the distance field arrives, a one-pixel field 'far from any path' keeps the ground lawn.
  const noPaths = new T.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); noPaths.needsUpdate = true;
  const grain = { value: null }, paths = { value: noPaths };
  if (typeof document !== 'undefined') {
    const loader = new T.TextureLoader();
    // Signed distance to the paving edge (park-paths.png): crisp path edges at any distance (v2).
    loader.load(PATHS_URL, (t) => { t.colorSpace = T.NoColorSpace; t.minFilter = T.LinearFilter; t.magFilter = T.LinearFilter; t.generateMipmaps = false; paths.value = t; mat.needsUpdate = true; });
    mat.map = loader.load(GROUND_URL, (t) => { t.colorSpace = T.SRGBColorSpace; t.anisotropy = anisotropy; mat.needsUpdate = true; });
    mat.map.colorSpace = T.SRGBColorSpace;
    loader.load(TURF_URL, (t) => { t.wrapS = t.wrapT = T.RepeatWrapping; t.anisotropy = anisotropy; grain.value = t; });
  }
  // The game's turf scan over green pixels and a fine grit over the paving, fading out by pixel size.
  mat.onBeforeCompile = (s) => {
    s.uniforms.parkGrain = grain; s.uniforms.parkPaths = paths; s.uniforms.lawnBladesMap = lawnBlades(renderer);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 parkXZ;').replace('#include <begin_vertex>', '#include <begin_vertex>\nparkXZ = position.xz - vec2(-3600., 2120.);');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying vec2 parkXZ; uniform sampler2D parkGrain, parkPaths;
      ${LAWN_BLADES_GLSL}${LAWN_OLIVE_GLSL}
      float pgHash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float pgNoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
        return mix(mix(pgHash(i), pgHash(i + vec2(1, 0)), f.x), mix(pgHash(i + vec2(0, 1)), pgHash(i + vec2(1, 1)), f.x), f.y); }`).replace('#include <map_fragment>', `#include <map_fragment>
      vec3 base = diffuseColor.rgb;
      float green = smoothstep(.01, .07, base.g - max(base.r, base.b) * .92);
      float grey = 1. - smoothstep(.02, .08, max(abs(base.r - base.g), abs(base.g - base.b)));
      float pix = max(length(dFdx(parkXZ)), length(dFdy(parkXZ)));
      float fine = 1. - smoothstep(.03, .8, pix), finest = 1. - smoothstep(.008, .07, pix);
      float blade = texture2D(parkGrain, parkXZ * .87).b, blade2 = texture2D(parkGrain, parkXZ * 3.1 + .17).b, clump = texture2D(parkGrain, parkXZ * .11 + .3).b;
      // Turf: clumps, blades at two scales, a little yellow in the thin spots.
      diffuseColor.rgb *= mix(1., .84 + .32 * clump, green * .75);
      diffuseColor.rgb *= 1. + fine * (blade - .52) * mix(.12, .75, green) + finest * (blade2 - .5) * .45 * green;
      diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.12, 1.05, .78), green * smoothstep(.55, .8, clump) * .35);
      // Cooler hollows and slightly drier patches on the slope toward Steiner.
      float dry = smoothstep(.23, .74, pgNoise(parkXZ * .12) * .74 + clump * .26);
      diffuseColor.rgb *= mix(vec3(1.), mix(vec3(.53,.84,.85), vec3(.96,1.,.79), dry), green);
      // Asphalt paths: aggregate grain and darker patches; soil: grit.
      float grit = pgNoise(parkXZ * 9.) * .6 + pgNoise(parkXZ * 31.) * .4, blotch = pgNoise(parkXZ * .45);
      diffuseColor.rgb *= 1. + grey * (fine * (grit - .5) * .28 + (blotch - .5) * .12);
      diffuseColor.rgb *= 1. + (1. - green) * (1. - grey) * fine * (grit - .5) * .35;
      // Close up, the turf gets its own blades: painted blades and dark gaps between them (lawn-blades.js).
      float b3 = pgNoise(parkXZ * 4.3 + 3.);
      diffuseColor.rgb *= 1. + green * lawnBlades(parkXZ) * 1.15 + green * fine * (b3 - .5) * .14;
      diffuseColor.rgb = mix(diffuseColor.rgb, lawnOlive(diffuseColor.rgb, .7 * dry), green);
      // The asphalt paths, drawn from the distance field: crisp edges, a worn darker margin, aggregate, patches.
      float sd = (texture2D(parkPaths, vMapUv).r * 255. - 128.) / 20.;
      float aa = fwidth(sd) * .8 + .015, onPath = 1. - smoothstep(-aa, aa, sd);
      if (onPath > 0.) {
        float ag = pgNoise(parkXZ * 14.) * .55 + pgNoise(parkXZ * 47.) * .45, pt = pgNoise(parkXZ * .3 + 11.), sp = pgNoise(parkXZ * 2.3 + 5.);
        vec3 asphalt = vec3(.215, .215, .205) * (.86 + .2 * pt + .08 * sp + .2 * (ag - .5) * fine);
        asphalt *= mix(.82, 1., smoothstep(-.9, -.2, sd)) + .06 * smoothstep(-.35, -.05, sd);
        diffuseColor.rgb = mix(diffuseColor.rgb, asphalt, onPath);
      }
      diffuseColor.rgb *= mix(1., .88, smoothstep(.6, 0., sd) * (1. - onPath)); // the grass is trodden at the path edge`);
  };
  mat.customProgramCacheKey = () => 'alamo-park-ground-v8';
  const mesh = new T.Mesh(geo, mat);
  mesh.name = 'Alamo Square ground'; mesh.receiveShadow = true;
  return mesh;
}

// ------------------------------------------------------------------------------------------- built things
const COL = {
  concrete: rgb('#b3ada2'), coping: rgb('#c6c0b4'), stone: rgb('#8d8478'), iron: rgb('#1f2224'), fenceGreen: rgb('#22302a'),
  stucco: rgb('#bdb8ad'), roofEdge: rgb('#6d6a64'), door: rgb('#4c5a55'), wood: rgb('#8a6a48'), red: rgb('#a3412f'), blue: rgb('#3f6f9a'),
  yellow: rgb('#d9b23a'), green: rgb('#4b7d3a'), white: rgb('#ecebe6'), globe: rgb('#f4ead2'), net: rgb('#1d1f1e'),
};

/** A run of wall along points [[x, z, bottom, top]], thickness t, with a coping. Faces outward (toward `out`). */
function wallRun(m, pts, t, col, capCol, pat = PAT.stone) {
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az, ab, at] = pts[i], [bx, bz, bb, bt] = pts[i + 1];
    const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz); if (len < 0.01) continue;
    const nx = -dz / len * t / 2, nz = dx / len * t / 2;
    for (const s of [1, -1]) m.paint.quadFacing([ax + nx * s, ab, az + nz * s], [bx + nx * s, bb, bz + nz * s], [bx + nx * s, bt, bz + nz * s], [ax + nx * s, at, az + nz * s], col, [nx * s, 0, nz * s], pat);
    // Coping: a slab a little wider than the wall.
    const cx = nx * 1.35, cz = nz * 1.35;
    m.paint.quadFacing([ax + cx, at + 0.1, az + cz], [bx + cx, bt + 0.1, bz + cz], [bx - cx, bt + 0.1, bz - cz], [ax - cx, at + 0.1, az - cz], capCol, [0, 1, 0], PAT.stone);
    for (const s of [1, -1]) m.paint.quadFacing([ax + cx * s, at, az + cz * s], [bx + cx * s, bt, bz + cz * s], [bx + cx * s, bt + 0.1, bz + cz * s], [ax + cx * s, at + 0.1, az + cz * s], capCol, [nx * s, 0, nz * s], PAT.plain);
  }
  // End caps.
  for (const [p, q] of [[pts[0], pts[1]], [pts[pts.length - 1], pts[pts.length - 2]]]) {
    if (!q) continue;
    const dx = p[0] - q[0], dz = p[1] - q[1], len = Math.hypot(dx, dz) || 1, nx = -dz / len * t * 0.675, nz = dx / len * t * 0.675;
    m.paint.quadFacing([p[0] - nx, p[2], p[1] - nz], [p[0] + nx, p[2], p[1] + nz], [p[0] + nx, p[3] + 0.1, p[1] + nz], [p[0] - nx, p[3] + 0.1, p[1] - nz], col, [dx, 0, dz], PAT.stone);
  }
}

/** A straight stair from (x, z) at height y0 rising along (dx, dz) to height y1: width w, with cheek walls. */
function stair(m, x, z, dx, dz, y0, y1, w, terrain, col = COL.concrete) {
  const rise = y1 - y0, n = Math.max(2, Math.round(rise / 0.165)), r = rise / n, run = 0.34;
  const px = -dz, pz = dx;
  for (let i = 0; i < n; i++) {
    const a = i * run, b = (i + 1) * run, y = y0 + (i + 1) * r;
    const P = (along, across, yy) => [x + dx * along + px * across, yy, z + dz * along + pz * across];
    m.paint.quadFacing(P(a, -w / 2, y - r - 0.02), P(a, w / 2, y - r - 0.02), P(a, w / 2, y), P(a, -w / 2, y), tone(col, 0.86), [-dx, 0, -dz], PAT.stone);
    m.paint.quadFacing(P(a, -w / 2, y), P(a, w / 2, y), P(b, w / 2, y), P(b, -w / 2, y), col, [0, 1, 0], PAT.stone);
  }
  // Cheek walls: from the foot to the head, top 0.85 m over the nosing line.
  for (const s of [-1, 1]) {
    const pts = [];
    for (let k = 0; k <= 4; k++) {
      const a = (k / 4) * n * run, cx = x + dx * a + px * s * (w / 2 + 0.2), cz = z + dz * a + pz * s * (w / 2 + 0.2);
      const top = y0 + (a / (n * run)) * rise + 0.75;
      pts.push([cx, cz, Math.min(terrain(cx, cz), y0 + (a / (n * run)) * rise) - 0.6, Math.max(top, terrain(cx, cz) + 0.2)]);
    }
    wallRun(m, pts, 0.3, col, COL.coping);
  }
  return n;
}

/** A classic park lamp: fluted foot, slim post, a white globe that lights at night. */
function parkLamp(m, x, y, z) {
  m.metal.lathe(x, z, [[0.2, y], [0.2, y + 0.12], [0.15, y + 0.2], [0.13, y + 0.75], [0.09, y + 0.9], [0.065, y + 1.1], [0.055, y + 3.3], [0.09, y + 3.38], [0.11, y + 3.5]], COL.iron, 8);
  // Light 2 marks the globe as a lamp (materials.js): a soft glow by day, bright at night.
  m.glass.lathe(x, z, [[0.0, y + 3.5], [0.17, y + 3.58], [0.23, y + 3.78], [0.2, y + 3.98], [0.1, y + 4.08], [0.0, y + 4.1]], COL.globe, 10, PAT.plain, 2);
  m.metal.lathe(x, z, [[0.05, y + 4.08], [0.06, y + 4.18], [0.0, y + 4.3]], COL.iron, 6);
}

function playground(m, terrain) {
  const { x: cx, z: cz, r } = PLAYGROUND, y0 = terrain(cx, cz);
  // Black picket fence round the court, open toward the restroom.
  const posts = 64;
  for (let i = 0; i < posts; i++) {
    const a0 = (i / posts) * Math.PI * 2, a1 = ((i + 1) / posts) * Math.PI * 2;
    if (Math.cos(a0 - 3.9) > 0.985) continue; // the gate
    const p0 = [cx + Math.cos(a0) * r, cz + Math.sin(a0) * r], p1 = [cx + Math.cos(a1) * r, cz + Math.sin(a1) * r];
    const y = terrain(p0[0], p0[1]);
    m.metal.box(p0[0] - 0.04, p0[0] + 0.04, y, y + 1.25, p0[1] - 0.04, p0[1] + 0.04, COL.iron);
    for (const h of [0.15, 1.15]) {
      const yy = y + h, ya = terrain(p1[0], p1[1]) + h;
      m.metal.quadFacing([p0[0], yy, p0[1]], [p1[0], ya, p1[1]], [p1[0], ya + 0.05, p1[1]], [p0[0], yy + 0.05, p0[1]], COL.iron, [Math.cos(a0), 0, Math.sin(a0)]);
    }
    for (let k = 1; k < 4; k++) {
      const t = k / 4, x = p0[0] + (p1[0] - p0[0]) * t, z = p0[1] + (p1[1] - p0[1]) * t, y2 = terrain(x, z);
      m.metal.box(x - 0.012, x + 0.012, y2 + 0.15, y2 + 1.2, z - 0.012, z + 0.012, COL.iron, PAT.plain, 'bottom top');
    }
  }
  // Curved stone retaining wall and steps on the south side.
  const wall = [];
  for (let k = 0; k <= 16; k++) {
    const a = 0.35 + (k / 16) * 1.6, x = cx + Math.cos(a) * (r + 1.6), z = cz + Math.sin(a) * (r + 1.6), g = terrain(x, z);
    wall.push([x, z, g - 0.5, g + 0.55]);
  }
  wallRun(m, wall, 0.45, COL.stone, tone(COL.stone, 1.1), PAT.stone);
  // Play structure: a tower with a pointed roof, two platforms, a slide; swings; spring riders.
  const [tx, tz] = gridPoint(cx, cz, -3.0, 2.0), ty = terrain(tx, tz);
  for (const [dx, dz] of [[-1.1, -1.1], [1.1, -1.1], [1.1, 1.1], [-1.1, 1.1]]) m.paint.box(tx + dx - 0.07, tx + dx + 0.07, ty, ty + 3.4, tz + dz - 0.07, tz + dz + 0.07, COL.wood, PAT.boards);
  m.paint.box(tx - 1.2, tx + 1.2, ty + 1.5, ty + 1.62, tz - 1.2, tz + 1.2, COL.wood, PAT.boards);
  for (const s of [-1, 1]) {
    m.paint.box(tx - 1.2, tx + 1.2, ty + 1.62, ty + 2.5, tz + s * 1.17 - 0.03, tz + s * 1.17 + 0.03, COL.red, PAT.boards);
    m.paint.box(tx + s * 1.17 - 0.03, tx + s * 1.17 + 0.03, ty + 1.62, ty + 2.5, tz - 1.2, tz + 1.2, COL.red, PAT.boards);
  }
  m.roof.quadFacing([tx - 1.45, ty + 3.4, tz - 1.45], [tx + 1.45, ty + 3.4, tz - 1.45], [tx, ty + 5.3, tz], [tx, ty + 5.3, tz], COL.red, [0, 0.5, -1], PAT.shingle);
  m.roof.tri([tx + 1.45, ty + 3.4, tz - 1.45], [tx + 1.45, ty + 3.4, tz + 1.45], [tx, ty + 5.3, tz], COL.red, PAT.shingle);
  m.roof.tri([tx + 1.45, ty + 3.4, tz + 1.45], [tx - 1.45, ty + 3.4, tz + 1.45], [tx, ty + 5.3, tz], COL.red, PAT.shingle);
  m.roof.tri([tx - 1.45, ty + 3.4, tz + 1.45], [tx - 1.45, ty + 3.4, tz - 1.45], [tx, ty + 5.3, tz], COL.red, PAT.shingle);
  m.roof.tri([tx - 1.45, ty + 3.4, tz - 1.45], [tx + 1.45, ty + 3.4, tz - 1.45], [tx, ty + 5.3, tz], COL.red, PAT.shingle);
  // Slide down from the platform.
  const sx = tx + 1.25, sl = 3.6;
  for (let k = 0; k < 6; k++) {
    const a = k / 6, b = (k + 1) / 6, ya = ty + 1.55 - a * 1.25 - Math.sin(a * 3.1) * 0.1, yb = ty + 1.55 - b * 1.25 - Math.sin(b * 3.1) * 0.1;
    m.paint.quadFacing([sx + a * sl, ya, tz - 0.35], [sx + b * sl, yb, tz - 0.35], [sx + b * sl, yb, tz + 0.35], [sx + a * sl, ya, tz + 0.35], COL.yellow, [0, 1, 0]);
    for (const s of [-1, 1]) m.paint.quadFacing([sx + a * sl, ya, tz + s * 0.36], [sx + b * sl, yb, tz + s * 0.36], [sx + b * sl, yb + 0.22, tz + s * 0.36], [sx + a * sl, ya + 0.22, tz + s * 0.36], COL.yellow, [0, 0, s]);
  }
  // Swings: an A-frame with two seats.
  const [wx, wz] = gridPoint(cx, cz, 4.5, -4.5), wy = terrain(wx, wz);
  for (const s of [-1.6, 1.6]) for (const t of [-0.7, 0.7]) m.metal.quadFacing([wx + s, wy, wz + t], [wx + s + 0.06, wy, wz + t], [wx + s * 0.98 + 0.03, wy + 2.45, wz], [wx + s * 0.98, wy + 2.45, wz], COL.blue, [0, 0, t]);
  m.metal.box(wx - 1.65, wx + 1.65, wy + 2.4, wy + 2.5, wz - 0.05, wz + 0.05, COL.blue);
  for (const s of [-0.7, 0.7]) {
    for (const c of [-0.22, 0.22]) m.metal.box(wx + s + c - 0.01, wx + s + c + 0.01, wy + 0.55, wy + 2.4, wz - 0.01, wz + 0.01, COL.iron);
    m.paint.box(wx + s - 0.25, wx + s + 0.25, wy + 0.5, wy + 0.56, wz - 0.1, wz + 0.1, COL.iron);
  }
  for (const [a, b, col] of [[3.5, 5.5, COL.green], [6.5, 3.0, COL.yellow]]) {
    const [x, z] = gridPoint(cx, cz, a, b), y = terrain(x, z);
    m.metal.lathe(x, z, [[0.12, y], [0.12, y + 0.35]], COL.iron, 6);
    m.paint.box(x - 0.35, x + 0.35, y + 0.35, y + 0.75, z - 0.14, z + 0.14, col);
  }
  return y0;
}

function restroom(m, terrain) {
  const { x, z, w, d, h } = RESTROOM, y = terrain(x, z) - 0.05;
  const corner = (a, b, yy) => { const [px, pz] = gridPoint(x, z, a, b); return [px, yy, pz]; };
  const ha = d / 2, hb = w / 2;
  const faces = [[[-ha, -hb], [ha, -hb]], [[ha, -hb], [ha, hb]], [[ha, hb], [-ha, hb]], [[-ha, hb], [-ha, -hb]]];
  for (const [p, q] of faces) {
    const out = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], dir = [ALONG[0] * out[0] + TOWARD[0] * out[1], 0, ALONG[1] * out[0] + TOWARD[1] * out[1]];
    m.paint.quadFacing(corner(p[0], p[1], y - 0.4), corner(q[0], q[1], y - 0.4), corner(q[0], q[1], y + h), corner(p[0], p[1], y + h), COL.stucco, dir, PAT.stone);
    // A dark band of vents under the roof and two doors on the long sides.
    const ip = (t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t], o = 0.03;
    const off = (pt, k) => [pt[0] + Math.sign(out[0]) * o * k, pt[1] + Math.sign(out[1]) * o * k];
    m.paint.quadFacing(corner(...off(ip(0.05), 1), y + h - 0.55), corner(...off(ip(0.95), 1), y + h - 0.55), corner(...off(ip(0.95), 1), y + h - 0.2), corner(...off(ip(0.05), 1), y + h - 0.2), COL.wood, dir, PAT.boards);
    if (Math.abs(p[1] - q[1]) < 0.01) for (const t of [0.22, 0.62]) m.paint.quadFacing(corner(...off(ip(t), 1), y), corner(...off(ip(t + 0.16), 1), y), corner(...off(ip(t + 0.16), 1), y + 2.2), corner(...off(ip(t), 1), y + 2.2), COL.door, dir, PAT.boards);
  }
  // Flat roof with a fascia overhang.
  const o = 0.45;
  m.roof.quadFacing(corner(-ha - o, -hb - o, y + h + 0.25), corner(ha + o, -hb - o, y + h + 0.25), corner(ha + o, hb + o, y + h + 0.25), corner(-ha - o, hb + o, y + h + 0.25), COL.roofEdge, [0, 1, 0], PAT.gravel);
  for (const [p, q] of [[[-ha - o, -hb - o], [ha + o, -hb - o]], [[ha + o, -hb - o], [ha + o, hb + o]], [[ha + o, hb + o], [-ha - o, hb + o]], [[-ha - o, hb + o], [-ha - o, -hb - o]]]) {
    const out = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], dir = [ALONG[0] * out[0] + TOWARD[0] * out[1], 0, ALONG[1] * out[0] + TOWARD[1] * out[1]];
    m.paint.quadFacing(corner(p[0], p[1], y + h), corner(q[0], q[1], y + h), corner(q[0], q[1], y + h + 0.25), corner(p[0], p[1], y + h + 0.25), COL.roofEdge, dir);
    m.paint.quadFacing(corner(p[0], p[1], y + h), corner(q[0], q[1], y + h), corner(q[0] * 0.9, q[1] * 0.9, y + h), corner(p[0] * 0.9, p[1] * 0.9, y + h), tone(COL.roofEdge, 0.7), [0, -1, 0]);
  }
}

function tennis(m, fence, terrain) {
  const { x, z, length, width } = TENNIS, hl = length / 2, hw = width / 2;
  const P = (a, b, dy = 0) => { const [px, pz] = gridPoint(x, z, a, b); return [px, terrain(px, pz) + dy, pz]; };
  // Fence: posts every 3 m and green mesh 3 m high on all four sides.
  const corners = [[-hl, -hw], [hl, -hw], [hl, hw], [-hl, hw]];
  for (let s = 0; s < 4; s++) {
    const [a0, b0] = corners[s], [a1, b1] = corners[(s + 1) % 4], len = Math.hypot(a1 - a0, b1 - b0), n = Math.ceil(len / 3);
    for (let k = 0; k < n; k++) {
      const t0 = k / n, t1 = (k + 1) / n, pa = [a0 + (a1 - a0) * t0, b0 + (b1 - b0) * t0], pb = [a0 + (a1 - a0) * t1, b0 + (b1 - b0) * t1];
      const A = P(...pa), B = P(...pb);
      m.metal.box(A[0] - 0.04, A[0] + 0.04, A[1], A[1] + 3.05, A[2] - 0.04, A[2] + 0.04, COL.fenceGreen);
      fence.panel(A, B, 3.0);
    }
  }
  // Net and posts across the middle.
  const n0 = P(0, -hw + 2.2), n1 = P(0, hw - 2.2);
  for (const p of [n0, n1]) m.metal.box(p[0] - 0.05, p[0] + 0.05, p[1], p[1] + 1.07, p[2] - 0.05, p[2] + 0.05, COL.iron);
  fence.panel([n0[0], n0[1] + 0.05, n0[2]], [n1[0], n1[1] + 0.05, n1[2]], 0.9, 'net');
  m.paint.quadFacing([n0[0], n0[1] + 0.92, n0[2]], [n1[0], n1[1] + 0.92, n1[2]], [n1[0], n1[1] + 0.99, n1[2]], [n0[0], n0[1] + 0.99, n0[2]], COL.white, [ALONG[0], 0, ALONG[1]]);
  m.paint.quadFacing([n1[0], n1[1] + 0.92, n1[2]], [n0[0], n0[1] + 0.92, n0[2]], [n0[0], n0[1] + 0.99, n0[2]], [n1[0], n1[1] + 0.99, n1[2]], COL.white, [-ALONG[0], 0, -ALONG[1]]);
}

/** See-through fence panels (chain link, tennis net) collected into one transparent mesh. */
function fenceKit() {
  const p = [], c = [];
  return {
    panel(A, B, h, kind = 'chain') {
      const col = kind === 'net' ? [0.02, 0.02, 0.02] : [0.05, 0.09, 0.07];
      for (const [a, b, cc] of [[A, B, col]]) {
        const v = [[a[0], a[1], a[2]], [b[0], b[1], b[2]], [b[0], b[1] + h, b[2]], [a[0], a[1] + h, a[2]]];
        for (const i of [0, 1, 2, 0, 2, 3]) { p.push(...v[i]); c.push(...cc); }
      }
    },
    mesh() {
      if (!p.length) return null;
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.Float32BufferAttribute(p, 3)); g.setAttribute('color', new T.Float32BufferAttribute(c, 3));
      g.computeVertexNormals(); g.computeBoundingSphere();
      const mat = new T.MeshStandardMaterial({ name: 'alamo:fence', vertexColors: true, transparent: true, opacity: 0.38, depthWrite: false, side: T.DoubleSide, roughness: 0.7, metalness: 0.3 });
      const mesh = new T.Mesh(g, mat); mesh.name = 'Alamo Square fences'; mesh.renderOrder = 2;
      return mesh;
    },
  };
}

/** Edge walls (where the park stands above the sidewalk), gaps where paths meet the sidewalk, steps in the gaps. */
function edges(m, terrain, ground, classAt) {
  let walls = 0, steps = 0;
  const sides = parkSides();
  for (const side of sides) {
    const [ax, az] = side.a, [bx, bz] = side.b, len = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / len, uz = (bz - az) / len;
    // Inward normal (toward the park centre).
    const [mx, mz] = parkRing().reduce((s, p) => [s[0] + p[0] / 4, s[1] + p[1] / 4], [0, 0]);
    let nx = -uz, nz = ux; if ((mx - ax) * nx + (mz - az) * nz < 0) { nx = -nx; nz = -nz; }
    const samples = [];
    for (let t = 3; t <= len - 3; t += 1.5) {
      const x = ax + ux * t + nx * 0.25, z = az + uz * t + nz * 0.25;
      const walk = ground(x - nx * 1.5, z - nz * 1.5), inside = terrain(x + nx * 1.4, z + nz * 1.4);
      // A path reaches the sidewalk here: leave a gap.
      let path = 0; for (const d of [1.5, 3, 4.5]) if (classAt(x + nx * d, z + nz * d) === 2) path++;
      samples.push({ x, z, t, walk, inside, gap: path >= 2 });
    }
    // Runs of wall between gaps, only where the ground inside stands 0.3 m or more above the walk.
    let run = [];
    const flush = () => {
      if (run.length >= 2) { wallRun(m, run.map((s) => [s.x, s.z, s.walk - 0.4, Math.min(s.walk + 1.9, Math.max(s.walk + 0.42, s.inside + 0.12))]), 0.32, COL.concrete, COL.coping); walls++; }
      run = [];
    };
    for (const s of samples) { if (s.gap || s.inside - s.walk < 0.3) flush(); else run.push(s); }
    flush();
    // Steps in each gap that climbs.
    for (let i = 0; i < samples.length; i++) {
      if (!samples[i].gap || (i && samples[i - 1].gap)) continue;
      let j = i; while (j + 1 < samples.length && samples[j + 1].gap) j++;
      const a = samples[i], b = samples[j], cx = (a.x + b.x) / 2, cz = (a.z + b.z) / 2;
      const walk = ground(cx - nx * 1.2, cz - nz * 1.2), top = terrain(cx + nx * 3.5, cz + nz * 3.5);
      if (top - walk > 0.45) { stair(m, cx - nx * 0.2, cz - nz * 0.2, nx, nz, walk, Math.min(top, walk + 3.5), Math.max(2.4, Math.min(5, b.t - a.t + 1)), terrain); steps++; }
    }
  }
  // The grand stair at Fulton and Steiner: from the corner, up the bank on the diagonal into the park
  // (west and south of the corner: TOWARD points west, ALONG south).
  const [cx, cz] = parkRing()[0];
  let dx = TOWARD[0] + ALONG[0], dz = TOWARD[1] + ALONG[1];
  const dl = Math.hypot(dx, dz); dx /= dl; dz /= dl;
  const sx = cx + dx * 0.6, sz = cz + dz * 0.6;
  const walk = ground(sx - dx * 2, sz - dz * 2), top = terrain(sx + dx * 12, sz + dz * 12);
  const grand = stair(m, sx, sz, dx, dz, walk, Math.min(top, walk + 4.6), 4.4, terrain);
  return { walls, steps: steps + 1, grand };
}

/** Benches, bins and lamps placed by park-plan's path-edge rule. */
function furniture(group, m, terrain, survey, classes, shadows, passCull = null, knocks = null, movers = []) {
  const lamps = pathEdgeSites(survey, classes, { spacing: 30, offset: 0.6, max: 26 });
  for (const l of lamps) parkLamp(m, l.x, terrain(l.x, l.z) - 0.05, l.z);
  const benches = pathEdgeSites(survey, classes, { spacing: 17, offset: 0.9, avoid: lamps, max: 22 });
  // Two benches on the east lawn's top path, facing the row and the skyline.
  const loader = new GLTFLoader(), o = new T.Object3D();
  // A car knocks the benches and bins over, as on the streets (knockables/knocks.mjs).
  const stand = (kind, sites, turn) => {
    const items = sites.map((s, i) => ({ key: 'alamo:' + kind + i, kind, x: s.x, y: terrain(s.x, s.z), z: s.z, yaw: turn(s) }));
    knocks?.add({ near: (p, reach) => items.filter((it) => Math.abs(it.x - p.x) < reach + 1 && Math.abs(it.z - p.z) < reach + 1) });
    return items;
  };
  const place = (url, sites, turn, items) => loader.load(CITY_ASSET_ROOT + url, (gltf) => {
    gltf.scene.updateMatrixWorld(true);
    gltf.scene.traverse((mesh) => {
      if (!mesh.isMesh) return;
      const inst = new T.InstancedMesh(mesh.geometry, mesh.material, sites.length);
      inst.name = 'Alamo Square ' + url.split('/').pop() + ':' + mesh.name;
      sites.forEach((s, i) => {
        o.position.set(s.x, terrain(s.x, s.z) - 0.02, s.z); o.rotation.set(0, turn(s), 0); o.scale.setScalar(1); o.updateMatrix();
        o.matrix.multiply(mesh.matrixWorld); inst.setMatrixAt(i, o.matrix);
      });
      // (where a car has sent them)
      movers.push(() => {
        let moved = false;
        items.forEach((it, i) => {
          const pose = knocks?.pose(it.key);
          if (pose) { inst.setMatrixAt(i, knockedMatrix(pose, o.matrix).multiply(mesh.matrixWorld)); moved = true; }
        });
        if (moved) { inst.instanceMatrix.needsUpdate = true; inst.computeBoundingSphere(); }
      });
      inst.castShadow = shadows && !/contact/i.test(mesh.name); inst.receiveShadow = true; inst.computeBoundingSphere();
      group.add(inst);
      if (passCull) cullInstances(inst, passCull);
    });
  }, undefined, (e) => console.warn('[alamo-square]', url, e?.message ?? e));
  if (typeof document !== 'undefined') {
    // The bench model's seat faces +z: turn it to face the path.
    const toPath = (s) => Math.atan2(s.toPath[0], s.toPath[1]);
    usedAt(['models/street/bench-city.glb'], benches.map((s) => [s.x, s.z]), { reach: SEEN_M });
    place('models/street/bench-city.glb', benches, toPath, stand('bench-city', benches, toPath));
    const bins = benches.filter((_, i) => i % 3 === 0).map((s) => ({ ...s, x: s.x + s.toPath[1] * 1.4, z: s.z - s.toPath[0] * 1.4 })), upright = () => 0;
    usedAt(['models/street/litter-bin_lod1.glb'], bins.map((s) => [s.x, s.z]), { reach: SEEN_M });
    place('models/street/litter-bin_lod1.glb', bins, upright, stand('litter-bin', bins, upright));
  }
  return { lamps: lamps.length, benches: benches.length };
}

export function* parkSteps(materials, terrain, ground, { shadows = true, quality = 'high', renderer = null, passCull = null, clearTreeSite, knocks = null } = {}) {
  const movers = [];
  const object = new T.Group();
  object.name = 'Alamo Square park';
  const groundMesh = createGround(terrain, renderer);
  object.add(groundMesh);
  yield;
  const o = [-3600, 0, 2120];
  const m = { paint: new Mesher(o), roof: new Mesher(o), glass: new Mesher(o), metal: new Mesher(o) };
  const fence = fenceKit();
  playground(m, terrain);
  yield;
  restroom(m, terrain);
  yield;
  tennis(m, fence, terrain);
  yield;
  for (const bed of BEDS) {
    const ring = [];
    for (let k = 0; k <= 24; k++) { const a = (k / 24) * Math.PI * 2, x = bed.x + Math.cos(a) * bed.r, z = bed.z + Math.sin(a) * bed.r, y = terrain(x, z); ring.push([x, z, y - 0.2, y + 0.18]); }
    wallRun(m, ring, 0.25, COL.concrete, COL.coping);
    const rand = seeded(77);
    for (let k = 0; k < 26; k++) {
      const a = rand() * 6.283, r = Math.sqrt(rand()) * (bed.r - 0.6), x = bed.x + Math.cos(a) * r, z = bed.z + Math.sin(a) * r;
      m.paint.lathe(x, z, [[0.0, terrain(x, z)], [0.32, terrain(x, z) + 0.15], [0.28, terrain(x, z) + 0.42], [0.0, terrain(x, z) + 0.55]], rand() < 0.55 ? COL.yellow : rgb('#5f7f3a'), 6, PAT.turf);
    }
  }
  // Classes for the furniture and the edges: read from the shipped class map in the browser, or empty in Node.
  let classes = null;
  const classAt = (x, z) => {
    if (!classes) return 0;
    const g = survey.grid, i = Math.floor((x - g.x0) / g.cell), k = Math.floor((z - g.z0) / g.cell);
    return i < 0 || k < 0 || i >= g.nx || k >= g.nz ? 0 : classes[k * g.nx + i];
  };
  const built = new T.Group(); built.name = 'Alamo Square park works'; object.add(built);
  let stats = { walls: 0, steps: 0, lamps: 0, benches: 0, triangles: 0 };
  const finish = () => {
    const e = edges(m, terrain, ground, classAt);
    const f = classes ? furniture(built, m, terrain, survey, classes, shadows, passCull, knocks, movers) : { lamps: 0, benches: 0 };
    stats = { ...e, ...f, triangles: buildMeshes(built, m, materials, 'Alamo Square park', { shadows }) };
    const fm = fence.mesh(); if (fm) built.add(fm);
  };
  if (typeof document !== 'undefined') {
    // Decode the class map once (a 610 x 470 grey PNG); then build the walls, steps and furniture.
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
      const ctx = c.getContext('2d'); ctx.drawImage(img, 0, 0);
      const d = ctx.getImageData(0, 0, img.width, img.height).data;
      classes = new Uint8Array(img.width * img.height);
      for (let i = 0; i < classes.length; i++) classes[i] = Math.round(d[i * 4] / 32);
      finish();
    };
    img.onerror = () => finish();
    img.src = CLASSES_URL;
  } else finish();
  yield;
  const trees = yield* treesSteps(object, terrain, { shadows, feather: quality !== 'low', passCull, clearTreeSite });
  // A probe that is drawn every frame: it hands the camera to the tree levels (no main.js hook needed).
  const probe = new T.Mesh(new T.BufferGeometry().setAttribute('position', new T.Float32BufferAttribute([0, 0, 0, 0, 0, 0, 0, 0, 0], 3)), new T.MeshBasicMaterial({ colorWrite: false, depthWrite: false }));
  probe.frustumCulled = false; probe.name = 'Alamo Square camera probe';
  probe.onBeforeRender = (renderer, scene, camera) => { if (camera.isPerspectiveCamera) trees.update(camera.position); };
  object.add(probe);
  return {
    object,
    moved() { for (const move of movers) move(); },
    info: () => ({ ...stats, ...trees.info(), night: fcUniforms.fcNight.value }),
    dispose() { groundMesh.material.map?.dispose(); groundMesh.material.dispose(); },
  };
}
/** createPark, all its steps at once. */
export function createPark(...args) { return runSteps(parkSteps(...args)); }
