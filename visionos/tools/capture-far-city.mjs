// The far city round the course, as the running web game draws its far skyline, for the app.
//
// Past its streamed 500 m tiles the game draws the whole city in 2.5 km far cells (src/render/
// far-layer.ts: every building a simplified hull, the ground a 100 m lattice), in one material that
// a stack of the game's own edits finishes: the park terrain (golden-gate-park/terrain-material.js),
// the ground cover (city/ground-cover.js), the city air (city-air/shaders.js), the far city's
// windows, finishes, roofs, streets, trees and shade (far-city/), the open water by the wharf
// (marine-drive/wharf-water.js); and city.js trims the hulls the placed landmarks replace and tints
// the cells as they load. RealityKit has no such shader, so this runs the game itself in Chromium
// (its own page, `?perf` with a review camera: the full skyline, every cell), reaches its scene
// through three's devtools hook, and renders its far material, with every edit, onto each cell:
//
//   top      what faces up (the ground and the roofs), seen from straight above: one picture a cell,
//            TEXEL metres a pixel by how near the cell comes to the course (rendered at twice that and
//            averaged; a JPEG), its corner and size in the record
//   palette  what does not (the hulls' walls): one colour for each triangle, the area average of the
//            material over it (each triangle drawn into a block of its own), in the order of the
//            geometry file (a PNG)
//
// The game's material reads the eye per pixel (the air and the fog, the light off the glass). A picture
// keeps one eye, so each cell is drawn for the same four eyes along the course as the land round the
// bay (capture-landforms.mjs stationEyes); the app blends the two either side of the cab. The eye is
// the capture's one change to the game's shader text (every `cameraPosition` and three's view
// direction read from the eye instead; for the walls also the face's own normal and the block's place,
// since a block is no view of the face); the fog's colour is the game's own for the view from that eye
// toward the cell (the game's camera is turned there, `reviewPose`, and the game's next frame sets it).
// The game's tile mask (far-layer.ts FAR_DISCARD: no far city under a streamed tile) is left out of the
// pictures: the app's far city is cut on the course's own tiles instead, and a piece on one of them is
// drawn only where the app does not draw that tile's square of the city (far-city.mjs), so every face
// above the water is kept, those on the course's tiles too.
//
// The game picks its renderer's skyline by the GPU's name: on a software renderer (this Chromium's
// SwiftShader) it draws a few cells and no far city shader. The page is told a GPU's name, so that it
// draws what a player's GPU draws.
//
// Written to visionos/FogCityVision/Resources/FarCity: the pictures, the cells' geometry as the game
// had it on the page (far-city.geo, deflated: the hulls after its landmark trims), and a record
// (far-city.json); `--check` holds them to the game's files without a browser.
//
//   node visionos/tools/capture-far-city.mjs           render and write (about 17 minutes)
//   node visionos/tools/capture-far-city.mjs --check   exit 1 if the game's far city, look or this tool changed since
import { readFileSync, writeFileSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { deflateSync, inflateSync, crc32 } from 'node:zlib';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { SLICE_FILE } from './export-slice.mjs';
import { stationEyes, LOOK_LEVEL } from './capture-landforms.mjs';
import { DRIVE_WEATHER } from '../core/drive-core.mjs';
import { selectFarCells, farCellDistance } from '../../src/render/far-selection.ts';
import { STREET_SKYLINE } from '../../waterfront/city/far-budget.js';

const root = new URL('../../', import.meta.url);
const TOOL = 'visionos/tools/capture-far-city.mjs';
const SLICE = 'embarcadero';
export const FAR_CITY_DIR = new URL('visionos/FogCityVision/Resources/FarCity/', root);
export const FAR_CITY_FILE = new URL('far-city.json', FAR_CITY_DIR);
export const FAR_CITY_GEOMETRY = 'far-city.geo';
export const FAR_CITY_FORMAT = 'fog-city-vision-far-city';
export const FAR_CITY_FORMAT_VERSION = 1;
const SUPERSAMPLE = 2;
/** Pixels a side of each wall triangle's block (its colour is their average). */
export const PALETTE_BLOCK = 8;
/** A face whose normal rises at least this far (its y) is seen from above; the rest are walls. */
export const TOP_MIN_NY = 0.25;
/** What lies wholly this far under the water plane is hidden by the bay and left out. */
export const UNDER_WATER_Y = -0.05;
/** Metres a pixel of a cell's picture from above, by how near the cell's kept faces come to the course. */
export const TEXEL = Object.freeze([[800, 3], [1600, 4], [2600, 5], [Infinity, 8]]);
/** The page the game runs in (its review camera holds it in the menu, the whole skyline loaded) and its size (the game's own 16:9). */
const VIEW = Object.freeze({ width: 1280, height: 720, fov: 56 });
const GPU_NAME = 'ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)';
/** The game's shader lines the capture changes, and what to (applied after every one of the game's own edits). */
export const SHADER_EDITS = Object.freeze({
  view: ['vec3 geometryViewDir = ( isOrthographic ) ? vec3( 0, 0, 1 ) : normalize( vViewPosition );',
    'vec3 geometryViewDir = normalize( ( viewMatrix * vec4( uBakeEye - vFarWorld, 0.0 ) ).xyz );'],
  place: ['gl_Position = projectionMatrix * mvPosition;', 'gl_Position = vec4( aBakeClip, 0.0, 1.0 );'],
  flat: ['vec3 normal = normalize( cross( fdx, fdy ) );', 'vec3 normal = normalize( ( viewMatrix * vec4( vBakeN, 0.0 ) ).xyz );'],
  farNormal: ['normalize(cross(dFdx(vFarWorld), dFdy(vFarWorld)))', 'normalize(vBakeN)'],
  mask: ['texture2D( uFarMask, farUv ).r > 0.5', 'false'],
});
/** The game's files the far city's look and shape come from (the drift guard holds city.js's wiring of them). */
const SOURCES = Object.freeze([
  'src/render/far-layer.ts', 'src/render/far-selection.ts', 'src/render/materials.ts', 'src/render/parks.ts', 'src/render/landmark-mask.ts',
  'waterfront/far-city/index.js', 'waterfront/far-city/shader.js', 'waterfront/far-city/hulls.mjs', 'waterfront/far-city/mask-layout.mjs',
  'waterfront/city/far-budget.js', 'waterfront/city/ground-cover.js', 'waterfront/city/marin-proxy.js', 'waterfront/city-air/shaders.js',
  'waterfront/golden-gate-park/terrain-material.js', 'waterfront/marine-drive/wharf-water.js', 'waterfront/businesses/pier-70/powerhouse-far.js',
  'waterfront/atmosphere.js', 'waterfront/art/presets.js', 'waterfront/art/sky.js', 'waterfront/look/air.js', 'waterfront/look/settings.js',
  'waterfront/look/day.js', 'waterfront/look/sun.js', 'public/tiles/sf/manifest.json', TOOL,
]);

const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const round = (v, d = 1) => Math.round(v * 10 ** d) / 10 ** d;
const readSlice = () => JSON.parse(readFileSync(SLICE_FILE(SLICE), 'utf8'));

/** The far cells the game draws round the course in street view: every cell its skyline picks (far-budget.js STREET_SKYLINE) from some place along the drive, or keeps once picked. */
export function courseCells(slice, manifest) {
  const pts = [];
  for (const e of slice.itinerary.edges) for (const p of e.points) pts.push(p);
  const picked = new Map(), kept = new Set();
  for (let i = 0; i < pts.length; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[Math.min(i + 1, pts.length - 1)];
    const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 25));
    for (let k = 0; k < steps; k++) {
      const x = ax + (bx - ax) * k / steps, z = az + (bz - az) * k / steps;
      for (const c of selectFarCells(manifest.far, x, z, STREET_SKYLINE.radius, STREET_SKYLINE.maxCells)) picked.set(c.id, Math.min(picked.get(c.id) ?? Infinity, farCellDistance(c, x, z)));
      for (const c of selectFarCells(manifest.far, x, z, STREET_SKYLINE.retainRadius, STREET_SKYLINE.maxCells)) kept.add(c.id);
    }
  }
  return manifest.far.filter((c) => picked.has(c.id) || kept.has(c.id)).map((c) => c.id);
}

/** Hashes of everything the pictures depend on: the game's sources and far cells, the course they are seen from, this tool. */
export function farCityInputs() {
  const slice = readSlice();
  const manifest = JSON.parse(readFileSync(new URL('public/tiles/sf/manifest.json', root), 'utf8'));
  const out = Object.fromEntries(SOURCES.map((f) => [f, sha(readFileSync(new URL(f, root)))]));
  for (const id of courseCells(slice, manifest)) {
    const cell = manifest.far.find((c) => c.id === id);
    out[`public/tiles/sf/${cell.glb}`] = sha(readFileSync(new URL(`public/tiles/sf/${cell.glb}`, root)));
  }
  out.eyes = stationEyes(slice).map((e) => e.join(',')).join(' ');
  out.weather = DRIVE_WEATHER;
  return out;
}

/** The record and its files; null when nothing was captured. */
export function readFarCity() {
  if (!existsSync(FAR_CITY_FILE)) return null;
  const record = JSON.parse(readFileSync(FAR_CITY_FILE, 'utf8'));
  const files = new Map();
  for (const cell of record.cells) for (const st of cell.stations) for (const f of [st.top, st.palette]) if (f) files.set(f.file, readFileSync(new URL(f.file, FAR_CITY_DIR)));
  const geo = readFileSync(new URL(FAR_CITY_GEOMETRY, FAR_CITY_DIR));
  if (sha(geo) !== record.geometry.sha256) throw new Error('far city: far-city.geo is not the one its record names');
  return { record, files, geometry: decodeGeometry(inflateSync(geo)) };
}

/** Why the pictures are stale (empty when they are not). */
export function farCityStale() {
  const got = existsSync(FAR_CITY_FILE) ? JSON.parse(readFileSync(FAR_CITY_FILE, 'utf8')) : null;
  if (!got) return ['no far-city.json'];
  if (got.format !== FAR_CITY_FORMAT || got.formatVersion !== FAR_CITY_FORMAT_VERSION) return ['the record\'s format'];
  const now = farCityInputs();
  const keys = new Set([...Object.keys(now), ...Object.keys(got.inputs ?? {})]);
  return [...keys].filter((k) => now[k] !== got.inputs?.[k]);
}

// The cells' geometry file: for each cell its vertices (float32 x y z, the game's metres) and its
// triangles (uint32 index trios), the top ones first, then the walls.
function encodeGeometry(cells) {
  const parts = [];
  const head = Buffer.alloc(4); head.writeUInt32LE(cells.length); parts.push(head);
  for (const c of cells) {
    const id = Buffer.from(c.id, 'utf8'), h = Buffer.alloc(16);
    h.writeUInt32LE(id.length, 0); h.writeUInt32LE(c.positions.length / 3, 4); h.writeUInt32LE(c.top.length / 3, 8); h.writeUInt32LE(c.walls.length / 3, 12);
    parts.push(h, id, Buffer.from(Float32Array.from(c.positions).buffer), Buffer.from(Uint32Array.from(c.top).buffer), Buffer.from(Uint32Array.from(c.walls).buffer));
  }
  return Buffer.concat(parts);
}

export function decodeGeometry(buf) {
  let o = 0;
  const u32 = () => { const v = buf.readUInt32LE(o); o += 4; return v; };
  const n = u32(), out = [];
  for (let k = 0; k < n; k++) {
    const idLen = u32(), vertices = u32(), top = u32(), walls = u32();
    const id = buf.toString('utf8', o, o + idLen); o += idLen;
    const take = (Type, count) => { const a = new Type(buf.buffer.slice(buf.byteOffset + o, buf.byteOffset + o + count * 4)); o += count * 4; return a; };
    out.push({ id, positions: take(Float32Array, vertices * 3), top: take(Uint32Array, top * 3), walls: take(Uint32Array, walls * 3) });
  }
  return out;
}

function png(width, height, rgb) {
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) { raw[y * (width * 3 + 1)] = 0; Buffer.from(rgb.buffer, rgb.byteOffset + y * width * 3, width * 3).copy(raw, y * (width * 3 + 1) + 1); }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]), crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td) >>> 0);
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

// ---- in the page ------------------------------------------------------------------------------

/** Installed into the game's page: everything the bake does there. */
function pageInstall() {
  const B = {};
  window.__farBake = B;
  B.setup = async () => {
    const seen = window.__seen;
    B.scene = seen.scenes.find((s) => s.getObjectByName('waterfront-city'));
    B.renderer = seen.renderers[0];
    const urls = performance.getEntriesByType('resource').map((e) => e.name).filter((n) => /\/node_modules\/\.vite\/deps\/three(\.module)?\.js/.test(n));
    for (const url of urls) {
      const T = await import(url);
      if (B.scene instanceof T.Scene) { B.T = T; break; }
    }
    if (!B.T) throw new Error(`the game's three module is not among ${urls.join(' ')}`);
    return { three: B.T.REVISION };
  };
  B.cells = () => {
    const out = [];
    B.scene.traverse((o) => { if (o.name?.startsWith('far:')) out.push(o.name.slice(4)); });
    return out;
  };
  B.farMaterial = () => {
    let mat = null;
    B.scene.traverse((o) => { if (!mat && o.isMesh && o.material?.name === 'fc:far') mat = o.material; });
    return mat;
  };
  B.maskReady = () => {
    const mat = B.farMaterial();
    const u = mat && B.renderer.properties.get(mat).uniforms;
    const tex = u?.fcFarMask?.value;
    return { key: mat?.customProgramCacheKey?.() ?? null, mask: tex?.name ?? null, width: tex?.image?.width ?? 0 };
  };
  // The cell's meshes (its hulls and ground, and any stitch or apron the far layer added), in world metres.
  B.meshesOf = (id) => {
    const root = B.scene.getObjectByName('far:' + id);
    root.updateMatrixWorld(true);
    const meshes = [];
    root.traverse((o) => { if (o.isMesh) meshes.push(o); });
    return meshes;
  };
  // The cell's triangles as kept: [positions, top, walls] (every face but those wholly under the water).
  B.geometry = (id, { ny, underY }) => {
    const T = B.T;
    const positions = [], top = [], walls = [];
    const v = new T.Vector3();
    let dropped = { water: 0 };
    B.meshesOf(id).forEach((mesh, m) => {
      const pos = mesh.geometry.getAttribute('position'), index = mesh.geometry.getIndex();
      const base = positions.length / 3;
      for (let i = 0; i < pos.count; i++) { v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld); positions.push(v.x, v.y, v.z); }
      const n = index ? index.count / 3 : pos.count / 3;
      for (let t = 0; t < n; t++) {
        const c = [0, 1, 2].map((k) => (index ? index.getX(t * 3 + k) : t * 3 + k));
        const p = c.map((i) => [positions[(base + i) * 3], positions[(base + i) * 3 + 1], positions[(base + i) * 3 + 2]]);
        if (p.every((q) => q[1] < underY)) { dropped.water++; continue; }
        const e1 = [p[1][0] - p[0][0], p[1][1] - p[0][1], p[1][2] - p[0][2]], e2 = [p[2][0] - p[0][0], p[2][1] - p[0][1], p[2][2] - p[0][2]];
        const f = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
        const len = Math.hypot(...f);
        if (len < 1e-9) continue;
        (f[1] / len >= ny ? top : walls).push(base + c[0], base + c[1], base + c[2]);
      }
    });
    return { positions, top, walls, dropped };
  };
  // The far material with the capture's edits after the game's own (mode 'top' or 'palette').
  B.bakeMaterial = (mode) => {
    const T = B.T, far = B.farMaterial(), edits = B.edits;
    const mat = far.clone();
    mat.side = mode === 'palette' ? T.DoubleSide : far.side;
    mat.onBeforeCompile = function (shader, renderer) {
      far.onBeforeCompile.call(this, shader, renderer);
      const resolve = (s) => s.replace(/^[ \t]*#include +<([\w\d./]+)>/gm, (_, name) => resolve(T.ShaderChunk[name]));
      let vs = resolve(shader.vertexShader), fs = resolve(shader.fragmentShader);
      const must = (s, [from, to], where) => { if (!s.includes(from)) throw new Error(`far city bake: no "${from}" in the ${where} shader`); return s.split(from).join(to); };
      vs = 'uniform vec3 uBakeEye;\n' + vs.split('cameraPosition').join('uBakeEye');
      fs = 'uniform vec3 uBakeEye;\n' + fs.split('cameraPosition').join('uBakeEye');
      fs = must(fs, edits.view, 'fragment');
      fs = must(fs, edits.mask, 'fragment');
      if (mode === 'palette') {
        vs = 'attribute vec2 aBakeClip;\nattribute vec3 aBakeNormal;\nvarying vec3 vBakeN;\n' + must(vs, edits.place, 'vertex').replace('void main() {', 'void main() {\n  vBakeN = aBakeNormal;');
        fs = 'varying vec3 vBakeN;\n' + must(must(fs, edits.flat, 'fragment'), edits.farNormal, 'fragment');
      }
      shader.vertexShader = vs;
      shader.fragmentShader = fs;
      shader.uniforms.uBakeEye = B.eyeUniform;
    };
    mat.customProgramCacheKey = () => far.customProgramCacheKey() + '|vision-bake-' + mode;
    return mat;
  };
  B.prepare = (edits) => {
    B.edits = edits;
    B.eyeUniform = { value: new B.T.Vector3() };
    B.top = B.bakeMaterial('top');
    B.palette = B.bakeMaterial('palette');
  };
  // Draw `objects` alone (the scene's lights, environment and fog kept) with `camera` into a w x h canvas; its RGBA rows, bottom first.
  B.draw = (objects, camera, w, h) => {
    const { scene, renderer, T } = B, hidden = [];
    scene.traverse((o) => { if (o.visible && (o.isMesh || o.isPoints || o.isLine || o.isSprite)) { o.visible = false; hidden.push(o); } });
    const background = scene.background, size = renderer.getSize(new T.Vector2()), ratio = renderer.getPixelRatio();
    const clear = renderer.getClearColor(new T.Color()), alpha = renderer.getClearAlpha();
    scene.background = null;
    for (const o of objects) scene.add(o);
    renderer.setPixelRatio(1);
    renderer.setSize(w, h, false);
    const gl = renderer.getContext();
    if (gl.drawingBufferWidth !== w || gl.drawingBufferHeight !== h) throw new Error(`drawing buffer ${gl.drawingBufferWidth} x ${gl.drawingBufferHeight}, not ${w} x ${h}`);
    renderer.setRenderTarget(null);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    renderer.render(scene, camera);
    const px = new Uint8Array(w * h * 4);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
    for (const o of objects) scene.remove(o);
    for (const o of hidden) o.visible = true;
    scene.background = background;
    renderer.setClearColor(clear, alpha);
    renderer.setPixelRatio(ratio);
    renderer.setSize(size.x, size.y, false);
    return px;
  };
  const base64 = (bytes) => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return btoa(s); };
  // The cell's upward faces from straight above, for the eye: an RGBA picture W x H, its top row the north edge.
  B.bakeTop = (id, keep, { x0, z0, W, H, texel, S, eye, tile }) => {
    const T = B.T;
    B.eyeUniform.value.set(eye[0], eye[1], eye[2]);
    const objects = B.meshesOf(id).map((mesh, m) => {
      const geo = new T.BufferGeometry();
      for (const [name, a] of Object.entries(mesh.geometry.attributes)) geo.setAttribute(name, a);
      geo.setIndex(keep[m]);
      const o = new T.Mesh(geo, B.top);
      o.matrixAutoUpdate = false; o.matrix.copy(mesh.matrixWorld); o.matrixWorld.copy(mesh.matrixWorld); o.matrixWorldAutoUpdate = false;
      o.frustumCulled = false;
      return o;
    });
    const out = new Uint8Array(W * H * 4), step = tile / S;
    for (let ty = 0; ty * step < H; ty++) for (let tx = 0; tx * step < W; tx++) {
      const i0 = tx * step, j0 = ty * step, i1 = Math.min(W, i0 + step), j1 = Math.min(H, j0 + step);
      const w = (i1 - i0) * S, h = (j1 - j0) * S;
      const left = x0 + i0 * texel, right = x0 + i1 * texel, north = z0 + j0 * texel, south = z0 + j1 * texel;
      const cam = new T.OrthographicCamera(-(right - left) / 2, (right - left) / 2, (south - north) / 2, -(south - north) / 2, 1, 20000);
      cam.position.set((left + right) / 2, 9000, (north + south) / 2);
      cam.up.set(0, 0, -1);
      cam.lookAt(cam.position.x, 0, cam.position.z);
      cam.updateMatrixWorld(); cam.updateProjectionMatrix();
      const px = B.draw(objects, cam, w, h);
      for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) {
        let r = 0, g = 0, b = 0, n = 0;
        for (let dj = 0; dj < S; dj++) for (let di = 0; di < S; di++) {
          const row = h - 1 - ((j - j0) * S + dj), k = (row * w + (i - i0) * S + di) * 4;
          if (px[k + 3] === 0) continue;
          r += px[k]; g += px[k + 1]; b += px[k + 2]; n++;
        }
        if (!n) continue;
        const o = (j * W + i) * 4;
        out[o] = Math.round(r / n); out[o + 1] = Math.round(g / n); out[o + 2] = Math.round(b / n); out[o + 3] = Math.round(255 * n / (S * S));
      }
    }
    for (const o of objects) o.geometry.dispose();
    return base64(out);
  };
  // Each wall triangle's area-average colour for the eye, in the order given: RGB rows, cols x rows.
  B.bakePalette = (id, walls, { block, eye, limit }) => {
    const T = B.T;
    B.eyeUniform.value.set(eye[0], eye[1], eye[2]);
    const meshes = B.meshesOf(id);
    const n = walls.length / 2, cols = Math.ceil(Math.sqrt(n)), rows = Math.ceil(n / cols);
    const out = new Uint8Array(cols * rows * 3);
    let misses = 0, covered = 0;
    // (drawn in bands of whole rows, each at most `limit` pixels high)
    const bandRows = Math.max(1, Math.floor(limit / block));
    const v = new T.Vector3();
    for (let r0 = 0; r0 < rows; r0 += bandRows) {
      const r1 = Math.min(rows, r0 + bandRows), first = r0 * cols, last = Math.min(n, r1 * cols), w = cols * block, h = (r1 - r0) * block;
      const objects = [];
      meshes.forEach((mesh, m) => {
        const list = [];
        for (let t = first; t < last; t++) if (walls[t * 2] === m) list.push(t);
        if (!list.length) return;
        const src = mesh.geometry, index = src.getIndex(), geo = new T.BufferGeometry();
        const corner = (t, k) => (index ? index.getX(walls[t * 2 + 1] * 3 + k) : walls[t * 2 + 1] * 3 + k);
        for (const [name, a] of Object.entries(src.attributes)) {
          const size = a.itemSize, arr = new Float32Array(list.length * 3 * size);
          list.forEach((t, j) => { for (let k = 0; k < 3; k++) for (let c = 0; c < size; c++) arr[(j * 3 + k) * size + c] = a.getComponent(corner(t, k), c); });
          geo.setAttribute(name, new T.BufferAttribute(arr, size));
        }
        const clip = new Float32Array(list.length * 6), normal = new Float32Array(list.length * 9);
        const pos = src.getAttribute('position');
        list.forEach((t, j) => {
          const slot = t - first, x = (slot % cols) * block, y = Math.floor(slot / cols) * block;
          [[x, y + block], [x + block, y + block], [x, y]].forEach(([px, py], k) => { clip[(j * 3 + k) * 2] = px / w * 2 - 1; clip[(j * 3 + k) * 2 + 1] = 1 - py / h * 2; });
          const p = [0, 1, 2].map((k) => v.fromBufferAttribute(pos, corner(t, k)).applyMatrix4(mesh.matrixWorld).toArray());
          const e1 = [p[1][0] - p[0][0], p[1][1] - p[0][1], p[1][2] - p[0][2]], e2 = [p[2][0] - p[0][0], p[2][1] - p[0][1], p[2][2] - p[0][2]];
          const f = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]], len = Math.hypot(...f) || 1;
          for (let k = 0; k < 3; k++) for (let c = 0; c < 3; c++) normal[(j * 3 + k) * 3 + c] = f[c] / len;
        });
        geo.setAttribute('aBakeClip', new T.BufferAttribute(clip, 2));
        geo.setAttribute('aBakeNormal', new T.BufferAttribute(normal, 3));
        const o = new T.Mesh(geo, B.palette);
        o.matrixAutoUpdate = false; o.matrix.copy(mesh.matrixWorld); o.matrixWorld.copy(mesh.matrixWorld); o.matrixWorldAutoUpdate = false;
        o.frustumCulled = false;
        objects.push(o);
      });
      const px = B.draw(objects, new T.OrthographicCamera(), w, h);
      for (let t = first; t < last; t++) {
        const slot = t - first, x0 = (slot % cols) * block, y0 = Math.floor(slot / cols) * block;
        let r = 0, g = 0, b = 0, k = 0;
        for (let y = y0; y < y0 + block; y++) for (let x = x0; x < x0 + block; x++) {
          const at = ((h - 1 - y) * w + x) * 4;
          if (px[at + 3] === 0) continue;
          r += px[at]; g += px[at + 1]; b += px[at + 2]; k++;
        }
        if (!k) { misses++; continue; }
        covered += k;
        out[t * 3] = Math.round(r / k); out[t * 3 + 1] = Math.round(g / k); out[t * 3 + 2] = Math.round(b / k);
      }
      for (const o of objects) o.geometry.dispose();
    }
    return { rgb: base64(out), cols, rows, misses, perTriangle: +(covered / Math.max(1, n)).toFixed(2) };
  };
  B.fog = () => ({ colour: B.scene.fog?.color?.toArray().map((v) => +v.toFixed(5)) ?? null, density: B.scene.fog?.density ?? null });
  B.jpeg = (rgbaB64, W, H, quality) => {
    const bytes = Uint8Array.from(atob(rgbaB64), (c) => c.charCodeAt(0));
    const canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext('2d'), data = ctx.createImageData(W, H);
    // (texels nothing covers take the average of those that are, so the picture's own mips do not darken edges)
    let r = 0, g = 0, b = 0, n = 0;
    for (let i = 0; i < W * H; i++) if (bytes[i * 4 + 3]) { r += bytes[i * 4]; g += bytes[i * 4 + 1]; b += bytes[i * 4 + 2]; n++; }
    const mean = n ? [r / n, g / n, b / n] : [0, 0, 0];
    for (let i = 0; i < W * H; i++) {
      const a = bytes[i * 4 + 3] / 255;
      for (let c = 0; c < 3; c++) data.data[i * 4 + c] = a > 0 ? Math.round(bytes[i * 4 + c]) : Math.round(mean[c]);
      data.data[i * 4 + 3] = 255;
    }
    ctx.putImageData(data, 0, 0);
    return { jpeg: canvas.toDataURL('image/jpeg', quality).split(',')[1], covered: n };
  };
}

function pageHooks(gpuName) {
  const seen = { scenes: [], renderers: [] };
  window.__seen = seen;
  const hub = new EventTarget();
  hub.addEventListener('observe', (e) => { const o = e.detail; if (o?.isScene) seen.scenes.push(o); else if (o?.isWebGLRenderer) seen.renderers.push(o); });
  window.__THREE_DEVTOOLS__ = hub;
  for (const C of [WebGLRenderingContext, WebGL2RenderingContext]) {
    const get = C.prototype.getParameter;
    C.prototype.getParameter = function (p) { if (p === 0x9246) return gpuName; return get.call(this, p); };
  }
}

const texelFor = (near) => (TEXEL.find(([d]) => near < d) ?? TEXEL[TEXEL.length - 1])[1];

export async function captureFarCity({ port = 5197, log = console.log } = {}) {
  const slice = readSlice();
  const manifest = JSON.parse(readFileSync(new URL('public/tiles/sf/manifest.json', root), 'utf8'));
  const ids = courseCells(slice, manifest);
  const eyes = stationEyes(slice);
  const vite = spawn(process.execPath, [fileURLToPath(new URL('node_modules/vite/bin/vite.js', root)), '--port', String(port), '--strictPort', '--host', '127.0.0.1'], { cwd: fileURLToPath(root), stdio: 'ignore' });
  const t0 = Date.now(), at = () => `${((Date.now() - t0) / 1000).toFixed(0)} s`;
  try {
    for (let i = 0; i < 120; i++) { try { if ((await fetch(`http://127.0.0.1:${port}/waterfront/`)).ok) break; } catch {} await new Promise((r) => setTimeout(r, 500)); }
    const { chromium } = await import('@playwright/test');
    const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
    try {
      const page = await browser.newPage({ viewport: { width: VIEW.width, height: VIEW.height } });
      page.setDefaultTimeout(900000);
      const errors = [];
      page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
      await page.addInitScript(pageHooks, GPU_NAME);
      const [e0] = eyes;
      await page.goto(`http://127.0.0.1:${port}/waterfront/?perf=1&weather=${DRIVE_WEATHER}&view=ferry&quality=${LOOK_LEVEL}&reviewCamera=${e0.join(',')},${e0[0] - 1000},${e0[1]},${e0[2]},${VIEW.fov}`, { waitUntil: 'commit' });
      await page.waitForFunction(() => window.__waterfront?.info().mode === 'intro', null, { polling: 1000 });
      log(`the game's menu at ${at()}`);
      await page.addScriptTag({ content: `(${pageInstall})();` });
      await page.waitForFunction(() => window.__seen.scenes.some((s) => s.getObjectByName('waterfront-city')), null, { polling: 1000 });
      const setup = await page.evaluate(() => window.__farBake.setup());
      await page.waitForFunction((want) => { const have = new Set(window.__farBake.cells()); return want.every((id) => have.has(id)); }, ids, { polling: 2000 });
      log(`${ids.length} cells loaded at ${at()}`);
      await page.waitForFunction(() => { const m = window.__farBake.maskReady(); return m.width >= 1024 && /wf:far-city/.test(m.key ?? ''); }, null, { polling: 2000 });
      const material = await page.evaluate(() => window.__farBake.maskReady());
      log(`far city mask ${material.width} px, material ${material.key}, at ${at()}`);
      await page.evaluate((edits) => window.__farBake.prepare(edits), SHADER_EDITS);

      rmSync(FAR_CITY_DIR, { recursive: true, force: true });
      mkdirSync(FAR_CITY_DIR, { recursive: true });
      const geometry = [], cells = [];
      for (const id of ids) {
        const g = await page.evaluate(({ id, opts }) => window.__farBake.geometry(id, opts), { id, opts: { ny: TOP_MIN_NY, underY: UNDER_WATER_Y } });
        if (!g.top.length && !g.walls.length) { log(`${id}: nothing above the water (${JSON.stringify(g.dropped)})`); continue; }
        // the picture's rectangle: the kept upward faces' extent; its texel by how near they come to the course
        let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity, near = Infinity;
        const route = [];
        for (const e of slice.itinerary.edges) for (const p of e.points) route.push(p);
        const used = new Set(g.top);
        for (const i of used) {
          const x = g.positions[i * 3], z = g.positions[i * 3 + 2];
          x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z);
        }
        for (const i of [...used, ...g.walls]) {
          const x = g.positions[i * 3], z = g.positions[i * 3 + 2];
          for (let k = 0; k < route.length; k += 4) near = Math.min(near, Math.hypot(x - route[k][0], z - route[k][1]));
        }
        const texel = texelFor(near);
        x0 = Math.floor(x0 / texel) * texel; z0 = Math.floor(z0 / texel) * texel;
        const W = Math.max(1, Math.ceil((x1 - x0) / texel)), H = Math.max(1, Math.ceil((z1 - z0) / texel));
        // (which mesh and triangle each kept face is, for drawing it on the page)
        const meshFaces = await page.evaluate(({ id, opts }) => {
          const B = window.__farBake, g = B.geometry(id, opts), meshes = B.meshesOf(id);
          const counts = meshes.map((m) => m.geometry.getAttribute('position').count), bases = counts.map((_, k) => counts.slice(0, k).reduce((a, b) => a + b, 0));
          const meshOf = (i) => { let m = 0; while (m + 1 < bases.length && bases[m + 1] <= i) m++; return m; };
          const top = meshes.map(() => []), walls = [];
          for (let t = 0; t < g.top.length; t += 3) { const m = meshOf(g.top[t]); top[m].push(g.top[t] - bases[m], g.top[t + 1] - bases[m], g.top[t + 2] - bases[m]); }
          // walls by the triangle number they have in their mesh (found by their corners)
          const byCorners = meshes.map((mesh) => {
            const index = mesh.geometry.getIndex(), n = index ? index.count / 3 : mesh.geometry.getAttribute('position').count / 3, map = new Map();
            for (let t = 0; t < n; t++) map.set([0, 1, 2].map((k) => (index ? index.getX(t * 3 + k) : t * 3 + k)).join(','), t);
            return map;
          });
          for (let t = 0; t < g.walls.length; t += 3) {
            const m = meshOf(g.walls[t]);
            walls.push(m, byCorners[m].get([g.walls[t] - bases[m], g.walls[t + 1] - bases[m], g.walls[t + 2] - bases[m]].join(',')));
          }
          window.__farBake.faces = { top, walls };
          return { top: top.map((a) => a.length / 3), walls: walls.length / 2 };
        }, { id, opts: { ny: TOP_MIN_NY, underY: UNDER_WATER_Y } });
        geometry.push({ id, positions: g.positions, top: g.top, walls: g.walls });
        const cell = { id, near: Math.round(near), texel, x0, z0, width: W, height: H, top: g.top.length / 3, walls: g.walls.length / 3, dropped: g.dropped, stations: [] };
        const centre = [(x0 + x1) / 2, 0, (z0 + z1) / 2];
        for (let k = 0; k < eyes.length; k++) {
          const eye = eyes[k];
          // the game's own fog colour for a view from this eye toward the cell (its frame sets it)
          await page.evaluate(({ eye, centre, fov }) => window.__waterfront.reviewPose([...eye, centre[0], eye[1], centre[2], fov]), { eye, centre, fov: VIEW.fov });
          await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r)))));
          const fog = await page.evaluate(() => window.__farBake.fog());
          const station = { fog: fog.colour };
          if (cell.top) {
            const rgba = await page.evaluate(({ id, args }) => window.__farBake.bakeTop(id, window.__farBake.faces.top.map((a) => a), args),
              { id, args: { x0, z0, W, H, texel, S: SUPERSAMPLE, eye, tile: 1024 } });
            const { jpeg, covered } = await page.evaluate(({ rgba, W, H }) => window.__farBake.jpeg(rgba, W, H, 0.9), { rgba, W, H });
            const file = `far-${id}-top-${k}.jpg`, bytes = Buffer.from(jpeg, 'base64');
            writeFileSync(new URL(file, FAR_CITY_DIR), bytes);
            station.top = { file, sha256: sha(bytes), covered: round(covered / (W * H), 3) };
          }
          if (cell.walls) {
            const got = await page.evaluate(({ id, args }) => window.__farBake.bakePalette(id, window.__farBake.faces.walls, args), { id, args: { block: PALETTE_BLOCK, eye, limit: 2048 } });
            const file = `far-${id}-walls-${k}.png`, bytes = png(got.cols, got.rows, Buffer.from(got.rgb, 'base64'));
            writeFileSync(new URL(file, FAR_CITY_DIR), bytes);
            station.palette = { file, sha256: sha(bytes), cols: got.cols, rows: got.rows, misses: got.misses, perTriangle: got.perTriangle };
          }
          cell.stations.push(station);
        }
        cells.push(cell);
        log(`${id}: ${cell.top} up, ${cell.walls} walls, near ${cell.near} m, ${W} x ${H} at ${texel} m, ${meshFaces.top.length} meshes (${at()})`);
      }
      const geo = deflateSync(encodeGeometry(geometry), { level: 9 });
      writeFileSync(new URL(FAR_CITY_GEOMETRY, FAR_CITY_DIR), geo);
      const record = {
        format: FAR_CITY_FORMAT, formatVersion: FAR_CITY_FORMAT_VERSION,
        source: "the running web game's far skyline (src/render/far-layer.ts and the waterfront's edits on it), drawn by visionos/tools/capture-far-city.mjs",
        weather: DRIVE_WEATHER, lookLevel: LOOK_LEVEL, three: setup.three, material: material.key, eyes, selection: STREET_SKYLINE,
        topMinNy: TOP_MIN_NY, underWaterY: UNDER_WATER_Y, paletteBlock: PALETTE_BLOCK, supersample: SUPERSAMPLE,
        geometry: { file: FAR_CITY_GEOMETRY, sha256: sha(geo), cells: geometry.length, triangles: cells.reduce((n, c) => n + c.top + c.walls, 0) },
        cells, errors: errors.slice(0, 10), inputs: farCityInputs(),
      };
      writeFileSync(FAR_CITY_FILE, JSON.stringify(record, null, 1) + '\n');
      log(`far city: ${cells.length} cells, ${record.geometry.triangles} triangles, at ${at()}${errors.length ? `; ${errors.length} page errors (first: ${errors[0]})` : ''}`);
      return record;
    } finally { await browser.close(); }
  } finally { vite.kill(); }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  if (process.argv.includes('--check')) {
    const stale = farCityStale();
    if (stale.length) { console.error(`far city pictures are stale (${stale.slice(0, 6).join(', ')}${stale.length > 6 ? ', …' : ''}): run node visionos/tools/capture-far-city.mjs`); process.exit(1); }
    console.log(`far city pictures up to date (${JSON.parse(readFileSync(FAR_CITY_FILE, 'utf8')).cells.length} cells)`);
  } else {
    await captureFarCity();
  }
}
