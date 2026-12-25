// Pure layout for the street repairs: stripes {a, b, width, color, kind, lift}, convex polygons
// {points, color, kind, lift}, posts [{x, z}] and hedge stations [{x, z, turn}]. No three.js here.
import { NB_EMBARCADERO, BIKE_LANE, SB_BIKE_LANE, DON_CHEE_POCKET, PIER35_CROSSWALK, RAILS, PIER5_HEDGE, JEFFERSON_SETTS, ROAD_WEAR, CASTRO_RAINBOW } from './sites.mjs';

/** An edge polyline as a frame: at(s, lateral) with lateral positive to the right of travel. */
export function edgeFrame(points) {
  const cum = [0];
  for (let i = 1; i < points.length; i++) cum.push(cum[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
  const len = cum[cum.length - 1];
  const locate = (s) => {
    const t = Math.max(0, Math.min(len, s));
    let i = 1;
    while (i < points.length - 1 && cum[i] < t) i++;
    const [ax, az] = points[i - 1], [bx, bz] = points[i], l = cum[i] - cum[i - 1] || 1, f = (t - cum[i - 1]) / l;
    return { x: ax + (bx - ax) * f, z: az + (bz - az) * f, dx: (bx - ax) / l, dz: (bz - az) / l };
  };
  return {
    len,
    dir: (s) => { const p = locate(s); return [p.dx, p.dz]; },
    at: (s, lateral = 0) => { const p = locate(s); return [p.x - p.dz * lateral, p.z + p.dx * lateral]; },
    /** Station and lateral of the point nearest (x, z). */
    project(x, z) {
      let best = null;
      for (let i = 1; i < points.length; i++) {
        const [ax, az] = points[i - 1], [bx, bz] = points[i], dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
        const t = l2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)) : 0, l = Math.sqrt(l2) || 1;
        const px = ax + dx * t, pz = az + dz * t, d = Math.hypot(x - px, z - pz);
        if (!best || d < best.d) best = { d, s: cum[i - 1] + t * l, lateral: ((x - ax) * -dz + (z - az) * dx) / l };
      }
      return best;
    },
  };
}
const edgeOf = (roads, id) => roads.edges.find((e) => e.id === id);

/** A glyph point (gx across, gy along travel) placed at origin with forward f = [fx, fz] and scale. */
function placer(origin, f, sx, sy) {
  const r = [-f[1], f[0]];
  return ([gx, gy]) => [origin[0] + r[0] * gx * sx + f[0] * gy * sy, origin[1] + r[1] * gx * sx + f[1] * gy * sy];
}
/**
 * The SFMTA bike lane symbol (rider on a bicycle, read upright by an approaching rider) and its arrow.
 * origin: the symbol's base at the lane centre; f: unit travel direction.
 */
export function bikeStencil(origin, f, lift) {
  const P = placer(origin, f, 0.6, 1.15), out = [], line = 0.13;
  const seg = (a, b) => out.push({ a: P(a), b: P(b), width: line, color: 'white', kind: 'stencil', lift });
  for (const cx of [-0.62, 0.62]) {
    const n = 12;
    for (let i = 0; i < n; i++) {
      const t0 = (i / n) * Math.PI * 2, t1 = ((i + 1) / n) * Math.PI * 2;
      seg([cx + Math.cos(t0) * 0.34, 0.36 + Math.sin(t0) * 0.34], [cx + Math.cos(t1) * 0.34, 0.36 + Math.sin(t1) * 0.34]);
    }
  }
  seg([-0.62, 0.36], [-0.05, 0.36]); seg([-0.05, 0.36], [0.3, 0.78]); seg([0.3, 0.78], [-0.3, 0.78]); seg([-0.3, 0.78], [-0.62, 0.36]);
  seg([0.62, 0.36], [0.42, 0.92]); seg([0.3, 0.92], [0.55, 0.92]); seg([-0.05, 0.36], [-0.3, 0.9]);
  // Rider: leg, torso, arm, head.
  seg([-0.05, 0.36], [-0.22, 0.9]); seg([-0.22, 0.9], [0.18, 1.22]); seg([0.18, 1.18], [0.45, 0.92]);
  const head = [];
  for (let i = 0; i < 8; i++) head.push(P([0.32 + Math.cos((i / 8) * Math.PI * 2) * 0.13, 1.42 + Math.sin((i / 8) * Math.PI * 2) * 0.13]));
  const polys = [{ points: head, color: 'white', kind: 'stencil', lift }];
  // The direction arrow 1.9 m ahead of the symbol.
  polys.push(...laneArrow([origin[0] + f[0] * 2.3, origin[1] + f[1] * 2.3], f, 'through', lift, 0.55));
  return { stripes: out, polys };
}
/** A lane arrow ('through' or 'right'), base at origin, as convex polygons. scale 1 = 3.0 m long. */
export function laneArrow(origin, f, kind, lift, scale = 1) {
  const P = placer(origin, f, scale, scale), quad = (pts) => ({ points: pts.map(P), color: 'white', kind: 'arrow', lift });
  if (kind === 'through') return [quad([[-0.11, 0], [0.11, 0], [0.11, 1.9], [-0.11, 1.9]]), quad([[-0.42, 1.9], [0.42, 1.9], [0, 3.0]])];
  // Right turn: shaft up, then a bend to the right and a head pointing right.
  const out = [quad([[-0.11, 0], [0.11, 0], [0.11, 1.5], [-0.11, 1.5]])];
  const arc = 8, R = 0.55, c = [0.44, 1.5];
  for (let i = 0; i < arc; i++) {
    const t0 = Math.PI - (i / arc) * (Math.PI / 2), t1 = Math.PI - ((i + 1) / arc) * (Math.PI / 2);
    const p = (t, r) => [c[0] + Math.cos(t) * r, c[1] + Math.sin(t) * r];
    out.push(quad([p(t0, R - 0.11), p(t0, R + 0.11), p(t1, R + 0.11), p(t1, R - 0.11)]));
  }
  out.push(quad([[0.44, 2.05 - 0.11], [0.75, 2.05 - 0.11], [0.75, 2.05 + 0.11], [0.44, 2.05 + 0.11]]));
  out.push(quad([[0.75, 1.68], [1.22, 2.05], [0.75, 2.42]]));
  return out;
}

/**
 * Rows 1, 3 and 5 (and the bike lane in the Pier 35 photograph): the green curbside bike lane along the
 * northbound Embarcadero, Mission Street to North Point. segments: the route curbs (makeCurbs). Paint follows
 * the right-hand (waterfront) kerb strips only, so it stops at every crosswalk and junction mouth.
 */
export function northboundBikeLane(segments, { skip = () => false } = {}) {
  const L = BIKE_LANE, nb = new Set(NB_EMBARCADERO), stripes = [], polys = [], posts = [];
  const strips = segments.filter((g) => nb.has(g.edge) && g.a.nx * -g.dz + g.a.nz * g.dx > 0 && Math.min(g.a.x, g.b.x) > L.northLimitX);
  const order = new Map(NB_EMBARCADERO.map((id, i) => [id, i]));
  strips.sort((p, q) => order.get(p.edge) - order.get(q.edge) || p.a.s - q.a.s);
  // Blocks: consecutive strips with no gap.
  const blocks = [];
  for (const g of strips) {
    const last = blocks.at(-1)?.at(-1);
    if (last && last.edge === g.edge && Math.hypot(g.a.x - last.b.x, g.a.z - last.b.z) < 0.5) blocks.at(-1).push(g);
    else blocks.push([g]);
  }
  const off = (p, d) => [p.x - p.nx * d, p.z - p.nz * d];
  // Across the kerb: gutter, white edge line, green, white line, hatched buffer, white line.
  const edgeC = L.gutter + L.edge / 2, greenC = L.gutter + L.edge + L.green / 2, lineC = L.gutter + L.edge + L.green + L.line / 2;
  const buf0 = L.gutter + L.edge + L.green + L.line, bufC = buf0 + L.buffer / 2, outerC = buf0 + L.buffer + L.outer / 2;
  for (const block of blocks) {
    let run = 0;
    const length = block.reduce((t, g) => t + Math.hypot(g.dx, g.dz), 0);
    const marks = [], hatch = [];
    if (length >= L.minBlock) for (let s = L.firstStencil; s < length - 6; s += L.every) marks.push(s);
    for (let s = 1.5; s < length - 1; s += L.hatchEvery) hatch.push(s);
    const postAt = [];
    if (length >= L.minBlock) for (let s = L.posts[0]; s < length - 2; s += L.postEvery) postAt.push(s);
    for (const g of block) {
      const len = Math.hypot(g.dx, g.dz), mid = [(g.a.x + g.b.x) / 2, (g.a.z + g.b.z) / 2];
      if (!skip(mid[0], mid[1])) {
        stripes.push({ a: off(g.a, greenC), b: off(g.b, greenC), width: L.green, color: 'green', kind: 'bike', lift: L.liftGreen });
        stripes.push({ a: off(g.a, edgeC), b: off(g.b, edgeC), width: L.edge, color: 'white', kind: 'bike-edge', lift: L.liftWhite });
        stripes.push({ a: off(g.a, lineC), b: off(g.b, lineC), width: L.line, color: 'white', kind: 'bike-line', lift: L.liftWhite });
        stripes.push({ a: off(g.a, outerC), b: off(g.b, outerC), width: L.outer, color: 'white', kind: 'buffer-line', lift: L.liftWhite });
      }
      const f = [g.dx / len, g.dz / len];
      const at = (s, d) => { const t = (s - run) / len; return off({ x: g.a.x + g.dx * t, z: g.a.z + g.dz * t, nx: g.a.nx, nz: g.a.nz }, d); };
      for (const s of marks) if (s >= run && s < run + len) {
        const p = at(s, greenC);
        if (skip(p[0], p[1])) continue;
        const st = bikeStencil(p, f, L.liftGlyph);
        stripes.push(...st.stripes); polys.push(...st.polys);
      }
      // Diagonal bars across the buffer, leaning with travel.
      for (const s of hatch) if (s >= run && s < run + len && s + L.buffer < run + len) {
        const a = at(s, buf0 + 0.04), b = at(s + L.buffer * 0.9, buf0 + L.buffer - 0.04);
        if (!skip(a[0], a[1])) stripes.push({ a, b, width: L.hatchWidth, color: 'white', kind: 'hatch', lift: L.liftWhite });
      }
      for (const s of postAt) if (s >= run && s < run + len) {
        const [x, z] = at(s, bufC);
        if (!skip(x, z)) posts.push({ x, z });
      }
      run += len;
    }
  }
  return { stripes, polys, posts, blocks: blocks.length, strips: strips.length };
}

/** The same lane on the southbound side by the plaza: no curb strips there, so it follows the road's own line. */
export function plazaBikeLane(roads, o = SB_BIKE_LANE, L = BIKE_LANE) {
  const e = edgeOf(roads, o.edge), stripes = [], polys = [], posts = [];
  if (!e) return { stripes, polys, posts };
  const F = edgeFrame(e.points), half = e.widthM / 2, end = Math.min(o.merge, F.len), cross = F.project(...o.crossing.at).s;
  const lane = L.gutter + L.edge, buf0 = lane + L.green + L.line;
  const bands = [
    [lane + L.green / 2, L.green, 'green', 'bike', L.liftGreen], [L.gutter + L.edge / 2, L.edge, 'white', 'bike-edge', L.liftWhite],
    [lane + L.green + L.line / 2, L.line, 'white', 'bike-line', L.liftWhite], [buf0 + L.buffer + L.outer / 2, L.outer, 'white', 'buffer-line', L.liftWhite],
  ];
  for (const [from, to] of [[o.from, cross - o.crossing.clear], [cross + o.crossing.clear, end]]) {
    for (let s = from; s < to - 1e-6; s += o.step) {
      const s1 = Math.min(to, s + o.step);
      for (const [d, width, color, kind, lift] of bands) stripes.push({ a: F.at(s, half - d), b: F.at(s1, half - d), width, color, kind, lift });
    }
    for (let s = from + 1.5; s + L.buffer < to; s += L.hatchEvery) {
      stripes.push({ a: F.at(s, half - buf0 - 0.04), b: F.at(s + L.buffer * 0.9, half - buf0 - L.buffer + 0.04), width: L.hatchWidth, color: 'white', kind: 'hatch', lift: L.liftWhite });
    }
    for (let s = from + L.firstStencil; s < to - 6; s += L.every) {
      const st = bikeStencil(F.at(s, half - lane - L.green / 2), F.dir(s), L.liftGlyph);
      stripes.push(...st.stripes); polys.push(...st.polys);
    }
    for (let s = from + L.posts[0]; s < to - 2; s += L.postEvery) { const [x, z] = F.at(s, half - buf0 - L.buffer / 2); posts.push({ x, z }); }
  }
  return { stripes, polys, posts };
}

/** Row 6: the southbound green bike pocket and lane arrows on the approach to Mission Street. */
export function donCheePocket(roads, o = DON_CHEE_POCKET) {
  const e = edgeOf(roads, o.edge);
  if (!e) return { stripes: [], polys: [] };
  const F = edgeFrame(e.points), stripes = [], polys = [], step = 2;
  const [g0, g1] = o.green, gc = (g0 + g1) / 2;
  for (let s = o.from; s < o.to - 1e-6; s += step) {
    const s1 = Math.min(o.to, s + step);
    stripes.push({ a: F.at(s, gc), b: F.at(s1, gc), width: g1 - g0, color: 'green', kind: 'bike', lift: BIKE_LANE.liftGreen });
    for (const l of [g0 - o.line / 2, g1 + o.line / 2]) stripes.push({ a: F.at(s, l), b: F.at(s1, l), width: o.line, color: 'white', kind: 'bike-line', lift: BIKE_LANE.liftWhite });
  }
  for (const a of o.arrows) polys.push(...laneArrow(F.at(a.s, a.lateral), F.dir(a.s), a.kind, BIKE_LANE.liftGlyph));
  const st = bikeStencil(F.at(o.stencil.s, o.stencil.lateral), F.dir(o.stencil.s), BIKE_LANE.liftGlyph);
  return { stripes: stripes.concat(st.stripes), polys: polys.concat(st.polys) };
}

/** Row 7: continental crosswalk bars across the northbound carriageway at the Pier 35 entry. */
export function pier35Crosswalk(roads, o = PIER35_CROSSWALK) {
  const e = edgeOf(roads, o.edge);
  if (!e) return { stripes: [], band: () => false };
  const F = edgeFrame(e.points), { s } = F.project(...o.at), half = e.widthM / 2, stripes = [];
  const n = Math.floor((e.widthM - 0.3) / o.pitch);
  const first = -((n - 1) * o.pitch) / 2;
  for (let i = 0; i < n; i++) {
    const l = first + i * o.pitch;
    if (Math.abs(l) + o.bar / 2 > half) continue;
    stripes.push({ a: F.at(s - o.length / 2, l), b: F.at(s + o.length / 2, l), width: o.bar, color: 'white', kind: 'crosswalk', lift: BIKE_LANE.liftGlyph });
  }
  // The band the bike lane leaves clear (bars plus 0.3 m).
  const band = (x, z) => { const p = F.project(x, z); return p.d < half + 3 && Math.abs(p.s - s) < o.length / 2 + 0.3; };
  return { stripes, band, station: s };
}

/** Rows 14 and 17: flush rails (steel heads with a dark flangeway inside each) along a road edge. */
export function flushRails(roads, o = RAILS) {
  const stripes = [], rnd = seeded(53);
  for (const run of o.runs) {
    const e = edgeOf(roads, run.edge);
    if (!e) continue;
    const F = edgeFrame(e.points), to = Math.min(run.to, F.len - 2);
    for (let s = run.from; s < to - 1e-6; s += 3) {
      const s1 = Math.min(to, s + 3);
      for (const side of [-1, 1]) {
        const head = run.lateral + (side * o.gauge) / 2, groove = head - side * (o.head / 2 + o.groove / 2);
        // Outer seam: a patched asphalt joint along the outside of the concrete strip, on about 60% of the
        // 3 m panels, with a seeded width (0.10 to 0.22 m), so it never reads as one ruler-straight line.
        const seamOn = rnd() < 0.6, seamW = 0.1 + rnd() * (o.seam - 0.1);
        const seam = head + side * (o.strip / 2 + seamW / 2 - 0.02);
        if (seamOn) stripes.push({ a: F.at(s, seam), b: F.at(s1, seam), width: seamW, color: 'patch', kind: 'rail-seam', lift: o.lift - 0.003, run: run.id });
        // Each 3 m concrete panel ends 0.02 m short, so the panel joints show.
        stripes.push({ a: F.at(s, head), b: F.at(Math.max(s + 0.5, s1 - 0.02), head), width: o.strip, color: 'concrete', kind: 'rail-strip', lift: o.lift - 0.0015, run: run.id });
        stripes.push({ a: F.at(s, groove), b: F.at(s1, groove), width: o.groove, color: 'groove', kind: 'rail-groove', lift: o.lift, run: run.id });
        stripes.push({ a: F.at(s, head), b: F.at(s1, head), width: o.head, color: 'rust', kind: 'rail', lift: o.lift + 0.0015, run: run.id });
      }
    }
  }
  return stripes;
}

/** Row 4: hedge stations behind the landward sidewalk opposite Pier 5, clear of junction mouths. */
export function pier5Hedge(roads, o = PIER5_HEDGE) {
  const e = edgeOf(roads, o.edge);
  if (!e) return [];
  const F = edgeFrame(e.points), lateral = e.widthM / 2 + o.setback, out = [];
  const others = roads.edges.filter((r) => r.id !== e.id && !/^c1255/.test(r.id) && r.points.some(([x, z]) => Math.abs(x + 250) < 260 && Math.abs(z + 270) < 260));
  const nearStreet = (x, z) => others.some((r) => edgeFrame(r.points).project(x, z).d < o.junctionClear + r.widthM / 2);
  for (let s = o.from; s <= o.to; s += o.spacing) {
    const [x, z] = F.at(s, lateral), [dx, dz] = F.dir(s);
    if (nearStreet(x, z)) continue;
    out.push({ x, z, turn: Math.atan2(-dz, dx) });
  }
  return out;
}

/**
 * Row 9: Jefferson Street sett strips and pale bands. Returns { quads: [{corners: [[x, z] x4], uv: [[u, v] x4]}],
 * stripes } where quads carry the sett texture (u, v in metres along and across the kerb).
 */
export function jeffersonPaving(roads, o = JEFFERSON_SETTS) {
  const quads = [], stripes = [];
  for (const id of o.edges) {
    const e = edgeOf(roads, id);
    if (!e) continue;
    const F = edgeFrame(e.points), half = e.widthM / 2, from = o.endClear, to = F.len - o.endClear;
    for (let s = from; s < to - 1e-6; s += 4) {
      const s1 = Math.min(to, s + 4);
      for (const side of [-1, 1]) {
        const l0 = side * (half - o.gutter), l1 = side * (half - o.setts);
        quads.push({ corners: [F.at(s, l0), F.at(s1, l0), F.at(s1, l1), F.at(s, l1)],
          uv: [[s, o.gutter], [s1, o.gutter], [s1, o.setts], [s, o.setts]] });
        const g = side * (half - o.gutter / 2), b = side * (half - (o.setts + o.band) / 2);
        stripes.push({ a: F.at(s, g), b: F.at(s1, g), width: o.gutter, color: 'pale', kind: 'gutter', lift: o.liftBand });
        stripes.push({ a: F.at(s, b), b: F.at(s1, b), width: o.band - o.setts, color: 'pale', kind: 'band', lift: o.liftBand });
      }
    }
  }
  return { quads, stripes };
}

/** A seeded random stream (0..1), the same every run. */
export function seeded(seed) {
  let v = (seed >>> 0) % 2147483647 || 1;
  return () => ((v = (v * 16807) % 2147483647) / 2147483647);
}

/**
 * Hedge runs from the hedge stations: consecutive stations (no junction between) become one run, with a
 * 1.4 m gap for a path every 35 to 60 m. Returns [[{x, z, turn}, ...], ...].
 */
export function hedgeRuns(stations, { spacing = PIER5_HEDGE.spacing, seed = 5 } = {}) {
  const rnd = seeded(seed), runs = [];
  let run = [], since = 0, next = 35 + rnd() * 25;
  for (const h of stations) {
    const last = run.at(-1);
    if (last && Math.hypot(h.x - last.x, h.z - last.z) > spacing * 1.6) { if (run.length > 1) runs.push(run); run = []; since = 0; }
    since += spacing;
    if (since > next && run.length > 4) { runs.push(run); run = []; since = 0; next = 35 + rnd() * 25; continue; }
    run.push(h);
  }
  if (run.length > 1) runs.push(run);
  return runs;
}

/** Stop line across the northbound carriageway, before the Pier 35 crosswalk (traffic runs with the edge). */
export function pier35StopLine(roads, o = ROAD_WEAR, x = PIER35_CROSSWALK) {
  const e = edgeOf(roads, x.edge);
  if (!e) return [];
  const F = edgeFrame(e.points), { s } = F.project(...x.at), half = e.widthM / 2, at = s - x.length / 2 - o.stopGap - o.stopWidth / 2;
  return [{ a: F.at(at, -half + 0.3), b: F.at(at, half - 0.3), width: o.stopWidth, color: 'white', kind: 'stop-line', lift: BIKE_LANE.liftGlyph }];
}

/**
 * Road wear decals on the same streets: {c: [x, z], f: [fx, fz], half: [across, along], shape, color, alpha}.
 * shape 0 asphalt patch, 1 manhole, 2 drain grate, 3 oil line, 4 faded old paint. Patches, manholes and oil
 * keep off the bike lane and the Jefferson setts (a 3.2 m margin at both kerbs of those edges).
 */
export function roadWear(roads, o = ROAD_WEAR) {
  const out = [], rnd = seeded(29);
  const guarded = new Set([...NB_EMBARCADERO, SB_BIKE_LANE.edge, ...JEFFERSON_SETTS.edges]);
  for (const id of o.edges) {
    const e = edgeOf(roads, id);
    if (!e) continue;
    const F = edgeFrame(e.points), half = e.widthM / 2, margin = guarded.has(id) ? 3.2 : 0.6;
    const lo = -half + margin, hi = half - margin;
    if (hi - lo < 1.5) continue;
    const n = Math.max(1, Math.round((hi - lo) / o.lane)), laneW = (hi - lo) / n;
    const centres = Array.from({ length: n }, (_, i) => lo + laneW * (i + 0.5));
    const put = (s, lat, half2, shape, color, alpha) => out.push({ c: F.at(s, lat), f: F.dir(s), half: half2, shape, color, alpha, edge: id });
    // Oil lines: one per lane, in 12 m pieces, broken here and there.
    for (const c of centres) for (let s = 4; s < F.len - 4; s += 12) {
      if (rnd() < 0.2) continue;
      put(s + 6, c + (rnd() - 0.5) * 0.3, [o.oilWidth / 2, 6], 3, '#0b0a09', 0.7);
    }
    // Patches: dark fresh seal or pale old seal, across part of a lane.
    for (let s = 6 + rnd() * o.patchEvery; s < F.len - 4; s += o.patchEvery * (0.5 + rnd())) {
      const w = 0.6 + rnd() * 2.2, l = 0.8 + rnd() * 3.4, lat = lo + w / 2 + rnd() * Math.max(0, hi - lo - w);
      const dark = rnd() < 0.45;
      put(s, lat, [w / 2, l / 2], 0, dark ? '#121214' : '#64615c', dark ? 0.8 : 0.62);
    }
    // Manholes on a lane line or lane centre.
    for (let s = 10 + rnd() * o.manholeEvery; s < F.len - 6; s += o.manholeEvery * (0.6 + rnd() * 0.8)) {
      const c = centres[Math.floor(rnd() * centres.length)] + (rnd() - 0.5) * 1.2;
      put(s, c, [0.38, 0.38], 1, '#4a4642', 1);
    }
    // Drain grates at the kerb (not under the green lane or on the setts: those edges have none).
    if (!guarded.has(id)) for (let s = 8 + rnd() * o.drainEvery; s < F.len - 6; s += o.drainEvery * (0.7 + rnd() * 0.6)) {
      const side = rnd() < 0.5 ? -1 : 1;
      put(s, side * (half - 0.32), [0.22, 0.45], 2, '#3a3936', 1);
    }
  }
  // Faded older crosswalk bars under the new ones.
  for (const g of o.ghost) {
    const e = edgeOf(roads, g.edge);
    if (!e) continue;
    const F = edgeFrame(e.points), half = e.widthM / 2, s = g.at ? F.project(...g.at).s + g.along : g.station;
    const bar = PIER35_CROSSWALK.bar, pitch = PIER35_CROSSWALK.pitch, len = g.at ? PIER35_CROSSWALK.length : 3;
    for (let l = -half + 0.6 + g.shift; l < half - 0.6; l += pitch) out.push({ c: F.at(s, l), f: F.dir(s), half: [bar / 2, len / 2], shape: 4, color: '#d8d4c8', alpha: 0.42, edge: g.edge });
  }
  return out;
}

/**
 * Red kerbs (no stopping) on the kerb top: the first and last `redCorner` metres of each block and a hydrant
 * zone mid-block. segments: the route curbs. Returns stripes with `kerb: true` (placed on the kerb height).
 */
export function redKerbs(segments, o = ROAD_WEAR) {
  const ids = new Set(o.edges), stripes = [];
  const strips = segments.filter((g) => ids.has(g.edge));
  const blocks = [];
  for (const g of strips) {
    const last = blocks.at(-1)?.at(-1);
    if (last && last.edge === g.edge && Math.hypot(g.a.x - last.b.x, g.a.z - last.b.z) < 0.5) blocks.at(-1).push(g);
    else blocks.push([g]);
  }
  const off = (p, d) => [p.x - p.nx * d, p.z - p.nz * d];
  for (const block of blocks) {
    const length = block.reduce((t, g) => t + Math.hypot(g.dx, g.dz), 0);
    if (length < 12) continue;
    const mid = length / 2, red = (s) => s < o.redCorner || s > length - o.redCorner || (length > 40 && Math.abs(s - mid) < o.redHydrant / 2);
    let run = 0;
    for (const g of block) {
      const len = Math.hypot(g.dx, g.dz);
      if (red(run + len / 2)) stripes.push({ a: off(g.a, -0.16), b: off(g.b, -0.16), width: 0.22, color: 'red', kind: 'red-kerb', lift: 0.004, kerb: true });
      run += len;
    }
  }
  return stripes;
}

/** The four rainbow crosswalks of Castro and 18th Streets: bars side by side from curb to curb, in six colors by turns. */
export function castroCrosswalks(roads, o = CASTRO_RAINBOW) {
  const out = [];
  for (const id of o.edges) {
    const e = edgeOf(roads, id), pts = e.points, near = Math.hypot(pts[0][0] - o.at[0], pts[0][1] - o.at[1]) < 1;
    const [p, q] = near ? [pts[0], pts[1]] : [pts.at(-1), pts.at(-2)], l = Math.hypot(q[0] - p[0], q[1] - p[1]);
    const u = [(q[0] - p[0]) / l, (q[1] - p[1]) / l], width = e.widthM - 2 * o.gutter, n = o.colors.length * o.repeats, bar = width / n;
    const at = (t, v) => [p[0] + u[0] * t - u[1] * v, p[1] + u[1] * t + u[0] * v];
    // (each bar in two pieces: the street climbs, and a long flat piece would leave the road)
    for (let i = 0; i < n; i++) for (let k = 0; k < 2; k++) {
      const v = -width / 2 + (i + 0.5) * bar, t0 = o.from + (o.to - o.from) * k / 2, t1 = o.from + (o.to - o.from) * (k + 1) / 2;
      out.push({ a: at(t0, v), b: at(t1, v), width: bar, color: o.colors[i % o.colors.length], kind: 'rainbow', lift: o.lift });
    }
  }
  return out;
}
