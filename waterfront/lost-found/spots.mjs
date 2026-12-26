// Where an owner can be waiting (waterfront/lost-found): the middle of a block on a named city street the cab can
// drive to, a few hundred metres to a kilometre and a half from the fare's drop-off, and the district it is in.
// Pure: no DOM, no three.js, no clock, no Math.random (the caller hands in its seeded `rand`), no storage.
//
// The spot list is built from the game's road file (ctx.roads) in slices (build(n) a few thousand edges at a time):
// the whole of it in one go takes a few milliseconds, more than a frame has to spare. It keeps the middle of every
// block of a residential street, a collector or an arterial with a name people say (not a freeway or a ramp: nobody
// waits for a cab there; not an alley), on the largest piece of the street graph (a block the cab cannot drive to is
// never picked). Water is asked of the world only for the spot that is picked: `water(x, z)`.

/** Streets only people on foot use: never a way for the cab. */
const WALK = new Set(['stairs', 'path']);
/** The streets an owner waits on. */
const WAIT = new Set(['residential', 'collector', 'arterial']);
/** A block shorter than this is a stub at a corner: not a place to wait. */
export const MIN_BLOCK_M = 40;

/**
 * A street name a note can say: not a stand-in from the road file ("Unnamed 42", "Easement") and not a numbered
 * service road ("Fort Mason 8"). (The rule of happenings/places.mjs, copied: the modules never import each other.)
 */
export function sayable(name) {
  return typeof name === 'string' && name.trim().length > 1 && !/^unnamed\b/i.test(name) && !/^easement$/i.test(name.trim()) && !/\s\d+$/.test(name.trim());
}

/** The point halfway along a polyline [[x, z], ...] and its length: { x, z, length } (null for less than two points). */
export function middleOf(points) {
  if (!Array.isArray(points) || points.length < 2) return null;
  let length = 0;
  for (let i = 1; i < points.length; i++) { const dx = points[i][0] - points[i - 1][0], dz = points[i][1] - points[i - 1][1]; length += Math.sqrt(dx * dx + dz * dz); }
  let left = length / 2;
  for (let i = 1; i < points.length; i++) {
    const x0 = points[i - 1][0], z0 = points[i - 1][1], x1 = points[i][0], z1 = points[i][1];
    const step = Math.sqrt((x1 - x0) * (x1 - x0) + (z1 - z0) * (z1 - z0));
    if (step >= left && step > 0) { const t = left / step; return { x: x0 + (x1 - x0) * t, z: z0 + (z1 - z0) * t, length }; }
    left -= step;
  }
  const last = points[points.length - 1];
  return { x: last[0], z: last[1], length };
}

/**
 * The spot list, built in slices. `roads`: { nodes: [{ id }], edges: [{ id, a, b, kind, name, points }] }.
 * Returns { build(n) (true once ready), ready(), count(), at(i) ({ x, z, street, edge }), info() }.
 */
export function createSpots(roads) {
  const nodes = roads?.nodes ?? [], edges = roads?.edges ?? [];
  const index = new Map();
  for (let i = 0; i < nodes.length; i++) index.set(nodes[i].id, i);
  // (the pieces of the street graph: union-find over the nodes, with every street a car may drive)
  const parent = new Int32Array(nodes.length);
  for (let i = 0; i < parent.length; i++) parent[i] = i;
  const find = (i) => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  const join = (a, b) => { const ra = find(a), rb = find(b); if (ra !== rb) parent[ra] = rb; };
  // the blocks met so far (kept or not is known only once the pieces are)
  const cx = new Float64Array(edges.length), cz = new Float64Array(edges.length), cNode = new Int32Array(edges.length), cEdge = new Int32Array(edges.length);
  let found = 0, at = 0, ready = false, xs = new Float64Array(0), zs = new Float64Array(0), edgeOf = new Int32Array(0), main = 0;

  function take(i) {
    const e = edges[i];
    if (!e?.points || e.points.length < 2 || WALK.has(e.kind)) return;
    const a = index.get(e.a), b = index.get(e.b);
    if (a === undefined || b === undefined) return;
    if (a !== b) join(a, b);
    if (!WAIT.has(e.kind) || !sayable(e.name)) return;
    const mid = middleOf(e.points);
    if (!mid || !(mid.length >= MIN_BLOCK_M) || !Number.isFinite(mid.x) || !Number.isFinite(mid.z)) return;
    cx[found] = mid.x; cz[found] = mid.z; cNode[found] = a; cEdge[found] = i; found++;
  }
  function finish() {
    const size = new Int32Array(nodes.length);
    let best = -1, top = 0;
    for (let i = 0; i < nodes.length; i++) { const r = find(i); if (++size[r] > top) { top = size[r]; best = r; } }
    main = top;
    xs = new Float64Array(found); zs = new Float64Array(found); edgeOf = new Int32Array(found);
    let kept = 0;
    for (let k = 0; k < found; k++) if (find(cNode[k]) === best) { xs[kept] = cx[k]; zs[kept] = cz[k]; edgeOf[kept] = cEdge[k]; kept++; }
    xs = xs.slice(0, kept); zs = zs.slice(0, kept); edgeOf = edgeOf.slice(0, kept);
    ready = true;
  }

  return {
    /** Take the next `count` edges in. True once the whole list is ready. */
    build(count = 4000) {
      if (ready) return true;
      const end = Math.min(edges.length, at + Math.max(1, count));
      for (; at < end; at++) take(at);
      if (at >= edges.length) finish();
      return ready;
    },
    ready: () => ready,
    count: () => xs.length,
    xs: () => xs,
    zs: () => zs,
    /** Spot `i`: { x, z, street, edge (the edge id) }. */
    at(i) { const e = edges[edgeOf[i]]; return { x: xs[i], z: zs[i], street: e?.name ?? '', edge: e?.id ?? null }; },
    info: () => ({ ready, edges: at, spots: xs.length, main }),
  };
}

/** The whole list at once (tests, and the game when an item is left before the slices are done). */
export function buildSpots(roads) {
  const s = createSpots(roads);
  s.build(Infinity);
  return s;
}

/**
 * A spot for an owner: `min` to `max` m (straight line) from `here`, dry, and not within `apart` m of a point in
 * `avoid` (the last owners' spots). `rand()` gives numbers in [0, 1). Returns { x, z, street, edge, d } or null
 * (none in the ring after a few tries: the bay all round, or the end of the city).
 */
export function pickSpot(spots, here, rand, { min = 400, max = 1500, water = null, avoid = [], apart = 200, tries = 16 } = {}) {
  if (!spots?.ready() || !here || !Number.isFinite(here.x) || !Number.isFinite(here.z)) return null;
  const xs = spots.xs(), zs = spots.zs();
  const ring = [], lo = min * min, hi = max * max;
  for (let i = 0; i < xs.length; i++) {
    const dx = xs[i] - here.x, dz = zs[i] - here.z, d2 = dx * dx + dz * dz;
    if (d2 >= lo && d2 <= hi) ring.push(i);
  }
  for (let t = 0; t < tries && ring.length; t++) {
    const k = Math.min(ring.length - 1, Math.floor(rand() * ring.length));
    const i = ring[k];
    ring[k] = ring[ring.length - 1]; ring.pop();
    const x = xs[i], z = zs[i];
    if (avoid.some((p) => p && Math.hypot(p.x - x, p.z - z) < apart)) continue;
    let wet = false;
    try { wet = Boolean(water?.(x, z)); } catch { wet = true; }
    if (wet) continue;
    return { ...spots.at(i), d: Math.hypot(x - here.x, z - here.z) };
  }
  return null;
}

/** Is (x, z) inside the ring [[x, z], ...]? (even-odd rule) */
function inRing(x, z, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i], [xj, zj] = ring[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

/** The district a point is in ({ id, name } with the name's first part: "Castro", not "Castro/Upper Market"), or null. */
export function districtAt(districts, x, z) {
  for (const d of districts?.districts ?? []) {
    const b = d.bbox;
    if (Array.isArray(b) && b.length === 4 && (x < b[0] || z < b[1] || x > b[2] || z > b[3])) continue;
    for (const [outer, ...holes] of d.polygons ?? []) {
      if (outer && inRing(x, z, outer) && !holes.some((h) => inRing(x, z, h))) return { id: d.id, name: String(d.name).split('/')[0].trim() };
    }
  }
  return null;
}
