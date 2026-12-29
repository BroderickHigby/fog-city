// Where the coastal grass grows, and the tufts that the blade field draws near the cab.
//
// Pure functions on plain arrays, shared by the browser (blades.js, ground.js) and the node
// tests. One raster per coastal site, on the photograph's own pixel grid (north row first):
//  - The mapped meadow outlines (surfaces.json `areas` of kind meadow) say where grass may grow.
//  - The photograph removes paths, pavement and bare ground inside them. A path is paler than
//    the turf around it; pavement, mud and gravel are a neutral grey.
//  - Every road of the corrected road graph (turf.json) clears its carriageway, its 2.35 m
//    sidewalk and a margin. The tufts test the same segments exactly, so no blade stands on a
//    drawn road or sidewalk even where the raster is coarse.
// Tufts are a jittered 0.22 m lattice in world metres, 36 cells to a chunk, so the same field appears from any
// approach. Each tuft has a rank in 0..1; the field keeps the lowest ranks farther away.
import { runSteps } from '../air-perf/steps.mjs';
import { CURB_WIDTH, MARINA_WALK_WIDTH } from '../curbs.mjs';

/** The side of a cached square of tufts, the candidate lattice cells along it, and their spacing. */
export const CHUNK_M = 8;
export const CHUNK_CELLS = 36;
export const TUFT_SPACING = CHUNK_M / CHUNK_CELLS;
/** Floats per tuft: x, y, z, yaw, height, width, rank, lean, r, g, b (linear). */
export const TUFT_STRIDE = 11;
/** A mown coastal lawn: blade heights in metres. */
export const MOWN = Object.freeze([0.08, 0.2]);
/** Beach grass on the dunes: tall clumps, in straw and grey green (linear), only this far above the sea. */
export const DUNE = Object.freeze({ height: [0.3, 0.75], y: 1.7, straw: [0.3, 0.26, 0.12], green: [0.13, 0.155, 0.06] });
/** Clearance past a road's half width: the sidewalk strip and a margin for its bevel. */
export const SIDEWALK_CLEAR = CURB_WIDTH + 0.45;
/** Freeways and ramps have no sidewalk: a shoulder margin only. */
export const SHOULDER_CLEAR = 1.2;
/** Window, in metres, of the mean brightness that a path is compared against. */
const PATH_WINDOW_M = 7;
/** The tuft lift above the drawn ground: the coastal photo floats 0.045 m above it. */
export const GROUND_LIFT = 0.04;

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (a, b, x) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/**
 * How much a photographed colour (sRGB 0..1) looks like turf rather than a path, pavement or
 * bare ground. `mean` is the local mean brightness around it.
 */
export function grassiness(r, g, b, mean) {
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const light = (r + g + b) / 3;
  const sat = max > 0 ? (max - min) / max : 0;
  // Turf is either warm or green (dry and watered lawn), or a dark green-grey (coastal scrub
  // and shaded grass). Neutral mid greys are pavement, gravel and mud.
  const chroma = smooth(0.06, 0.11, sat);
  const shade = (1 - smooth(0.4, 0.47, light)) * smooth(0, 0.02, g - Math.max(r, b));
  // A path is paler than the turf around it; pavement and sand are pale everywhere.
  const paler = smooth(0.045, 0.1, light - mean);
  const pale = smooth(0.58, 0.66, light);
  // Blue-dominant pixels are shadowed pavement or water, never the warm or green turf here.
  const blue = smooth(0.0, 0.035, b - Math.max(r, g));
  return clamp01(Math.max(chroma, shade) * (1 - Math.max(paler, pale, blue)));
}

/** sRGB 0..1 to linear. */
export function linear(c) {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

function ringBox(ring) {
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (const [x, z] of ring) {
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (z < z0) z0 = z;
    if (z > z1) z1 = z;
  }
  return [x0, z0, x1, z1];
}

/** Even-odd scanline fill of one ring into `out` (row-major, north row first) with `value`. */
function fillRing(out, width, height, bounds, ring, value) {
  const [x0, z0, x1, z1] = bounds;
  const sx = width / (x1 - x0), sz = height / (z1 - z0);
  const pts = ring.map(([x, z]) => [(x - x0) * sx, (z - z0) * sz]);
  const crossings = [];
  for (let row = 0; row < height; row++) {
    const y = row + 0.5;
    crossings.length = 0;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [ax, ay] = pts[i], [bx, by] = pts[j];
      if (ay > y !== by > y) crossings.push(ax + ((y - ay) * (bx - ax)) / (by - ay));
    }
    crossings.sort((a, b) => a - b);
    for (let k = 0; k + 1 < crossings.length; k += 2) {
      const from = Math.max(0, Math.ceil(crossings[k] - 0.5)), to = Math.min(width - 1, Math.floor(crossings[k + 1] - 0.5));
      for (let col = from; col <= to; col++) out[row * width + col] = value;
    }
  }
}

function segmentDistance(x, z, s) {
  const dx = s[2] - s[0], dz = s[3] - s[1], l2 = dx * dx + dz * dz;
  const t = l2 > 0 ? clamp01(((x - s[0]) * dx + (z - s[1]) * dz) / l2) : 0;
  return Math.hypot(x - s[0] - t * dx, z - s[1] - t * dz);
}

/**
 * Road segments that clear grass: [ax, az, bx, bz, clear] for every edge of the road graph
 * within `margin` of the box, where clear is the half width plus the sidewalk (or shoulder).
 */
export function clearanceSegments(roads, bounds, margin = 20) {
  const [x0, z0, x1, z1] = bounds;
  const out = [];
  for (const e of roads.edges ?? []) {
    const half = Number.isFinite(e.widthM) && e.widthM > 0 ? e.widthM / 2 : 4;
    const clear = half + (e.kind === 'freeway' || e.kind === 'ramp' ? SHOULDER_CLEAR : e.name==='Marina Blvd' ? MARINA_WALK_WIDTH+.45 : SIDEWALK_CLEAR);
    const pts = e.points ?? [];
    for (let i = 1; i < pts.length; i++) {
      const [ax, az] = pts[i - 1], [bx, bz] = pts[i];
      const reach = clear + margin;
      if (Math.max(ax, bx) < x0 - reach || Math.min(ax, bx) > x1 + reach) continue;
      if (Math.max(az, bz) < z0 - reach || Math.min(az, bz) > z1 + reach) continue;
      out.push([ax, az, bx, bz, Math.round(clear * 100) / 100]);
    }
  }
  return out;
}

/** A uniform-grid index of clearance segments by the cells their capsules touch. */
function segmentIndex(segments, cell) {
  const map = new Map();
  for (const s of segments) {
    const c = s[4];
    for (let cx = Math.floor((Math.min(s[0], s[2]) - c) / cell); cx <= Math.floor((Math.max(s[0], s[2]) + c) / cell); cx++)
      for (let cz = Math.floor((Math.min(s[1], s[3]) - c) / cell); cz <= Math.floor((Math.max(s[1], s[3]) + c) / cell); cz++) {
        const k = cx + ',' + cz;
        const bin = map.get(k);
        if (bin) bin.push(s);
        else map.set(k, [s]);
      }
  }
  return (x, z) => map.get(Math.floor(x / cell) + ',' + Math.floor(z / cell)) ?? [];
}

/** True when (x, z) is on a road, its sidewalk or the margin past them. */
export function clearedBy(segmentsAt, x, z) {
  for (const s of segmentsAt(x, z)) if (segmentDistance(x, z, s) < s[4]) return true;
  return false;
}

/**
 * The turf raster of one site. `photo` is {width, height, data} with RGBA bytes on the site's
 * bounds (north row first), or null to trust the outlines alone. Returns the density (0..255),
 * the meadow index per pixel (area index + 1, 0 outside) and a lookup of clearance segments.
 */
export const turfRaster = (site, options) => runSteps(turfRasterSteps(site, options));
/** The same in steps (air-perf/steps.mjs), for a lawn that arrives while the player drives. */
export function* turfRasterSteps(site, { photo = null, clearance = [], width, height, dunes = true } = {}) {
  const w = photo?.width ?? width, h = photo?.height ?? height;
  if (!(w > 0 && h > 0)) throw new RangeError('turfRaster needs a photo or a raster size');
  const [x0, z0, x1, z1] = site.bounds;
  const area = new Uint8Array(w * h);
  for (const [i, a] of site.areas.entries()) {
    if (a.kind === 'meadow' && i < 255) {
      yield;
      fillRing(area, w, h, site.bounds, a.ring, i + 1);
      for(const hole of a.holes ?? [])fillRing(area,w,h,site.bounds,hole,0);
    }
  }
  yield;
  const density = new Uint8Array(w * h);
  let mean = null;
  if (photo) {
    // Summed-area table of brightness for the local mean.
    const sum = new Float64Array((w + 1) * (h + 1));
    for (let y = 0; y < h; y++) {
      if (y % 64 === 63) yield;
      let row = 0;
      for (let x = 0; x < w; x++) {
        const p = (y * w + x) * 4;
        row += (photo.data[p] + photo.data[p + 1] + photo.data[p + 2]) / 765;
        sum[(y + 1) * (w + 1) + x + 1] = sum[y * (w + 1) + x + 1] + row;
      }
    }
    const r = Math.max(1, Math.round((PATH_WINDOW_M * w) / (x1 - x0) / 2));
    mean = (x, y) => {
      const ax = Math.max(0, x - r), ay = Math.max(0, y - r), bx = Math.min(w, x + r + 1), by = Math.min(h, y + r + 1);
      const s = sum[by * (w + 1) + bx] - sum[ay * (w + 1) + bx] - sum[by * (w + 1) + ax] + sum[ay * (w + 1) + ax];
      return s / ((bx - ax) * (by - ay));
    };
  }
  for (let y = 0; y < h; y++) {
    if (y % 32 === 31) yield;
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (!area[i]) continue;
      if (!photo) { density[i] = 255; continue; }
      const p = i * 4;
      if (photo.data[p + 3] < 128) continue;
      const g = grassiness(photo.data[p] / 255, photo.data[p + 1] / 255, photo.data[p + 2] / 255, mean(x, y));
      density[i] = Math.round(g * 255);
    }
  }
  yield;
  // Dunes: dark spots in photographed sand are beach grass and scrub.
  let dune = null;
  if (dunes && photo && site.areas.some((a) => a.kind === 'sand')) {
    dune = new Uint8Array(w * h);
    for (const a of site.areas) if (a.kind === 'sand') fillRing(dune, w, h, site.bounds, a.ring, 1);
    yield;
    for (let i = 0; i < dune.length; i++) {
      if (i % (w * 64) === w * 64 - 1) yield;
      if (!dune[i]) continue;
      const p = i * 4, d = photo.data;
      const luma = 0.2126 * linear(d[p] / 255) + 0.7152 * linear(d[p + 1] / 255) + 0.0722 * linear(d[p + 2] / 255);
      dune[i] = area[i] || d[p + 3] < 250 ? 0 : Math.round(255 * (1 - smooth(0.18, 0.27, luma)));
    }
    yield;
  }
  const segmentsAt = segmentIndex(clearance, 16);
  // Clear the roads in the raster too, so the ground shader does not draw turf on them.
  const px = (x1 - x0) / w, pz = (z1 - z0) / h;
  let cleared = 0;
  for (const s of clearance) {
    if (++cleared % 100 === 0) yield;
    const c = s[4];
    const cx0 = Math.max(0, Math.floor((Math.min(s[0], s[2]) - c - x0) / px)), cx1 = Math.min(w - 1, Math.ceil((Math.max(s[0], s[2]) + c - x0) / px));
    const cz0 = Math.max(0, Math.floor((Math.min(s[1], s[3]) - c - z0) / pz)), cz1 = Math.min(h - 1, Math.ceil((Math.max(s[1], s[3]) + c - z0) / pz));
    for (let y = cz0; y <= cz1; y++)
      for (let x = cx0; x <= cx1; x++) {
        const i = y * w + x;
        if (density[i] && segmentDistance(x0 + (x + 0.5) * px, z0 + (y + 0.5) * pz, s) < c) density[i] = 0;
      }
  }
  return { site, bounds: site.bounds, width: w, height: h, density, area, dune, photo, segmentsAt };
}

/** Nearest raster pixel at (x, z), or -1 outside. */
export function rasterIndex(raster, x, z) {
  const [x0, z0, x1, z1] = raster.bounds;
  const col = Math.floor(((x - x0) / (x1 - x0)) * raster.width), row = Math.floor(((z - z0) / (z1 - z0)) * raster.height);
  return col < 0 || row < 0 || col >= raster.width || row >= raster.height ? -1 : row * raster.width + col;
}

/** Bilinear density 0..1 at (x, z). */
export function densityAt(raster, x, z) {
  const [x0, z0, x1, z1] = raster.bounds;
  const fx = ((x - x0) / (x1 - x0)) * raster.width - 0.5, fz = ((z - z0) / (z1 - z0)) * raster.height - 0.5;
  const ix = Math.floor(fx), iz = Math.floor(fz), tx = fx - ix, tz = fz - iz;
  const at = (c, r) => (c < 0 || r < 0 || c >= raster.width || r >= raster.height ? 0 : raster.density[r * raster.width + c]);
  const top = at(ix, iz) * (1 - tx) + at(ix + 1, iz) * tx, bottom = at(ix, iz + 1) * (1 - tx) + at(ix + 1, iz + 1) * tx;
  return (top * (1 - tz) + bottom * tz) / 255;
}

// A 32-bit integer hash of two lattice indices and a salt, as a float in [0, 1).
function hash(ix, iz, salt) {
  let h = Math.imul(ix | 0, 0x27d4eb2d) ^ Math.imul(iz | 0, 0x165667b1) ^ Math.imul(salt, 0x9e3779b9);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** The outline's edges that can decide for a point of the box: the others never cross its line to the right. */
function edgesNear(ring, x0, z0, z1) {
  const out = [];
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i], [xj, zj] = ring[j];
    if (Math.max(zi, zj) < z0 || Math.min(zi, zj) > z1 || Math.max(xi, xj) < x0) continue;
    out.push(xi, zi, xj, zj);
  }
  return out;
}

function insideEdges(x, z, e) {
  let inside = false;
  for (let i = 0; i < e.length; i += 4) {
    const zi = e[i + 1], zj = e[i + 3];
    if (zi > z !== zj > z && x < ((e[i + 2] - e[i]) * (z - zi)) / (zj - zi) + e[i]) inside = !inside;
  }
  return inside;
}

/**
 * The tufts of the chunk at chunk indices (cx, cz), sorted by rank. ground(x, z) is the drawn
 * ground height. Returns a Float32Array of TUFT_STRIDE floats per tuft.
 */
export function chunkTufts(raster, cx, cz, ground) {
  const n = CHUNK_CELLS, ox = cx * CHUNK_CELLS, oz = cz * CHUNK_CELLS;
  const out = [];
  const { photo } = raster;
  // Per outline: its edges near this square of tufts, then those of each hole (made when the first tuft asks).
  const outlines = new Map();
  const near = (ring) => edgesNear(ring, cx * CHUNK_M - .1, cz * CHUNK_M - .1, (cz + 1) * CHUNK_M + .1);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const gx = ox + i, gz = oz + j;
      const x = (gx + hash(gx, gz, 1)) * TUFT_SPACING, z = (gz + hash(gx, gz, 2)) * TUFT_SPACING;
      const index = rasterIndex(raster, x, z);
      if (index < 0) continue;
      const meadow = raster.area[index];
      if (!meadow) {
        const d = raster.dune ? raster.dune[index] / 255 : 0;
        // Clumps of several tufts with bare sand between them.
        const clump = hash(Math.floor(x / 0.9), Math.floor(z / 0.9), 11);
        if (d < 0.25 || clump > d * 0.8 || hash(gx, gz, 3) > 0.8 || clearedBy(raster.segmentsAt, x, z)) continue;
        const y = ground(x, z);
        if (y < DUNE.y) continue;
        const [h0, h1] = DUNE.height, dry = 0.25 + 0.6 * hash(gx, gz, 9), size = 0.65 + 0.35 * hash(Math.floor(x / 0.9), Math.floor(z / 0.9), 12);
        const tone = DUNE.green.map((v, k) => -(v + (DUNE.straw[k] - v) * dry)); // (a negative red: an exact color, see blades.js)
        out.push([
          x, y + GROUND_LIFT, z, hash(gx, gz, 5) * Math.PI * 2,
          (h0 + (h1 - h0) * hash(gx, gz, 4)) * size, 0.014 + 0.008 * hash(gx, gz, 6),
          hash(gx, gz, 7) * 0.12, (hash(gx, gz, 8) - 0.5) * 1.1, // (a low rank: tall clumps stay to the end of the blade field)
          tone[0], -tone[1], -tone[2],
        ]);
        continue;
      }
      const d = densityAt(raster, x, z);
      if (hash(gx, gz, 3) >= d * 1.15 - 0.08) continue;
      if (clearedBy(raster.segmentsAt, x, z)) continue;
      // The raster pixel can straddle an outline: the tuft itself must be inside it.
      const spec = raster.site.areas[meadow - 1];
      let rings = outlines.get(spec);
      if (!rings) outlines.set(spec, rings = [near(spec.ring), ...(spec.holes ?? []).map(near)]);
      if (!insideEdges(x, z, rings[0])) continue;
      let hole = false;
      for (let h = 1; h < rings.length && !hole; h++) hole = insideEdges(x, z, rings[h]);
      if (hole) continue;
      const [h0, h1] = Array.isArray(spec.grass) ? spec.grass : MOWN;
      const u = hash(gx, gz, 4);
      let r = 0.36, g = 0.4, b = 0.24;
      if (photo) {
        const p = index * 4;
        r = photo.data[p] / 255; g = photo.data[p + 1] / 255; b = photo.data[p + 2] / 255;
      }
      out.push([
        x, ground(x, z) + GROUND_LIFT, z,
        hash(gx, gz, 5) * Math.PI * 2,
        (h0 + (h1 - h0) * Math.pow(u, 0.8)) * (0.75 + 0.25 * d),
        0.016 + 0.012 * hash(gx, gz, 6),
        hash(gx, gz, 7),
        (hash(gx, gz, 8) - 0.5) * 0.7,
        linear(r), linear(g), linear(b),
      ]);
    }
  out.sort((a, b) => a[6] - b[6]);
  const data = new Float32Array(out.length * TUFT_STRIDE);
  out.forEach((t, k) => data.set(t, k * TUFT_STRIDE));
  return data;
}

/**
 * The rank below which tufts stand at `distance` metres from the cab: every tuft within
 * `near`, then fewer as (near / d)^power. The blade shader uses the same rule and fades a tuft
 * out over the top fifth of this value, so 1.25 keeps the whole of a chunk.
 */
export function keepAt(distance, near = 4.5, power = 1.9) {
  return Math.min(2, 1.25 * Math.pow(near / Math.max(distance, 0.01), power));
}

/** How many of a chunk's rank-sorted tufts are within the share `keep`. */
export function keptCount(data, keep) {
  let lo = 0, hi = data.length / TUFT_STRIDE;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (data[mid * TUFT_STRIDE + 6] < keep) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Distance from (x, z) to the square of chunk (cx, cz). */
export function chunkDistance(cx, cz, x, z) {
  const ax = cx * CHUNK_M, az = cz * CHUNK_M;
  return Math.hypot(Math.max(ax - x, 0, x - ax - CHUNK_M), Math.max(az - z, 0, z - az - CHUNK_M));
}

/** Does the box [x0, z0, x1, z1] reach within `r` of (x, z)? */
export function boxWithin(bounds, x, z, r) {
  return Math.hypot(Math.max(bounds[0] - x, 0, x - bounds[2]), Math.max(bounds[1] - z, 0, z - bounds[3])) <= r;
}

export { ringBox };
