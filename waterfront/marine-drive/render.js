// The drawn side of the Marine Drive grade, and the Golden Gate Bridge tower faces above it.
//
// correctMarineDriveGltf runs on a streamed tile's glb before the tile streamer admits it
// (city.js loadTile). The shipped glb bakes its ground mesh and road ribbons on the shipped
// 10 m terrain, so on a graded tile:
//  - the ground mesh keeps every shipped triangle the grade does not reach, and the changed
//    10 m cells are redrawn on the graded 2.5 m lattice (colours interpolated from the shipped
//    cell, the same anti-diagonal split, normals from the graded surface);
//  - ground-level road and freeway vertices move by the grade under them, so their lift above
//    the ground stays as baked and the streamer's own drapePavement lays them on the graded
//    lattice. Elevated pieces (lift over 1 m: the bridge approach) do not move.
// Everything else the streamer does to the tile (water triangles, park tint, materials,
// building detail, the route conform) then runs as for any tile.
//
// correctMarineDriveLandmark also supports older bridge models with overlay lights.
import * as THREE from 'three';
import { heightOnField } from '../../src/sim/world.ts';
import { gradedSource, gradeUnder } from './index.mjs';
import { LAND_AIR } from '../art/air.js';
import { addBridgeDetail } from './bridge-detail.js';

const COARSE_M = 10;
const ROAD_LIFT = [-0.2, 1];
/** Tower panel glow per unit of NightLights intensity, as a fraction of the paint colour. */
const FLOODLIT = 0.32;
const stats = { tiles: {}, landmarks: {} };

const inField = (f, x, z) => x >= f.x0 && z >= f.z0 && x <= f.x0 + (f.nx - 1) * f.cellSizeM && z <= f.z0 + (f.nz - 1) * f.cellSizeM;
const layerOf = (mesh) => {
  const m = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
  return /^(ground|road|freeway|building)/.exec(m?.name ?? '')?.[1] ?? null;
};

/**
 * Move ground-level vertices of a road or freeway geometry by the grade under them. A baked
 * ribbon can run a few metres past its own tile, so each vertex reads the tile that covers it.
 * Returns the vertices moved.
 */
export function regradePavement(mesh, pointGrade = gradeUnder) {
  const pos = mesh.geometry.getAttribute('position');
  if (!pos) return 0;
  const v = new THREE.Vector3(), inverse = mesh.matrixWorld.clone().invert();
  const out = new THREE.Float32BufferAttribute(new Float32Array(pos.count * 3), 3);
  let moved = 0;
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
    const g = pointGrade(v.x, v.z);
    if (g) {
      const lift = v.y - g.base, delta = g.graded - g.base;
      if (lift >= ROAD_LIFT[0] && lift <= ROAD_LIFT[1] && Math.abs(delta) > 1e-4) { v.y += delta; moved++; }
    }
    v.applyMatrix4(inverse);
    out.setXYZ(i, v.x, v.y, v.z);
  }
  if (moved) {
    mesh.geometry.setAttribute('position', out);
    mesh.geometry.computeBoundingBox();
    mesh.geometry.computeBoundingSphere();
  }
  return moved;
}

/**
 * Redraw the changed 10 m cells of a shipped ground mesh on the graded lattice. Returns the
 * triangle counts {kept, removed, added}, or null when the mesh is not the expected lattice.
 * `base`: the original's heights on the graded lattice, where the caller has them.
 */
export function regradeGround(mesh, original, graded, changed, base = null) {
  const spacing = graded.cellSizeM, subdivisions = original.cellSizeM / spacing;
  if (!Number.isInteger(subdivisions) || subdivisions < 1) return null;
  const geo = mesh.geometry, pos = geo.getAttribute('position'), nor = geo.getAttribute('normal'), col = geo.getAttribute('color');
  const index = geo.getIndex();
  if (!pos || !index || Object.keys(geo.attributes).some((k) => !['position', 'normal', 'color'].includes(k))) return null;
  const world = mesh.matrixWorld, inverse = world.clone().invert();
  const normalToLocal = new THREE.Matrix3().getNormalMatrix(inverse), normalToWorld = new THREE.Matrix3().getNormalMatrix(world);
  const v = new THREE.Vector3(), n = new THREE.Vector3();
  const nx = original.nx, cells = nx - 1, cs = col?.itemSize ?? 0;
  // Shipped vertex per 10 m lattice node: its colour and world normal.
  const nodeColor = new Map(), nodeNormal = new Map(), colorAt = (i) => cs ? Array.from({ length: cs }, (_, k) => col.getComponent(i, k)) : null;
  const worldPos = new Float64Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).applyMatrix4(world);
    worldPos[i * 3] = v.x; worldPos[i * 3 + 1] = v.y; worldPos[i * 3 + 2] = v.z;
    const fx = (v.x - original.x0) / COARSE_M, fz = (v.z - original.z0) / COARSE_M;
    const ix = Math.round(fx), iz = Math.round(fz);
    if (Math.abs(fx - ix) * COARSE_M > 0.05 || Math.abs(fz - iz) * COARSE_M > 0.05) return null;
    const key = iz * nx + ix;
    if (cs && !nodeColor.has(key)) nodeColor.set(key, colorAt(i));
    if (nor && !nodeNormal.has(key)) nodeNormal.set(key, n.fromBufferAttribute(nor, i).applyMatrix3(normalToWorld).normalize().toArray());
  }
  // Shipped triangles outside the changed cells stay; the cells that had any are redrawn.
  const keep = [], redraw = new Set();
  for (let t = 0; t + 2 < index.count; t += 3) {
    const a = index.getX(t), b = index.getX(t + 1), c = index.getX(t + 2);
    const cx = (worldPos[a * 3] + worldPos[b * 3] + worldPos[c * 3]) / 3, cz = (worldPos[a * 3 + 2] + worldPos[b * 3 + 2] + worldPos[c * 3 + 2]) / 3;
    const cell = Math.floor((cz - original.z0) / COARSE_M) * cells + Math.floor((cx - original.x0) / COARSE_M);
    if (changed.has(cell)) redraw.add(cell); else keep.push(a, b, c);
  }
  if (!redraw.size) return { kept: keep.length / 3, removed: 0, added: 0 };
  const fnx = graded.nx, fh = graded.heights;
  const gradedAt = (i, k) => fh[Math.max(0, Math.min(graded.nz - 1, k)) * fnx + Math.max(0, Math.min(fnx - 1, i))];
  const baseAt = (i, k) => base && i >= 0 && k >= 0 && i < fnx && k < graded.nz ? base[k * fnx + i] : heightOnField(original, graded.x0 + i * spacing, graded.z0 + k * spacing);
  // (a tile has some ten thousand new vertices and is made while the player drives: they go straight into arrays of the largest
  // size that they can have, without lists, vectors or functions of their own)
  const cellsWide = Math.min(fnx * graded.nz, redraw.size * (subdivisions + 1) ** 2), most = pos.count + cellsWide;
  const positions = new Float32Array(most * 3), normals = nor ? new Float32Array(most * 3) : null, colors = cs ? new Float32Array(most * cs) : null;
  const indices = new Uint32Array(keep.length + redraw.size * subdivisions * subdivisions * 6);
  indices.set(keep);
  let count = 0, corners = keep.length;
  for (let i = 0; i < pos.count; i++, count++) {
    v.set(worldPos[i * 3], worldPos[i * 3 + 1], worldPos[i * 3 + 2]).applyMatrix4(inverse);
    positions[i * 3] = v.x; positions[i * 3 + 1] = v.y; positions[i * 3 + 2] = v.z;
    if (nor) { normals[i * 3] = nor.getX(i); normals[i * 3 + 1] = nor.getY(i); normals[i * 3 + 2] = nor.getZ(i); }
    for (let k = 0; k < cs; k++) colors[i * cs + k] = col.getComponent(i, k);
  }
  const fineIndex = new Int32Array(fnx * graded.nz).fill(-1), shipped = [0, 1, 0];
  const corner = (ix, iz, map) => map.get(iz * nx + ix);
  // The shipped cell's own split: tx + tz <= 1 is the (00, 10, 01) triangle.
  const lerpCell = (c, k, tx, tz) => tx + tz <= 1 ? c[0][k] + (c[1][k] - c[0][k]) * tx + (c[2][k] - c[0][k]) * tz
    : c[3][k] + (c[2][k] - c[3][k]) * (1 - tx) + (c[1][k] - c[3][k]) * (1 - tz);
  const fill = (vals) => { const got = vals.filter(Boolean); if (!got.length) return null; const mean = got[0].map((_, k) => got.reduce((s, g) => s + g[k], 0) / got.length); return vals.map((g) => g ?? mean); };
  let added = 0, cx = 0, cz = 0, cc = null, cn = null;
  const vertex = (a, b) => {
    const i = cx * subdivisions + a, k = cz * subdivisions + b, key = k * fnx + i;
    if (fineIndex[key] >= 0) return fineIndex[key];
    const id = count++, o = id * 3;
    v.set(graded.x0 + i * spacing, gradedAt(i, k), graded.z0 + k * spacing).applyMatrix4(inverse);
    positions[o] = v.x; positions[o + 1] = v.y; positions[o + 2] = v.z;
    if (cc) for (let c = 0; c < cs; c++) colors[id * cs + c] = lerpCell(cc, c, a / subdivisions, b / subdivisions);
    if (nor) {
      // The graded surface's normal where it was graded, the shipped one where it was not.
      const gx = (gradedAt(i + 1, k) - gradedAt(i - 1, k)) / (2 * spacing), gz = (gradedAt(i, k + 1) - gradedAt(i, k - 1)) / (2 * spacing);
      let moved = 0;
      for (let d = 0; d < 5 && moved < 0.25; d++) { const p = i + (d === 1) - (d === 2), q = k + (d === 3) - (d === 4); moved = Math.max(moved, Math.abs(gradedAt(p, q) - baseAt(p, q))); }
      const m = Math.min(1, moved / 0.25);
      n.set(-gx, 1, -gz).normalize();
      if (m < 1) {
        if (cn) for (let c = 0; c < 3; c++) shipped[c] = lerpCell(cn, c, a / subdivisions, b / subdivisions);
        n.multiplyScalar(m).add(v.fromArray(shipped).normalize().multiplyScalar(1 - m)).normalize();
      }
      n.applyMatrix3(normalToLocal).normalize();
      normals[o] = n.x; normals[o + 1] = n.y; normals[o + 2] = n.z;
    }
    fineIndex[key] = id;
    return id;
  };
  for (const cell of redraw) {
    cx = cell % cells; cz = Math.floor(cell / cells);
    cc = cs ? fill([corner(cx, cz, nodeColor), corner(cx + 1, cz, nodeColor), corner(cx, cz + 1, nodeColor), corner(cx + 1, cz + 1, nodeColor)]) : null;
    cn = nor ? fill([corner(cx, cz, nodeNormal), corner(cx + 1, cz, nodeNormal), corner(cx, cz + 1, nodeNormal), corner(cx + 1, cz + 1, nodeNormal)]) : null;
    // (a field of road-level/ says where larger triangles lie on the same surface)
    const sizes = subdivisions === 4 ? graded.sizes : null, sizeAt = (a, b) => sizes?.[(cz * 2 + (b >> 1)) * cells * 2 + cx * 2 + (a >> 1)] ?? 1;
    for (let b = 0; b < subdivisions; b++) for (let a = 0; a < subdivisions; a++) {
      const size = sizeAt(a, b);
      if (a % size || b % size) continue;
      const v00 = vertex(a, b), v10 = vertex(a + size, b), v01 = vertex(a, b + size), v11 = vertex(a + size, b + size);
      // Same split as heightOnField; wound to face +y like the shipped mesh.
      indices[corners++] = v00; indices[corners++] = v01; indices[corners++] = v10;
      indices[corners++] = v11; indices[corners++] = v10; indices[corners++] = v01;
      added += 2;
    }
  }
  const out = new THREE.BufferGeometry();
  out.name = geo.name;
  out.userData = { ...geo.userData, marineDrive: { kept: keep.length / 3, removed: 0, added } };
  out.setAttribute('position', new THREE.BufferAttribute(positions.slice(0, count * 3), 3));
  if (nor) out.setAttribute('normal', new THREE.BufferAttribute(normals.slice(0, count * 3), 3));
  if (cs) out.setAttribute('color', new THREE.BufferAttribute(colors.slice(0, count * cs), cs));
  const all = indices.subarray(0, corners);
  out.setIndex(new THREE.BufferAttribute(count < 65536 ? new Uint16Array(all) : new Uint32Array(all), 1));
  out.computeBoundingBox();
  out.computeBoundingSphere();
  const removed = index.count / 3 - keep.length / 3;
  out.userData.marineDrive.removed = removed;
  geo.dispose();
  mesh.geometry = out;
  return { kept: keep.length / 3, removed, added };
}

/**
 * Regrade one streamed tile's glb scene before the streamer admits it. `ground` is the tile's
 * collider ground from the city's TerrainCache (graded by correctMarineDriveCollider). Tiles
 * the grade does not reach are not touched. Returns what changed.
 */
export function correctMarineDriveGltf(tileId, root, ground) {
  const source = gradedSource(ground);
  const out = { tile: tileId, ground: null, pavement: 0 };
  if (!source || !root) return out;
  root.updateMatrixWorld(true);
  const meshes = [];
  root.traverse((o) => { if (o.isMesh) meshes.push(o); });
  for (const mesh of meshes) {
    const layer = layerOf(mesh);
    if (layer === 'ground') out.ground = regradeGround(mesh, source.original, ground, source.changed);
    else if (layer === 'road' || layer === 'freeway') out.pavement += regradePavement(mesh);
  }
  stats.tiles[tileId] = out;
  return out;
}

// International Orange painted steel (gg-paint_*.webp, 4 m tile, made by the asset pass):
// riveted plates, seams, chalking, salt streaks and touch-up paint, box-mapped in model metres
// so the same finish spans the tower legs, the truss and the cables. The GLB is not changed.
// ORM blue holds a smooth noise the shader samples at 29 to 97 m for paint and weathering patches.
// Baked floodlighting and night fixtures retain their emissive maps.
// International Orange is a deep red-orange (the model's own paint is linear 0.527, 0.056, 0.025). The
// asset pass's albedo map averages a pale salmon (#c27156), which is only used for its variation
// around that mean: the hue comes from here. A paler base read as pink in soft light and in haze.
const PAINT = { span: '#c04b27', tower: '#bb4724', shadow: '#7f331f' };
/** Night glow of the cream overlay panels on older bridge models (the paint colour before the asset pass). */
const FLOOD_GLOW = new THREE.Color('#bc5c37');
const PAINT_TILE_M = 4;
const PAINT_MEAN = [0.53921, 0.1665, 0.09522];   // linear albedo mean of gg-paint_albedo.webp (meta.json)
const PAINT_ROUGH = 0.6136;                       // mean of gg-paint_orm.webp green
let paintMaps = null, paintLoaded = 0;
/**
 * The paint maps count only once all three can be drawn. The texture gate (air-perf/texture-gate.js)
 * holds a loaded image back for some seconds, and a map held in a shader's own uniform draws black
 * until it is let through (version 0): the whole bridge stood black against the sky in that time.
 */
export function paintReady(maps = paintMaps, loaded = paintLoaded) {
  if (!maps || maps.ggReady.value === 1) return Boolean(maps);
  if (loaded >= 3 && [maps.ggAlbedo, maps.ggNormal, maps.ggOrm].every((u) => u.value?.version > 0)) maps.ggReady.value = 1;
  return maps.ggReady.value === 1;
}
function bridgePaintMaps() {
  if (paintMaps) return paintMaps;
  paintMaps = {
    ggAlbedo: { value: null }, ggNormal: { value: null }, ggOrm: { value: null }, ggReady: { value: 0 },
    ggMean: { value: new THREE.Vector3(...PAINT_MEAN) }, ggRough: { value: PAINT_ROUGH }, ggTile: { value: PAINT_TILE_M },
  };
  if (typeof document === 'undefined') return paintMaps;  // node tests: flat paint, no image loads
  const loader = new THREE.TextureLoader();
  const load = (key, url, srgb) => {
    const t = loader.load(url, () => { paintLoaded++; paintReady(); });
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    paintMaps[key].value = t;
  };
  load('ggAlbedo', new URL('./gg-paint_albedo.webp', import.meta.url).href, true);
  load('ggNormal', new URL('./gg-paint_normal.webp', import.meta.url).href, false);
  load('ggOrm', new URL('./gg-paint_orm.webp', import.meta.url).href, false);
  return paintMaps;
}

// The bridge stands in the same air as the headlands behind it: at 2 to 6 km the far tower and
// the Marin end pale toward the horizon as the hills do (art/landforms.js), and like the hills it
// takes only the land's share of the scene fog. The scene fog is tuned for streets a few hundred
// metres deep and grows with the square of the distance: at full strength it took a third of the
// far tower's colour on a clear morning and half at dusk, and the International Orange went pale
// pink. The marine fog weather keeps its full share (the land's share is 1 there), so the bridge
// still goes into the fog. Without the far land (node tests, the bench, the low sky) the air
// strength is zero, the fog share is one and nothing changes.
// ggAir: visibility (m), air strength (0 or 1), share of the scene fog.
const BRIDGE_AIR = { ggHorizon: { value: new THREE.Vector3() }, ggAir: { value: new THREE.Vector3(16000, 0, 1) } };
/** Copy the far land's air into the bridge's uniforms (every frame: the weather changes it). */
export function syncBridgeAir(land = LAND_AIR.uniforms, out = BRIDGE_AIR) {
  if (land?.uHorizon?.value && land.uLandAir?.value) {
    const h = land.uHorizon.value;   // the sky keeps it as a vector (linear radiance)
    out.ggHorizon.value.set(h.x ?? h.r, h.y ?? h.g, h.z ?? h.b);
    out.ggAir.value.set(land.uLandAir.value.x, 1, Math.min(1, Math.max(0, land.uLandAir.value.w)));
  } else out.ggAir.value.set(16000, 0, 1);
  return out;
}
function airUniforms() {
  return syncBridgeAir();
}
const AIR_PARS = 'uniform vec3 ggHorizon;\nuniform vec3 ggAir;\n';
const AIR_MIX = `#include <opaque_fragment>
      gl_FragColor.rgb = mix(gl_FragColor.rgb, ggHorizon, (1.0 - exp(-length(vViewPosition) / ggAir.x)) * ggAir.y);`;
/** The scene fog of a bridge material, at the land's share of its density (three's own chunk, as patched by the look). */
export function bridgeFog(fragmentShader, chunk = THREE.ShaderChunk.fog_fragment) {
  return fragmentShader.replace('#include <fog_fragment>', chunk.replace(/\bvFogDepth\b/g, '( vFogDepth * ggAir.z )'));
}
/** Once a frame, from the bridge's rope lines (always drawn): the air of the moment, and the paint maps once they can be drawn. */
function bridgeFrame() {
  syncBridgeAir();
  paintReady();
}
/** Concrete, asphalt and lamps of the bridge: distance haze only. */
function standInAir(material) {
  if (!material?.isMeshStandardMaterial || material.userData.bridgeSteel || material.userData.bridgeAir) return;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, airUniforms());
    shader.fragmentShader = AIR_PARS + bridgeFog(shader.fragmentShader.replace('#include <opaque_fragment>', AIR_MIX));
  };
  material.customProgramCacheKey = () => 'gg-air-v2';
  material.userData.bridgeAir = true;
  material.needsUpdate = true;
}

function finishBridgeSteel(material) {
  if (material.userData.bridgeSteel) return;
  const tower = material.name.startsWith('light_tower_flood');
  const shadow = material.name.startsWith('paint_bridge_shadow');
  material.color.set(shadow ? PAINT.shadow : tower ? PAINT.tower : PAINT.span);
  material.roughness = shadow ? .74 : .6;
  const maps = bridgePaintMaps();
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, maps, airUniforms());
    shader.vertexShader = 'varying vec3 vGgPos;\nvarying vec3 vGgNrm;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\n vGgPos = position;\n vGgNrm = objectNormal;');
    shader.fragmentShader = (tower ? '#define GG_TOWER\n' : '') + AIR_PARS + bridgeFog(`varying vec3 vGgPos;
varying vec3 vGgNrm;
uniform sampler2D ggAlbedo, ggNormal, ggOrm;
uniform float ggReady, ggRough, ggTile;
uniform vec3 ggMean;
mat3 ggFrame(vec3 eye, vec3 n, vec2 uv) {
  vec3 q0 = dFdx(eye), q1 = dFdy(eye);
  vec2 st0 = dFdx(uv), st1 = dFdy(uv);
  vec3 q1perp = cross(q1, n), q0perp = cross(n, q0);
  vec3 T = q1perp * st0.x + q0perp * st1.x, B = q1perp * st0.y + q0perp * st1.y;
  float det = max(dot(T, T), dot(B, B));
  float s = det == 0.0 ? 0.0 : inversesqrt(det);
  return mat3(T * s, B * s, n);
}
` + shader.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
      vec3 ggN = normalize(vGgNrm);
      vec3 ggW = pow(abs(ggN), vec3(6.0));
      ggW /= dot(ggW, vec3(1.0));
      vec2 ggUx = vGgPos.zy / ggTile + vec2(.37, .11), ggUy = vGgPos.xz / ggTile + vec2(.71, .53), ggUz = vGgPos.xy / ggTile;
      vec3 ggAlb = texture(ggAlbedo, ggUx).rgb * ggW.x + texture(ggAlbedo, ggUy).rgb * ggW.y + texture(ggAlbedo, ggUz).rgb * ggW.z;
      vec3 ggO = texture(ggOrm, ggUx).rgb * ggW.x + texture(ggOrm, ggUy).rgb * ggW.y + texture(ggOrm, ggUz).rgb * ggW.z;
      // Patches of older chalky paint and fresher touch-up paint, then vertical runoff.
      vec2 ggV = vec2(vGgPos.x + vGgPos.z, vGgPos.y);
      float ggM1 = texture(ggOrm, ggV / 29.0).b, ggM2 = texture(ggOrm, vec2(vGgPos.x - vGgPos.z, vGgPos.y) / 97.0).b;
      float ggRun = texture(ggOrm, vec2(ggV.x / 2.3, ggV.y / 47.0)).b;
      float ggMacro = (ggM1 - .47) * 1.1 + (ggM2 - .47) * .8;
      vec3 ggTint = vec3(1.0) + ggMacro * vec3(.22, .38, .34);
      ggTint *= 1.0 + .13 * (smoothstep(.42, .82, ggRun) - .4);
      ggTint *= mix(vec3(1.0), vec3(1.08, 1.17, 1.2), clamp(ggN.y, 0.0, 1.0) * .7);
      vec3 ggPaint = diffuseColor.rgb * (ggAlb / ggMean) * ggTint;
      // Salt bloom just above the water on the tower bases.
      ggPaint = mix(ggPaint, vec3(.40, .34, .30), (1.0 - smoothstep(3.0, 26.0, vGgPos.y)) * .3);
      // Shade the model cannot bake: faces that look at the other leg or down at the water sit in
      // the structure's own shade, and grime gathers below the roadway.
      float ggInner = smoothstep(.55, .9, -ggN.x * sign(vGgPos.x)) * step(6.0, abs(vGgPos.x));
      float ggUnder = smoothstep(.3, .9, -ggN.y);
      ggPaint *= (1.0 - .2 * ggInner) * (1.0 - .36 * ggUnder) * mix(.86, 1.0, smoothstep(8.0, 74.0, vGgPos.y));
      #ifdef GG_TOWER
      // Each leg steps in where a strut meets it: a shadow line under the setback, a sunlit ledge on it.
      float ggFw = max(fwidth(vGgPos.y), 1e-3), ggLine = 0.0, ggLedge = 0.0;
      for (int i = 0; i < 4; i++) {
        float ggAt = i == 0 ? 73.0 : i == 1 ? 116.0 : i == 2 ? 160.0 : 199.0;
        ggLine = max(ggLine, 1.0 - smoothstep(.2, .9 + ggFw, abs(vGgPos.y - ggAt + .7)));
        ggLedge = max(ggLedge, 1.0 - smoothstep(.1, .5 + ggFw, abs(vGgPos.y - ggAt - .5)));
      }
      // The roadway and its truss shade the legs for some 20 m below them.
      float ggDeck = smoothstep(36.0, 58.0, vGgPos.y) * (1.0 - smoothstep(60.0, 65.0, vGgPos.y));
      ggPaint *= 1.0 - .3 * ggDeck * (1.0 - .7 * smoothstep(.5, .9, ggN.x * sign(vGgPos.x)));
      float ggKeep = min(1.0, 1.6 / ggFw);
      ggPaint *= 1.0 - .3 * ggLine * ggKeep + .12 * ggLedge * ggKeep;
      // Fluted faces: three shallow vertical channels on each leg face, gone before they can shimmer.
      float ggAcross = abs(ggN.x) > abs(ggN.z) ? vGgPos.z : vGgPos.x;
      float ggFlute = (.5 + .5 * cos(ggAcross * 3.927)) * clamp(1.0 - fwidth(ggAcross) / .55, 0.0, 1.0) * (1.0 - abs(ggN.y));
      ggPaint *= 1.0 - .11 * ggFlute;
      #endif
      diffuseColor.rgb = mix(diffuseColor.rgb, ggPaint, ggReady);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      roughnessFactor = mix(roughnessFactor, clamp(roughnessFactor * ggO.g / ggRough, .4, .95), ggReady);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      {
        vec3 nx = texture(ggNormal, ggUx).xyz * 2.0 - 1.0, ny = texture(ggNormal, ggUy).xyz * 2.0 - 1.0, nz = texture(ggNormal, ggUz).xyz * 2.0 - 1.0;
        vec3 ggPert = ggFrame(-vViewPosition, normal, ggUx) * nx * ggW.x + ggFrame(-vViewPosition, normal, ggUy) * ny * ggW.y
          + ggFrame(-vViewPosition, normal, ggUz) * nz * ggW.z;
        normal = normalize(mix(normal, normalize(ggPert), ggReady));
      }`)
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>
      reflectedLight.indirectDiffuse *= mix(1.0, ggO.r, ggReady);
      reflectedLight.indirectSpecular *= mix(1.0, ggO.r, ggReady);`)
      .replace('#include <opaque_fragment>', AIR_MIX));
  };
  material.customProgramCacheKey = () => tower ? 'gg-tower-paint-v4' : 'gg-span-paint-v4';
  material.userData.bridgeSteel = true;
  material.needsUpdate = true;
}

/**
 * The current bridge samples a continuous baked falloff on the tower steel.
 * The recovered asset used separate cream panels on top of the tower legs.
 * Keep their paint and depth correction when an older model is loaded.
 */
export function correctMarineDriveLandmark(model) {
  if (!model || !/golden-gate-bridge/.test(model.name ?? '')) return null;
  const out = { strips: 0, paint: null, detail: null };
  let paint = null;
  model.traverse((o) => {
    if (!o.isMesh) return;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      if (/^(paint_bridge_(orange|shadow)|light_tower_flood)/.test(m?.name ?? '')) finishBridgeSteel(m);
      if (/^paint_bridge_orange/.test(m?.name ?? '')) paint ??= m;
      standInAir(m);
    }
  });
  model.traverse((o) => {
    if (!o.isMesh) return;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      if (!/^light_tower_outline/.test(m?.name ?? '') || m.userData.marineDrive) continue;
      if (paint) {
        m.color.copy(paint.color);
        // Floodlit paint after dark instead of a cream-white panel (NightLights keeps the intensity).
        m.emissive.copy(FLOOD_GLOW).multiplyScalar(FLOODLIT);
        m.emissive.g *= .87;
      }
      m.roughness = paint?.roughness ?? m.roughness;
      m.polygonOffset = true;
      m.polygonOffsetFactor = -1;
      m.polygonOffsetUnits = -4;
      m.userData.marineDrive = true;
      m.needsUpdate = true;
      out.strips++;
    }
  });
  out.paint = paint ? '#' + paint.color.getHexString() : null;
  // Ropes and cables that hold together at shore distance, and the near tower and cable detail.
  out.detail = addBridgeDetail(model, paint, { uniforms: airUniforms(), pars: AIR_PARS, mix: AIR_MIX, fog: bridgeFog, frame: bridgeFrame });
  stats.landmarks[model.name] = out;
  return out;
}

/** What the drawn correction changed so far, for QA. */
export function marineDriveRenderStats() {
  return JSON.parse(JSON.stringify(stats));
}
