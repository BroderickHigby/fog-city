// Ground cover: land that is not a road, a sidewalk, a plaza or a building footprint grows grass
// and scrub, never the pipeline's flat grey. Render-only: tile data and the pipeline do not change.
//
// - Near tiles: a corner of the survey's 10 m squares turns cover green unless one of its triangles
//   touches the pavement mask (road + sidewalk widths, junctions, the terminal plaza's paved
//   areas) or it lies on or within 2.5 m of a building footprint. Freeways and ramps are left out of the mask, so the ground
//   under the Bay Bridge approach and beside the freeways is verge, as the owner asked.
// - Far cells (100 m lattice): a lattice vertex turns green where no building stands in the
//   150 m round it and no road passes within about 25 m (hills, parks, open land). It also gets a
//   smooth normal (attribute fcFarN), so the hills are shaded smoothly instead of in 100 m facets.
// - Shaders: green pixels get the game's scanned scrub (art/land-scrub.webp, two scales) and turf
//   blades (landscape/turf-detail.webp). All ground gets a slope, aspect and soft hillshade term,
//   so hills read by light and shade even under a high sun.
//
// Cost: one pass over each tile's ground vertices when it loads (the same work as the park tint);
// two texture reads more per ground pixel; nothing per frame on the CPU.
import * as THREE from 'three';
import { POINT_LOBOS_GLSL } from './point-lobos.mjs';
import { DUNES_GLSL } from './dunes.mjs';
import { runSteps } from '../air-perf/steps.mjs';
import { SCRUB_MEAN, coverTextures } from './cover-scans.js';
import { createPavementMask } from '../../src/render/pavement.ts';
import { roadHalfWidth, sidewalkWidth } from '../../src/render/roads.ts';
import { cellKey } from '../../src/sim/world.ts';
import { housesInCell } from '../../src/sim/house-cells.ts';
import { plazaAreas } from '../embarcadero/terminal-plaza.mjs';
import { YARD } from '../marina-landmarks/fort-mason-yard.mjs';
import { PAVED_YARDS } from '../real-halls/yards.mjs';
import { SLIP_PLAZA } from '../embarcadero/pier-fifteen-slip.mjs';
import { SUTRO_GROUND_GLSL, sutroGroundUniforms } from '../golden-gate-set/ground.js'; // Sutro Tower's hill, Mount Sutro, Twin Peaks

/** Vertices this close to sea level are beach or shore: left alone. */
const SHORE_Y = 1.5;
/** Linear cover greens (sRGB #5c7a3a and #6a7b40), mixed per vertex. */
const COVER_A = new THREE.Color(0x5c7a3a); // Color() already decodes sRGB hex to linear
const COVER_B = new THREE.Color(0x6a7b40);
const TINT = 0.92;
/** Squares on which near land is paved or green (m): the survey's own. */
const COVER_M = 10;
/** Ground that climbs faster than this is a bank, not a yard. */
const STEEP = 0.25;
/** Building-index cell size of src/sim/world.ts (world.cells). */
const CELL_M = 50;
/** Linear mean of art/land-scrub.webp (measured with magick, 1 x 1 resize in linear RGB). */

const _v = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _d = new THREE.Vector3();
const _c = new THREE.Color(), _sum = new THREE.Color();

const chroma = (r, g, b) => { const hi = Math.max(r, g, b), lo = Math.min(r, g, b); return (hi - lo) / Math.max(hi, 1e-3); };
const hash = (x, z) => Math.abs(Math.sin(x * 0.0131 + z * 0.0419) * 43758.5453) % 1;

/**
 * @param {{ roads?: { edges?: any[], nodes?: any[] } | null, cells?: Map<number, Array<{ footprint: Array<[number, number]>, id?: string }>> | null }} opts
 */
export function createGroundCover({ roads = null, cells = null } = {}) {
  // Roads with their sidewalks (kerb to back of walk) and a junction square as wide as the widest
  // road. Freeways and ramps stand on their own decks, so the ground beside and under them is verge.
  const roadMask = createPavementMask(null);
  const junctions = new Map();
  for (const e of roads?.edges ?? []) {
    if (e.kind === 'freeway' || e.kind === 'ramp' || !Array.isArray(e.points)) continue;
    const w = roadHalfWidth(e) + sidewalkWidth(e) + 0.25;
    if (!(w > 0 && w < 200)) continue;
    for (const id of [e.a, e.b]) junctions.set(id, Math.max(junctions.get(id) ?? 0, w));
    for (let i = 1; i < e.points.length; i++) {
      const a = e.points[i - 1], b = e.points[i], dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz);
      if (!(L > 0.01)) continue;
      const tx = dx / L, tz = dz / L, nx = -tz * w, nz = tx * w;
      roadMask.addPolygon([[a[0] + nx, a[1] + nz], [b[0] + nx, b[1] + nz], [b[0] - nx, b[1] - nz], [a[0] - nx, a[1] - nz]]);
    }
  }
  for (const node of roads?.nodes ?? []) {
    const r = junctions.get(node.id);
    if (r) roadMask.addPolygon([[node.x - r, node.z - r], [node.x + r, node.z - r], [node.x + r, node.z + r], [node.x - r, node.z + r]]);
  }
  for (const area of plazaAreas) if (area.kind !== 'turf' && area.kind !== 'planting') roadMask.addPolygon(area.ring);
  for (const ring of [YARD, ...PAVED_YARDS, SLIP_PLAZA]) roadMask.addPolygon(ring);

  /** Building footprints round a box, from the world's 50 m building index. */
  function footprintMask(x0, z0, x1, z1) {
    const seen = new Set(), buildings = [];
    if (cells) for (let cx = Math.floor(x0 / CELL_M); cx <= Math.floor(x1 / CELL_M); cx++) {
      for (let cz = Math.floor(z0 / CELL_M); cz <= Math.floor(z1 / CELL_M); cz++) {
        for (const b of cells.get(cellKey(cx, cz)) ?? []) if (!seen.has(b)) { seen.add(b); buildings.push(b); }
      }
    }
    return buildings.length ? createPavementMask(null, new Map([['cover', { tileId: 'cover', buildings, ground: null }]])) : null;
  }
  function buildingsNear(x, z) {
    if (!cells) return 0;
    const cx = Math.floor(x / CELL_M), cz = Math.floor(z / CELL_M);
    let n = 0;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) n += housesInCell(cells, cellKey(cx + i, cz + j));
    return n;
  }

  /** Near-tile ground: cover green everywhere a triangle does not touch pavement. Returns vertices changed. */
  const tintNear = (geo, matrixWorld) => runSteps(tintNearSteps(geo, matrixWorld));
  function* tintNearSteps(geo, matrixWorld) {
    const pos = geo.getAttribute('position'), col = geo.getAttribute('color');
    if (!pos || !col) return 0;
    geo.computeBoundingBox();
    const box = geo.boundingBox.clone().applyMatrix4(matrixWorld);
    const feet = footprintMask(box.min.x - 2, box.min.z - 2, box.max.x + 2, box.max.z + 2);
    // The answer belongs to the squares of COVER_M, however fine the ground is drawn: beside a level street (../road-level) it has
    // squares of 2.5 m, and with those the grass came through the paving between a sidewalk and the houses. Finer vertices lie between.
    const i0 = Math.floor(box.min.x / COVER_M + 1e-3), k0 = Math.floor(box.min.z / COVER_M + 1e-3);
    const nx = Math.max(2, Math.ceil(box.max.x / COVER_M - 1e-3) - i0 + 1), nz = Math.max(2, Math.ceil(box.max.z / COVER_M - 1e-3) - k0 + 1);
    const PAVED = 1, kept = new Uint8Array(nx * nz), looked = new Uint8Array(nx * nz), shore = new Uint8Array(nx * nz);
    for (let i = 0; i < pos.count; i++) {
      if (i % 2000 === 1999) yield;
      _v.fromBufferAttribute(pos, i).applyMatrix4(matrixWorld);
      const u = _v.x / COVER_M - i0, v = _v.z / COVER_M - k0, a = Math.round(u), b = Math.round(v);
      if (_v.y < SHORE_Y) for (let k = Math.max(0, b - 1); k <= Math.min(nz - 1, b + 1); k++) for (let i = Math.max(0, a - 1); i <= Math.min(nx - 1, a + 1); i++) shore[k * nx + i] = 1;
      if (Math.abs(u - a) > 1e-3 || Math.abs(v - b) > 1e-3 || a < 0 || b < 0 || a >= nx || b >= nz) continue;
      _c.fromBufferAttribute(col, i);
      if (_v.y < SHORE_Y || chroma(_c.r, _c.g, _c.b) > 0.3) kept[b * nx + a] = PAVED; // shore, or already a park green or a painted surface
    }
    // (each corner is looked up once: one on pavement settles all the triangles around it)
    const at = (j) => [(i0 + j % nx) * COVER_M, (k0 + Math.floor(j / nx)) * COVER_M];
    const onPavement = (j, p) => (looked[j] ||= roadMask.contains(p[0], p[1]) ? 2 : 1) === 2, paved = kept.slice();
    let asked = 0;
    for (let k = 0; k + 1 < nz; k++) for (let i = 0; i + 1 < nx; i++) {
      const j = k * nx + i;
      for (const [a, b, d] of [[j, j + nx, j + 1], [j + 1, j + nx, j + nx + 1]]) { // (the same diagonal as the city's ground)
        if (++asked % 500 === 0) yield;
        if (paved[a] && paved[b] && paved[d]) continue;
        const A = at(a), B = at(b), D = at(d);
        if (onPavement(a, A) || onPavement(b, B) || onPavement(d, D) || roadMask.intersectsTriangle(A, B, D)) paved[a] = paved[b] = paved[d] = PAVED;
      }
    }
    // Footprints by point (dilated 2.5 m): yards and gaps between buildings grow green, while
    // the ground under a building, which its walls hide, keeps its colour.
    if (feet) for (let j = 0; j < paved.length; j++) {
      if (j % 1000 === 999) yield;
      if (paved[j]) continue;
      const [x, z] = at(j);
      if (feet.contains(x, z) || feet.contains(x + 2.5, z) || feet.contains(x - 2.5, z) || feet.contains(x, z + 2.5) || feet.contains(x, z - 2.5)) paved[j] = PAVED;
    }
    // A steep bank is no paving: it is green up to the pavement, by the triangles that are drawn. The edge of a quay is none: ground
    // within a square of the shore stays as the squares say.
    const index = geo.index, count = index?.count ?? pos.count, bank = new Uint8Array(pos.count), STEEP_BANK = 1, NO_BANK = 2;
    const corner = (i) => index ? index.getX(i) : i, load = (i) => {
      _a.fromBufferAttribute(pos, corner(i)).applyMatrix4(matrixWorld); _b.fromBufferAttribute(pos, corner(i + 1)).applyMatrix4(matrixWorld); _d.fromBufferAttribute(pos, corner(i + 2)).applyMatrix4(matrixWorld);
    };
    for (let i = 0; i + 2 < count; i += 3) {
      if (i % 6000 === 5997) yield;
      load(i);
      const ux = _b.x - _a.x, uy = _b.y - _a.y, uz = _b.z - _a.z, vx = _d.x - _a.x, vy = _d.y - _a.y, vz = _d.z - _a.z;
      if (Math.hypot(uy * vz - uz * vy, ux * vy - uy * vx) > STEEP * Math.abs(uz * vx - ux * vz)) for (let k = 0; k < 3; k++) bank[corner(i + k)] = STEEP_BANK;
    }
    for (let i = 0; i + 2 < count; i += 3) {
      if (i % 3000 === 2997) yield;
      if (![0, 1, 2].some((k) => bank[corner(i + k)] === STEEP_BANK)) continue;
      load(i);
      if (roadMask.intersectsTriangle([_a.x, _a.z], [_b.x, _b.z], [_d.x, _d.z])) for (let k = 0; k < 3; k++) bank[corner(i + k)] = NO_BANK;
    }
    let n = 0;
    for (let i = 0; i < pos.count; i++) {
      if (i % 1000 === 999) yield;
      _v.fromBufferAttribute(pos, i).applyMatrix4(matrixWorld);
      _c.fromBufferAttribute(col, i);
      if (_v.y < SHORE_Y || chroma(_c.r, _c.g, _c.b) > 0.3) continue;
      const u = Math.max(0, Math.min(nx - 1, _v.x / COVER_M - i0)), v = Math.max(0, Math.min(nz - 1, _v.z / COVER_M - k0));
      const cx = Math.min(nx - 2, Math.floor(u + 1e-3)), cz = Math.min(nz - 2, Math.floor(v + 1e-3)), s = Math.max(0, u - cx), t = Math.max(0, v - cz), j = cz * nx + cx;
      const corners = s + t <= 1 ? [[j, 1 - s - t], [j + 1, s], [j + nx, t]] : [[j + nx + 1, s + t - 1], [j + nx, 1 - s], [j + 1, 1 - t]];
      let green = 0;
      _sum.setRGB(0, 0, 0);
      for (const [q, w] of corners) {
        if (paved[q] || w < 1e-3) continue;
        const [x, z] = at(q), of = hash(x, z) < 0.5 ? COVER_A : COVER_B;
        green += w; _sum.r += of.r * w; _sum.g += of.g * w; _sum.b += of.b * w;
      }
      if (green < 1 && bank[i] === STEEP_BANK && !shore[Math.round(v) * nx + Math.round(u)] && !feet?.contains(_v.x, _v.z) && ![[2.5, 0], [-2.5, 0], [0, 2.5], [0, -2.5]].some(([x, z]) => feet?.contains(_v.x + x, _v.z + z))) {
        const of = hash(_v.x, _v.z) < 0.5 ? COVER_A : COVER_B;
        green = 1; _sum.setRGB(of.r, of.g, of.b);
      }
      if (!green) continue;
      const rest = 1 - TINT * green;
      col.setXYZ(i, _c.r * rest + _sum.r * TINT, _c.g * rest + _sum.g * TINT, _c.b * rest + _sum.b * TINT);
      n++;
    }
    if (n) col.needsUpdate = true;
    return n;
  }

  /**
   * Far cells: open land turns green; every lattice vertex gets a smooth normal (fcFarN, zero on
   * building hulls) so the terrain is no longer drawn in flat 100 m facets.
   */
  function tintFar(geo, matrixWorld, onLattice) {
    const pos = geo.getAttribute('position'), col = geo.getAttribute('color');
    if (!pos) return 0;
    const lattice = new Uint8Array(pos.count);
    for (let i = 0; i < pos.count; i++) {
      _v.fromBufferAttribute(pos, i).applyMatrix4(matrixWorld);
      if (onLattice(_v.x, _v.y, _v.z)) lattice[i] = 1;
    }
    // Smooth normals: area-weighted face normals summed per lattice position.
    const sums = new Map(), keyOf = (p) => `${Math.round(p.x * 2)},${Math.round(p.z * 2)}`;
    const index = geo.index, count = index?.count ?? pos.count, keys = new Array(pos.count);
    const e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), fn = new THREE.Vector3();
    for (let i = 0; i + 2 < count; i += 3) {
      const a = index ? index.getX(i) : i, b = index ? index.getX(i + 1) : i + 1, d = index ? index.getX(i + 2) : i + 2;
      if (!lattice[a] || !lattice[b] || !lattice[d]) continue;
      _a.fromBufferAttribute(pos, a).applyMatrix4(matrixWorld);
      _b.fromBufferAttribute(pos, b).applyMatrix4(matrixWorld);
      _d.fromBufferAttribute(pos, d).applyMatrix4(matrixWorld);
      fn.crossVectors(e1.subVectors(_b, _a), e2.subVectors(_d, _a));
      if (fn.y < 0) fn.negate();
      for (const [k, p] of [[a, _a], [b, _b], [d, _d]]) {
        const key = keys[k] ??= keyOf(p);
        const s = sums.get(key);
        if (s) s.add(fn); else sums.set(key, fn.clone());
      }
    }
    const normals = new Float32Array(pos.count * 3);
    let n = 0;
    for (let i = 0; i < pos.count; i++) {
      if (!lattice[i]) continue;
      _v.fromBufferAttribute(pos, i).applyMatrix4(matrixWorld);
      const s = sums.get(keys[i] ?? keyOf(_v));
      if (s && s.lengthSq() > 0) { _a.copy(s).normalize(); normals.set([_a.x, _a.y, _a.z], i * 3); }
      if (!col || _v.y < SHORE_Y) continue;
      _c.fromBufferAttribute(col, i);
      if (chroma(_c.r, _c.g, _c.b) > 0.3) continue;
      // Open land: the fewer buildings in the 150 m round a vertex, the greener it is. A 100 m
      // lattice cannot draw streets, so they do not count here: hills, parks, open lots and the
      // gardens of thin housing go green; dense blocks keep the street grey between their hulls.
      const near = buildingsNear(_v.x, _v.z);
      const open = Math.max(0, Math.min(1, (40 - near) / 30));
      if (open <= 0) continue;
      _c.lerp(hash(_v.x, _v.z) < 0.5 ? COVER_A : COVER_B, TINT * open);
      col.setXYZ(i, _c.r, _c.g, _c.b);
      n++;
    }
    geo.setAttribute('fcFarN', new THREE.BufferAttribute(normals, 3));
    if (n && col) col.needsUpdate = true;
    return n;
  }

  return { tintNear, tintNearSteps, tintFar, roadMask };
}

// ------------------------------------------------------------------ shaders

const COVER_PARS = /* glsl */ `
uniform sampler2D fcCoverScrub;
uniform sampler2D fcCoverBlades;
float fcCoverHash( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
float fcCoverNoise( vec2 p ) {
  vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( fcCoverHash( i ), fcCoverHash( i + vec2( 1.0, 0.0 ) ), f.x ),
              mix( fcCoverHash( i + vec2( 0.0, 1.0 ) ), fcCoverHash( i + vec2( 1.0, 1.0 ) ), f.x ), f.y );
}
${DUNES_GLSL}
// Grass and scrub over green ground, and the slope, aspect and hillshade term over all ground.
// p: world x/z in metres; wn: smooth world normal; far: 1 on the far lattice (coarser detail).
vec3 fcGroundCover( vec3 albedo, vec2 p, vec3 wn, float far, float bluff ) {
  float hi = max( albedo.r, max( albedo.g, albedo.b ) ), lo = min( albedo.r, min( albedo.g, albedo.b ) );
  float chroma = ( hi - lo ) / max( hi, 0.001 );
  float cover = smoothstep( 0.22, 0.42, chroma ) * smoothstep( 0.0, 0.02, albedo.g - max( albedo.r, albedo.b ) );
  // Ocean Beach: ice plant on the dunes, and on the strip between the two roads, which the tiles store as paving.
  vec2 dune = fcDuneMask( p );
  if ( dune.y > 0.0 ) albedo = mix( albedo, fcDunes( p, 0.0, max( length( dFdx( p ) ), length( dFdy( p ) ) ) ), dune.y );
  if ( far < 0.5 && dune.y < 0.5 ) {
    // The green comes from vertices 10 m apart, so between grass and bare ground it was a smear. Grass
    // ends at a line: the middle of that ramp, frayed by noise at the scale of a clump. The line is as
    // soft as a pixel is large, so it does not shimmer far away.
    float mixed = cover * ( 1.0 - cover ) * 4.0;
    float footM = max( length( dFdx( p ) ), length( dFdy( p ) ) );
    float fray = ( fcCoverNoise( p * 0.23 ) - 0.5 ) * 0.42 + ( fcCoverNoise( p * 1.9 ) - 0.5 ) * 0.3 * ( 1.0 - smoothstep( 0.2, 0.8, footM ) );
    float soft = clamp( footM * 0.25, 0.05, 0.4 );
    float edge = smoothstep( 0.5 - soft, 0.5 + soft, cover + fray );
    float light = dot( albedo, vec3( 0.21, 0.72, 0.07 ) );
    // Bare ground by the Crissy Field shore is sandy soil, not city paving.
    float shore = smoothstep( -6800.0, -6700.0, p.x ) * ( 1.0 - smoothstep( -4860.0, -4800.0, p.x ) ) * ( 1.0 - smoothstep( -800.0, -760.0, p.y ) );
    vec3 bare = mix( light * vec3( 1.08, 1.0, 0.86 ), vec3( 0.34, 0.275, 0.185 ) * ( 0.72 + 0.4 * fcCoverNoise( p * 0.31 ) + 0.16 * fcCoverNoise( p * 2.3 ) ), shore );
    albedo = mix( albedo, mix( bare, vec3( 0.117, 0.193, 0.045 ), edge ), mixed );
    albedo = mix( albedo, bare, shore * ( 1.0 - edge ) );
    cover = mix( cover, edge, min( 1.0, mixed * 3.0 ) );
  }
  float slope = 1.0 - clamp( wn.y, 0.0, 1.0 );           // 0 flat, 0.29 at 45 degrees
  float south = clamp( wn.z / max( length( wn.xz ), 0.05 ), -1.0, 1.0 ) * smoothstep( 0.01, 0.08, slope );
  if ( cover > 0.001 ) {
    // The scrub scan at two rotated, non-integer scales blended by a slow noise, so no repeat lines
    // up; a third, broad sample modulates both. Bright pebbles are clamped so they do not tile.
    vec2 q = mat2( 0.8, -0.6, 0.6, 0.8 ) * p;
    vec3 sA = texture2D( fcCoverScrub, p * ( 1.0 / 10.3 ) ).rgb;
    vec3 sC = texture2D( fcCoverScrub, q * ( 1.0 / 15.7 ) + vec2( 0.43, 0.11 ) ).rgb;
    sA = mix( sA, sC, smoothstep( 0.3, 0.7, fcCoverNoise( p * 0.043 ) ) );
    vec3 sB = texture2D( fcCoverScrub, p * ( 1.0 / 47.0 ) + vec2( 0.31, 0.67 ) ).rgb;
    vec3 mean = vec3( ${SCRUB_MEAN.map((v) => v.toFixed(4)).join(', ')} );
    vec3 scan = min( sA, vec3( 0.36, 0.3, 0.12 ) ) * clamp( sB / mean, vec3( 0.6 ), vec3( 1.5 ) );
    vec3 rel = scan / mean;
    // Preserve the scrub's light and shade without transferring its pale stones to grass.
    vec3 field = dot( scan, vec3( 0.21, 0.72, 0.07 ) ) * vec3( 0.38, 1.06, 0.21 );
    // Dry patches on sunny, steep and exposed ground; darker scrub on north-facing slopes.
    float patches = fcCoverNoise( p * 0.0087 + 3.1 ) * 0.4 + fcCoverNoise( p * 0.027 ) * 0.35 + fcCoverNoise( p * 0.11 ) * 0.25;
    float dry = clamp( ( patches - 0.42 ) * 2.2 + 0.32 * max( south, 0.0 ) + 1.2 * slope, 0.06, 0.8 );
    float brush = clamp( ( 0.3 * max( -south, 0.0 ) + 1.2 * slope ) * smoothstep( 0.45, 0.7, fcCoverNoise( p * 0.047 + 7.3 ) ), 0.0, 0.6 );
    vec3 lush = albedo * mix( vec3( 1.0 ), mix( vec3( dot( rel, vec3( 0.3, 0.6, 0.1 ) ) ), rel, 0.5 ), 0.6 * ( 1.0 - far * 0.4 ) );
    vec3 grass = mix( lush * vec3( 0.8, 0.86, 0.92 ), field, 0.3 );
    grass = mix( grass, vec3( 0.2, 0.165, 0.075 ) * ( 0.75 + 0.5 * sA.r / ${SCRUB_MEAN[0].toFixed(4)} ), dry * 0.8 );
    grass = mix( grass, vec3( 0.035, 0.06, 0.025 ), brush );
    // The packed scan is linear. RG are normals and B is luminance (mean 0.503).
    float pixelM = max( length( dFdx( p ) ), length( dFdy( p ) ) );
    float blades = texture2D( fcCoverBlades, p * ( 1.0 / 1.15 ) ).b * 1.99 - 1.0;
    grass *= 1.0 + blades * 0.55 * ( 1.0 - smoothstep( 0.02, 0.12, pixelM ) );
    if ( bluff > 0.0 ) {
      // Exposed cuts in the coastal scrub. Reuse the two-scale scrub scan for
      // granular soil, pale stone and hollows, breaking up the old slab grid.
      float stone = smoothstep( 0.16, 0.39, slope + ( patches - 0.44 ) * 0.35 + ( sA.r - 0.17 ) * 0.44 );
      float grain = clamp( 0.24 + sA.r * 3.0 + sB.r * 0.95, 0.36, 1.55 );
      vec3 rock = mix( vec3(0.083,0.063,0.043), vec3(0.32,0.245,0.17), patches ) * grain;
      grass = mix( grass, rock, stone * bluff );
    }
    albedo = mix( albedo, grass, cover );
    if ( dune.x > 0.0 ) albedo = mix( albedo, fcDunes( p, 1.0, pixelM ), cover * dune.x );
  }
  // Far ground that stays paved: break the flat lattice colour with the scan's large-scale tone.
  if ( far > 0.5 ) {
    float tone = dot( texture2D( fcCoverScrub, p * ( 1.0 / 23.0 ) ).rgb, vec3( 0.3, 0.6, 0.1 ) ) / 0.135;
    float broad = fcCoverNoise( p * 0.011 ) - 0.5;
    albedo *= mix( 1.0, clamp( 0.82 + 0.18 * tone + broad * 0.22, 0.7, 1.25 ), 1.0 - cover );
  }
  // Slope and soft hillshade (light from the north-west, as on a relief map), for all ground.
  vec3 L = normalize( vec3( -0.55, 0.62, -0.56 ) );
  float shade = clamp( dot( wn, L ) / L.y, 0.35, 1.35 );
  albedo *= mix( 1.0, shade, 0.42 + 0.18 * cover ) * ( 1.0 - 0.55 * slope * cover );
  return albedo;
}
` + SUTRO_GROUND_GLSL;

/** Shared near-ground material: grass and scrub over green vertices, slope and hillshade everywhere. */
export function installNearCover(material) {
  const prev = material.onBeforeCompile, key = material.customProgramCacheKey;
  material.onBeforeCompile = function (shader, renderer) {
    prev.call(this, shader, renderer);
    const { scrub, blades } = coverTextures();
    shader.uniforms.fcCoverScrub = { value: scrub };
    shader.uniforms.fcCoverBlades = { value: blades };
    Object.assign(shader.uniforms, sutroGroundUniforms());
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${COVER_PARS}\n${POINT_LOBOS_GLSL}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
  float fcBluff = fcPointLobos( vFcWorld.xz );
  diffuseColor.rgb = mix( diffuseColor.rgb, vec3(0.092,0.164,0.034), fcBluff );`)
      .replace('#include <roughnessmap_fragment>', `{
    vec3 fcCoverN = ( vec4( vNormal, 0.0 ) * viewMatrix ).xyz;
    if ( dot( fcCoverN, fcCoverN ) < 1e-6 ) fcCoverN = cross( dFdx( vFcWorld ), dFdy( vFcWorld ) );
    fcCoverN = normalize( fcCoverN );
    if ( fcCoverN.y < 0.0 ) fcCoverN = -fcCoverN;
    diffuseColor.rgb = fcGroundCover( fcSutroGround( diffuseColor.rgb, vFcWorld.xz, fcCoverN, 0.0 ), vFcWorld.xz, fcCoverN, 0.0, fcBluff );
  }
#include <roughnessmap_fragment>`);
  };
  material.customProgramCacheKey = () => `${key.call(material)}|wf:ground-cover:v4|point-lobos:v1`;
  material.needsUpdate = true;
}

/** Far material: smooth lattice normals, grass and scrub on green far land, hillshade on the lattice. */
export function installFarCover(material) {
  if (!material?.isMeshStandardMaterial) return;
  const prev = material.onBeforeCompile, key = material.customProgramCacheKey;
  material.onBeforeCompile = function (shader, renderer) {
    prev.call(this, shader, renderer);
    const { scrub, blades } = coverTextures();
    shader.uniforms.fcCoverScrub = { value: scrub };
    shader.uniforms.fcCoverBlades = { value: blades };
    Object.assign(shader.uniforms, sutroGroundUniforms());
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 fcFarN;\nvarying vec3 vFcFarN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFcFarN = mat3( modelMatrix ) * fcFarN;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vFcFarN;\n${COVER_PARS}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
  float fcFarLand = step( 0.25, dot( vFcFarN, vFcFarN ) );
  if ( fcFarLand > 0.5 ) diffuseColor.rgb = fcGroundCover( fcSutroGround( diffuseColor.rgb, vFarWorld.xz, normalize( vFcFarN ), 1.0 ), vFarWorld.xz, normalize( vFcFarN ), 1.0, 0.0 );`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
  if ( fcFarLand > 0.5 ) normal = normalize( mat3( viewMatrix ) * normalize( vFcFarN ) );`);
  };
  material.customProgramCacheKey = () => `${key.call(material)}|wf:far-cover:v3`;
  material.needsUpdate = true;
}
