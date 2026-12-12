// Street fixes on the waterfront (one hook in main.js):
//  - forecourt.mjs: the graded apron behind the Embarcadero kerb in front of the Ferry Building;
//  - hillstone-kerb.mjs: the sidewalk fill and the green bike lane at the corrected land-side kerb
//    beside 1800 Montgomery (the road record itself is corrected in world.mjs prepareWorld);
//  - pier39-crossing.mjs: the crossing lines and lane lines west of the Pier 39 footbridge.
// The two paved pieces use the curb view's own concrete (same program, same wet weather) and are
// also registered as foot surfaces, so a walker stands on exactly the drawn triangles.
import * as T from 'three';
import { meshGroundHeight } from '../../src/sim/world.ts';
import { roadGround } from '../crossings/streets.mjs';
import { createConcreteMaterial } from '../harbor-grade/concrete.js';
import { wearPaint } from '../city-surfaces/road-paint.js';
import { CURB_BASE_LIFT, CURB_HEIGHT } from '../curbs.mjs';
import { CHUNK_M } from '../neighborhood-curbs.mjs';
import { walls as hillstoneWalls } from '../businesses/hillstone/site.mjs';
import { forecourtStrips, forecourtApron, forecourtGeometry } from './forecourt.mjs';
import { HILLSTONE_KERB, landSideStrip, sidewalkFill } from './hillstone-kerb.mjs';
import { PIER39_CROSSING, pier39Paint } from './pier39-crossing.mjs';

const PAINT = { white: new T.Color('#eceada'), yellow: new T.Color('#e9b649'), green: new T.Color('#4f9a63') };

/** The curb view's sidewalk concrete (roadside.js createCurbView), or a matching one. */
function sidewalkMaterial(scene) {
  let found = null;
  scene.traverse((o) => { if (!found && o.isMesh && o.material?.name === 'street-sidewalk-finishes') found = o.material; });
  if (found) return found;
  const mat = createConcreteMaterial({ name: 'street-sidewalk-finishes' });
  mat.side = T.DoubleSide;
  return mat;
}
function concreteMesh({ positions, slab, part, indices }, material, name) {
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.BufferAttribute(positions, 3));
  g.setAttribute('slab', new T.BufferAttribute(slab, 2));
  g.setAttribute('part', new T.BufferAttribute(part, 1));
  g.setIndex(new T.BufferAttribute(indices, 1));
  g.computeVertexNormals();
  g.computeBoundingSphere();
  const mesh = new T.Mesh(g, material);
  mesh.name = name;
  mesh.receiveShadow = true;
  return mesh;
}
/** The same triangles as a walking surface: a mesh outside the scene with the city's floor material name. */
function walkProxy(mesh) {
  const proxy = new T.Mesh(mesh.geometry, new T.MeshBasicMaterial({ name: 'fc:ground' }));
  proxy.name = mesh.name + ' (walking surface)';
  return proxy;
}
/** Worn lane paint, the same material setup as markings.js (shares its program). */
function paintMesh(stripes, ground, lift, name) {
  const xyz = [], rgb = [], uv = [], half = [], indices = [];
  for (const { a, b, width, color } of stripes) {
    const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz);
    if (len < 1e-3) continue;
    const nx = -dz / len, nz = dx / len, w = width / 2, c = PAINT[color] ?? PAINT.white;
    const pieces = Math.max(1, Math.ceil(len / 2));
    for (let i = 0; i < pieces; i++) {
      const t0 = i / pieces, t1 = (i + 1) / pieces, mid = len / 2, first = xyz.length / 3;
      for (const [t, side] of [[t0, -1], [t0, 1], [t1, 1], [t1, -1]]) {
        const x = a[0] + dx * t + nx * w * side, z = a[1] + dz * t + nz * w * side;
        xyz.push(x, ground(x, z) + lift, z);
        rgb.push(c.r, c.g, c.b);
        uv.push(w * side, len * t - mid);
        half.push(w, mid);
      }
      indices.push(first, first + 1, first + 2, first, first + 2, first + 3);
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(xyz, 3));
  g.setAttribute('color', new T.Float32BufferAttribute(rgb, 3));
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  g.setAttribute('paintHalf', new T.Float32BufferAttribute(half, 2));
  g.setIndex(indices);
  g.computeVertexNormals();
  g.computeBoundingSphere();
  const material = wearPaint(new T.MeshStandardMaterial({ name: 'fc:lane-paint', vertexColors: true, side: T.DoubleSide, transparent: true, opacity: 0.92,
    roughness: 0.7, metalness: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }), { centred: true, wear: 0.2, spread: 0.22 });
  const mesh = new T.Mesh(g, material);
  mesh.name = name;
  mesh.receiveShadow = true;
  return mesh;
}

/** The streamed land-side strips of the corrected carriageway (stream.inspectChunk is pure). */
export function hillstoneStrips(stream, roads) {
  const e = roads.edges.find((r) => r.id === HILLSTONE_KERB.edge);
  if (!e || !stream?.inspectChunk) return [];
  const xs = e.points.map((p) => p[0]), zs = e.points.map((p) => p[1]), pad = e.widthM + 8;
  const out = [];
  for (let cx = Math.floor((Math.min(...xs) - pad) / CHUNK_M); cx <= Math.floor((Math.max(...xs) + pad) / CHUNK_M); cx++)
    for (let cz = Math.floor((Math.min(...zs) - pad) / CHUNK_M); cz <= Math.floor((Math.max(...zs) + pad) / CHUNK_M); cz++)
      for (const seg of stream.inspectChunk(cx, cz).segments) if (landSideStrip(seg)) out.push(seg);
  return out.sort((p, q) => (p.k ?? 0) - (q.k ?? 0));
}

/** Sidewalk fill quads behind the strips: top at the strip's rule (drawn ground + 0.385), outer face down to the ground. */
export function fillGeometry(fills, ground) {
  const positions = [], slab = [], part = [], indices = [];
  const top = (x, z) => ground(x, z) + CURB_BASE_LIFT + CURB_HEIGHT;
  for (const { seg, depth } of fills) {
    if (depth[0] <= 0.02 && depth[1] <= 0.02) continue;
    const ends = [seg.a, seg.b].map((p, i) => {
      const near = [p.x + p.nx * seg.width, p.z + p.nz * seg.width], far = [near[0] + p.nx * depth[i], near[1] + p.nz * depth[i]];
      return { near, far, s: i ? seg.len : 0 };
    });
    const v = positions.length / 3;
    const push = ([x, z], y, along, across, kind) => { positions.push(x, y, z); slab.push(along, across); part.push(kind); };
    // Top: near a, far a, far b, near b.
    push(ends[0].near, top(...ends[0].near), 0, seg.width, 0);
    push(ends[0].far, top(...ends[0].far), 0, seg.width + depth[0], 0);
    push(ends[1].far, top(...ends[1].far), seg.len, seg.width + depth[1], 0);
    push(ends[1].near, top(...ends[1].near), seg.len, seg.width, 0);
    // Outer face (stone side, part 3) from the top edge down to the ground.
    push(ends[0].far, top(...ends[0].far), 0, 0, 3);
    push(ends[1].far, top(...ends[1].far), seg.len, 0, 3);
    push(ends[1].far, ground(...ends[1].far) - 0.02, seg.len, CURB_HEIGHT, 3);
    push(ends[0].far, ground(...ends[0].far) - 0.02, 0, CURB_HEIGHT, 3);
    // Wind each quad to face up / outward whichever side the strip is on.
    const [ax, az] = ends[0].near, [bx, bz] = ends[0].far, [cx, cz] = ends[1].near;
    const up = (bx - ax) * (cz - az) - (bz - az) * (cx - ax) > 0;
    if (up) indices.push(v, v + 1, v + 2, v, v + 2, v + 3, v + 4, v + 7, v + 6, v + 4, v + 6, v + 5);
    else indices.push(v, v + 2, v + 1, v, v + 3, v + 2, v + 4, v + 5, v + 6, v + 4, v + 6, v + 7);
  }
  return { positions: new Float32Array(positions), slab: new Float32Array(slab), part: new Float32Array(part), indices: new Uint32Array(indices) };
}

/** The green bike lane along the new kerb: one band and its white line per strip. */
export function bikeLaneStripes(strips) {
  const { bike, line } = HILLSTONE_KERB, out = [];
  for (const seg of strips) {
    const off = (p, d) => [p.x - p.nx * d, p.z - p.nz * d];
    out.push({ a: off(seg.a, bike / 2 + 0.03), b: off(seg.b, bike / 2 + 0.03), width: bike - 0.06, color: 'green', kind: 'bike' });
    out.push({ a: off(seg.a, bike + line / 2), b: off(seg.b, bike + line / 2), width: line, color: 'white', kind: 'bike-line' });
  }
  return out;
}

/**
 * main.js: addStreetFixes(scene, { world, roads, routeCurbs, stream: curbs.stream, footSurfaces: footPavement.surfaces }).
 * Returns { group, info() }.
 */
export function addStreetFixes(scene, { world, roads, routeCurbs, stream, footSurfaces, forecourt }) {
  const group = new T.Group();
  group.name = 'Street fixes (Ferry forecourt, 1800 Montgomery sidewalk, Pier 39 crossing)';
  scene.add(group);
  const drawn = (x, z) => meshGroundHeight(world, x, z);
  const road = (x, z) => roadGround(world, x, z);
  const concrete = sidewalkMaterial(scene);
  // 1. The Ferry Building forecourt apron.
  const strips = forecourt?.strips ?? forecourtStrips(routeCurbs.segments, drawn);
  const apron = concreteMesh(forecourt?.geometry ?? forecourtGeometry(forecourtApron(strips, drawn)), concrete, 'Ferry Building forecourt grade');
  group.add(apron);
  if (!forecourt?.height) footSurfaces?.add('street-fixes:forecourt', [walkProxy(apron)]);
  // 2. 1800 Montgomery: the fill behind the new land-side strips and the bike lane.
  const kerb = hillstoneStrips(stream, roads);
  const fill = concreteMesh(fillGeometry(sidewalkFill(kerb, [hillstoneWalls]), drawn), concrete, 'The Embarcadero sidewalk at 1800 Montgomery');
  group.add(fill);
  footSurfaces?.add('street-fixes:hillstone-sidewalk', [walkProxy(fill)]);
  const bike = paintMesh(bikeLaneStripes(kerb), drawn, CURB_BASE_LIFT - 0.012, 'The Embarcadero bike lane at 1800 Montgomery');
  group.add(bike);
  // 3. The Pier 39 crossing and lane lines.
  const paint = pier39Paint(roads);
  const crossing = paintMesh(paint, road, PIER39_CROSSING.lift, 'Pier 39 crossing and lane lines');
  group.add(crossing);
  return {
    group,
    info: () => ({ forecourtStrips: strips.length, apronTriangles: apron.geometry.index.count / 3, hillstoneStrips: kerb.length,
      fillTriangles: fill.geometry.index.count / 3, pier39Stripes: paint.length }),
  };
}
