// The Ferry Building forecourt: a graded apron behind the east kerb of The Embarcadero.
//
// The fault. The route curb strip (curbs.mjs) stands CURB_BASE_LIFT + CURB_HEIGHT (0.385 m) above
// the drawn ground. In front of the Ferry Building the plaza behind the strip is that drawn ground,
// so the back of every strip on route edge c12553201 is a 0.36 to 0.40 m drop (measured on all 75
// strips from the south plaza to the north plaza). A walker who steps off it toward the arcades
// walks off a ledge and is airborne (reported at stations 235.5 to 238, game point -25.45, -1.92).
//
// The fix. Behind each of those strips the plaza is graded up to the stone: a paved apron
// FORECOURT.run metres wide that starts at the strip's top on its back edge and meets the drawn
// ground (plus FORECOURT.lift) at its far edge, 0.375 m over 4 m (9.4 %), split every 0.25 m across so
// it follows the ground. At each end of the forecourt a short taper runs the apron down to the
// ground along the kerb, so the apron itself has no ledge. The apron ends 4 m from the kerb,
// more than 7 m short of every arcade face.
//
// One set of triangles drives the paving, the player's shoes, the market crowd and tyre contact.
import { CURB_BASE_LIFT, CURB_BEVEL, CURB_HEIGHT } from '../curbs.mjs';
import { ferryTransform } from '../south-waterfront/plan.mjs';

// Keep the scan and joint layout continuous from the sidewalk onto the apron (harbor-grade/concrete.js).
export const FERRY_PAVING = -5;

/** One endpoint in curbGeometry's six-vertex layout. Only the two bottom vertices move.
 * A curb's sides stop a little above the asphalt, and the ground lies lower still: from a car a strip of
 * lawn or lot showed under every curb. So the vertical faces go down to the ground.
 * Unfold their UVs down the face too: sampling a single row turns the grain into stripes. */
export function footCurb(positions, slab, start) {
  const drop = CURB_BASE_LIFT + 0.01;
  for (const i of [start, start + 5]) {
    positions[i * 3 + 1] -= drop;
    slab[i * 2 + 1] += (i === start ? -1 : 1) * (CURB_HEIGHT + drop);
  }
}
/** How far behind a strip its paving runs down to the ground where no wall stands near, meters. */
export const BANK_M = 0.9;
/** The back of a strip as paving that slopes to the ground. A vertical back read as a second curb on a median
 * or a plaza, one behind the other. The slope passes below the asphalt before it can reach a street.
 * `back` (sidewalk-back.mjs): its run and the height of its far edge. */
export function bankCurb(positions, slab, part, start, back) {
  const from = (start + 2) * 3, to = (start + 3) * 3, low = (start + 5) * 3;
  const dx = positions[to] - positions[from], dz = positions[to + 2] - positions[from + 2], m = Math.hypot(dx, dz) || 1;
  positions[low] += dx / m * back.m; positions[low + 2] += dz / m * back.m;
  positions[low + 1] = back.y;
  slab[(start + 5) * 2 + 1] = slab[(start + 4) * 2 + 1] + Math.hypot(back.m, positions[to + 1] - back.y);
  part[start + 4] = part[start + 5] = part[start + 3];
}
/** The forecourt's strips also take the plaza's paving. */
export function finishFerryCurb(positions, slab, part, start) {
  footCurb(positions, slab, start);
  part[start + 2] = part[start + 3] = FERRY_PAVING;
}

export const FORECOURT = Object.freeze({
  /** The route edge whose east (plaza-side) strips front the building. */
  edge: 'c12553201',
  /** Apron width behind the strip (metres), and rows across it (every 0.25 m, so it follows the ground). */
  run: 4.0, rows: 16,
  /** The far edge sits this far above the drawn ground (no z-fight with the plaza). */
  lift: 0.01,
  /** End taper along the kerb, metres (0.375 m over 1.5 m: no step over 2.5 cm in 10 cm). */
  taper: 1.5,
  /** Columns along the kerb, metres apart (so the far edge follows the ground there too). */
  step: 1.25,
  /**
   * Ferry Building frame (south-waterfront/plan.mjs ferryTransform): x along the street face, north
   * positive; depth out from the face, negative in front of it. The building spans x = ±93.6. The
   * forecourt keeps 8 m of plaza past each end; the strips' back edges lie 17 to 22 m out.
   */
  span: Object.freeze([-102, 102]), depth: Object.freeze([-34, -6]),
  /** Ferry face plane (ferry-arcade-foot.mjs facadeZ). */
  face: 2.10,
});

/** A point in the Ferry Building frame: [x along the face, depth from the face]. */
export function ferryLocal(x, z, ferry = ferryTransform()) {
  const c = Math.cos(ferry.rotationY), s = Math.sin(ferry.rotationY);
  return [(x - ferry.x) * c - (z - ferry.z) * s, (x - ferry.x) * s + (z - ferry.z) * c - FORECOURT.face];
}

/**
 * The route strips that front the forecourt, in kerb order: strips of FORECOURT.edge whose outward
 * normal points at the building and whose back edge lies in the forecourt box. ground(x, z) is the
 * drawn ground; a strip whose top is not at least 3 cm above the ground behind it is left out.
 */
export function forecourtStrips(segments, ground, ferry = ferryTransform()) {
  const out = [];
  for (const seg of segments) {
    if (seg.edge !== FORECOURT.edge) continue;
    const { a, b, width } = seg;
    const mx = (a.x + b.x) / 2 + a.nx * width, mz = (a.z + b.z) / 2 + a.nz * width;
    const [lx, depth] = ferryLocal(mx, mz, ferry);
    const [, inward] = ferryLocal(mx + a.nx, mz + a.nz, ferry);
    if (inward <= depth || lx < FORECOURT.span[0] || lx > FORECOURT.span[1] || depth < FORECOURT.depth[0] || depth > FORECOURT.depth[1]) continue;
    const top = (a.outerY + b.outerY) / 2 + CURB_HEIGHT;
    if (top - ground(mx + a.nx * 0.3, mz + a.nz * 0.3) < 0.03) continue;
    out.push(seg);
  }
  return out.sort((p, q) => (p.a.s ?? 0) - (q.a.s ?? 0));
}

/**
 * The apron behind the given strips, with an end taper at each end of every continuous run.
 * Returns grid patches: { rows: [[{x, z, y, along, across}, ...], ...] } — each patch is a list of
 * columns along the kerb, each column a list of points from the strip's back edge outward.
 */
export function forecourtApron(strips, ground) {
  const { run, rows, lift, taper } = FORECOURT;
  // A column of points from the strip's back edge outward. (bx, bz): the point on the back edge.
  const column = (bx, bz, top, nx, nz, s, width) => {
    const l = Math.hypot(nx, nz) || 1;
    nx /= l; nz /= l;
    // A first row 3 cm under the strip's back edge, 4 mm below its top: the walking surface overlaps
    // the stone, so no seam is left between the two.
    const out = [{ x: bx - nx * 0.03, z: bz - nz * 0.03, y: top - 0.004, along: s, across: width - 0.03 }];
    for (let i = 0; i <= rows; i++) {
      const t = i / rows, x = bx + nx * run * t, z = bz + nz * run * t;
      const floor = ground(x, z) + lift;
      out.push({ x, z, y: Math.max(floor, top * (1 - t) + floor * t), along: s, across: width + run * t });
    }
    return out;
  };
  // Columns every FORECOURT.step along a strip (f from 0 to 1): the back edge is the straight line
  // between the strip's two back corners, its top linear between them, as the stone is drawn.
  const at = (seg, f) => {
    const { a, b, width } = seg, sa = a.s ?? 0, sb = b.s ?? sa + seg.len;
    const ax = a.x + a.nx * width, az = a.z + a.nz * width, bx = b.x + b.nx * width, bz = b.z + b.nz * width;
    return column(ax + (bx - ax) * f, az + (bz - az) * f, a.outerY + (b.outerY - a.outerY) * f + CURB_HEIGHT,
      a.nx + (b.nx - a.nx) * f, a.nz + (b.nz - a.nz) * f, sa + (sb - sa) * f, width);
  };
  const patches = [];
  let current = null, last = null;
  const close = () => {
    if (!current) return;
    // Tapers: past each end of the run, the apron goes down to the ground along the kerb.
    for (const [col, sign, u] of [[current.cols[0], -1, current.u0], [current.cols.at(-1), 1, current.u1]]) {
      const ux = sign * u[0], uz = sign * u[1];
      const far = col.map((p) => ({ x: p.x + ux * taper, z: p.z + uz * taper, along: p.along + sign * taper, across: p.across }));
      for (const p of far) p.y = ground(p.x, p.z) + lift;
      patches.push({ cols: sign < 0 ? [far, col] : [col, far], taper: true });
    }
    patches.push({ cols: current.cols, taper: false });
    current = null;
  };
  for (const seg of strips) {
    const { a, b } = seg;
    const joined = last && Math.hypot(last.b.x - a.x, last.b.z - a.z) < 1e-6;
    if (!joined) close();
    const len = Math.hypot(b.x - a.x, b.z - a.z), pieces = Math.max(1, Math.ceil(len / FORECOURT.step));
    if (!current) current = { cols: [at(seg, 0)], u0: [(b.x - a.x) / len, (b.z - a.z) / len] };
    for (let k = 1; k <= pieces; k++) current.cols.push(at(seg, k / pieces));
    current.u1 = [(b.x - a.x) / len, (b.z - a.z) / len];
    last = seg;
  }
  close();
  return patches;
}

/**
 * Vertex arrays for the apron patches: position, slab (metres along the kerb, across from it: the
 * curb view's concrete pattern carries on from the strip) and part (the same finish as the front sidewalk). Upload with
 * BufferGeometry position/slab/part/index, then computeVertexNormals.
 */
export function forecourtGeometry(patches) {
  const positions = [], slab = [], part = [], indices = [];
  for (const { cols } of patches) {
    const n = cols[0].length, start = positions.length / 3;
    for (const col of cols) for (const p of col) { positions.push(p.x, p.y, p.z); slab.push(p.along, p.across); part.push(FERRY_PAVING); }
    for (let c = 0; c + 1 < cols.length; c++) for (let r = 0; r + 1 < n; r++) {
      const i = start + c * n + r, j = i + n;
      // Wound so each face points up (+y) whichever way the kerb runs.
      const ax = cols[c][r].x, az = cols[c][r].z, bx = cols[c + 1][r].x, bz = cols[c + 1][r].z, cx = cols[c][r + 1].x, cz = cols[c][r + 1].z;
      const up = (bx - ax) * (cz - az) - (bz - az) * (cx - ax) < 0;
      if (up) indices.push(i, j, i + 1, i + 1, j, j + 1);
      else indices.push(i, i + 1, j, i + 1, j + 1, j);
    }
  }
  return { positions: new Float32Array(positions), slab: new Float32Array(slab), part: new Float32Array(part), indices: positions.length / 3 > 65535 ? new Uint32Array(indices) : new Uint16Array(indices) };
}

/** Height of the apron at (x, z), or null off it: the same triangles the walker stands on. */
export function apronHeight(geometry, cell = 4) {
  const { positions: p, indices } = geometry, grid = new Map();
  for (let k = 0; k < indices.length; k += 3) {
    const [i, j, l] = [indices[k] * 3, indices[k + 1] * 3, indices[k + 2] * 3];
    const tri = [p[i], p[i + 1], p[i + 2], p[j], p[j + 1], p[j + 2], p[l], p[l + 1], p[l + 2]];
    for (let cx = Math.floor(Math.min(p[i], p[j], p[l]) / cell); cx <= Math.floor(Math.max(p[i], p[j], p[l]) / cell); cx++)
      for (let cz = Math.floor(Math.min(p[i + 2], p[j + 2], p[l + 2]) / cell); cz <= Math.floor(Math.max(p[i + 2], p[j + 2], p[l + 2]) / cell); cz++) {
        const key = cx + ',' + cz, bin = grid.get(key);
        if (bin) bin.push(tri); else grid.set(key, [tri]);
      }
  }
  return (x, z) => {
    let best = null;
    for (const [ax, ay, az, bx, by, bz, cx, cy, cz] of grid.get(Math.floor(x / cell) + ',' + Math.floor(z / cell)) ?? []) {
      if (x < Math.min(ax, bx, cx) - 1e-6 || x > Math.max(ax, bx, cx) + 1e-6 || z < Math.min(az, bz, cz) - 1e-6 || z > Math.max(az, bz, cz) + 1e-6) continue;
      const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
      if (Math.abs(d) < 1e-12) continue;
      const u = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / d, v = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / d, w = 1 - u - v;
      if (u < -1e-6 || v < -1e-6 || w < -1e-6) continue;
      const y = u * ay + v * by + w * cy;
      if (best === null || y > best) best = y;
    }
    return best;
  };
}

/** Prepare once before the first suspension and market poses, then draw this same geometry. */
export function createForecourt(curbs, ground, curbTop) {
  const ferry = ferryTransform();
  const strips = forecourtStrips(curbs.segments, ground, ferry);
  const patches = forecourtApron(strips, ground);
  const geometry = forecourtGeometry(patches);
  if (!strips.length) return { strips, geometry, height: () => null, tireHeight: () => null };

  // A tight grid keeps the many wheel-disc probes on a small set of triangles.
  const sample = apronHeight(geometry, 1);
  const nx = Math.sin(ferry.rotationY), nz = Math.cos(ferry.rotationY);
  const nearby = (x, z) => Math.abs(x - ferry.x) < 120 && Math.abs(z - ferry.z) < 120;
  const height = (x, z) => nearby(x, z) ? sample(x, z) : null;

  // The cab wheels at rest touch the road plane at terrain + .205 (vehicle.js). The
  // apron runs from above that plane to below it. Keep the signed offset through the
  // flat plaza too, fading back to ordinary contact outside the ends and at the facade.
  const roadLift = .205;
  const columns = patches.filter(p => !p.taper).flatMap(p => p.cols);
  const local = p => ferryLocal(p.x, p.z, ferry);
  const first = local(columns[0][1])[0], last = local(columns.at(-1)[1])[0];
  const nearDepth = Math.min(...strips.map(s => Math.min(local(s.a)[1], local(s.b)[1])));
  const farDepth = Math.min(...columns.map(c => local(c.at(-1))[1]));
  function tireHeight(x, z) {
    if (!nearby(x, z)) return null;
    const depth = (x - ferry.x) * nx + (z - ferry.z) * nz - FORECOURT.face;
    if (depth < nearDepth || depth >= FORECOURT.taper) return null;
    const along = (x - ferry.x) * nz - (z - ferry.z) * nx;
    const weight = Math.min(1, 1 + Math.min(along - first, last - along, -depth) / FORECOURT.taper);
    if (weight <= 0) return null;
    // Keep the curb's road-facing bevel. Its back now joins the apron flush.
    const stone = curbTop(x, z);
    if (stone != null && curbTop(x - nx * CURB_BEVEL, z - nz * CURB_BEVEL) == null) return null;
    const y = stone ?? sample(x, z);
    if (y == null && depth < farDepth) return null;
    const offset = (y == null ? 0 : y - ground(x, z)) - roadLift;
    return weight === 1 ? offset : weight * offset + (1 - weight) * curbs.contact(x, z);
  }
  return { strips, geometry, height, tireHeight };
}
