// Golden Gate Park's ground as the game draws it (its mown lawn, its paths and worn earth, the aerial
// graded greener far off), for the app's park ride.
//
// The game lays the park as seven patches (waterfront/golden-gate-park/index.js: five 1,020 m bands
// along the park, the Conservatory valley and the Music Concourse in finer detail), each a 10 m
// lattice over its drawn ground with the patch's aerial photograph, whose alpha is the park's outline
// (roads cut out). Its material (waterfront/ggp-ground/ground-material.js) draws a living lawn near the
// eye (the paths crisp from the baked mask, earth worn at their edges and under the trees, rough grass
// toward the groves) and the aerial, graded toward the park's summer green, far off: all lawn within
// 170 m of the eye, all aerial past 520 m. RealityKit has no such shader: this runs the game's page in
// Chromium, reaches each patch's mesh through three's devtools hook and draws it, with its own
// material (the capture's edits, PARK_EDITS, only fix how near it is and read out the colour before
// the light), from straight above, in 50 m blocks.
//
// Each block is drawn at a texel by how near the park ride comes to it (BLOCK_TEXELS: 0.25 m within
// 40 m of the ride, 0.5 m within 150 m, 1 m within 450 m, 2.5 m further), and both looks are drawn where
// the ride passes between 170 m and 520 m off: each texel takes the game's own mix of the two at the
// nearest the cab comes to it (as a tree's level is chosen in capture-scenery.mjs). A patch's blocks
// are packed in one picture (its atlas), each with a border of BORDER texels drawn round it.
//
//   colour   the patch's ground before the light, in sRGB, a JPEG atlas (each texel the average of
//            the four samples drawn there, one sample a pixel)
//   alpha    the outline (the aerial's alpha), a grey PNG atlas
//   geometry the patch's own mesh as the game built it (positions on the lattice, 7.5 cm over its
//            drawn ground, 9.5 cm for the detailed two), the triangles of the blocks kept (park-ground.geo)
//
// The park's edges are drawn the same way (park-edges.mjs makes their shapes with the game's own
// waterfront/ggp-ground/kerbs.js, in Node): the road shoulders and the verges behind the strips' walks
// in the ground material (the park overview where a patch reads its aerial), the walks over the side
// streets' strips in the walk material (ggp-ground/walk-material.js: scored concrete, or a planted verge
// behind the precast kerb band where the park has no sidewalk on that side), each family in 10 m
// blocks (EDGE_BLOCK_M) of its own atlas at the texels and looks the patches take. The kerb's face is
// upright, which a picture from above cannot hold: its colour, by height up the face, is drawn from a
// flat swatch of the walk material at the face's kind (FACE_SWATCH). The kerb band's 15 cm of stone
// along the walk's front is finer than the walks' texels: the walks are drawn from above without it
// (WALK_TOP_EDITS) and its colour, by the metres across it, from a swatch too (BAND_SWATCH).
//
//   edges    park-<family>-colour.jpg for shoulders, verges and walks; their shapes are not kept here:
//            export-scene.mjs makes them again (park-edges.mjs) and holds them to the record's hash
//
// Written to visionos/FogCityVision/Resources/ParkGround with a record (park-ground.json); `--check`
// holds them to the game's files without a browser.
//
//   node visionos/tools/capture-park-ground.mjs           render and write (a few minutes)
//   node visionos/tools/capture-park-ground.mjs --check   exit 1 if the game's park ground or this tool changed since
import { readFileSync, writeFileSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { deflateSync, inflateSync, crc32 } from 'node:zlib';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { SLICE_FILE } from './export-slice.mjs';
import { LOOK_LEVEL } from './capture-landforms.mjs';
import { sliceSquares } from './capture-coastal-ground.mjs';
import { DRIVE_WEATHER } from '../core/drive-core.mjs';
import { parkEdges, edgeHash, bandSplit, gridPieces, joinGeometry, EDGE_SOURCES, KERB_BAND_M } from './park-edges.mjs';

const root = new URL('../../', import.meta.url);
const TOOL = 'visionos/tools/capture-park-ground.mjs';
export const PARK_DIR = new URL('visionos/FogCityVision/Resources/ParkGround/', root);
export const PARK_FILE = new URL('park-ground.json', PARK_DIR);
export const PARK_GEOMETRY = 'park-ground.geo';
export const PARK_FORMAT = 'fog-city-vision-park-ground';
export const PARK_FORMAT_VERSION = 2;
/**
 * The game's patches (golden-gate-park/index.js createGoldenGatePark), each with the line that makes it
 * there (held to the file once each), its bounds, and how far over its drawn ground the game lays it
 * (`groundGrid(p.bounds, ground, p.detail ? .095 : .075)`).
 */
export const PARK_PATCHES = Object.freeze([
  ...Array.from({ length: 5 }, (_, i) => ({ id: 'park' + i, bounds: [-10320 + 1020 * i, 2300, -9300 + 1020 * i, 3500], lift: 0.075 })),
  { id: 'valley', bounds: [-5970, 2470, -5700, 2670], lift: 0.095, detail: true },
  { id: 'concourse', bounds: [-6790, 2550, -6250, 2990], lift: 0.095, detail: true },
]);
/** The lines of index.js that make the patches as PARK_PATCHES has them. */
export const PATCH_LINES = Object.freeze([
  "const patches=Array.from({length:5},(_,i)=>({id:'park'+i,bounds:[-10320+1020*i,2300,-9300+1020*i,3500]}));",
  "patches.push({id:'valley',bounds:[-5970,2470,-5700,2670],detail:true});",
  "patches.push({id:'concourse',bounds:[-6790,2550,-6250,2990],detail:true});",
  "p.mesh=new T.Mesh(groundGrid(p.bounds,ground,p.detail?.095:.075),mat);p.mesh.name='Golden Gate Park '+p.id;",
  "const mat=createParkGroundMaterial(renderer,{map:texture,polygonOffsetFactor:p.detail?-3:-1,name:'ggp-ground '+p.id});",
]);
/** The material's alpha test (ground-material.js createParkGroundMaterial `alphaTest = 0.18`). */
export const PARK_CUTOFF = 0.18;
/** ground-material.js NEAR_LAWN: all lawn within the first, all aerial past the second (metres from the eye). */
export const NEAR_LAWN = Object.freeze([170, 520]);
/** A block's side (m): the patches' bounds are on the 10 m lattice, and so are the blocks. */
export const BLOCK_M = 50;
/** [metres from the ride, texel]: a block takes the texel of the first its nearest point is within. */
export const BLOCK_TEXELS = Object.freeze([[40, 0.25], [150, 0.5], [450, 1], [Infinity, 2.5]]);
/** Texels drawn round each block in its atlas place, for the picture's filtering at its edge. */
export const BORDER = 2;
/** The atlases' width. */
export const ATLAS_W = 4096;
const SUPERSAMPLE = 2;
const JPEG_QUALITY = 0.9;
const GPU_NAME = 'ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)';
/**
 * The capture's edits to the park ground shader, each [game's text, capture's text]; `near` is filled
 * with the look drawn (1 the lawn, 0 the graded aerial). Each must be in the shader once
 * (visionos/tests/drift-guard.spec-node.mjs holds ground-material.js to them).
 */
export const PARK_EDITS = Object.freeze({
  globals: ['varying vec2 ggXZ; uniform vec2 ggNear; float ggPathShare;',
    'varying vec2 ggXZ; uniform vec2 ggNear; float ggPathShare;\nvec3 parkBakeEncode( vec3 c ) { c = clamp( c, 0.0, 1.0 ); return mix( c * 12.92, 1.055 * pow( c, vec3( 1.0 / 2.4 ) ) - 0.055, step( vec3( 0.0031308 ), c ) ); }'],
  near: ['float near = 1.0 - smoothstep(ggNear.x, ggNear.y, dist);', 'float near = NEAR;'],
  out: ['diffuseColor.rgb = mix(far, drawn, near);',
    'diffuseColor.rgb = mix(far, drawn, near);\n        gl_FragColor = vec4( parkBakeEncode( diffuseColor.rgb ), diffuseColor.a ); return;'],
});
/**
 * The capture's edits to the park's walk shader (walk-material.js walkMaterial), as PARK_EDITS: the
 * colour read out before the light. It has no distance-made look to fix.
 */
export const WALK_EDITS = Object.freeze({
  globals: ['varying vec4 vGgWalk; varying vec3 vGgWorld; uniform sampler2D ggConcrete;',
    'varying vec4 vGgWalk; varying vec3 vGgWorld; uniform sampler2D ggConcrete;\nvec3 parkBakeEncode( vec3 c ) { c = clamp( c, 0.0, 1.0 ); return mix( c * 12.92, 1.055 * pow( c, vec3( 1.0 / 2.4 ) ) - 0.055, step( vec3( 0.0031308 ), c ) ); }'],
  out: ['diffuseColor.rgb = kind > 1.5 ? mix(face * 0.62, face, smoothstep(0.0, 0.16, width)) : top;',
    'diffuseColor.rgb = kind > 1.5 ? mix(face * 0.62, face, smoothstep(0.0, 0.16, width)) : top;\n        gl_FragColor = vec4( parkBakeEncode( diffuseColor.rgb ), 1.0 ); return;'],
});
/**
 * The walks' picture from above is drawn without the precast kerb band (its 15 cm of stone, which the
 * scene draws from BAND_SWATCH): the texels by the band's back edge are the walk or verge behind it.
 */
export const WALK_TOP_EDITS = Object.freeze({ ...WALK_EDITS,
  band: ['float kerbBand = 1.0 - smoothstep(0.15 - lineW, 0.15 + lineW, t);', 'float kerbBand = 0.0;'],
});
/** The edges' blocks' side (m): the shoulders, walks and verges are strips 2 m or so wide. */
export const EDGE_BLOCK_M = 10;
/** Each family of edges and the game's material it is drawn in (walk-material.js parkWalkMaterials: `lawn` the ground material, `walk`). */
export const EDGE_FAMILIES = Object.freeze({ shoulders: 'lawn', verges: 'lawn', walks: 'walk' });
/**
 * The kerb's face (kerbs.js: kind 2, its `width` 0 at its foot to 0.16 m at its top; the walk shader
 * darkens it toward the foot) drawn flat: a square of the walk material `side` metres at (x, z), away
 * from every walk, its `ggWalk` (s, 0, 2, width) with the width rising from 0 to `top` across it. `s`
 * is between the precast kerb's joints (every 1.83 m), as most of a face is.
 */
export const FACE_SWATCH = Object.freeze({ x: 0, z: 0, side: 1, texel: 0.05, s: 0.9, top: 0.16 });
/**
 * The kerb band's top (walk-material.js: its stone within KERB_BAND_M of the kerb line) drawn flat beside
 * the face's swatch: the walk material at `s`, kind 1 (a walk; the band is the same stone on a verge
 * side), the strip's usual `width`, t rising from 0 to `across` across the square.
 */
export const BAND_SWATCH = Object.freeze({ x: 2, z: 0, side: 1, texel: 0.05, s: 0.9, kind: 1, width: 2.35, across: KERB_BAND_M });
/** The game's files the park ground's look, place and shape come from. */
const SOURCES = Object.freeze([
  'waterfront/golden-gate-park/index.js', 'waterfront/ggp-ground/ground-material.js', 'waterfront/ggp-ground/mask-codec.mjs',
  'waterfront/ggp-ground/mask.png', 'waterfront/golden-gate-park/overview.webp', 'waterfront/landscape/turf-detail.webp',
  ...['park0', 'park1', 'park2', 'park3', 'park4', 'valley', 'concourse'].map((id) => `waterfront/golden-gate-park/${id}.webp`),
  'src/render/grass-noise.ts', 'waterfront/ggp-ground/walk-material.js', 'public/textures/surfaces/concrete_albedo.webp', 'public/textures/surfaces/asphalt_albedo.webp',
  ...EDGE_SOURCES, 'visionos/tools/park-edges.mjs', TOOL,
]);

const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const readSlice = () => JSON.parse(readFileSync(SLICE_FILE('embarcadero'), 'utf8'));
const smoothstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** The drive's ways as segments [ax, az, bx, bz]: the course's edges and the park ride's streets. */
export function waySegments(slice) {
  const out = [], park = new Set(slice.drive.parkRide?.streets ?? []);
  const add = (pts) => { for (let i = 1; i < pts.length; i++) out.push([pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]]); };
  for (const e of slice.itinerary.edges) add(e.points);
  for (const e of slice.roads.edges) if (park.has(e.id)) add(e.points);
  return out;
}
const segDist = (x, z, [ax, az, bx, bz]) => {
  const ex = bx - ax, ez = bz - az, l2 = ex * ex + ez * ez;
  const t = l2 ? Math.min(1, Math.max(0, ((x - ax) * ex + (z - az) * ez) / l2)) : 0;
  return Math.hypot(x - ax - ex * t, z - az - ez * t);
};
/** Metres from a box to the nearest of the segments. */
export function boxDistance(segments, x0, z0, x1, z1) {
  let best = Infinity;
  for (const s of segments) {
    // (to the segment from the box: the box's distance to the segment's nearest point, sampled finely enough at 1 m)
    const n = Math.max(1, Math.ceil(Math.hypot(s[2] - s[0], s[3] - s[1])));
    for (let k = 0; k <= n; k++) {
      const x = s[0] + ((s[2] - s[0]) * k) / n, z = s[1] + ((s[3] - s[1]) * k) / n;
      const d = Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(z0 - z, 0, z - z1));
      if (d < best) best = d;
    }
  }
  return best;
}

/**
 * The patches the drive reaches (over the slice's tiles) and their blocks: each 50 m square of a patch
 * over one of the slice's tiles, with its texel by how near the ride comes, and the looks it needs.
 */
export function parkBlocks(slice) {
  const squares = sliceSquares(slice), segments = waySegments(slice);
  const out = [];
  for (const p of PARK_PATCHES) {
    const [X0, Z0, X1, Z1] = p.bounds;
    const near = segments.filter((s) => Math.min(s[0], s[2]) < X1 + 3000 && Math.max(s[0], s[2]) > X0 - 3000 && Math.min(s[1], s[3]) < Z1 + 3000 && Math.max(s[1], s[3]) > Z0 - 3000);
    const blocks = [];
    for (let x = X0; x < X1; x += BLOCK_M) for (let z = Z0; z < Z1; z += BLOCK_M) {
      const b = [x, z, Math.min(X1, x + BLOCK_M), Math.min(Z1, z + BLOCK_M)];
      if (!squares.some((s) => s[0] < b[2] && s[2] > b[0] && s[1] < b[3] && s[3] > b[1])) continue;
      const dMin = near.length ? boxDistance(near, ...b) : Infinity;
      const dMax = Math.max(...[[b[0], b[1]], [b[2], b[1]], [b[0], b[3]], [b[2], b[3]]].map(([cx, cz]) => near.length ? Math.min(...near.map((s) => segDist(cx, cz, s))) : Infinity));
      const texel = BLOCK_TEXELS.find(([m]) => dMin < m)[1];
      // (the looks it needs: the lawn where the cab comes within 520 m, the aerial where it stays past 170 m)
      blocks.push({ bounds: b, texel, dMin: Math.round(dMin * 10) / 10, lawn: dMin < NEAR_LAWN[1], aerial: dMax > NEAR_LAWN[0] });
    }
    if (blocks.length) out.push({ ...p, blocks });
  }
  return out;
}

/**
 * The edges' blocks, by family: each EDGE_BLOCK_M square a piece of the family reaches from above
 * (park-edges.mjs gridPieces; the walks' faces aside, drawn from the swatch), as [i, j] on that grid,
 * its bounds, its texel by how near the ride comes (BLOCK_TEXELS) and the looks it needs (as a patch's).
 */
export function edgeBlocks(slice, edges) {
  const segments = waySegments(slice);
  const lists = {
    shoulders: [[edges.shoulders, null]],
    verges: [...edges.chunks.values()].map((c) => [c.verges, null]),
    walks: [...edges.chunks.values()].map((c) => [bandSplit(c.walks).rest, null]),
  };
  const out = {};
  for (const [family, list] of Object.entries(lists)) {
    const keys = new Map();
    for (const [g, only] of list) for (const p of gridPieces(g, EDGE_BLOCK_M, only)) keys.set(`${p.i},${p.j}`, [p.i, p.j]);
    out[family] = [...keys.values()].sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(([i, j]) => {
      const b = [i * EDGE_BLOCK_M, j * EDGE_BLOCK_M, (i + 1) * EDGE_BLOCK_M, (j + 1) * EDGE_BLOCK_M];
      const near = segments.filter((s) => Math.min(s[0], s[2]) < b[2] + 600 && Math.max(s[0], s[2]) > b[0] - 600 && Math.min(s[1], s[3]) < b[3] + 600 && Math.max(s[1], s[3]) > b[1] - 600);
      const dMin = near.length ? boxDistance(near, ...b) : Infinity;
      const dMax = Math.max(...[[b[0], b[1]], [b[2], b[1]], [b[0], b[3]], [b[2], b[3]]].map(([cx, cz]) => near.length ? Math.min(...near.map((s) => segDist(cx, cz, s))) : Infinity));
      const texel = BLOCK_TEXELS.find(([m]) => dMin < m)[1];
      return { key: `${i},${j}`, bounds: b, texel, dMin: Math.round(dMin * 10) / 10, lawn: dMin < NEAR_LAWN[1], aerial: dMax > NEAR_LAWN[0] };
    });
  }
  return out;
}

/** The band swatch's square (its block: bounds and texel). */
export const bandBlock = () => ({ key: 'band', bounds: [BAND_SWATCH.x, BAND_SWATCH.z, BAND_SWATCH.x + BAND_SWATCH.side, BAND_SWATCH.z + BAND_SWATCH.side], texel: BAND_SWATCH.texel });

/** The band swatch as a mesh of the walk material (z grows with the metres across from the kerb line). */
export function bandSwatch() {
  const { x, z, side, s, kind, width, across } = BAND_SWATCH;
  const positions = Float32Array.from([x, 0, z, x + side, 0, z, x, 0, z + side, x + side, 0, z + side]);
  const normals = Float32Array.from([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]);
  const ggWalk = Float32Array.from([s, 0, kind, width, s, 0, kind, width, s, across, kind, width, s, across, kind, width]);
  return { positions, normals, ggWalk, indices: Uint32Array.from([0, 2, 1, 1, 2, 3]) };
}

/** The face swatch's square (its block: bounds and texel). */
export const faceBlock = () => ({ key: 'face', bounds: [FACE_SWATCH.x, FACE_SWATCH.z, FACE_SWATCH.x + FACE_SWATCH.side, FACE_SWATCH.z + FACE_SWATCH.side], texel: FACE_SWATCH.texel });

/** The face swatch as a mesh of the walk material (z grows with the face's height), in the arrays park-edges.mjs uses. */
export function faceSwatch() {
  const { x, z, side, s, top } = FACE_SWATCH;
  const positions = Float32Array.from([x, 0, z, x + side, 0, z, x, 0, z + side, x + side, 0, z + side]);
  const normals = Float32Array.from([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]);
  const ggWalk = Float32Array.from([s, 0, 2, 0, s, 0, 2, 0, s, 0, 2, top, s, 0, 2, top]);
  // (wound to face up, as three draws front faces: x, z+, x+ then x+, z+, x+ z+)
  return { positions, normals, ggWalk, indices: Uint32Array.from([0, 2, 1, 1, 2, 3]) };
}

// (the record a line an entry, with each array of plain values and each object of them on one line: some
// 6,000 blocks; JSON.parse reads it back the same)
const PRIM = String.raw`(?:-?[\d.eE+-]+|"(?:[^"\\\n]|\\.)*"|true|false|null)`;
const ARR = new RegExp(String.raw`\[\n\s*(${PRIM}(?:,\n\s*${PRIM})*)\n\s*\]`, 'g');
const OBJ = new RegExp(String.raw`\{\n((?:[ ]*"(?:[^"\\\n]|\\.)*": (?:${PRIM}|\[[^\n\[\]{}]*\]),?\n)+)[ ]*\}`, 'g');
export const recordJson = (record) => JSON.stringify(record, null, 1)
  .replace(ARR, (_, body) => '[' + body.split(/,\n\s*/).join(', ') + ']')
  .replace(OBJ, (_, body) => '{ ' + body.trim().split(/,\n\s*/).join(', ') + ' }');

/** Hashes of everything the pictures depend on: the game's sources, the slice's tiles and ways, this tool. */
export function parkInputs() {
  const out = Object.fromEntries(SOURCES.map((f) => [f, sha(readFileSync(new URL(f, root)))]));
  const slice = readSlice();
  out.tiles = sha(JSON.stringify(slice.render.tiles));
  out.ways = sha(JSON.stringify(waySegments(slice)));
  out.weather = DRIVE_WEATHER;
  return out;
}

function encodeGeometry(sites) {
  const parts = [];
  const head = Buffer.alloc(4); head.writeUInt32LE(sites.length); parts.push(head);
  for (const s of sites) {
    const id = Buffer.from(s.id, 'utf8'), h = Buffer.alloc(12);
    h.writeUInt32LE(id.length, 0); h.writeUInt32LE(s.positions.length / 3, 4); h.writeUInt32LE(s.indices.length / 3, 8);
    parts.push(h, id, Buffer.from(Float32Array.from(s.positions).buffer), Buffer.from(Uint32Array.from(s.indices).buffer));
  }
  return Buffer.concat(parts);
}

export function decodeGeometry(buf) {
  let o = 0;
  const u32 = () => { const v = buf.readUInt32LE(o); o += 4; return v; };
  const n = u32(), out = [];
  for (let k = 0; k < n; k++) {
    const idLen = u32(), vertices = u32(), triangles = u32();
    const id = buf.toString('utf8', o, o + idLen); o += idLen;
    const take = (Type, count) => { const a = new Type(buf.buffer.slice(buf.byteOffset + o, buf.byteOffset + o + count * 4)); o += count * 4; return a; };
    out.push({ id, positions: take(Float32Array, vertices * 3), indices: take(Uint32Array, triangles * 3) });
  }
  return out;
}

/** The record, its pictures (by file name) and the patches' geometry; null when nothing was captured. */
export function readParkGround() {
  if (!existsSync(PARK_FILE)) return null;
  const record = JSON.parse(readFileSync(PARK_FILE, 'utf8'));
  const files = new Map();
  for (const f of [...record.sites.flatMap((site) => [site.colour, site.alpha]), ...Object.values(record.edges?.families ?? {}).map((e) => e.colour)]) {
    const bytes = readFileSync(new URL(f.file, PARK_DIR));
    if (sha(bytes) !== f.sha256) throw new Error(`park ground: ${f.file} is not the one its record names`);
    files.set(f.file, bytes);
  }
  // (a drive that reaches no part of the park has no geometry: `none` says why)
  if (!record.geometry) return { record, files, geometry: [] };
  const geo = readFileSync(new URL(PARK_GEOMETRY, PARK_DIR));
  if (sha(geo) !== record.geometry.sha256) throw new Error('park ground: park-ground.geo is not the one its record names');
  return { record, files, geometry: decodeGeometry(inflateSync(geo)) };
}

/** Why the pictures are stale (empty when they are not). */
export function parkStale() {
  const got = existsSync(PARK_FILE) ? JSON.parse(readFileSync(PARK_FILE, 'utf8')) : null;
  if (!got) return ['no park-ground.json'];
  if (got.format !== PARK_FORMAT || got.formatVersion !== PARK_FORMAT_VERSION) return ['the record\'s format'];
  const now = parkInputs();
  const keys = new Set([...Object.keys(now), ...Object.keys(got.inputs ?? {})]);
  return [...keys].filter((k) => now[k] !== got.inputs?.[k]);
}

/** The lines PATCH_LINES of index.js not in it once (empty when the patches are made as this tool has them). */
export function patchLinesMoved() {
  const text = readFileSync(new URL('waterfront/golden-gate-park/index.js', root), 'utf8');
  return PATCH_LINES.filter((line) => text.split(line).length !== 2);
}

function png(width, height, bytes, channels) {
  const row = width * channels, raw = Buffer.alloc((row + 1) * height);
  for (let y = 0; y < height; y++) { raw[y * (row + 1)] = 0; Buffer.from(bytes.buffer, bytes.byteOffset + y * row, row).copy(raw, y * (row + 1) + 1); }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]), crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td) >>> 0);
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = channels === 1 ? 0 : 2;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

/**
 * Colour under the cut-out (opacity below PARK_CUTOFF: the roads the aerial's outline leaves out) is
 * what the aerial picture keeps there, flat blocks its compressor left; filtering would bleed it into
 * the edge of the lawn. Each such texel takes the mean of covered neighbours, growing out `passes`
 * texels, and the rest the covered mean. In place on sRGB bytes; returns rgb.
 */
export function bleed(rgb, alpha, width, height, passes = 4) {
  const cut = PARK_CUTOFF * 255, n = width * height;
  const known = new Uint8Array(n);
  let sr = 0, sg = 0, sb = 0, sn = 0;
  for (let o = 0; o < n; o++) if (alpha[o] >= cut) { known[o] = 1; sr += rgb[o * 3]; sg += rgb[o * 3 + 1]; sb += rgb[o * 3 + 2]; sn++; }
  if (!sn || sn === n) return rgb;
  for (let p = 0; p < passes; p++) {
    const next = [];
    for (let j = 0; j < height; j++) for (let i = 0; i < width; i++) {
      const o = j * width + i;
      if (known[o]) continue;
      let r = 0, g = 0, b = 0, c = 0;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        const x = i + di, y = j + dj;
        if (x < 0 || y < 0 || x >= width || y >= height) continue;
        const q = y * width + x;
        if (known[q]) { r += rgb[q * 3]; g += rgb[q * 3 + 1]; b += rgb[q * 3 + 2]; c++; }
      }
      if (c) next.push([o, Math.round(r / c), Math.round(g / c), Math.round(b / c)]);
    }
    if (!next.length) break;
    for (const [o, r, g, b] of next) { rgb[o * 3] = r; rgb[o * 3 + 1] = g; rgb[o * 3 + 2] = b; known[o] = 1; }
  }
  const mean = [Math.round(sr / sn), Math.round(sg / sn), Math.round(sb / sn)];
  for (let o = 0; o < n; o++) if (!known[o]) { rgb[o * 3] = mean[0]; rgb[o * 3 + 1] = mean[1]; rgb[o * 3 + 2] = mean[2]; }
  return rgb;
}

/**
 * Packs the blocks of a patch in rows ATLAS_W wide, the largest first: each block's place [x, y] (its
 * border's corner) and size [w, h] in texels with its border; the atlas's height.
 */
export function packAtlas(blocks) {
  const sized = blocks.map((b, k) => {
    const w = Math.round((b.bounds[2] - b.bounds[0]) / b.texel) + 2 * BORDER, h = Math.round((b.bounds[3] - b.bounds[1]) / b.texel) + 2 * BORDER;
    return { k, w, h };
  }).sort((a, b) => b.h - a.h || b.w - a.w || a.k - b.k);
  const places = new Array(blocks.length);
  let x = 0, y = 0, row = 0;
  for (const s of sized) {
    if (x + s.w > ATLAS_W) { y += row; x = 0; row = 0; }
    places[s.k] = { x, y, w: s.w, h: s.h };
    x += s.w; row = Math.max(row, s.h);
  }
  return { places, height: y + row };
}

// ---- in the page ------------------------------------------------------------------------------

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

/** Installed into the game's page: everything the bake does there. */
function pageInstall() {
  const B = {};
  window.__parkBake = B;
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
  // (one of the edges' meshes made here from park-edges.mjs's shapes, else a patch: the edges' first,
  // for the game names its own chunks' pieces 'Golden Gate Park verges' and 'Golden Gate Park walks' too)
  const mesh = (id) => B.scene.getObjectByName('vision park edges ' + id) ?? B.scene.getObjectByName('Golden Gate Park ' + id);
  const size = (t) => (t?.image ? [t.image.width ?? t.image.naturalWidth ?? 0, t.image.height ?? t.image.naturalHeight ?? 0] : [0, 0]);
  // Each patch's mesh and the size of the aerial it draws now (the near one is 1 m a texel, 1,020 wide; the far one 256).
  B.ready = (ids) => ids.map((id) => { const m = mesh(id); return [id, m ? 'ready' : 'no mesh', m ? size(m.material.map) : null, m?.material.customProgramCacheKey()]; });
  B.materials = new Map();
  // The patch's material with the capture's edits for one look (near 1: the lawn; 0: the graded aerial).
  B.material = (id, near, edits) => {
    // (every edit's name and length in the tag: two sets of edits make two programs)
    const tag = Object.entries(edits).map(([name, [, to]]) => name + to.length).join('.') + ':' + edits.out[1].slice(-40), key = id + ':' + near + ':' + tag;
    if (B.materials.has(key)) return B.materials.get(key);
    const T = B.T, game = mesh(id).material, mat = game.clone();
    mat.onBeforeCompile = function (shader, r) {
      game.onBeforeCompile.call(this, shader, r);
      let fs = shader.fragmentShader;
      for (const [name, [from, to]] of Object.entries(edits)) {
        const n = fs.split(from).length - 1;
        if (n !== 1) throw new Error(`park ground bake: "${name}" is in the game's park ground shader ${n} times, not once`);
        fs = fs.replace(from, () => to.replace('NEAR', near ? '1.0' : '0.0'));
      }
      shader.fragmentShader = fs;
    };
    mat.customProgramCacheKey = () => game.customProgramCacheKey() + '|vision-park-bake-' + near + '|' + tag;
    mat.transparent = false; mat.blending = T.NoBlending; mat.depthWrite = true; mat.alphaTest = 0; mat.polygonOffset = false;
    B.materials.set(key, mat);
    return mat;
  };
  // Draws blocks of one patch, in one look, from straight above: for each, its colour (sRGB bytes) and
  // alpha with its border, rows from the north. Returns { missing } if the textures are not loaded yet.
  B.bake = ({ id, near, blocks, S, border, edits }) => {
    const T = B.T, m = mesh(id), game = m.material, renderer = B.renderer, scene = B.scene;
    const mat = B.material(id, near, edits);
    const hidden = [];
    scene.traverse((o) => { if (o !== m && o.visible && (o.isMesh || o.isPoints || o.isLine || o.isSprite)) { o.visible = false; hidden.push(o); } });
    const wasVisible = m.visible, background = scene.background, wasTarget = renderer.getRenderTarget();
    const clear = renderer.getClearColor(new T.Color()), alpha = renderer.getClearAlpha();
    m.visible = true; m.material = mat; mat.map = game.map; scene.background = null;
    // (into a target of one sample a pixel: the game's canvas is multisampled, and its resolve blends an
    // edge's colour with the clear black, which a thin strip, all edge, would take as its colour)
    let target = null;
    const linear = new Float32Array(256).map((_, v) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
    const encode = (c) => Math.round(255 * Math.min(1, Math.max(0, c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055)));
    const toB64 = (bytes) => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return btoa(s); };
    const out = [];
    let missing = null;
    try {
      for (const b of blocks) {
        const width = Math.round((b.bounds[2] - b.bounds[0]) / b.texel) + 2 * border, height = Math.round((b.bounds[3] - b.bounds[1]) / b.texel) + 2 * border;
        const lo = [b.bounds[0] - border * b.texel, b.bounds[1] - border * b.texel], hi = [lo[0] + width * b.texel, lo[1] + height * b.texel];
        const W = width * S, H = height * S;
        if (!target || target.width !== W || target.height !== H) {
          target?.dispose();
          target = new T.WebGLRenderTarget(W, H, { samples: 0, format: T.RGBAFormat, type: T.UnsignedByteType, depthBuffer: true, generateMipmaps: false, minFilter: T.NearestFilter, magFilter: T.NearestFilter });
        }
        renderer.setRenderTarget(target); renderer.setScissorTest(false);
        renderer.setClearColor(0x000000, 0); renderer.clear();
        const w = hi[0] - lo[0], h = hi[1] - lo[1];
        const cam = new T.OrthographicCamera(-w / 2, w / 2, h / 2, -h / 2, 1, 20000);
        cam.position.set(lo[0] + w / 2, 9000, lo[1] + h / 2); cam.up.set(0, 0, -1); cam.lookAt(cam.position.x, 0, cam.position.z);
        cam.updateMatrixWorld(); cam.updateProjectionMatrix();
        renderer.render(scene, cam);
        if (!missing) {
          const u = renderer.properties.get(mat).uniforms;
          // (a picture three has been told to send: the game's texture gate, waterfront/air-perf/texture-gate.js,
          // holds large ones back until a draw asks; the page runs with texGate=0, but a texture still at
          // version 0 draws as three's empty one: the park's mask would read as no lawn anywhere)
          const loaded = (t) => Boolean(t?.image && (t.image.width ?? t.image.naturalWidth) > 0 && t.version > 0);
          // (the ground material's pictures, the walk material's concrete; a patch's aerial, which the edges have none of)
          const lack = [...(game.map ? ['map'] : []), ...['ggMask', 'ggOverview', 'ggTurf', 'ggAsphalt', 'ggConcrete'].filter((n) => u?.[n])].filter((n) => !loaded(u?.[n]?.value));
          if (!u) lack.push('the program');
          if (lack.length) { missing = lack; break; }
        }
        const px = new Uint8Array(W * H * 4);
        renderer.readRenderTargetPixels(target, 0, 0, W, H, px);
        // (the shader writes its colour where its alpha is 0 too, so a texel's colour is the average of
        // the drawn samples; one the mesh does not reach, past the patch's bounds, takes the block's mean)
        const rgb = new Uint8Array(width * height * 3), opacity = new Uint8Array(width * height);
        const lin = new Float32Array(width * height * 3), drawn = new Uint8Array(width * height);
        let mr = 0, mg = 0, mb = 0, mn = 0;
        for (let j = 0; j < height; j++) for (let i = 0; i < width; i++) {
          let r = 0, g = 0, bl = 0, a = 0, n = 0;
          for (let dj = 0; dj < S; dj++) for (let di = 0; di < S; di++) {
            const row = H - 1 - (j * S + dj), k = (row * W + i * S + di) * 4;
            a += px[k + 3] / 255;
            if (!(px[k] | px[k + 1] | px[k + 2] | px[k + 3])) continue;
            r += linear[px[k]]; g += linear[px[k + 1]]; bl += linear[px[k + 2]]; n++;
          }
          const o = j * width + i;
          opacity[o] = Math.round(255 * a / (S * S));
          if (n) { lin[o * 3] = r / n; lin[o * 3 + 1] = g / n; lin[o * 3 + 2] = bl / n; drawn[o] = 1; mr += r / n; mg += g / n; mb += bl / n; mn++; }
        }
        const mean = mn ? [mr / mn, mg / mn, mb / mn] : [0, 0, 0];
        for (let o = 0; o < width * height; o++) for (let c = 0; c < 3; c++) rgb[o * 3 + c] = encode(drawn[o] ? lin[o * 3 + c] : mean[c]);
        out.push({ rgb: toB64(rgb), alpha: toB64(opacity), width, height });
      }
    } finally {
      m.material = game; m.visible = wasVisible;
      for (const o of hidden) o.visible = true;
      scene.background = background;
      renderer.setRenderTarget(wasTarget);
      renderer.setClearColor(clear, alpha);
      target?.dispose();
    }
    return missing ? { missing } : { blocks: out };
  };
  // What the page compiled for one look's material: its program's fragment source lines that set the look, and its textures' sizes.
  B.inspect = (id, near) => {
    const mat = [...B.materials].find(([k]) => k.startsWith(id + ':' + near + ':'))[1], props = B.renderer.properties.get(mat), gl = B.renderer.getContext();
    const program = props.currentProgram, fs = program ? gl.getShaderSource(program.fragmentShader) ?? '' : '';
    const u = props.uniforms ?? {};
    const size = (t) => (t?.image ? [t.image.width, t.image.height] : null);
    return { key: program?.cacheKey?.slice(-60), near: fs.split('\n').filter((l) => /float near =|parkBakeEncode\( diffuseColor|vec3 aerial =/.test(l)).map((l) => l.trim()),
      textures: Object.fromEntries(['map', 'ggMask', 'ggOverview', 'ggTurf', 'ggAsphalt'].map((n) => [n, size(u[n]?.value)])), programs: B.renderer.info.programs?.length };
  };
  // The edges' meshes, in the game's own materials (walk-material.js parkWalkMaterials, the module the
  // game's page has): each family's arrays (base64) as one mesh, named 'vision park edges <family>', hidden.
  B.edgeMeshes = async (families) => {
    const T = B.T;
    if (!B.walkMaterials) {
      const mod = await import('/waterfront/ggp-ground/walk-material.js');
      B.walkMaterials = mod.parkWalkMaterials(B.renderer);
    }
    const bytes = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)).buffer;
    const out = {};
    for (const [name, f] of Object.entries(families)) {
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.BufferAttribute(new Float32Array(bytes(f.positions)), 3));
      g.setAttribute('normal', new T.BufferAttribute(new Float32Array(bytes(f.normals)), 3));
      if (f.ggWalk) g.setAttribute('ggWalk', new T.BufferAttribute(new Float32Array(bytes(f.ggWalk)), 4));
      g.setIndex(new T.BufferAttribute(new Uint32Array(bytes(f.indices)), 1));
      const old = B.scene.getObjectByName('vision park edges ' + name);
      if (old) B.scene.remove(old);
      const m = new T.Mesh(g, B.walkMaterials[f.material]);
      m.name = 'vision park edges ' + name; m.visible = false; m.frustumCulled = false; m.matrixAutoUpdate = false;
      B.scene.add(m);
      out[name] = { vertices: g.getAttribute('position').count, triangles: g.getIndex().count / 3, material: m.material.name, key: m.material.customProgramCacheKey?.() ?? null };
    }
    return out;
  };
  B.geometry = (id) => {
    const T = B.T, m = mesh(id);
    const pos = m.geometry.getAttribute('position'), index = m.geometry.getIndex();
    m.updateMatrixWorld(true);
    const world = new T.Vector3(), positions = new Float32Array(pos.count * 3);
    for (let v = 0; v < pos.count; v++) { world.fromBufferAttribute(pos, v).applyMatrix4(m.matrixWorld); positions.set([world.x, world.y, world.z], v * 3); }
    const toB64 = (bytes) => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return btoa(s); };
    return { positions: toB64(new Uint8Array(positions.buffer)), indices: toB64(new Uint8Array(Uint32Array.from(index.array).buffer)), key: m.material.customProgramCacheKey() };
  };
  B.jpeg = (rgbB64, W, H, quality) => {
    const bytes = Uint8Array.from(atob(rgbB64), (c) => c.charCodeAt(0));
    const canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext('2d'), data = ctx.createImageData(W, H);
    for (let i = 0; i < W * H; i++) { data.data[i * 4] = bytes[i * 3]; data.data[i * 4 + 1] = bytes[i * 3 + 1]; data.data[i * 4 + 2] = bytes[i * 3 + 2]; data.data[i * 4 + 3] = 255; }
    ctx.putImageData(data, 0, 0);
    return canvas.toDataURL('image/jpeg', quality).split(',')[1];
  };
}

/** Metres from (x, z) to the nearest way segment, on a grid of `step` m over the bounds, read bilinearly. */
function distanceField(segments, [x0, z0, x1, z1], step = 5) {
  const nx = Math.ceil((x1 - x0) / step) + 1, nz = Math.ceil((z1 - z0) / step) + 1, d = new Float32Array(nx * nz);
  const near = segments.filter((s) => Math.min(s[0], s[2]) < x1 + 600 && Math.max(s[0], s[2]) > x0 - 600 && Math.min(s[1], s[3]) < z1 + 600 && Math.max(s[1], s[3]) > z0 - 600);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const x = x0 + i * step, z = z0 + j * step;
    let best = 600;
    for (const s of near) { const v = segDist(x, z, s); if (v < best) best = v; }
    d[j * nx + i] = best;
  }
  return (x, z) => {
    const fi = Math.min(nx - 1.001, Math.max(0, (x - x0) / step)), fj = Math.min(nz - 1.001, Math.max(0, (z - z0) / step));
    const i = Math.floor(fi), j = Math.floor(fj), u = fi - i, v = fj - j;
    const a = d[j * nx + i], b = d[j * nx + i + 1], c = d[(j + 1) * nx + i], e = d[(j + 1) * nx + i + 1];
    return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + e * u) * v;
  };
}

/** The triangles of a patch's mesh whose middle lies in one of its kept blocks, its vertices renumbered. */
export function inBlocks(positions, indices, blocks) {
  const keep = [], map = new Map(), P = [];
  const at = (x, z) => blocks.some((b) => x >= b[0] && x < b[2] && z >= b[1] && z < b[3]);
  for (let t = 0; t < indices.length; t += 3) {
    const c = [indices[t], indices[t + 1], indices[t + 2]];
    const x = (positions[c[0] * 3] + positions[c[1] * 3] + positions[c[2] * 3]) / 3, z = (positions[c[0] * 3 + 2] + positions[c[1] * 3 + 2] + positions[c[2] * 3 + 2]) / 3;
    if (!at(x, z)) continue;
    for (const v of c) {
      let j = map.get(v);
      if (j === undefined) { j = P.length / 3; map.set(v, j); P.push(positions[v * 3], positions[v * 3 + 1], positions[v * 3 + 2]); }
      keep.push(j);
    }
  }
  return { positions: P, indices: keep };
}

/** Where the car is put so the game makes every patch and loads its near aerial (index.js: within 1,050 m). */
const VISITS = Object.freeze([[-5835, 2570], [-6520, 2770], [-7300, 2950], [-8300, 2950], [-7000, 2950]]);

export async function captureParkGround({ port = 5197, log = console.log, probe = null, onlyEdges = false } = {}) {
  const moved = patchLinesMoved();
  if (moved.length) throw new Error(`park ground: golden-gate-park/index.js no longer makes the patches as this tool has them: ${moved.join(' | ')}`);
  const slice = readSlice(), sites = parkBlocks(slice), segments = waySegments(slice);
  const t0 = Date.now(), at = () => `${((Date.now() - t0) / 1000).toFixed(0)} s`;
  log(`park ground: ${sites.map((s) => `${s.id} ${s.blocks.length} blocks`).join(', ') || 'no patch on the drive'}`);
  // (a drive that reaches no part of the park: since 2026-12-24 the game's ride after the opening race goes to Fort Point,
  // marina-fare.mjs, and the slice no longer takes in the park. Nothing to draw: the record says so, and the scene has none)
  if (!sites.length && !probe && !onlyEdges) {
    const edges = await parkEdges(slice);
    if (!edges.dressed && !edges.tiles) {
      rmSync(PARK_DIR, { recursive: true, force: true }); mkdirSync(PARK_DIR, { recursive: true });
      const record = {
        format: PARK_FORMAT, formatVersion: PARK_FORMAT_VERSION,
        source: "the running web game's Golden Gate Park ground (waterfront/golden-gate-park/index.js patches, ggp-ground/ground-material.js), drawn by visionos/tools/capture-park-ground.mjs",
        none: 'the drive reaches no part of Golden Gate Park (the ride after the opening race goes to Fort Point: waterfront/marina-fare.mjs)',
        nearLawn: NEAR_LAWN, cutoff: PARK_CUTOFF, sites: [], geometry: null,
        edges: { hash: edgeHash(edges), blockM: EDGE_BLOCK_M, faceSwatch: FACE_SWATCH, bandSwatch: BAND_SWATCH, dressed: 0, chunks: 0, shoulderTiles: 0, triangles: {}, families: {} },
        errors: [], inputs: parkInputs(),
      };
      writeFileSync(PARK_FILE, recordJson(record) + '\n');
      log(`park ground: none on the drive (${at()})`);
      return record;
    }
  }
  const vite = spawn(process.execPath, [fileURLToPath(new URL('node_modules/vite/bin/vite.js', root)), '--port', String(port), '--strictPort', '--host', '127.0.0.1'], { cwd: fileURLToPath(root), stdio: 'ignore' });
  try {
    for (let i = 0; i < 120; i++) { try { if ((await fetch(`http://127.0.0.1:${port}/waterfront/`)).ok) break; } catch {} await new Promise((r) => setTimeout(r, 500)); }
    const { chromium } = await import('@playwright/test');
    const browser = await chromium.launch({ executablePath: existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
    try {
      const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
      page.setDefaultTimeout(900000);
      const errors = [];
      page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
      await page.addInitScript(pageHooks, GPU_NAME);
      await page.goto(`http://127.0.0.1:${port}/waterfront/?perf=1&weather=${DRIVE_WEATHER}&view=ferry&quality=${LOOK_LEVEL}&texGate=0`, { waitUntil: 'commit' });
      await page.waitForFunction(() => window.__waterfront?.info().mode === 'intro', null, { polling: 1000 });
      log(`the game's menu at ${at()}`);
      await page.addScriptTag({ content: `(${pageInstall})();` });
      await page.evaluate(() => document.getElementById('drive')?.click());
      await page.waitForFunction(() => window.__waterfront.info().mode !== 'intro', null, { polling: 500, timeout: 120000 }).catch(() => {});
      await page.waitForFunction(() => window.__seen.scenes.some((s) => s.getObjectByName('waterfront-city')), null, { polling: 1000 });
      const setup = await page.evaluate(() => window.__parkBake.setup());
      log(`driving at ${at()}`);
      const ids = sites.map((s) => s.id);
      // (the car to each place in turn, so the game makes each patch with its near aerial; the last one in the middle)
      for (const [x, z] of VISITS) {
        await page.evaluate(([x, z]) => window.__waterfront.placeCar(x, z, 0, 0), [x, z]);
        await page.waitForTimeout(8000);
      }
      const near = (r) => r[1] === 'ready' && r[2][0] >= 800;
      await page.waitForFunction((ids) => window.__parkBake.ready(ids).every((r) => r[1] === 'ready' && r[2][0] >= 800), ids, { polling: 2000, timeout: 300000 })
        .catch(async () => { throw new Error(`park ground: patches not ready: ${JSON.stringify(await page.evaluate((ids) => window.__parkBake.ready(ids), ids))}`); });
      const ready = await page.evaluate((ids) => window.__parkBake.ready(ids), ids);
      if (!ready.every(near)) throw new Error(`park ground: ${JSON.stringify(ready)}`);
      log(`patches ${ready.map((r) => `${r[0]} (aerial ${r[2].join(' x ')})`).join(', ')} made at ${at()}`);
      if (probe) {
        // (--probe=x,z: one 50 m block there in both looks, to /tmp/park-probe-<look>.png, and what the page compiled)
        const site = sites.find((s) => s.blocks.some((b) => probe[0] >= b.bounds[0] && probe[0] < b.bounds[2] && probe[1] >= b.bounds[1] && probe[1] < b.bounds[3]));
        const b = site.blocks.find((q) => probe[0] >= q.bounds[0] && probe[0] < q.bounds[2] && probe[1] >= q.bounds[1] && probe[1] < q.bounds[3]);
        for (const look of [1, 0]) {
          const got = await page.evaluate((args) => window.__parkBake.bake(args), { id: site.id, near: look, blocks: [{ bounds: b.bounds, texel: 0.25 }], S: SUPERSAMPLE, border: BORDER, edits: PARK_EDITS });
          if (got.missing) { log(`probe: missing ${got.missing}`); continue; }
          const g = got.blocks[0];
          writeFileSync(`/tmp/park-probe-${look}.png`, png(g.width, g.height, Buffer.from(g.rgb, 'base64'), 3));
          log(`probe ${site.id} look ${look}: ` + JSON.stringify(await page.evaluate(([id, look]) => window.__parkBake.inspect(id, look), [site.id, look])));
        }
        return null;
      }
      // (--only-edges: the patches' pictures and geometry as they are, the edges drawn again: for work on the edges)
      const kept = onlyEdges ? JSON.parse(readFileSync(PARK_FILE, 'utf8')) : null;
      if (!kept) { rmSync(PARK_DIR, { recursive: true, force: true }); mkdirSync(PARK_DIR, { recursive: true }); }
      const out = kept ? kept.sites : [], geometry = [];
      const linear = new Float32Array(256).map((_, v) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
      const encode = (c) => Math.round(255 * Math.min(1, Math.max(0, c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055)));
      // the blocks of one mesh in one look, a batch at a time (a picture the page has not sent yet: again)
      const bakeAll = async (id, look, blocks, edits) => {
        const res = [];
        for (let i = 0; i < blocks.length; i += 24) {
          const batch = blocks.slice(i, i + 24);
          let got = null;
          for (let tries = 0; tries < 60; tries++) {
            got = await page.evaluate((args) => window.__parkBake.bake(args), { id, near: look, blocks: batch.map((b) => ({ bounds: b.bounds, texel: b.texel })), S: SUPERSAMPLE, border: BORDER, edits });
            if (!got.missing) break;
            if (tries === 59) throw new Error(`park ground: ${id}'s ${got.missing.join(', ')} never loaded`);
            await new Promise((r) => setTimeout(r, 5000));
          }
          res.push(...got.blocks);
        }
        return res;
      };
      // a block's colour: the game's mix of the two looks at the nearest the ride comes (NEAR_LAWN), linear
      const mixBlock = (b, lawn, aerial, dist) => {
        const any = lawn ?? aerial, { width, height } = any;
        const L = lawn && Buffer.from(lawn.rgb, 'base64'), A = aerial && Buffer.from(aerial.rgb, 'base64');
        const alpha = Buffer.from(any.alpha, 'base64'), rgb = Buffer.alloc(width * height * 3);
        let covered = 0, apart = 0, both = 0;
        if (L && A) for (let o = 0; o < L.length; o++) { apart += Math.abs(L[o] - A[o]); both++; }
        for (let j = 0; j < height; j++) for (let i = 0; i < width; i++) {
          const o = j * width + i;
          const x = b.bounds[0] + (i - BORDER + 0.5) * b.texel, z = b.bounds[1] + (j - BORDER + 0.5) * b.texel;
          const w = L && A ? 1 - smoothstep(NEAR_LAWN[0], NEAR_LAWN[1], dist(x, z)) : L ? 1 : 0;
          for (let c = 0; c < 3; c++) rgb[o * 3 + c] = encode((L ? linear[L[o * 3 + c]] : 0) * w + (A ? linear[A[o * 3 + c]] : 0) * (1 - w));
          if (i >= BORDER && j >= BORDER && i < width - BORDER && j < height - BORDER && alpha[o] >= PARK_CUTOFF * 255) covered++;
        }
        return { b, rgb, alpha, width, height, covered, apart, both };
      };
      // the pieces in one atlas: its sRGB colour and grey alpha, ATLAS_W wide
      const atlasOf = (pieces) => {
        const atlas = packAtlas(pieces.map((p) => p.b));
        const W = ATLAS_W, H = atlas.height;
        const rgb = Buffer.alloc(W * H * 3), alpha = Buffer.alloc(W * H);
        pieces.forEach((p, n) => {
          const place = atlas.places[n];
          for (let j = 0; j < p.height; j++) {
            p.rgb.copy(rgb, ((place.y + j) * W + place.x) * 3, j * p.width * 3, (j + 1) * p.width * 3);
            p.alpha.copy(alpha, (place.y + j) * W + place.x, j * p.width, (j + 1) * p.width);
          }
        });
        return { atlas, W, H, rgb, alpha };
      };
      const jpegOf = async (rgb, W, H) => Buffer.from(await page.evaluate(({ rgb, W, H, q }) => window.__parkBake.jpeg(rgb, W, H, q), { rgb: rgb.toString('base64'), W, H, q: JPEG_QUALITY }), 'base64');
      for (const site of kept ? [] : sites) {
        const dist = distanceField(segments, site.bounds);
        const lawn = await bakeAll(site.id, 1, site.blocks.filter((b) => b.lawn), PARK_EDITS), aerial = await bakeAll(site.id, 0, site.blocks.filter((b) => b.aerial), PARK_EDITS);
        // (how far the two looks are apart where both were drawn, in sRGB levels: the lawn is drawn from
        // the park's mask, the aerial is its photograph; were the mask not on the GPU, they would be one)
        let apart = 0, both = 0, nl = 0, na = 0;
        const pieces = [];
        for (const b of site.blocks) {
          const p = mixBlock(b, b.lawn ? lawn[nl++] : null, b.aerial ? aerial[na++] : null, dist);
          apart += p.apart; both += p.both;
          if (p.covered) pieces.push({ ...p, rgb: bleed(p.rgb, p.alpha, p.width, p.height) });
        }
        const { atlas, W, H, rgb, alpha } = atlasOf(pieces);
        const jpeg = await jpegOf(rgb, W, H);
        const alphaPng = png(W, H, alpha, 1);
        const colourFile = `park-${site.id}-colour.jpg`, alphaFile = `park-${site.id}-alpha.png`;
        writeFileSync(new URL(colourFile, PARK_DIR), jpeg);
        writeFileSync(new URL(alphaFile, PARK_DIR), alphaPng);
        const g = await page.evaluate((id) => window.__parkBake.geometry(id), site.id);
        const pb = Buffer.from(g.positions, 'base64'), ib = Buffer.from(g.indices, 'base64');
        const cut = inBlocks(new Float32Array(pb.buffer, pb.byteOffset, pb.length / 4), new Uint32Array(ib.buffer, ib.byteOffset, ib.length / 4), pieces.map((p) => p.b.bounds));
        geometry.push({ id: site.id, positions: cut.positions, indices: cut.indices });
        const texels = pieces.reduce((n, p) => n + p.width * p.height, 0);
        out.push({
          id: site.id, bounds: site.bounds, lift: site.lift, detail: Boolean(site.detail), key: g.key,
          looksApart: both ? Math.round((apart / both) * 100) / 100 : null,
          atlas: { width: W, height: H },
          // each kept block: its bounds, texel, the place of its texels (inside the border) in the atlas
          blocks: pieces.map((p, n) => ({ bounds: p.b.bounds, texel: p.b.texel, at: [atlas.places[n].x + BORDER, atlas.places[n].y + BORDER], dMin: p.b.dMin })),
          colour: { file: colourFile, sha256: sha(jpeg) }, alpha: { file: alphaFile, sha256: sha(alphaPng) },
          triangles: cut.indices.length / 3, texels,
        });
        log(`${site.id}: ${pieces.length} of ${site.blocks.length} blocks kept, atlas ${W} x ${H} (${(texels / 1e6).toFixed(2)} M texels), ${cut.indices.length / 3} triangles (${at()})`);
      }
      // ---- the park's edges: shoulders, verges and walks (park-edges.mjs: the game's kerbs.js, in Node) ----
      const edges = await parkEdges(slice), plan = edgeBlocks(slice, edges);
      log(`park edges: ${edges.dressed} strip segments dressed in ${edges.chunks.size} chunks, ${edges.tiles} shoulder tiles; blocks ${Object.entries(plan).map(([k, v]) => `${k} ${v.length}`).join(', ')} (${at()})`);
      const b64 = (a) => Buffer.from(a.buffer, a.byteOffset, a.byteLength).toString('base64');
      const chunks = [...edges.chunks.values()];
      const shapes = {
        shoulders: { ...edges.shoulders, material: EDGE_FAMILIES.shoulders },
        verges: { ...joinGeometry(chunks.map((c) => c.verges)), material: EDGE_FAMILIES.verges },
        walks: { ...joinGeometry(chunks.map((c) => c.walks), undefined, 'ggWalk'), material: EDGE_FAMILIES.walks },
        face: { ...faceSwatch(), material: 'walk' },
        band: { ...bandSwatch(), material: 'walk' },
      };
      const meshes = await page.evaluate((f) => window.__parkBake.edgeMeshes(f), Object.fromEntries(Object.entries(shapes).map(([k, g]) => [k,
        { material: g.material, positions: b64(g.positions), normals: b64(g.normals), indices: b64(g.indices), ...(g.ggWalk ? { ggWalk: b64(g.ggWalk) } : {}) }])));
      log(`park edges in the page: ${Object.entries(meshes).map(([k, m]) => `${k} ${m.triangles} triangles (${m.material})`).join(', ')}`);
      const edgeOut = {};
      for (const [family, material] of Object.entries(EDGE_FAMILIES)) {
        const blocks = plan[family];
        const all = blocks.flatMap((b) => [b.bounds[0], b.bounds[2]]), allZ = blocks.flatMap((b) => [b.bounds[1], b.bounds[3]]);
        const dist = distanceField(segments, [Math.min(...all), Math.min(...allZ), Math.max(...all), Math.max(...allZ)]);
        let mixed;
        if (material === 'lawn') {
          const lawn = await bakeAll(family, 1, blocks.filter((b) => b.lawn), PARK_EDITS), aerial = await bakeAll(family, 0, blocks.filter((b) => b.aerial), PARK_EDITS);
          let nl = 0, na = 0;
          mixed = blocks.map((b) => mixBlock(b, b.lawn ? lawn[nl++] : null, b.aerial ? aerial[na++] : null, dist));
        } else {
          const drawn = await bakeAll(family, 1, blocks, WALK_TOP_EDITS);
          mixed = blocks.map((b, k) => mixBlock(b, drawn[k], null, dist));
          // the kerb's face and its band's top, from their swatches
          const face = faceBlock(), band = bandBlock();
          mixed.push(mixBlock(face, (await bakeAll('face', 1, [face], WALK_EDITS))[0], null, dist));
          mixed.push(mixBlock(band, (await bakeAll('band', 1, [band], WALK_EDITS))[0], null, dist));
        }
        // (a block the drawing covers nowhere, a sliver along a grid line: the family's covered mean, the swatches apart)
        const swatch = (p) => p.b.key === 'face' || p.b.key === 'band';
        let sr = 0, sg = 0, sb = 0, sn = 0;
        for (const p of mixed.filter((q) => !swatch(q))) for (let o = 0; o < p.width * p.height; o++) if (p.alpha[o] >= PARK_CUTOFF * 255) { sr += p.rgb[o * 3]; sg += p.rgb[o * 3 + 1]; sb += p.rgb[o * 3 + 2]; sn++; }
        const mean = sn ? [sr / sn, sg / sn, sb / sn].map(Math.round) : [0, 0, 0];
        const pieces = mixed.map((p) => {
          if (p.covered || swatch(p)) return { ...p, rgb: bleed(p.rgb, p.alpha, p.width, p.height) };
          for (let o = 0; o < p.width * p.height; o++) for (let c = 0; c < 3; c++) p.rgb[o * 3 + c] = mean[c];
          return p;
        });
        // (the face's colour at its foot and its top, the swatch's middle column: the shader darkens the foot)
        const faceAt = (row, key = 'face') => { const p = pieces.find((q) => q.b.key === key), o = row * p.width + Math.floor(p.width / 2); return [p.rgb[o * 3], p.rgb[o * 3 + 1], p.rgb[o * 3 + 2]]; };
        const { atlas, W, H, rgb } = atlasOf(pieces);
        const jpeg = await jpegOf(rgb, W, H), colourFile = `park-edge-${family}-colour.jpg`;
        writeFileSync(new URL(colourFile, PARK_DIR), jpeg);
        const placed = pieces.map((p, n) => ({ key: p.b.key, bounds: p.b.bounds, texel: p.b.texel, at: [atlas.places[n].x + BORDER, atlas.places[n].y + BORDER], ...(p.b.dMin != null ? { dMin: p.b.dMin } : {}) }));
        const texels = pieces.reduce((n, p) => n + p.width * p.height, 0);
        edgeOut[family] = {
          material, atlas: { width: W, height: H }, colour: { file: colourFile, sha256: sha(jpeg) }, texels,
          blocks: placed.filter((b) => b.key !== 'face' && b.key !== 'band'), empty: mixed.filter((p) => !p.covered && !swatch(p)).length, mean,
          ...(material === 'walk' ? {
            face: { ...placed.find((b) => b.key === 'face'), foot: faceAt(BORDER), top: faceAt(Math.round(FACE_SWATCH.side / FACE_SWATCH.texel) + BORDER - 1) },
            // (the band's colour at the kerb line, its lit nose, and midway across its stone)
            band: { ...placed.find((b) => b.key === 'band'), nose: faceAt(BORDER, 'band'), middle: faceAt(Math.round(BAND_SWATCH.side / BAND_SWATCH.texel / 2) + BORDER, 'band') },
          } : {}),
        };
        log(`park edges ${family}: ${blocks.length} blocks (${edgeOut[family].empty} covered nowhere), atlas ${W} x ${H} (${(texels / 1e6).toFixed(2)} M texels) (${at()})`);
      }
      const geo = kept ? readFileSync(new URL(PARK_GEOMETRY, PARK_DIR)) : deflateSync(encodeGeometry(geometry), { level: 9 });
      if (!kept) writeFileSync(new URL(PARK_GEOMETRY, PARK_DIR), geo);
      const record = {
        format: PARK_FORMAT, formatVersion: PARK_FORMAT_VERSION,
        source: "the running web game's Golden Gate Park ground (waterfront/golden-gate-park/index.js patches, ggp-ground/ground-material.js), drawn by visionos/tools/capture-park-ground.mjs",
        weather: DRIVE_WEATHER, lookLevel: LOOK_LEVEL, three: setup.three, supersample: SUPERSAMPLE, border: BORDER, blockM: BLOCK_M, texels: BLOCK_TEXELS.map(([m, t]) => [Number.isFinite(m) ? m : null, t]),
        nearLawn: NEAR_LAWN, cutoff: PARK_CUTOFF,
        ready: ready.map(([id, , aerial, key]) => ({ id, aerial, key })),
        sites: out, geometry: { file: PARK_GEOMETRY, sha256: sha(geo) },
        // (the edges' shapes are park-edges.mjs's, made again where they are used and held to `hash`)
        edges: { hash: edgeHash(edges), blockM: EDGE_BLOCK_M, faceSwatch: FACE_SWATCH, bandSwatch: BAND_SWATCH, dressed: edges.dressed, chunks: edges.chunks.size, shoulderTiles: edges.tiles,
          triangles: Object.fromEntries(Object.entries(meshes).filter(([k]) => k !== 'face').map(([k, m]) => [k, m.triangles])), families: edgeOut },
        errors: errors.slice(0, 10), inputs: parkInputs(),
      };
      writeFileSync(PARK_FILE, recordJson(record) + '\n');
      log(`park ground: ${out.length} patches at ${at()}${errors.length ? `; ${errors.length} page errors (first: ${errors[0]})` : ''}`);
      return record;
    } finally { await browser.close(); }
  } finally { vite.kill(); }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  if (process.argv.includes('--check')) {
    const moved = patchLinesMoved(), stale = parkStale();
    if (moved.length || stale.length) {
      console.error(`park ground is stale (${[...moved.map((l) => 'index.js: ' + l.slice(0, 60)), ...stale].join(', ')}): run node ${TOOL}`);
      process.exit(1);
    }
    console.log('park ground up to date');
  } else {
    const probe = process.argv.find((a) => a.startsWith('--probe='))?.slice(8).split(',').map(Number) ?? null;
    await captureParkGround({ probe, onlyEdges: process.argv.includes('--only-edges') });
  }
}
