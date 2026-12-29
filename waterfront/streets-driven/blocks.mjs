// The city's blocks as the streets count needs them (waterfront/streets-driven): every road edge a car may
// drive, with its length, the line across its middle (the "gate" detect.mjs watches), its street name and its
// district. Pure: no DOM, no three.js, no clock.
//
// A block is one edge of the road file (`c<CNN>`, stable across rebuilds). Stairs and footpaths are no blocks
// (the kinds playground/map.js treats as walk-only), and a block on the `closed` list does not count (closed.mjs:
// the few no car can reach). The two carriageways of a divided boulevard are two blocks.
//
// Nothing here may stall a frame: createBlocks() does no work at all; picking the edges, the id lookup, the
// measuring, the two grids and the districts are made by step(), a small piece of work per call (about 0.1 ms;
// index.js calls it in idle time, a test calls finish()). `ready` turns true when all of it is done, about
// 100 ms of work for the whole city; before that the arrays are not there yet.
//
//   gate      the line across a block at the middle of its length, as wide as the roadway plus GATE_SIDE_M on
//             each side (a sidewalk): gx, gz (the middle), tx, tz (the street's direction there, from a to b),
//             gh (half its width). Where the block's line has a corner near its middle (an L-shaped alley, a
//             court, a bend) the gate moves along the line, inside the middle half of the block, to where it
//             is clear of the corners (GATE_CLEAR_M from a sharp one when there is room): a car in a corner
//             drives no clear direction.
//   gates     a grid over the gates of the blocks that count: gates.head[cell], then gates.next / gates.item
//   lines     a grid over every centerline segment (also of closed blocks): which roadway is a point on?
//   district  the district polygon that holds the block's middle; a block on the line between two districts
//             (the polygons leave a gap along the border streets) goes to the nearer one within BORDER_M

/** Road kinds no car drives (as waterfront/playground/map.js and waypoint.mjs). */
export const WALK = new Set(['stairs', 'path']);
/** The road file calls a street with no name "Unnamed 42" or "Unnamed St": such a block counts for the percent, not as a street name. */
export const UNNAMED = /^unnamed(\s+(\d+|st|street|rd|road))?$/i;
/** Freeways and their ramps: a street name made only of these is "All of …", not "Every block of …". */
export const FREE = new Set(['freeway', 'ramp']);
/** The side of a grid cell, m. A gate is at most about 26 m long, and a point asks for the lines within CELL / 2. */
export const CELL = 32;
/** How far a gate reaches past the roadway's edge, m (the sidewalk: a car half on it still drives the block). */
export const GATE_SIDE_M = 4;
/** A block whose middle is in no district belongs to the nearest one within this distance, m. */
export const BORDER_M = 80;
/** The gate keeps this far from a sharp corner of its block's line (a turn of more than 15 degrees) when the line has the room, m. */
export const GATE_CLEAR_M = 10;
/** ... and this far from a slight one (more than 5 degrees). */
export const GATE_BEND_M = 3;
const SHARP_COS = Math.cos((15 * Math.PI) / 180), BEND_COS = Math.cos((5 * Math.PI) / 180);
/** Shorter than this is no block (a zero-length edge of the road file). */
const MIN_LENGTH_M = 0.5;
/** How much one step of the build does: edges looked at, points measured, points put in the grids, names, district tests. */
const INDEX_CHUNK = 1024, MEASURE_POINTS = 256, GRID_POINTS = 192, NAME_CHUNK = 512, DISTRICT_CHUNK = 24;

/** `c12345` as the number 12345; -1 for an id of another shape (store.mjs keeps those as text). */
export function idNumber(id) {
  if (typeof id !== 'string' || id.length < 2 || id.length > 16 || id[0] !== 'c' || (id[1] === '0' && id.length > 2)) return -1;
  let n = 0;
  for (let i = 1; i < id.length; i++) { const c = id.charCodeAt(i) - 48; if (c < 0 || c > 9) return -1; n = n * 10 + c; }
  return n;
}

function bucketGrid(x0, z0, nx, nz, cell, room) {
  const g = { x0, z0, nx, nz, cell, head: new Int32Array(nx * nz).fill(-1), next: new Int32Array(room), item: new Int32Array(room), used: 0 };
  g.add = (cx, cz, value) => {
    if (g.used === g.next.length) {
      const next = new Int32Array(g.used * 2), item = new Int32Array(g.used * 2);
      next.set(g.next); item.set(g.item); g.next = next; g.item = item;
    }
    const c = cz * nx + cx;
    g.next[g.used] = g.head[c]; g.item[g.used] = value; g.head[c] = g.used++;
  };
  /** Put `value` in every cell the segment passes through (a cell is taken when the segment comes within its half diagonal of its middle). */
  g.addSegment = (ax, az, bx, bz, value) => {
    const cx0 = Math.max(0, Math.floor((Math.min(ax, bx) - x0) / cell)), cx1 = Math.min(nx - 1, Math.floor((Math.max(ax, bx) - x0) / cell));
    const cz0 = Math.max(0, Math.floor((Math.min(az, bz) - z0) / cell)), cz1 = Math.min(nz - 1, Math.floor((Math.max(az, bz) - z0) / cell));
    if (cx0 === cx1 && cz0 === cz1) { g.add(cx0, cz0, value); return; }
    const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1, reach = cell * 0.7072;
    for (let cz = cz0; cz <= cz1; cz++) for (let cx = cx0; cx <= cx1; cx++) {
      const px = x0 + (cx + 0.5) * cell, pz = z0 + (cz + 0.5) * cell;
      const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l2));
      if (Math.hypot(ax + t * dx - px, az + t * dz - pz) <= reach) g.add(cx, cz, value);
    }
  };
  return g;
}

function inRing(x, z, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const xi = ring[i], zi = ring[i + 1], xj = ring[j], zj = ring[j + 1];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}
function ringDistance(x, z, ring) {
  let best = Infinity;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const ax = ring[j], az = ring[j + 1], dx = ring[i] - ax, dz = ring[i + 1] - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    const d = Math.hypot(ax + t * dx - x, az + t * dz - z);
    if (d < best) best = d;
  }
  return best;
}

/**
 * roads: the game's road file { edges: [{ id, kind, name, widthM, oneway, points: [[x, z], ...] }] } (ctx.roads);
 * districtsFile: districts.json { districts: [{ id, name, polygons: [[outer, ...holes], ...], bbox: [x0, z0, x1, z1] }] } or null;
 * closed: ids of blocks that do not count (a Set or an array).
 */
export function createBlocks(roads, districtsFile = null, { closed = null } = {}) {
  const shut = closed instanceof Set ? closed : new Set(closed ?? []);
  const source = Array.isArray(roads?.edges) ? roads.edges : [];
  /** The edges that are blocks (filled by the first steps of the build, like everything else here). */
  const edges = [];
  let n = 0;
  const B = {
    count: 0, ready: false, edges,
    /** Per block: length (m), the gate (middle gx, gz; direction tx, tz; half width gh), half the roadway, one-way, 1 when it counts. */
    len: null, gx: null, gz: null, tx: null, tz: null, gh: null, halfW: null, oneway: null, open: null,
    /** Per block: its street (an index in `names`, -1 unnamed), its district (an index in `districts`, -1 none), its id as a number (-1: not `c<digits>`). */
    nameOf: null, districtOf: null, num: null,
    /** Every street name with a block that counts: { name, blocks: [block index], metres, free (a freeway or its ramps) }. */
    names: [],
    /** The districts, in the file's order: { id, name, blocks, metres } (totals of the blocks that count). */
    districts: [],
    /** All the blocks that count: how many, and their metres. */
    total: { blocks: 0, metres: 0 },
    gates: null, lines: null,
    /** The centerline segments in `lines`: ends (lx0, lz0)-(lx1, lz1), unit direction (lux, luz), block. */
    lx0: null, lz0: null, lx1: null, lz1: null, lux: null, luz: null, lblock: null,
  };
  const index = new Map();
  /** The block index of an edge id, or -1 (also before the build is ready). */
  B.indexOf = (id) => index.get(id) ?? -1;
  B.idOf = (i) => edges[i].id;
  B.nameAt = (i) => (B.nameOf[i] >= 0 ? B.names[B.nameOf[i]].name : '');
  B.districtAt = (i) => (B.districtOf[i] >= 0 ? B.districts[B.districtOf[i]] : null);

  // The districts' rings, flat ([x, z, x, z, ...]) for the point tests (made by the build, one district a step).
  const shapes = [];
  function shapeOf(d) {
    const polygons = d.polygons.map((rings) => rings.map((ring) => { const flat = new Float64Array(ring.length * 2); for (let k = 0; k < ring.length; k++) { flat[2 * k] = ring[k][0]; flat[2 * k + 1] = ring[k][1]; } return flat; }));
    const box = [Infinity, Infinity, -Infinity, -Infinity];
    for (const rings of polygons) for (let k = 0; k < rings[0].length; k += 2) { box[0] = Math.min(box[0], rings[0][k]); box[1] = Math.min(box[1], rings[0][k + 1]); box[2] = Math.max(box[2], rings[0][k]); box[3] = Math.max(box[3], rings[0][k + 1]); }
    return { polygons, box };
  }
  const holds = (s, x, z) => s.polygons.some((rings) => inRing(x, z, rings[0]) && !rings.slice(1).some((hole) => inRing(x, z, hole)));
  /** The district at a point (an index in `districts`), or -1: the polygon that holds it, else the nearest within BORDER_M. */
  B.districtIndexAt = (x, z) => {
    for (let k = 0; k < shapes.length; k++) {
      const b = shapes[k].box;
      if (x >= b[0] && x <= b[2] && z >= b[1] && z <= b[3] && holds(shapes[k], x, z)) return k;
    }
    let near = -1, nearD = BORDER_M;
    for (let k = 0; k < shapes.length; k++) {
      const b = shapes[k].box;
      if (x < b[0] - nearD || x > b[2] + nearD || z < b[1] - nearD || z > b[3] + nearD) continue;
      for (const rings of shapes[k].polygons) { const d = ringDistance(x, z, rings[0]); if (d < nearD) { nearD = d; near = k; } }
    }
    return near;
  };

  function* build() {
    // 0. Which edges are blocks, the id lookup, and the districts' shapes.
    for (let k = 0; k < source.length; k++) {
      const e = source[k];
      if (e && typeof e.id === 'string' && e.id && Array.isArray(e.points) && e.points.length >= 2 && !WALK.has(e.kind) && !index.has(e.id)) { index.set(e.id, edges.length); edges.push(e); }
      if (k % INDEX_CHUNK === INDEX_CHUNK - 1) yield;
    }
    n = B.count = edges.length;
    B.len = new Float64Array(n); B.gx = new Float64Array(n); B.gz = new Float64Array(n); B.tx = new Float64Array(n); B.tz = new Float64Array(n);
    B.gh = new Float32Array(n); B.halfW = new Float32Array(n); B.oneway = new Uint8Array(n); B.open = new Uint8Array(n);
    B.nameOf = new Int32Array(n).fill(-1); B.districtOf = new Int16Array(n).fill(-1); B.num = new Float64Array(n).fill(-1);
    yield;
    for (const d of districtsFile?.districts ?? []) {
      if (!d || typeof d.id !== 'string' || !Array.isArray(d.polygons)) continue;
      shapes.push(shapeOf(d));
      B.districts.push({ id: d.id, name: typeof d.name === 'string' && d.name ? d.name : d.id, blocks: 0, metres: 0 });
      yield;
    }
    // 1. Measure: the length, the gate and the direction there; the box round all the streets.
    let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity, segments = 0;
    let cum = new Float64Array(64), keep = new Float32Array(64), done = 0;
    for (let i = 0; i < n; i++) {
      const e = edges[i], pts = e.points, last = pts.length - 1;
      if (pts.length > cum.length) { cum = new Float64Array(pts.length * 2); keep = new Float32Array(pts.length * 2); }
      cum[0] = 0;
      for (let k = 0; k <= last; k++) {
        const x = pts[k][0], z = pts[k][1];
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (z < minZ) minZ = z;
        if (z > maxZ) maxZ = z;
        if (k) cum[k] = cum[k - 1] + Math.hypot(x - pts[k - 1][0], z - pts[k - 1][1]);
      }
      const length = cum[last], half = length / 2;
      segments += last;
      const width = Number.isFinite(e.widthM) && e.widthM > 0 ? e.widthM : 8;
      B.len[i] = length; B.halfW[i] = width / 2; B.gh[i] = width / 2 + GATE_SIDE_M; B.oneway[i] = e.oneway ? 1 : 0; B.num[i] = idNumber(e.id);
      B.open[i] = length >= MIN_LENGTH_M && !shut.has(e.id) ? 1 : 0;
      // The gate: on the piece `gk` of the line (it ends at point gk), `gs` m along the block. keep[k] is how
      // far it should stay from point k (a corner there). Of all the places in the middle half of the block
      // it takes the one that is clearest of the corners (1: clear of both ends of its piece), and of those
      // the one nearest to the middle of the length: on a straight block that is the middle itself.
      let gk = 0, gs = half, clear = -1, off = Infinity;
      keep[0] = 0; keep[last] = 0;
      for (let k = 1; k < last; k++) {
        const la = cum[k] - cum[k - 1], lb = cum[k + 1] - cum[k];
        const cos = la > 1e-6 && lb > 1e-6 ? ((pts[k][0] - pts[k - 1][0]) * (pts[k + 1][0] - pts[k][0]) + (pts[k][1] - pts[k - 1][1]) * (pts[k + 1][1] - pts[k][1])) / (la * lb) : 1;
        keep[k] = cos < SHARP_COS ? GATE_CLEAR_M : cos < BEND_COS ? GATE_BEND_M : 0;
      }
      for (let k = 1; k <= last; k++) {
        const lo = cum[k - 1], hi = cum[k], d = hi - lo;
        if (!(d > 1e-6)) continue;
        const holds = lo <= half && half <= hi;
        const from = holds ? lo : Math.max(lo, length * 0.25), to = holds ? hi : Math.min(hi, length * 0.75);
        if (from > to) continue;
        const a = lo + Math.min(keep[k - 1], d / 2), b = hi - Math.min(keep[k], d / 2);
        const at = Math.max(from, Math.min(to, Math.max(a, Math.min(b, half))));
        const room = Math.min(1, keep[k - 1] > 0 ? (at - lo) / keep[k - 1] : 1, keep[k] > 0 ? (hi - at) / keep[k] : 1), away = Math.abs(at - half);
        if (room > clear + 1e-9 || (room > clear - 1e-9 && away < off - 1e-9)) { gk = k; gs = at; clear = room; off = away; }
      }
      if (gk) {
        const ax = pts[gk - 1][0], az = pts[gk - 1][1], d = cum[gk] - cum[gk - 1], ux = (pts[gk][0] - ax) / d, uz = (pts[gk][1] - az) / d;
        B.gx[i] = ax + ux * (gs - cum[gk - 1]); B.gz[i] = az + uz * (gs - cum[gk - 1]); B.tx[i] = ux; B.tz[i] = uz;
      } else { B.gx[i] = pts[0][0]; B.gz[i] = pts[0][1]; B.tx[i] = 1; B.tz[i] = 0; B.open[i] = 0; } // (a block of no length)
      if ((done += pts.length) >= MEASURE_POINTS) { done = 0; yield; }
    }
    // 2. The two grids: the gates of the blocks that count, and every centerline segment.
    if (!n) { minX = minZ = 0; maxX = maxZ = 1; }
    const x0 = minX - CELL, z0 = minZ - CELL, nx = Math.ceil((maxX - minX) / CELL) + 3, nz = Math.ceil((maxZ - minZ) / CELL) + 3;
    B.gates = bucketGrid(x0, z0, nx, nz, CELL, Math.max(16, n * 3));
    yield;
    B.lines = bucketGrid(x0, z0, nx, nz, CELL, Math.max(16, Math.ceil(segments * 3.5)));
    B.lx0 = new Float32Array(segments); B.lz0 = new Float32Array(segments); B.lx1 = new Float32Array(segments); B.lz1 = new Float32Array(segments);
    B.lux = new Float32Array(segments); B.luz = new Float32Array(segments); B.lblock = new Int32Array(segments);
    yield;
    let seg = 0;
    done = 0;
    for (let i = 0; i < n; i++) {
      const pts = edges[i].points;
      if (B.open[i]) B.gates.addSegment(B.gx[i] + B.tz[i] * B.gh[i], B.gz[i] - B.tx[i] * B.gh[i], B.gx[i] - B.tz[i] * B.gh[i], B.gz[i] + B.tx[i] * B.gh[i], i);
      for (let k = 1; k < pts.length; k++) {
        const ax = pts[k - 1][0], az = pts[k - 1][1], bx = pts[k][0], bz = pts[k][1], d = Math.hypot(bx - ax, bz - az);
        if (!(d > 1e-6)) continue;
        B.lx0[seg] = ax; B.lz0[seg] = az; B.lx1[seg] = bx; B.lz1[seg] = bz; B.lux[seg] = (bx - ax) / d; B.luz[seg] = (bz - az) / d; B.lblock[seg] = i;
        B.lines.addSegment(ax, az, bx, bz, seg++);
      }
      if ((done += pts.length) >= GRID_POINTS) { done = 0; yield; }
    }
    // 3. The street names.
    const byName = new Map();
    for (let i = 0; i < n; i++) {
      if (i % NAME_CHUNK === NAME_CHUNK - 1) yield;
      if (!B.open[i]) continue;
      B.total.blocks++; B.total.metres += B.len[i];
      const e = edges[i], name = typeof e.name === 'string' ? e.name.trim() : '';
      if (!name || UNNAMED.test(name)) continue;
      let k = byName.get(name);
      if (k === undefined) { k = B.names.length; byName.set(name, k); B.names.push({ name, blocks: [], metres: 0, free: true }); }
      const street = B.names[k];
      street.blocks.push(i); street.metres += B.len[i];
      if (!FREE.has(e.kind)) street.free = false;
      B.nameOf[i] = k;
    }
    yield;
    // 4. The districts (the slow part: a point in a polygon of a few hundred corners, for every block).
    if (shapes.length) for (let i = 0; i < n; i++) {
      // (the middle of the block's length, which is the gate except where a corner moved it)
      const pts = edges[i].points, half = B.len[i] / 2;
      let mx = pts[0][0], mz = pts[0][1];
      for (let q = 1, run = 0; q < pts.length; q++) {
        const d = Math.hypot(pts[q][0] - pts[q - 1][0], pts[q][1] - pts[q - 1][1]);
        if (run + d >= half && d > 0) { const t = (half - run) / d; mx = pts[q - 1][0] + (pts[q][0] - pts[q - 1][0]) * t; mz = pts[q - 1][1] + (pts[q][1] - pts[q - 1][1]) * t; break; }
        run += d;
      }
      const k = B.districtIndexAt(mx, mz);
      B.districtOf[i] = k;
      if (k >= 0 && B.open[i]) { B.districts[k].blocks++; B.districts[k].metres += B.len[i]; }
      if (i % DISTRICT_CHUNK === DISTRICT_CHUNK - 1) yield;
    }
    B.ready = true;
  }
  const work = build();
  /** Do the next small piece of the build. Returns true when everything is ready. */
  B.step = () => { if (!B.ready) work.next(); return B.ready; };
  /** Build everything now (tests, tools). */
  B.finish = () => { while (!B.ready) work.next(); return B; };

  /**
   * Is the point (x, z) block i's to count, for a car that goes the way (mx, mz) there?
   * A block's score at a point, in metres: how far the point is outside the edge of its roadway (negative inside),
   * plus up to `turn` when the block does not run the way the car goes (`turn` x (1 - the cosine of the angle)),
   * plus `against` when the block is one-way and the car goes against its arrow.
   *   - On block i's roadway and going its way (a score of 0 or less, not against the arrow): yes. Two roadways
   *     that lie on each other both count: a street and the freeway over it (the game has no decks: both are the
   *     same ground), or a street the road file has twice.
   *   - Else (on the sidewalk strip, at a slant, against the arrow): only when no other block scores lower. Another
   *     block is asked only where it runs beside the point (abreast of one of its pieces, not past its end).
   * So of two streets side by side only the one under the car counts, and of the two carriageways of a boulevard
   * the one for the car's direction.
   */
  B.ownsRoadway = (i, x, z, mx, mz, against, turn) => {
    const g = B.lines;
    const cx0 = Math.max(0, Math.floor((x - CELL / 2 - g.x0) / CELL)), cx1 = Math.min(g.nx - 1, Math.floor((x + CELL / 2 - g.x0) / CELL));
    const cz0 = Math.max(0, Math.floor((z - CELL / 2 - g.z0) / CELL)), cz1 = Math.min(g.nz - 1, Math.floor((z + CELL / 2 - g.z0) / CELL));
    let own = Infinity, ownWith = Infinity, other = Infinity;
    for (let cz = cz0; cz <= cz1; cz++) for (let cx = cx0; cx <= cx1; cx++) {
      for (let k = g.head[cz * g.nx + cx]; k >= 0; k = g.next[k]) {
        const s = g.item[k], b = B.lblock[s];
        const ax = B.lx0[s], az = B.lz0[s], dx = B.lx1[s] - ax, dz = B.lz1[s] - az;
        let t = ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz);
        if (b === i) t = Math.max(0, Math.min(1, t)); else if (t < 0 || t > 1) continue;
        const way = B.lux[s] * mx + B.luz[s] * mz, wrong = B.oneway[b] === 1 && way < 0;
        const score = Math.hypot(ax + t * dx - x, az + t * dz - z) - B.halfW[b] + turn * (1 - Math.abs(way)) + (wrong ? against : 0);
        if (b !== i) { if (score < other) other = score; continue; }
        if (score < own) own = score;
        if (!wrong && score < ownWith) ownWith = score;
      }
    }
    return ownWith <= 0 || own <= other + 0.01;
  };
  return B;
}
