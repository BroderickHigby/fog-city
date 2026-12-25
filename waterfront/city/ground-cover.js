// Ground cover: land that is not a road, a sidewalk, a plaza or a building footprint grows grass
// and scrub, never the pipeline's flat grey. Render-only: tile data and the pipeline do not change.
//
// - Near tiles (10 m ground lattice): a vertex turns cover green unless one of its triangles
//   touches the pavement mask (road + sidewalk widths, junctions, the terminal plaza's paved
//   areas) or the vertex lies on or within 2.5 m of a building footprint. Freeways and ramps are left out of the mask, so the ground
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
import { runSteps } from '../air-perf/steps.mjs';
import { waitForSurfaceMaps } from '../air-perf/texture-gate.js';
import { createPavementMask } from '../../src/render/pavement.ts';
import { roadHalfWidth, sidewalkWidth } from '../../src/render/roads.ts';
import { cellKey } from '../../src/sim/world.ts';
import { createVerge, BANK_EDGE, QUAY, VERGE_FRAGMENT, VERGE_VERTEX } from './verge.mjs';
import { plazaAreas } from '../embarcadero/terminal-plaza.mjs';
import { LAWN_OLIVE_GLSL } from '../landscape/lawn-olive.mjs';
import { OCEAN_BEACH_GLSL } from '../ocean-beach/ground.mjs';
import { SUTRO_GROUND_GLSL, sutroGroundUniforms } from '../golden-gate-set/ground.js'; // Sutro Tower's hill, Mount Sutro, Twin Peaks

/** Vertices this close to sea level are beach or shore: left alone. */
const SHORE_Y = 1.5;
/** Linear cover greens (sRGB #5c7a3a and #6a7b40), mixed per vertex. */
const COVER_A = new THREE.Color(0x5c7a3a); // Color() already decodes sRGB hex to linear
const COVER_B = new THREE.Color(0x6a7b40);
const TINT = 0.92;
/** Building-index cell size of src/sim/world.ts (world.cells). */
const CELL_M = 50;
/** So many buildings in the 150 m round a point are city blocks; fewer are barracks on a lawn (the Presidio, Fort Mason). */
const CITY_BLOCKS = 24;
/** Linear mean of art/land-scrub.webp (measured with magick, 1 x 1 resize in linear RGB). */
const SCRUB_MEAN = [0.1725, 0.1243, 0.0266];

const _v = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _d = new THREE.Vector3();
const _e1 = new THREE.Vector3(), _e2 = new THREE.Vector3();
const _c = new THREE.Color();

const chroma = (r, g, b) => { const hi = Math.max(r, g, b), lo = Math.min(r, g, b); return (hi - lo) / Math.max(hi, 1e-3); };
const hash = (x, z) => Math.abs(Math.sin(x * 0.0131 + z * 0.0419) * 43758.5453) % 1;

/**
 * @param {{ roads?: { edges?: any[], nodes?: any[] } | null, cells?: Map<number, Array<{ footprint: Array<[number, number]>, id?: string }>> | null }} opts
 */
export function createGroundCover({ roads = null, cells = null, grassToWalk = true } = {}) {
  // Roads with their sidewalks (kerb to back of walk) and a junction square as wide as the widest
  // road. Freeways and ramps stand on their own decks, so the ground beside and under them is verge.
  const roadMask = createPavementMask(null);
  const junctions = new Map();
  const verge = createVerge();
  for (const e of roads?.edges ?? []) {
    if (e.kind === 'freeway' || e.kind === 'ramp' || !Array.isArray(e.points)) continue;
    const w = roadHalfWidth(e) + sidewalkWidth(e) + 0.25;
    if (!(w > 0 && w < 200)) continue;
    for (const id of [e.a, e.b]) junctions.set(id, Math.max(junctions.get(id) ?? 0, w));
    for (let i = 1; i < e.points.length; i++) {
      const a = e.points[i - 1], b = e.points[i], dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz);
      if (!(L > 0.01)) continue;
      verge.addRoad(a[0], a[1], b[0], b[1], w);
      const tx = dx / L, tz = dz / L, nx = -tz * w, nz = tx * w;
      roadMask.addPolygon([[a[0] + nx, a[1] + nz], [b[0] + nx, b[1] + nz], [b[0] - nx, b[1] - nz], [a[0] - nx, a[1] - nz]]);
    }
  }
  for (const node of roads?.nodes ?? []) {
    const r = junctions.get(node.id);
    if (r) verge.addRoad(node.x, node.z, node.x, node.z, r);
    if (r) roadMask.addPolygon([[node.x - r, node.z - r], [node.x + r, node.z - r], [node.x + r, node.z + r], [node.x - r, node.z + r]]);
  }
  const plazas = createPavementMask(null);
  for (const area of plazaAreas) if (area.kind !== 'turf' && area.kind !== 'planting') { roadMask.addPolygon(area.ring); plazas.addPolygon(area.ring); }
  plazas.addPolygon(QUAY);
  const quay = createPavementMask(null);
  quay.addPolygon(QUAY);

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
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) n += cells.get(cellKey(cx + i, cz + j))?.length ?? 0;
    return n;
  }

  /** Near-tile ground: cover green everywhere a triangle does not touch pavement. Returns vertices changed. */
  const tintNear = (geo, matrixWorld) => runSteps(tintNearSteps(geo, matrixWorld));
  function* tintNearSteps(geo, matrixWorld) {
    const pos = geo.getAttribute('position'), col = geo.getAttribute('color');
    if (!pos || !col) return 0;
    geo.computeBoundingBox();
    const box = geo.boundingBox.clone().applyMatrix4(matrixWorld);
    const feet = footprintMask(box.min.x - 17, box.min.z - 17, box.max.x + 17, box.max.z + 17);
    const paved = new Uint8Array(pos.count), slope = new Float32Array(pos.count * 3); // (sums of the triangles' normals)
    const index = geo.index, count = index?.count ?? pos.count;
    for (let i = 0; i + 2 < count; i += 3) {
      const a = index ? index.getX(i) : i, b = index ? index.getX(i + 1) : i + 1, d = index ? index.getX(i + 2) : i + 2;
      _a.fromBufferAttribute(pos, a).applyMatrix4(matrixWorld);
      _b.fromBufferAttribute(pos, b).applyMatrix4(matrixWorld);
      _d.fromBufferAttribute(pos, d).applyMatrix4(matrixWorld);
      const A = [_a.x, _a.z], B = [_b.x, _b.z], D = [_d.x, _d.z];
      if (roadMask.intersectsTriangle(A, B, D)) paved[a] = paved[b] = paved[d] = 1;
      _e1.subVectors(_b, _a); _e2.subVectors(_d, _a); _e1.cross(_e2);
      for (const k of [a, b, d]) { slope[k * 3] += _e1.x; slope[k * 3 + 1] += _e1.y; slope[k * 3 + 2] += _e1.z; }
      if (i % 1500 === 1497) yield;
    }
    const building = feet ? (x, z) => feet.contains(x, z) : () => false;
    // Banks: 1 = steep, 2 = the foot or the top of one, 3 = such a point beside a steep one.
    const banks = new Uint8Array(grassToWalk ? pos.count : 0), bank = (i) => (banks[i] & 1) === 1;
    for (let i = 0; i < banks.length; i++) {
      const y = slope[i * 3 + 1] || 1, sx = slope[i * 3] / y, sz = slope[i * 3 + 2] / y;
      if (i % 500 === 499) yield;
      if (sx * sx + sz * sz < BANK_EDGE ** 2) continue;
      _v.fromBufferAttribute(pos, i).applyMatrix4(matrixWorld);
      banks[i] = verge.bank(_v.x, _v.z, sx, sz, building) ? 1 : verge.bank(_v.x, _v.z, sx, sz, building, true) ? 2 : 0;
    }
    const steep = banks.slice();
    if (banks.length) for (let i = 0; i + 2 < count; i += 3) {
      const t = [i, i + 1, i + 2].map((k) => (index ? index.getX(k) : k));
      if (t.some((k) => steep[k] === 1)) for (const k of t) if (steep[k] === 2) banks[k] = 3;
    }
    let n = 0;
    for (let i = 0; i < pos.count; i++) {
      if (i % 1000 === 999) yield;
      if (paved[i]) continue;
      _v.fromBufferAttribute(pos, i).applyMatrix4(matrixWorld);
      if (_v.y < SHORE_Y || quay.contains(_v.x, _v.z)) continue;
      // Footprints by point (dilated 2.5 m): yards and gaps between buildings grow green, while
      // the ground under a building, which its walls hide, keeps its colour.
      if (feet && [[0, 0], [2.5, 0], [-2.5, 0], [0, 2.5], [0, -2.5]].some(([dx, dz]) => feet.contains(_v.x + dx, _v.z + dz)) && !bank(i)) continue;
      if (grassToWalk && feet && buildingsNear(_v.x, _v.z) >= CITY_BLOCKS && verge.front(_v.x, _v.z, building) && !bank(i)) continue;
      _c.fromBufferAttribute(col, i);
      if (chroma(_c.r, _c.g, _c.b) > 0.3) continue; // already a park green or a painted surface
      _c.lerp(hash(_v.x, _v.z) < 0.5 ? COVER_A : COVER_B, TINT);
      col.setXYZ(i, _c.r, _c.g, _c.b);
      n++;
    }
    if (n) col.needsUpdate = true;
    // The strip between a sidewalk and the grass behind it (verge.mjs).
    const strip = new Float32Array(pos.count * 2);
    let any = false;
    if (grassToWalk) for (let i = 0; i < pos.count; i++) {
      if (i % 60 === 59) yield;
      _v.fromBufferAttribute(pos, i).applyMatrix4(matrixWorld);
      strip[i * 2 + 1] = verge.distance(_v.x, _v.z);
      if (_v.y < SHORE_Y) continue;
      _c.fromBufferAttribute(col, i);
      const green = _c.g > _c.r * 1.12 && chroma(_c.r, _c.g, _c.b) > 0.3;
      if (!paved[i] && !green) continue;
      const open = green || verge.open(_v.x, _v.z, building, (x, z) => plazas.contains(x, z)) || (!plazas.contains(_v.x, _v.z) && bank(i));
      if (!open) continue;
      strip[i * 2] = 1;
      if (paved[i]) any = true;
    }
    if (any) geo.setAttribute('fcVerge', new THREE.BufferAttribute(strip, 2));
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
      if (!col || _v.y < SHORE_Y || quay.contains(_v.x, _v.z)) continue;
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

const loader = new THREE.TextureLoader();
let scans = null;
function coverTextures() {
  if (scans) return scans;
  // Uniform-only textures have no standard material slot for the upload gate
  // to discover. Queue them with the other surface scans as soon as decoded.
  const queue = texture => waitForSurfaceMaps([texture]);
  const scrub = loader.load(new URL('../art/land-scrub.webp', import.meta.url).href, queue);
  const blades = loader.load(new URL('../landscape/turf-detail.webp', import.meta.url).href, queue);
  scrub.colorSpace = THREE.SRGBColorSpace;
  for (const t of [scrub, blades]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; }
  scans = { scrub, blades };
  return scans;
}

const COVER_PARS = /* glsl */ `
uniform sampler2D fcCoverScrub;
uniform sampler2D fcCoverBlades;
${LAWN_OLIVE_GLSL.replace('lawnOlive', 'fcCoverOlive')}
float fcCoverHash( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
float fcCoverNoise( vec2 p ) {
  vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( fcCoverHash( i ), fcCoverHash( i + vec2( 1.0, 0.0 ) ), f.x ),
              mix( fcCoverHash( i + vec2( 0.0, 1.0 ) ), fcCoverHash( i + vec2( 1.0, 1.0 ) ), f.x ), f.y );
}
// Grass and scrub over green ground, and the slope, aspect and hillshade term over all ground.
// p: world x/z in metres; wn: smooth world normal; far: 1 on the far lattice (coarser detail).
vec3 fcGroundCover( vec3 albedo, vec2 p, vec3 wn, float far, float bluff ) {
  float hi = max( albedo.r, max( albedo.g, albedo.b ) ), lo = min( albedo.r, min( albedo.g, albedo.b ) );
  float chroma = ( hi - lo ) / max( hi, 0.001 );
  float cover = smoothstep( 0.22, 0.42, chroma ) * smoothstep( 0.0, 0.02, albedo.g - max( albedo.r, albedo.b ) );
  if ( far < 0.5 ) {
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
    // The olive of the city's parks: yards and lots were lime green beside them.
    grass = fcCoverOlive( grass, 0.25 + 0.5 * dry );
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
` + SUTRO_GROUND_GLSL + OCEAN_BEACH_GLSL;

/** Shared near-ground material: grass and scrub over green vertices, slope and hillshade everywhere. */
export function installNearCover(material) {
  const prev = material.onBeforeCompile, key = material.customProgramCacheKey;
  material.onBeforeCompile = function (shader, renderer) {
    prev.call(this, shader, renderer);
    const { scrub, blades } = coverTextures();
    shader.uniforms.fcCoverScrub = { value: scrub };
    shader.uniforms.fcCoverBlades = { value: blades };
    Object.assign(shader.uniforms, sutroGroundUniforms());
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERGE_VERTEX}`)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFcVerge = fcVerge;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec2 vFcVerge;\n${COVER_PARS}\n${POINT_LOBOS_GLSL}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
  vec2 fcOb = fcOceanBeach( vFcWorld );
  float fcObWet = 0.0;
  ${VERGE_FRAGMENT}
  float fcBluff = fcPointLobos( vFcWorld.xz );
  // (the beach too: planted ground takes no paving joints)
  diffuseColor.rgb = mix( diffuseColor.rgb, vec3(0.092,0.164,0.034), max( fcBluff, step( 0.3, fcOb.x ) ) );
  fcBluff = max( fcBluff, fcCoastBluff( vFcWorld, fcOb.x ) );`)
      .replace('#include <roughnessmap_fragment>', `{
    vec3 fcCoverN = ( vec4( vNormal, 0.0 ) * viewMatrix ).xyz;
    if ( dot( fcCoverN, fcCoverN ) < 1e-6 ) fcCoverN = cross( dFdx( vFcWorld ), dFdy( vFcWorld ) );
    fcCoverN = normalize( fcCoverN );
    if ( fcCoverN.y < 0.0 ) fcCoverN = -fcCoverN;
    diffuseColor.rgb = fcGroundCover( fcSutroGround( diffuseColor.rgb, vFcWorld.xz, fcCoverN, 0.0 ), vFcWorld.xz, fcCoverN, 0.0, fcBluff );
    if ( fcOb.x > 0.0 ) {
      float fcObPx = max( length( dFdx( vFcWorld.xz ) ), length( dFdy( vFcWorld.xz ) ) );
      diffuseColor.rgb = mix( diffuseColor.rgb, fcOceanBeachGround( vFcWorld, fcCoverN, fcObPx, fcOb.y, fcObWet ), fcOb.x );
      fcObWet *= fcOb.x;
    }
  }
#include <roughnessmap_fragment>
  // Sand the last wave left wet shines a little.
  roughnessFactor = mix( roughnessFactor, 0.42, fcObWet );`);
  };
  material.customProgramCacheKey = () => `${key.call(material)}|wf:ground-cover:v11|point-lobos:v1`;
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
  if ( fcFarLand > 0.5 ) diffuseColor.rgb = fcGroundCover( fcSutroGround( diffuseColor.rgb, vFarWorld.xz, normalize( vFcFarN ), 1.0 ), vFarWorld.xz, normalize( vFcFarN ), 1.0, fcCoastBluff( vFarWorld, 0.0 ) );
  if ( fcFarLand > 0.5 ) {
    vec2 fcOb = fcOceanBeach( vFarWorld );
    float fcObWet;
    if ( fcOb.x > 0.0 ) diffuseColor.rgb = mix( diffuseColor.rgb, fcOceanBeachGround( vFarWorld, normalize( vFcFarN ), 2.0, fcOb.y, fcObWet ), fcOb.x );
  }`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
  if ( fcFarLand > 0.5 ) normal = normalize( mat3( viewMatrix ) * normalize( vFcFarN ) );`);
  };
  material.customProgramCacheKey = () => `${key.call(material)}|wf:far-cover:v9`;
  material.needsUpdate = true;
}
