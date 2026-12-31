// The race course carriageway grade: the road surface under the guided north route, from the
// Ferry Building to past the Marina Green finish, made as smooth as the real street.
//
// The fault. The ground under every street is the 10 m terrain lattice, split into two triangles
// per cell (heightOnField). Its samples carry the survey's noise of a few centimetres to about
// 0.2 m, so on a street that is flat in reality the lattice has a crease at every cell edge and
// every cell diagonal: on The Embarcadero the grade flips between +2.5% and -2.5% every 5 to 10 m
// (creases of 2 to 4.5 degrees). The car step follows that ground (src/sim/car.ts sampleGround):
// at race speed it leaves the road at every convex crease (27 times between the Ferry Building
// and Bay St at 35 to 43 m/s, up to 0.27 s and 0.3 m in the air), lands with a jolt, and has no
// grip for steering or braking while it flies.
//
// The fix. Along the route, the carriageway's own profile is read from the lattice (a least-squares
// line across the carriageway every metre: the centre height and the cross slope), smoothed along
// the route with Gaussians (GRADE.sigma for the height, GRADE.slopeSigma for the cross slope), and
// written back to the lattice samples under the carriageway and its kerb line. A 10 m wavelength
// (the lattice noise) keeps under 1% of its height; a hill keeps its grade, and the Bay St crest
// (GRADE.keep) keeps its own profile. Past the kerb the ground keeps its height (strips, plazas and
// promenades stand on it), except where it falls more than GRADE.drop under the road plane right
// beside the street (Bay St at Polk St): there it is filled level for GRADE.fill metres. Samples the
// grade would move more than GRADE.most are left alone.
//
// The renderer conforms the drawn ground and road ribbons to the physics lattice (city/terrain.js:
// changes under 0.9 m apply in full; city.js authoredHeight takes every graded sample through
// courseGradeAt, so larger ones do too), and kerbs, paint and props read the same ground, so what the
// car drives on and what is drawn stay one surface.
import { meshGroundReader, groundWater, setHeight } from '../../src/sim/world.ts';
import { levelShare, levelSource } from '../road-level/index.mjs';

export const GRADE = Object.freeze({
  /** Route metres graded (the race course, 24 to 5,977, with a margin). */
  from: 0, to: 6120,
  /**
   * Route metres where the centre profile keeps the lattice's own shape (blended in over `keepBlend`):
   * the Bay St crest (race plan test 32, metre 3,458), which the plan keeps as a jump.
   */
  keep: Object.freeze([Object.freeze([3392, 3477])]), keepBlend: 15,
  /** Gaussians along the route, metres: the centre height, and the cross slope (it changes slowly). */
  sigma: 5, slopeSigma: 12,
  /** Samples this far past the carriageway edge are under its kerb and take the road's grade. */
  kerb: 0.5,
  /**
   * Past the kerb the ground keeps its own height (the kerb strips, plazas and promenades stand on it:
   * moving it would leave a ledge behind a strip). Only where it lies more than `drop` under the road
   * plane (a street on an embankment the lattice cannot hold, Bay St at Polk St) is it filled up to the
   * road plane out to `fill` past the edge, the fill fading to nothing over `fade` further out.
   */
  fill: 4, fade: 4, drop: 0.6,
  /** A sample the grade would move more than this is left as surveyed, metres (a ramp, a pier, the sea wall).
   * A course's own `most` replaces it (a road cut into a hillside, whose bank is steeper than the lattice: race/courses.mjs 'twinpeaks'). */
  most: 3.5,
});

/** The carriageway profile along the route: centre height and cross slope every metre, smoothed. `bank`: the most the road
 * leans to a side (0.05 = 5%), for a street cut into a hill, where the 10 m lattice leans with the hillside. */
export function courseProfile(route, ground, { from = GRADE.from, to = GRADE.to, sigma = GRADE.sigma, slopeSigma = GRADE.slopeSigma, keep = GRADE.keep, crests = [], tables = [], bank = Infinity } = {}) {
  const pad = Math.ceil(3 * Math.max(sigma, slopeSigma)), s0 = Math.max(0, from - pad), s1 = Math.min(route.length, to + pad);
  const n = Math.floor(s1 - s0) + 1;
  const centre = new Float64Array(n), slope = new Float64Array(n), BLOCK = 16, known = new Uint8Array(Math.ceil(n / BLOCK));
  // (the metres are worked out, 16 at a time, when somebody asks near them: most of a course runs on streets that are level already, and
  // looking at their ground here would lay all their tiles before the game starts)
  const fit = (i) => {
    const s = s0 + i, half = Math.max(1, route.street(s).width / 2 - 0.5);
    // A least-squares line across the carriageway: offset d against height.
    let sw = 0, sd = 0, sh = 0, sdd = 0, sdh = 0;
    // (route.at(s, d) finds the line's point at s again for every d: with route.point it is found once)
    const p = route.point?.(s);
    for (let d = -half; d <= half + 1e-9; d += 0.5) {
      const q = p ? null : route.at(s, d);
      const h = p ? ground(p.x - p.tz * d, p.z + p.tx * d) : ground(q.x, q.z);
      sw++; sd += d; sh += h; sdd += d * d; sdh += d * h;
    }
    const den = sw * sdd - sd * sd;
    slope[i] = den > 1e-9 ? (sw * sdh - sd * sh) / den : 0;
    centre[i] = (sh - slope[i] * sd) / sw;
    slope[i] = Math.max(-bank, Math.min(bank, slope[i]));
  };
  /** Makes sure of centre and slope from metre `a` to `b`. */
  const need = (a, b) => {
    for (let k = Math.floor(a / BLOCK); k * BLOCK <= b; k++) if (!known[k]) { known[k] = 1; for (let i = k * BLOCK; i < Math.min(n, (k + 1) * BLOCK); i++) fit(i); }
  };
  /** `f` by metre, each worked out once. */
  const once = (f) => { const known = new Float64Array(n).fill(NaN); return (i) => known[i] === known[i] ? known[i] : known[i] = f(i); };
  /** `a` (centre or slope) smoothed with a Gaussian. */
  const blur = (a, sigma) => {
    const r = Math.ceil(3 * sigma);
    // Every metre uses the same symmetric kernel, including truncated end windows.
    const kernel = new Float64Array(2 * r + 1);
    for (let k = -r; k <= r; k++) kernel[r + k] = Math.exp(-(k * k) / (2 * sigma * sigma));
    const sum = (from, to) => { let w = 0; for (let k = from; k <= to; k++) w += kernel[k]; return w; };
    const whole = sum(0, 2 * r); // the weight of a window that is not cut off at an end
    return once((i) => {
      const first = Math.max(0, r - i), last = Math.min(2 * r, n - 1 - i + r), at = i - r;
      let v = 0;
      need(at + first, at + last);
      for (let k = first; k <= last; k++) v += kernel[k] * a[at + k];
      return v / (first === 0 && last === 2 * r ? whole : sum(first, last));
    });
  };
  const smoothed = blur(centre, sigma), m = blur(slope, slopeSigma), own = crests.map(([, , sc]) => blur(centre, sc));
  let c = once((i) => {
    const s = s0 + i;
    let v = smoothed(i), w = 0;
    // (the crest keeps its own profile: the smooth one blends into it over keepBlend metres)
    for (const [a, b] of keep) w = Math.max(w, Math.min(1, (s - a + GRADE.keepBlend) / GRADE.keepBlend, (b + GRADE.keepBlend - s) / GRADE.keepBlend));
    if (w > 0) { need(i, i); v += (centre[i] - v) * Math.min(1, w); }
    // (a crest the course keeps as a jump, race/hills.mjs: [from, to, sigma], the centre profile smoothed
    // with its own Gaussian there, blended in over keepBlend metres: a smaller sigma, a sharper crest)
    crests.forEach(([a, b], k) => {
      const w = Math.min(1, (s - a + GRADE.keepBlend) / GRADE.keepBlend, (b + GRADE.keepBlend - s) / GRADE.keepBlend);
      if (w > 0) v += (own[k](i) - v) * w;
    });
    return v;
  });
  // (a cross street the course keeps level, race/hills.mjs: [s, half, ramp], level at its height at s for
  // `half` metres either side, joined to the street's grade by straight ramps `ramp` metres long: a street
  // falling away past it throws a car, as the flat crossings of the real hills do. `lift`: the level part that much higher,
  // metres, for a street too gentle to throw a car by itself)
  for (const [sc, half, ramp, lift = 0] of tables) {
    const under = c, at = (s) => under(Math.max(0, Math.min(n - 1, Math.round(s - s0))));
    c = once((i) => {
      const s = s0 + i, a = sc - half - ramp, b = sc + half + ramp;
      if (s <= a || s >= b) return under(i);
      const h0 = at(sc) + lift;
      if (s >= sc - half && s <= sc + half) return h0;
      const ha = at(a), hb = at(b);
      return s < sc - half ? ha + (h0 - ha) * (s - a) / ramp : h0 + (hb - h0) * (s - sc - half) / ramp;
    });
  }
  /** The smooth carriageway height at route metre s, offset d (positive to the right of travel). */
  return (s, d) => {
    const f = Math.max(0, Math.min(n - 1, s - s0)), i = Math.min(n - 2, Math.floor(f)), t = f - i;
    return c(i) + (c(i + 1) - c(i)) * t + d * (m(i) + (m(i + 1) - m(i)) * t);
  };
}

// Keep tile and lattice order (including shared borders). Only ask the
// full route for its nearest point near a segment. At a corner dist can
// exceed |d|, but the test below requires dist < |d|+1.5 or dist < 4|d|/3.
// Take the widest street and kerb so width changes and jumps stay covered.
function gradeCorridor(route, kerb) {
  const { xs, zs } = route.path ?? {};
  if (!route.streets?.length || !xs || xs.length < 2 || xs.length !== zs?.length) return null;
  let half = 0;
  for (const street of route.streets) half = Math.max(half, street.width / 2);
  const d = half + Math.max(kerb, GRADE.kerb) + GRADE.fill + GRADE.fade;
  if (!Number.isFinite(d)) return null;
  return { xs, zs, pad: Math.max(d + 1.5, 4 * d / 3) };
}

function gradeMask({ x0, z0, cellSizeM: c, nx, nz }, { xs, zs, pad }) {
  const mask = new Uint8Array(nx * nz);
  for (let i = 1; i < xs.length; i++) {
    const left = Math.max(0, Math.ceil((Math.min(xs[i - 1], xs[i]) - pad - x0) / c));
    const right = Math.min(nx - 1, Math.floor((Math.max(xs[i - 1], xs[i]) + pad - x0) / c));
    if (left > right) continue;
    const top = Math.max(0, Math.ceil((Math.min(zs[i - 1], zs[i]) - pad - z0) / c));
    const bottom = Math.min(nz - 1, Math.floor((Math.max(zs[i - 1], zs[i]) + pad - z0) / c));
    for (let iz = top; iz <= bottom; iz++) mask.fill(1, iz * nx + left, iz * nx + right + 1);
  }
  return mask;
}

/** How far past the course's edge another street begins to keep its own ground (metres). */
export const SPARE = Object.freeze({ edge: 2 });
/**
 * The streets a course does not drive, for the `spare` option: (x, z) => true on one of them or within `margin` m of its edge. A wide `kerb` lays the course's
 * height on the hill beside it, and a street that runs there would fold across its lanes (road-folds.mjs).
 */
export function otherStreets(roads, route, margin) {
  // The city's streets lie in blocks of 500 m; the pieces of street in a cell of 50 m are looked up when somebody first
  // asks there: a course asks in a few hundred of the city's twenty thousand cells.
  const own = new Set(route.streets.map((s) => s.id)), CELL = 50, BLOCK = 10, blocks = new Map(), cells = new Map();
  const cell = (v) => Math.floor(v / CELL), block = (c) => Math.floor(c / BLOCK), key = (a, b) => (a + 4096) * 8192 + b + 4096;
  for (const e of roads.edges) {
    if (own.has(e.id) || e.pedestrian || e.tunnel || e.bridge) continue;
    const r = e.widthM / 2 + margin;
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (const [x, z] of e.points) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z; }
    for (let bx = block(cell(x0 - r)); bx <= block(cell(x1 + r)); bx++) for (let bz = block(cell(z0 - r)); bz <= block(cell(z1 + r)); bz++) {
      const list = blocks.get(key(bx, bz));
      if (list) list.push(e); else blocks.set(key(bx, bz), [e]);
    }
  }
  const piecesIn = (cx, cz) => {
    const pieces = [];
    for (const e of blocks.get(key(block(cx), block(cz))) ?? []) {
      const r = e.widthM / 2 + margin;
      for (let i = 1; i < e.points.length; i++) {
        const [ax, az] = e.points[i - 1], [bx, bz] = e.points[i];
        if (cx < cell(Math.min(ax, bx) - r) || cx > cell(Math.max(ax, bx) + r) || cz < cell(Math.min(az, bz) - r) || cz > cell(Math.max(az, bz) + r)) continue;
        pieces.push([ax, az, bx - ax, bz - az, r]);
      }
    }
    return pieces;
  };
  return (x, z) => {
    const cx = cell(x), cz = cell(z), k = key(cx, cz);
    let pieces = cells.get(k);
    if (!pieces) cells.set(k, pieces = piecesIn(cx, cz));
    for (const [ax, az, dx, dz, r] of pieces) {
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
      if (Math.hypot(x - ax - dx * t, z - az - dz * t) < r) return true;
    }
    return false;
  };
}

/**
 * Grade the world's lattice under the course carriageway (in place, like gradeHarborWorld).
 * Every sample is decided on the ungraded ground first, then written, so the border samples that
 * neighbouring tiles repeat get the same value. Options: from, to (route metres), keep (metres kept as
 * they are; the north course's Bay St crest by default), append (another course after the first: samples
 * graded before stay as they are), and for a course that keeps jumps (race/hills.mjs): crests (smoothed with their
 * own Gaussian), tables (cross streets kept level), kerb (samples this far past the edge take the road's grade)
 * and kerbSpan (the metres that wider kerb applies on), spare (otherStreets: past SPARE.edge those keep their ground), hold ((x, z) => true: this sample keeps its height). Returns { changed, maxRaise, maxDrop, undo }.
 */
export function gradeCourse(world, route, options = {}) {
  const from = options.from ?? GRADE.from, to = options.to ?? GRADE.to, kerbAll = options.kerb ?? GRADE.kerb;
  const ground = meshGroundReader(world); // (the heights are written after the last question)
  const profile = courseProfile(route, ground, options);
  // The corridor's box, to find the lattice samples worth asking about.
  let bx0 = Infinity, bz0 = Infinity, bx1 = -Infinity, bz1 = -Infinity;
  const reach = 20 + kerbAll - GRADE.kerb + GRADE.fill + GRADE.fade;
  for (let s = from; s <= Math.min(to, route.length); s += 5) {
    const p = route.at(s, 0);
    bx0 = Math.min(bx0, p.x - reach); bz0 = Math.min(bz0, p.z - reach); bx1 = Math.max(bx1, p.x + reach); bz1 = Math.max(bz1, p.z + reach);
  }
  const corridor = gradeCorridor(route, kerbAll);
  // Every sample is asked on the ground as it was: the heights are written after the last question. So the
  // border samples, which neighbouring tiles repeat, get the same answer twice.
  const writes = [], held = [];
  const step = g => { const level = levelSource(g); return level ? level.from.cellSizeM : g.cellSizeM; }, fields = new Map(world.tiles.flatMap(t => t.ground ? [[t.ground.x0 + ',' + t.ground.z0, t.ground]] : []));
  const beside = (g, dx, dz) => fields.get(g.x0 + dx * (g.nx - 1) * g.cellSizeM + ',' + (g.z0 + dz * (g.nz - 1) * g.cellSizeM));
  // On an edge whose other tile has fewer samples the ground runs straight between those: the finer tile follows them, or the edge would open.
  const onEdge = (g, c, ix, iz, nx, nz, x, z, asked) => {
    const dx = ix === 0 ? -1 : ix === nx - 1 ? 1 : 0, dz = iz === 0 ? -1 : iz === nz - 1 ? 1 : 0;
    if (!dx === !dz) return asked(x, z); // (inside the tile, or at a corner, which every tile has)
    const next = beside(g, dx, dz), wide = next ? step(next) : 0, along = dx ? z - g.z0 : x - g.x0, past = wide > c ? along % wide : 0;
    if (!past) return asked(x, z);
    const [a, b] = [along - past, along - past + wide].map(v => dx ? [x, g.z0 + v] : [g.x0 + v, z]), ha = asked(...a), hb = asked(...b);
    return ha === null && hb === null ? null : (ha ?? ground(...a)) * (1 - past / wide) + (hb ?? ground(...b)) * past / wide;
  };
  for (const tile of world.tiles) {
    const g = tile.ground;
    if (!g) continue;
    // Level streets are smooth from curb to curb already, and the shaped jumps are baked into them (road-level/). Where the course
    // leaves them, their tile is graded at the same samples as the next tile, and what lies between follows (`between` below).
    const level = levelSource(g), c = level ? level.from.cellSizeM : g.cellSizeM, per = c / g.cellSizeM;
    if (level && !Number.isInteger(per)) continue;
    const nx = level ? level.from.nx : g.nx, nz = level ? level.from.nz : g.nz;
    const gx1 = g.x0 + (nx - 1) * c, gz1 = g.z0 + (nz - 1) * c;
    if (bx1 < g.x0 || bx0 > gx1 || bz1 < g.z0 || bz0 > gz1) continue;
    const ix0 = Math.max(0, Math.floor((bx0 - g.x0) / c)), ix1 = Math.min(nx - 1, Math.ceil((bx1 - g.x0) / c));
    const iz0 = Math.max(0, Math.floor((bz0 - g.z0) / c)), iz1 = Math.min(nz - 1, Math.ceil((bz1 - g.z0) / c));
    const mask = corridor && gradeMask({ x0: g.x0, z0: g.z0, cellSizeM: c, nx, nz }, corridor), moves = level && new Map();
    // (the heights of a level tile are laid when they are first asked for: only for the tiles under the course)
    if (level && mask && !mask.includes(1)) continue;
    const share = level && levelShare(g);
    if (level && !share) continue;
    for (let iz = iz0; iz <= iz1; iz++) {
      const z = g.z0 + iz * c, kept = options.append ? graded.get(z) : null;
      for (let ix = ix0; ix <= ix1; ix++) {
        if (mask && !mask[iz * nx + ix]) continue;
        if (level && share[iz * per * g.nx + ix * per] > 250) continue;
        const x = g.x0 + ix * c;
        // (appending another course: a sample an earlier course graded keeps that grade, so a street two
        // courses share keeps the first course's profile, the north course's Bay St crest among them)
        const value = kept?.has(x) ? null : onEdge(g, c, ix, iz, nx, nz, x, z, asked);
        if (value === null) continue;
        if (level) moves.set(iz * nx + ix, value - ground(x, z)); else writes.push([g, iz * g.nx + ix, value]);
      }
    }
    if (moves?.size) between(g, share, per, nx, moves, writes);
  }
  function asked(x, z) {
    if (options.append && graded.get(z)?.has(x)) return null;
    const value = decide(x, z);
    if (value === null || !options.hold?.(x, z)) return value;
    held.push([x, z]);
    return null;
  }
  /** The height the grade gives the sample at (x, z), or null where it leaves the ground alone. */
  function decide(x, z) {
    const near = route.nearest(x, z);
    // (route.nearest projects a point past a corner onto the corner with a small offset and a large
    // distance: such a point is off the carriageway, on whatever street carries on past the corner)
    if (!(near.s >= from && near.s <= to && near.dist - Math.abs(near.d) < Math.max(1.5, 0.25 * near.dist)) || groundWater(world, x, z)) return null;
    const half = route.street(near.s).width / 2, edge = Math.abs(near.d) - half;
    // (a wider kerb only on the metres `kerbSpan` names, when given: race/hills.mjs)
    const kerb = !options.kerbSpan || (near.s >= options.kerbSpan[0] && near.s <= options.kerbSpan[1]) ? kerbAll : GRADE.kerb, wide = kerb - GRADE.kerb;
    if (!(edge <= kerb || edge < wide + GRADE.fill + GRADE.fade)) return null; // (before the ground is asked: that would lay the tile)
    const before = ground(x, z);
    let target = null;
    if (edge <= kerb) target = profile(near.s, Math.sign(near.d) * Math.min(Math.abs(near.d), half + GRADE.kerb));
    else if (edge < wide + GRADE.fill + GRADE.fade) {
      // Past the kerb: only filled up toward the road plane (at the kerb's height out from the
      // edge), never cut down, fading from `fill` to nothing one cell further out.
      const plane = profile(near.s, Math.sign(near.d) * (half + kerb));
      const weight = edge <= wide + GRADE.fill ? 1 : 1 - (edge - wide - GRADE.fill) / GRADE.fade;
      if (plane - before > GRADE.drop) target = before + weight * (plane - before);
    }
    if (edge > SPARE.edge && options.spare?.(x, z)) return null;
    return target !== null && Math.abs(target - before) <= (options.most ?? GRADE.most) ? target : null;
  }
  const undo = [];
  if (!options.append) graded.clear();
  // (a tile with level streets has the last word on the edge it shares with the next one: the drawn ground has its lattice)
  for (const own of [false, true]) for (const [g, k, value] of writes) {
    if (!!levelSource(g) !== own) continue;
    const x = g.x0 + (k % g.nx) * g.cellSizeM, z = g.z0 + Math.floor(k / g.nx) * g.cellSizeM;
    if (!graded.has(z)) graded.set(z, new Map());
    graded.get(z).set(x, value);
  }
  // (`hold`: samples that keep their height, and no later course grades them)
  for (const [x, z] of held) { if (!graded.has(z)) graded.set(z, new Map()); if (!graded.get(z).has(x)) graded.get(z).set(x, ground(x, z)); }
  let maxRaise = 0, maxDrop = 0;
  for (const [g, k, value] of writes) {
    const before = g.heights[k];
    if (before === value) continue;
    undo.push([g, k, before]);
    maxRaise = Math.max(maxRaise, value - before); maxDrop = Math.min(maxDrop, value - before);
    setHeight(g, k, value);
  }
  return { changed: undo.length, maxRaise, maxDrop, undo };
}

/** The finer samples of a tile with level streets, moved as the triangles between the graded ones (`moves`, by sample of the tile as surveyed). */
function between(g, share, per, nx, moves, writes) {
  const at = (i, k) => moves.get(k * nx + i) ?? 0, cells = new Set();
  for (const j of moves.keys()) for (const a of [-1, 0]) for (const b of [-1, 0]) {
    const i = j % nx + a, k = Math.floor(j / nx) + b;
    if (i >= 0 && k >= 0 && i < nx - 1 && k < nx - 1) cells.add(k * nx + i);
  }
  const done = new Set();
  for (const cell of cells) {
    const i = cell % nx, k = Math.floor(cell / nx), h = [at(i, k), at(i + 1, k), at(i, k + 1), at(i + 1, k + 1)];
    for (let q = 0; q <= per; q++) for (let p = 0; p <= per; p++) {
      const j = (k * per + q) * g.nx + i * per + p, x = p / per, z = q / per;
      if (done.has(j)) continue;
      done.add(j);
      const move = (x + z <= 1 ? h[0] + (h[1] - h[0]) * x + (h[2] - h[0]) * z : h[3] + (h[2] - h[3]) * (1 - x) + (h[1] - h[3]) * (1 - z)) * (1 - share[j] / 255);
      if (move) writes.push([g, j, g.heights[j] + move]);
    }
  }
}

// The graded lattice samples of the last gradeCourse, by z, then x: the drawn ground takes the same
// values (city.js authoredHeight), so a sample moved further than the drawn-ground conform follows
// (city/terrain.js CONFORM_FULL_M) is still drawn where the car drives.
const graded = new Map();
/** All of them, for the file that the build writes, and as that file has them (grade-pack.mjs): z -> x -> height. */
export const gradedPlaces = () => graded;
export function setGraded(rows) { graded.clear(); for (const [z, row] of rows) graded.set(z, row); }
/** The course grade at a lattice sample (x, z) of the drawn ground, or `height` where it grades nothing. */
export function courseGradeAt(x, z, height) {
  return graded.get(z)?.get(x) ?? height;
}

/** Put back the lattice samples gradeCourse changed (before/after comparisons). */
export function ungradeCourse(result) {
  graded.clear();
  for (let i = result.undo.length - 1; i >= 0; i--) { const [g, k, before] = result.undo[i]; setHeight(g, k, before); }
  return result.undo.length;
}
