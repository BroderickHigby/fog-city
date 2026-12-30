// Tile colliders for the waterfront city, fetched per tile and kept in a bounded cache, and the
// route conform: near the driving corridor, the tile terrain and road ribbons move to the
// route's own height so the car sits on the paved surface the city draws.
//
// The conform is a per-tile delta on the tile's 10 m terrain lattice, read with the same
// triangle split as the drawn ground (heightOnField). Ground and road vertices get the same
// interpolated delta, so a road stays on its ground. Only small mismatches move: where the
// route height and the terrain disagree by more than CONFORM_ZERO_M (a hill beside a clamped
// corridor height, open water), the tile stays as built.
import * as THREE from 'three';
import { heightOnField } from '../../src/sim/world.ts';
import { housesPacked } from '../../src/sim/pack.ts';
import { runSteps } from '../air-perf/steps.mjs';

export const CONFORM_FULL_M = 0.9;
export const CONFORM_ZERO_M = 2.0;
/** Colliders kept at most; ones beyond the keep distance go first. */
export const COLLIDER_CACHE_MAX = 64;

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** How much of a route/terrain mismatch of `d` metres is applied. */
export function conformWeight(d) {
  return 1 - smooth(CONFORM_FULL_M, CONFORM_ZERO_M, Math.abs(d));
}

/**
 * The route delta on one heightfield's lattice, or null when nothing moves.
 * routeHeight(x, z) is the caller's corridor height; a non-finite result leaves that point.
 */
export const conformField = (field, routeHeight, authoredHeight) => runSteps(conformFieldSteps(field, routeHeight, authoredHeight));
/** The same in steps of 200 points. */
export function* conformFieldSteps(field, routeHeight, authoredHeight) {
  if (!field || (typeof routeHeight !== 'function' && typeof authoredHeight !== 'function')) return null;
  const { x0, z0, nx, nz, cellSizeM } = field;
  // (the level streets asked for the same grades already: road-level/index.mjs keepSmallWhere. They are 320 KB, and nobody needs them after this)
  const known = field.authored && field.authored.by === authoredHeight ? field.authored.heights : null;
  if (known) field.authored = null;
  const heights = new Float32Array(nx * nz), was = field.heights;
  let moved = false;
  let points = 0;
  for (let iz = 0; iz < nz; iz++) {
    if (points >= 200) { points = 0; yield; }
    points += nx;
    for (let ix = 0; ix < nx; ix++) {
      const k = iz * nx + ix;
      const x = x0 + ix * cellSizeM, z = z0 + iz * cellSizeM;
      const original = was[k] ?? 0;
      const t = (known ? known[k] : authoredHeight?.(x, z, original)) ?? original;
      let r = NaN;
      try { if (routeHeight) r = Number(routeHeight(x, z)); } catch { /* Keep the authored grade. */ }
      const d = t - original + (Number.isFinite(r) ? (r - t) * conformWeight(r - t) : 0);
      heights[k] = d;
      if (Math.abs(d) > 0.004) moved = true;
    }
  }
  if (known) field.authored = null; // (used once; a tile that comes back works them out again)
  return moved ? { x0, z0, nx, nz, cellSizeM, heights } : null;
}

const inField = (g, x, z) => x >= g.x0 && z >= g.z0 && x <= g.x0 + (g.nx - 1) * g.cellSizeM && z <= g.z0 + (g.nz - 1) * g.cellSizeM;

const _v = new THREE.Vector3();
/**
 * Move every vertex of a geometry by deltaAt(world x, z). A quantised position attribute is
 * replaced by a float copy first. Returns the vertices moved.
 */
export const conformGeometry = (geometry, matrixWorld, deltaAt) => runSteps(conformSteps(geometry, matrixWorld, deltaAt));
/** The same in steps (air-perf/steps.mjs). */
export function* conformSteps(geometry, matrixWorld, deltaAt) {
  const pos = geometry.getAttribute('position');
  if (!pos) return 0;
  const identity = matrixWorld.equals(IDENTITY);
  const inverse = identity ? null : matrixWorld.clone().invert();
  let out = null;
  let moved = 0;
  for (let i = 0; i < pos.count; i++) {
    if (i % 1000 === 999) yield;
    _v.fromBufferAttribute(pos, i);
    if (!identity) _v.applyMatrix4(matrixWorld);
    const d = deltaAt(_v.x, _v.z, _v.y);
    if (!d) continue;
    if (!out) {
      out = new THREE.Float32BufferAttribute(new Float32Array(pos.count * 3), 3);
      for (let j = 0; j < pos.count; j++) out.setXYZ(j, pos.getX(j), pos.getY(j), pos.getZ(j));
    }
    _v.y += d;
    if (inverse) _v.applyMatrix4(inverse);
    out.setXYZ(i, _v.x, _v.y, _v.z);
    moved++;
  }
  if (out) {
    geometry.setAttribute('position', out);
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
  }
  return moved;
}
const IDENTITY = new THREE.Matrix4();

/**
 * Per-tile colliders by id, loaded on demand. `map` is the live Map the tile streamer reads
 * (most recently used last). Ground lookups use the tile under (x, z).
 */
export class TerrainCache {
  /**
   * transform(collider) runs once per collider (the world's record replacements). `tile(id)` gives a tile that is in memory
   * already, and null for one that has to be fetched with `load`.
   */
  constructor({ manifest, tile = () => null, load, routeHeight = null, authoredHeight = null, max = COLLIDER_CACHE_MAX, transform = (c) => c }) {
    this.size = manifest.tileSizeM ?? 500;
    this.tile = tile;
    this.load = load;
    this.transform = transform;
    this.routeHeight = routeHeight;
    this.authoredHeight = authoredHeight;
    this.max = max;
    this.map = new Map();
    this.specs = new Map(manifest.tiles.map((t) => [t.id, t]));
    this.deltas = new Map();
    this.near = { tx: NaN, tz: NaN, id: '', ground: undefined }; // the tile asked for last: the next vertex is nearly always in it
    this.pending = new Map();
    this.stats = { fetched: 0, atHand: 0, failed: 0, evicted: 0, conformedTiles: 0, maxDeltaM: 0 };
    this.height = (x, z) => this.terrainAt(x, z) + this.deltaAt(x, z);
  }

  idAt(x, z) { return `t${Math.floor(x / this.size)}_${Math.floor(z / this.size)}`; }

  /** The tile under (x, z). */
  tileAt(x, z) {
    const tx = Math.floor(x / this.size), tz = Math.floor(z / this.size), near = this.near;
    if (tx !== near.tx || tz !== near.tz) { near.tx = tx; near.tz = tz; near.id = this.idAt(x, z); near.ground = this.map.get(near.id)?.ground; }
    return near;
  }

  has(id) { return this.specs.has(id); }

  /** Fetch a tile's collider once; resolves null for tiles without one. Never rejects. */
  ensure(id) {
    const ready = this.map.get(id);
    if (ready) { this.map.delete(id); this.map.set(id, ready); return Promise.resolve(ready); }
    const spec = this.specs.get(id);
    if (!spec?.collider) return Promise.resolve(null);
    let p = this.pending.get(id);
    if (p) return p;
    p = Promise.resolve().then(() => this.tile(id) ?? this.load(spec.collider)).then((c) => {
      this.pending.delete(id);
      if (!c || typeof c !== 'object') return null;
      // (a packed tile makes its houses when they are drawn: a copy of its fields would ask for all of them)
      const atHand = housesPacked(c);
      const collider = this.transform(atHand ? c : { tileId: c.tileId ?? id, ground: c.ground ?? null, buildings: Array.isArray(c.buildings) ? c.buildings : [] });
      this.map.set(id, collider);
      this.near.tx = NaN;
      this.stats[atHand ? 'atHand' : 'fetched']++;
      this.trim(Infinity, 0, 0);
      return collider;
    }, (err) => {
      this.pending.delete(id);
      this.stats.failed++;
      console.warn(`[city] collider ${id}: ${err instanceof Error ? err.message : String(err)}`);
      return null;
    });
    this.pending.set(id, p);
    return p;
  }

  /** The 3 by 3 tiles around one tile that the manifest lists. */
  around(id) {
    const m = /^t(-?\d+)_(-?\d+)$/.exec(id);
    if (!m) return [];
    const out = [];
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      const n = `t${Number(m[1]) + dx}_${Number(m[2]) + dz}`;
      if (this.specs.has(n)) out.push(n);
    }
    return out;
  }

  terrainAt(x, z) {
    const g = this.tileAt(x, z).ground;
    return g && inField(g, x, z) ? heightOnField(g, x, z) : 0;
  }

  /**
   * Is the ground at (x, z) open water? The nearest sample of the tile's water mask, where no authored
   * grade has raised it into land. Kerb cars are not parked there (under a bridge deck, off a wharf).
   */
  water(x, z) {
    const g = this.map.get(this.idAt(x, z))?.ground;
    if (!g?.water || !inField(g, x, z)) return false;
    const i = Math.round((x - g.x0) / g.cellSizeM), k = Math.round((z - g.z0) / g.cellSizeM);
    return g.water[k * g.nx + i] === 1 && this.height(x, z) < 1;
  }

  deltaAt(x, z) {
    const { id, ground: field } = this.tileAt(x, z);
    let d = this.deltas.get(id);
    if (d === undefined) {
      // Neighbour tiles also supply building records. Their full ground lattice
      // only needs conforming when a drawn surface actually samples this tile.
      if (!field) return 0;
      d = this.keepDelta(id, conformField(field, this.routeHeight, this.authoredHeight));
    }
    return d && inField(d, x, z) ? heightOnField(d, x, z) : 0;
  }

  keepDelta(id, d) {
    this.deltas.set(id, d);
    if (d) {
      this.stats.conformedTiles++;
      for (const h of d.heights) this.stats.maxDeltaM = Math.max(this.stats.maxDeltaM, Math.abs(h));
    }
    return d;
  }

  /**
   * The grades of the tiles that a geometry's corners stand in, in steps, before somebody asks for a height there: with the first height they
   * come in one go, 50 ms a tile on an M5 Max, in one frame of a drive. (Houses reach over the edge of their tile.)
   */
  *fitSteps(geometry, matrixWorld) {
    const pos = geometry.getAttribute('position'), ids = new Set();
    if (!pos) return;
    for (let i = 0; i < pos.count; i++) { _v.fromBufferAttribute(pos, i).applyMatrix4(matrixWorld); ids.add(this.tileAt(_v.x, _v.z).id); }
    for (const id of ids) {
      const field = this.map.get(id)?.ground;
      if (!field || this.deltas.has(id)) continue;
      const d = yield* conformFieldSteps(field, this.routeHeight, this.authoredHeight);
      if (this.map.get(id)?.ground === field && !this.deltas.has(id)) this.keepDelta(id, d);
    }
  }

  /** Drop colliders far from (x, z), then the least recently used, down to the cap. */
  trim(keepM, x, z) {
    if (Number.isFinite(keepM)) {
      for (const id of [...this.map.keys()]) {
        if (this.map.size <= this.max / 2) break;
        const b = this.specs.get(id)?.bbox;
        if (!b) continue;
        const dx = Math.max(b[0] - x, 0, x - b[2]), dz = Math.max(b[1] - z, 0, z - b[3]);
        if (Math.hypot(dx, dz) > keepM) this.drop(id);
      }
    }
    while (this.map.size > this.max) this.drop(this.map.keys().next().value);
  }

  drop(id) {
    this.map.delete(id);
    this.deltas.delete(id);
    this.near.tx = NaN;
    this.stats.evicted++;
  }
}
